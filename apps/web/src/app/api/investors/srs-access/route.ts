import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  clientIp,
  getControlDb,
  getSessionSecret,
  writeAuditEvent
} from "../../../../lib/server-auth";
import {
  INVESTOR_DOC_TOKEN_TTL_SECONDS,
  SRS_SAD_DOC_ID,
  signInvestorDocToken
} from "../../../../lib/investor-doc-token";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const InvestorSrsAccessSchema = z.object({
  fullName: z.string().trim().min(2, "Please enter your full name.").max(120),
  workEmail: z.string().trim().email("Please enter a valid work email.").max(254),
  firmName: z.string().trim().min(2, "Please enter your firm or organization.").max(140),
  investorRole: z.enum([
    "Institutional VC / PE",
    "Angel / Operator Investor",
    "CPA / Advisory Partner",
    "Security / SOC 2 Auditor",
    "Enterprise Operator"
  ]),
  ndaAccepted: z.literal(true, {
    errorMap: () => ({ message: "Please accept the confidentiality acknowledgment to continue." })
  })
});

const MAX_REQUESTS_PER_IP_HOUR = 12;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function notifyFounderOfDiligenceDownload(params: {
  fullName: string;
  workEmail: string;
  firmName: string;
  investorRole: string;
  ip: string | null;
}): Promise<void> {
  const apiKey = process.env["RESEND_API_KEY"];
  if (!apiKey) return;
  const adminTo = process.env["ADMIN_NOTIFICATION_EMAIL"] || "founder@cashcall.io";
  const from = process.env["RESEND_FROM_EMAIL"] || "CashCall Data Room <onboarding@cashcall.io>";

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
        reply_to: params.workEmail,
        subject: `Investor Data Room: ${params.firmName} downloaded SRS / SAD v1.0-PROD`,
        html: `
          <div style="font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#0f172a;border:1px solid #e2e8f0;border-radius:10px;">
            <div style="font-weight:800;font-size:16px;color:#059669;margin-bottom:8px;">CashCall Seed Data Room — Diligence Download</div>
            <p style="margin:0 0 14px 0;font-size:14px;color:#334155;">
              A visitor acknowledged confidentiality and unlocked <strong>CashCall_SRS_SAD_v1.0_PROD.pdf</strong> (<code>CC-ARCH-SRS-001</code>, 32 pages).
            </p>
            <table style="width:100%;border-collapse:collapse;font-size:13px;">
              <tr><td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;color:#64748b;width:34%;">Name</td><td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;font-weight:700;">${escapeHtml(params.fullName)}</td></tr>
              <tr><td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;color:#64748b;">Work Email</td><td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;">${escapeHtml(params.workEmail)}</td></tr>
              <tr><td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;color:#64748b;">Firm / Org</td><td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;font-weight:700;">${escapeHtml(params.firmName)}</td></tr>
              <tr><td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;color:#64748b;">Role</td><td style="padding:6px 8px;border-bottom:1px solid #e2e8f0;">${escapeHtml(params.investorRole)}</td></tr>
              <tr><td style="padding:6px 8px;color:#64748b;">Source IP</td><td style="padding:6px 8px;font-family:monospace;">${escapeHtml(params.ip ?? "unknown")}</td></tr>
            </table>
            <p style="margin:14px 0 0 0;font-size:12px;color:#64748b;">Reply directly to this email to follow up with ${escapeHtml(params.fullName)}.</p>
          </div>
        `
      })
    });
  } catch {
    /* non-blocking founder notification */
  }
}

/**
 * POST /api/investors/srs-access
 * Public confidentiality gate for downloading CC-ARCH-SRS-001 (CashCall SRS / SAD v1.0-PROD).
 * Rate-limited per IP, logged to control_audit_events, notifies founder@cashcall.io via Resend,
 * and returns a short-lived (15-min) HMAC-SHA256 download token.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const secret = getSessionSecret();
  if (!secret) {
    return NextResponse.json(
      { error: "SIGNING_NOT_CONFIGURED", message: "Document access signing is unavailable right now." },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  const parsed = InvestorSrsAccessSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message ?? "Please complete all required fields.";
    return NextResponse.json(
      { error: "INVALID_REQUEST", message: firstIssue },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const ip = clientIp(req.headers);
  const d = parsed.data;
  const email = d.workEmail.toLowerCase();
  const sql = getControlDb();

  if (sql && ip) {
    try {
      const rateRows = (await sql`
        SELECT count(*)::int AS cnt
        FROM control_audit_events
        WHERE event_type = 'INVESTOR_SRS_ACCESS_GRANTED'
          AND ip_address = ${ip}::inet
          AND created_at > NOW() - INTERVAL '1 hour'
      `) as Array<{ cnt: number }>;
      if ((rateRows[0]?.cnt ?? 0) >= MAX_REQUESTS_PER_IP_HOUR) {
        return NextResponse.json(
          {
            error: "RATE_LIMITED",
            message: "Too many document requests from this network. Please retry in an hour."
          },
          { status: 429, headers: { "Cache-Control": "no-store" } }
        );
      }
    } catch {
      /* do not break gate if audit table count transiently fails */
    }
  }

  if (sql) {
    await writeAuditEvent(sql, {
      eventType: "INVESTOR_SRS_ACCESS_GRANTED",
      severity: "INFO",
      ip,
      metadata: {
        docId: SRS_SAD_DOC_ID,
        fullName: d.fullName,
        workEmail: email,
        firmName: d.firmName,
        investorRole: d.investorRole,
        ndaAccepted: true
      }
    });
  }

  await notifyFounderOfDiligenceDownload({
    fullName: d.fullName,
    workEmail: email,
    firmName: d.firmName,
    investorRole: d.investorRole,
    ip
  });

  const exp = Math.floor(Date.now() / 1000) + INVESTOR_DOC_TOKEN_TTL_SECONDS;
  const token = signInvestorDocToken(
    { docId: SRS_SAD_DOC_ID, email, firm: d.firmName, exp },
    secret
  );

  return NextResponse.json(
    {
      ok: true,
      documentId: "CC-ARCH-SRS-001",
      version: "v1.0-PROD",
      filename: "CashCall_SRS_SAD_v1.0_PROD.pdf",
      downloadUrl: `/api/investors/srs-pdf?token=${encodeURIComponent(token)}`,
      viewUrl: `/api/investors/srs-pdf?token=${encodeURIComponent(token)}&view=1`,
      expiresInSeconds: INVESTOR_DOC_TOKEN_TTL_SECONDS
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
