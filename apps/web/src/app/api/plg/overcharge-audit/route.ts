import { URLSearchParams } from "node:url";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { formatMillicentsToUsd, parseDollarsToMillicents } from "@cashcall/domain-money";
import { runPlgOverchargeAudit } from "@cashcall/integrations";
import { clientIp, getControlDb, newId, writeAuditEvent } from "../../../../lib/server-auth";
import { buildRateLimitDeniedResponse, checkRateLimit } from "../../../../lib/rate-limit";
import {
  analyzeUploadedAuditFiles,
  type AuditExtractionMode,
  type UploadedAuditFile
} from "../../../../lib/plg-invoice-analyzer";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_FILES = 10;
const MAX_SINGLE_FILE_BYTES = 8 * 1024 * 1024; // 8 MB per file

const PlgAuditJsonSchema = z.object({
  email: z.string().trim().email().max(254),
  restaurantName: z.string().trim().max(140).optional(),
  phone: z.string().trim().max(32).optional(),
  locationCount: z.coerce.number().int().min(1).max(500).optional().default(1),
  invoices: z
    .array(
      z.object({
        vendorName: z.string().min(1).max(120),
        totalSpendUsd: z.string(),
        surchargesUsd: z.string(),
        estimatedAnnualCreepUsd: z.string()
      })
    )
    .min(1)
    .max(10)
});

async function notifySuperAdminNewAuditLead(params: {
  auditId: string;
  email: string;
  restaurantName: string;
  phone: string | null;
  locationCount: number;
  filesAnalyzed: number;
  totalRecoverableFormatted: string;
  origin: string;
}): Promise<void> {
  const apiKey = process.env["RESEND_API_KEY"];
  if (!apiKey) return;
  const adminTo =
    process.env["ADMIN_NOTIFICATION_EMAIL"] ||
    (process.env["SUPER_ADMIN_EMAILS"] || "").split(",")[0]?.trim() ||
    "hbk19403@gmail.com";
  const from = process.env["RESEND_FROM_EMAIL"] || "CashCall Growth <onboarding@cashcall.io>";
  const adminUrl = `${params.origin}/admin?tab=invites`;

  try {
    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        from,
        to: [adminTo],
        subject: `🔥 New Overcharge Audit Lead: ${params.restaurantName} (${params.locationCount} loc · ${params.totalRecoverableFormatted}/yr)`,
        html: `
          <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#0f172a;">
            <div style="font-weight:800;font-size:18px;color:#059669;margin-bottom:8px;">⚡ CashCall Overcharge Audit Lead</div>
            <h2 style="margin:0 0 12px 0;">${params.restaurantName} — ${params.totalRecoverableFormatted}/yr Est. Recovery</h2>
            <p style="line-height:1.6;color:#334155;">
              <strong>Email:</strong> ${params.email}<br/>
              <strong>Phone/WhatsApp:</strong> ${params.phone ?? "Not provided"}<br/>
              <strong>Locations:</strong> ${params.locationCount}<br/>
              <strong>Invoices Uploaded:</strong> ${params.filesAnalyzed}<br/>
              <strong>Audit ID:</strong> <code>${params.auditId}</code>
            </p>
            <p style="margin:20px 0;">
              <a href="${adminUrl}" style="display:inline-block;background:#059669;color:#ffffff;font-weight:700;padding:10px 18px;border-radius:8px;text-decoration:none;">
                Open Lead in Super-Admin Console →
              </a>
            </p>
          </div>
        `
      })
    });
  } catch {
    // Non-blocking notification
  }
}

function buildSignupPrefillUrl(params: {
  email: string;
  restaurantName?: string | undefined;
  phone?: string | null | undefined;
  locationCount: number;
}): string {
  const qs = new URLSearchParams();
  qs.set("email", params.email);
  if (params.restaurantName) qs.set("restaurant", params.restaurantName);
  if (params.phone) qs.set("phone", params.phone);
  qs.set("locs", String(Math.max(1, params.locationCount)));
  qs.set("source", "audit-free");
  return `/signup?${qs.toString()}`;
}

async function persistAuditLead(params: {
  auditId: string;
  email: string;
  restaurantName: string | null;
  phone: string | null;
  locationCount: number;
  sourceMode: "FILE_UPLOAD" | "QUICK_ESTIMATE";
  filesAnalyzed: number;
  extractionMode: AuditExtractionMode;
  detectedVendors: readonly string[];
  findings: readonly Record<string, unknown>[];
  totalSpendMc: bigint;
  surchargesAnnualMc: bigint;
  creepAnnualMc: bigint;
  gpoRebateAnnualMc: bigint;
  totalRecoverableAnnualMc: bigint;
  ip: string | null;
}): Promise<boolean> {
  const sql = getControlDb();
  if (!sql) return false;
  try {
    await sql`
      INSERT INTO plg_overcharge_audit_leads (
        id, work_email, restaurant_name, phone_e164, location_count,
        source_mode, files_analyzed, extraction_mode,
        detected_vendors_json, findings_json,
        total_spend_analyzed_millicents, avoidable_surcharges_annual_mc,
        price_creep_annual_mc, gpo_rebate_annual_mc, total_recoverable_annual_mc,
        status, ip_address
      ) VALUES (
        ${params.auditId}, ${params.email.toLowerCase()}, ${params.restaurantName},
        ${params.phone}, ${params.locationCount}, ${params.sourceMode},
        ${params.filesAnalyzed}, ${params.extractionMode},
        ${JSON.stringify(params.detectedVendors)}::jsonb,
        ${JSON.stringify(params.findings)}::jsonb,
        ${params.totalSpendMc.toString()}::bigint,
        ${params.surchargesAnnualMc.toString()}::bigint,
        ${params.creepAnnualMc.toString()}::bigint,
        ${params.gpoRebateAnnualMc.toString()}::bigint,
        ${params.totalRecoverableAnnualMc.toString()}::bigint,
        'NEW', ${params.ip}::inet
      )
    `;

    await writeAuditEvent(sql, {
      eventType: "PLG_OVERCHARGE_AUDIT_COMPLETED",
      severity: "INFO",
      ip: params.ip,
      metadata: {
        auditId: params.auditId,
        email: params.email.toLowerCase(),
        restaurantName: params.restaurantName,
        locationCount: params.locationCount,
        sourceMode: params.sourceMode,
        filesAnalyzed: params.filesAnalyzed,
        totalRecoverableFormatted: formatMillicentsToUsd(params.totalRecoverableAnnualMc)
      }
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * POST /api/plg/overcharge-audit (AUD-077)
 * Free Broadliner Overcharge Audit PLG funnel:
 *  - Supports real multipart/form-data PDF/CSV/photo invoice uploads (up to 10 files)
 *  - Supports JSON quick-estimator submissions (backwards-compatible)
 *  - Quantifies annual price creep, avoidable fuel/drop surcharges & Day-1 GPO rebates
 *  - Captures warm lead into Control Plane `plg_overcharge_audit_leads` for /admin follow-up
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const ip = clientIp(req.headers);
  const rl = await checkRateLimit({
    scope: "plg_overcharge_audit",
    identifier: ip ?? "unknown",
    limit: 15,
    windowSeconds: 3600
  });
  if (!rl.allowed) return buildRateLimitDeniedResponse(rl);

  const contentType = (req.headers.get("content-type") ?? "").toLowerCase();
  const auditId = newId("aud");

  // MODE 1: Real Multi-File Invoice Upload (multipart/form-data)
  if (contentType.includes("multipart/form-data")) {
    let formData: FormData;
    try {
      formData = await req.formData();
    } catch {
      return NextResponse.json({ error: "INVALID_MULTIPART_BODY" }, { status: 400 });
    }

    const emailRaw = String(formData.get("email") ?? "").trim();
    const emailCheck = z.string().email().max(254).safeParse(emailRaw);
    if (!emailCheck.success) {
      return NextResponse.json(
        { error: "INVALID_EMAIL", message: "Please enter a valid work email to unlock your audit report." },
        { status: 400 }
      );
    }

    const restaurantName = String(formData.get("restaurantName") ?? "").trim().slice(0, 140) || "Restaurant Prospect";
    const phoneRaw = String(formData.get("phone") ?? "").trim();
    const normalizedPhone = phoneRaw.replace(/[^\d+]/g, "").slice(0, 20) || null;
    const locationCount = Math.max(
      1,
      Math.min(500, Math.round(Number(formData.get("locationCount") ?? 1) || 1))
    );
    const monthlySpendFallbackUsd = String(formData.get("monthlySpendFallbackUsd") ?? "").trim() || undefined;

    const rawEntries = formData.getAll("files");
    const uploadedFiles: UploadedAuditFile[] = [];

    for (const entry of rawEntries) {
      if (uploadedFiles.length >= MAX_FILES) break;
      if (typeof entry === "object" && entry !== null && "arrayBuffer" in entry) {
        const fileObj = entry as File;
        if (fileObj.size <= 0) continue;
        if (fileObj.size > MAX_SINGLE_FILE_BYTES) {
          return NextResponse.json(
            { error: "FILE_TOO_LARGE", message: `${fileObj.name} exceeds the 8 MB per-file limit.` },
            { status: 400 }
          );
        }
        const buf = Buffer.from(await fileObj.arrayBuffer());
        uploadedFiles.push({
          fileName: fileObj.name || `invoice-${uploadedFiles.length + 1}.pdf`,
          mimeType: fileObj.type || "application/octet-stream",
          bytes: buf
        });
      }
    }

    if (uploadedFiles.length === 0) {
      return NextResponse.json(
        { error: "NO_FILES_UPLOADED", message: "Please attach at least 1 invoice PDF, photo, or CSV file." },
        { status: 400 }
      );
    }

    const summary = await analyzeUploadedAuditFiles({
      files: uploadedFiles,
      locationCount,
      restaurantName,
      monthlySpendFallbackUsd
    });

    const vendorBreakdown = summary.invoices.map((inv) => ({
      fileName: inv.fileName,
      vendorName: inv.vendorName,
      invoiceNumber: inv.invoiceNumber,
      extractionMode: inv.extractionMode,
      invoiceTotalFormatted: formatMillicentsToUsd(inv.invoiceTotalMillicents),
      surchargesFormatted: formatMillicentsToUsd(inv.surchargesMillicents),
      annualizedSpendFormatted: formatMillicentsToUsd(inv.annualizedSpendMillicents),
      annualizedCreepFormatted: formatMillicentsToUsd(inv.annualizedPriceCreepMillicents),
      flaggedItems: inv.flaggedItems,
      lineItemsDetected: inv.lineItemsDetected
    }));

    const leadCaptured = await persistAuditLead({
      auditId,
      email: emailCheck.data,
      restaurantName,
      phone: normalizedPhone,
      locationCount,
      sourceMode: "FILE_UPLOAD",
      filesAnalyzed: summary.filesAnalyzed,
      extractionMode: summary.extractionMode,
      detectedVendors: summary.detectedVendors,
      findings: vendorBreakdown,
      totalSpendMc: summary.totalSpendAnalyzedMillicents,
      surchargesAnnualMc: summary.avoidableSurchargesAnnualMillicents,
      creepAnnualMc: summary.priceCreepAnnualMillicents,
      gpoRebateAnnualMc: summary.estimatedGpoRebateAnnualMillicents,
      totalRecoverableAnnualMc: summary.totalRecoverableAnnualMillicents,
      ip
    });

    const totalRecoverableAnnualFormatted = formatMillicentsToUsd(
      summary.totalRecoverableAnnualMillicents
    );

    void notifySuperAdminNewAuditLead({
      auditId,
      email: emailCheck.data,
      restaurantName,
      phone: normalizedPhone,
      locationCount,
      filesAnalyzed: summary.filesAnalyzed,
      totalRecoverableFormatted: totalRecoverableAnnualFormatted,
      origin: req.nextUrl.origin
    });

    return NextResponse.json({
      auditId,
      leadCaptured,
      sourceMode: "FILE_UPLOAD",
      extractionMode: summary.extractionMode,
      email: emailCheck.data,
      restaurantName,
      locationCount,
      filesAnalyzed: summary.filesAnalyzed,
      detectedVendors: summary.detectedVendors,
      retentionPolicy: "Ephemeral private processing — raw files discarded immediately, summary purged in 7 days",
      totalSpendAnalyzedFormatted: formatMillicentsToUsd(summary.totalSpendAnalyzedMillicents),
      avoidableSurchargesAnnualFormatted: formatMillicentsToUsd(
        summary.avoidableSurchargesAnnualMillicents
      ),
      priceCreepAnnualFormatted: formatMillicentsToUsd(summary.priceCreepAnnualMillicents),
      estimatedGpoRebateAnnualFormatted: formatMillicentsToUsd(
        summary.estimatedGpoRebateAnnualMillicents
      ),
      totalRecoverableAnnualFormatted,
      monthlyRecoverableFormatted: formatMillicentsToUsd(summary.monthlyRecoverableMillicents),
      paybackDays: summary.paybackDays,
      vendorBreakdown,
      sampleDisputeDraft: summary.sampleDisputeDraft,
      signupPrefillUrl: buildSignupPrefillUrl({
        email: emailCheck.data,
        restaurantName,
        phone: normalizedPhone,
        locationCount
      })
    });
  }

  // MODE 2: Quick 30-Second Spend Estimator (application/json — backwards-compatible)
  const parsed = PlgAuditJsonSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_AUDIT_INPUT" }, { status: 400 });
  }

  const d = parsed.data;
  const locMultiplier = BigInt(d.locationCount);
  const result = runPlgOverchargeAudit(
    d.invoices.map((i) => ({
      vendorName: i.vendorName,
      totalSpendMillicents: parseDollarsToMillicents(i.totalSpendUsd) * locMultiplier,
      surchargesMillicents: parseDollarsToMillicents(i.surchargesUsd) * locMultiplier,
      detectedPriceCreepAnnualizedMillicents:
        parseDollarsToMillicents(i.estimatedAnnualCreepUsd) * locMultiplier
    }))
  );

  const normalizedPhone = d.phone ? d.phone.replace(/[^\d+]/g, "").slice(0, 20) || null : null;
  const restaurantName = d.restaurantName?.trim() || "Restaurant Prospect";
  const detectedVendors = [...new Set(d.invoices.map((i) => i.vendorName))];
  const monthlyRecoverableMc = result.totalRecoverableAnnualMillicents / 12n;
  const annualCashCallCostMc = locMultiplier * 214_800_000n;
  const paybackDays =
    result.totalRecoverableAnnualMillicents > 0n
      ? Math.max(
          2,
          Math.min(
            90,
            Number((annualCashCallCostMc * 365n) / result.totalRecoverableAnnualMillicents)
          )
        )
      : 30;

  const vendorBreakdown = d.invoices.map((i) => ({
    fileName: "Quick Spend Estimator",
    vendorName: i.vendorName,
    invoiceNumber: null,
    extractionMode: "BENCHMARK_ESTIMATE" as const,
    invoiceTotalFormatted: formatMillicentsToUsd(parseDollarsToMillicents(i.totalSpendUsd)),
    surchargesFormatted: formatMillicentsToUsd(parseDollarsToMillicents(i.surchargesUsd)),
    annualizedSpendFormatted: formatMillicentsToUsd(
      parseDollarsToMillicents(i.totalSpendUsd) * 4n * locMultiplier
    ),
    annualizedCreepFormatted: formatMillicentsToUsd(
      parseDollarsToMillicents(i.estimatedAnnualCreepUsd) * locMultiplier
    ),
    flaggedItems: ["90-Day Broadliner Spend & Surcharge Estimate"],
    lineItemsDetected: 0
  }));

  const leadCaptured = await persistAuditLead({
    auditId,
    email: d.email,
    restaurantName,
    phone: normalizedPhone,
    locationCount: d.locationCount,
    sourceMode: "QUICK_ESTIMATE",
    filesAnalyzed: d.invoices.length,
    extractionMode: "BENCHMARK_ESTIMATE",
    detectedVendors,
    findings: vendorBreakdown,
    totalSpendMc: result.totalSpendAnalyzedMillicents,
    surchargesAnnualMc: result.avoidableSurchargesAnnualizedMillicents,
    creepAnnualMc: result.priceCreepAnnualizedMillicents,
    gpoRebateAnnualMc: result.estimatedGpoRebateAnnualMillicents,
    totalRecoverableAnnualMc: result.totalRecoverableAnnualMillicents,
    ip
  });

  const totalRecoverableAnnualFormatted = formatMillicentsToUsd(
    result.totalRecoverableAnnualMillicents
  );

  void notifySuperAdminNewAuditLead({
    auditId,
    email: d.email,
    restaurantName,
    phone: normalizedPhone,
    locationCount: d.locationCount,
    filesAnalyzed: d.invoices.length,
    totalRecoverableFormatted: totalRecoverableAnnualFormatted,
    origin: req.nextUrl.origin
  });

  const topVendor = detectedVendors[0] ?? "Primary Broadliner";
  return NextResponse.json({
    auditId,
    leadCaptured,
    sourceMode: "QUICK_ESTIMATE",
    extractionMode: "BENCHMARK_ESTIMATE",
    email: d.email,
    restaurantName,
    locationCount: d.locationCount,
    filesAnalyzed: d.invoices.length,
    detectedVendors,
    retentionPolicy: "Ephemeral private prefix — auto-purged after 7 days",
    totalSpendAnalyzedFormatted: formatMillicentsToUsd(result.totalSpendAnalyzedMillicents),
    avoidableSurchargesAnnualFormatted: formatMillicentsToUsd(
      result.avoidableSurchargesAnnualizedMillicents
    ),
    priceCreepAnnualFormatted: formatMillicentsToUsd(result.priceCreepAnnualizedMillicents),
    estimatedGpoRebateAnnualFormatted: formatMillicentsToUsd(
      result.estimatedGpoRebateAnnualMillicents
    ),
    totalRecoverableAnnualFormatted,
    monthlyRecoverableFormatted: formatMillicentsToUsd(monthlyRecoverableMc),
    paybackDays,
    vendorBreakdown,
    sampleDisputeDraft: {
      vendorName: topVendor,
      subject: `Pricing & Surcharge Review Request — ${restaurantName}`,
      body: [
        `Hi ${topVendor} Account Team,`,
        "",
        `We are reviewing our 90-day purchasing across ${restaurantName} (${d.locationCount} location${d.locationCount > 1 ? "s" : ""}) and flagged ~${formatMillicentsToUsd(result.priceCreepAnnualizedMillicents)}/yr in unit price drift plus ${formatMillicentsToUsd(result.avoidableSurchargesAnnualizedMillicents)}/yr in fuel/drop surcharges.`,
        "",
        `Please share our updated contract pricing sheet and confirm waiver of recurring fuel/drop surcharges starting next delivery.`,
        "",
        `Thank you,`,
        `${restaurantName} Purchasing Team (audited via CashCall)`
      ].join("\n")
    },
    signupPrefillUrl: buildSignupPrefillUrl({
      email: d.email,
      restaurantName,
      phone: normalizedPhone,
      locationCount: d.locationCount
    })
  });
}
