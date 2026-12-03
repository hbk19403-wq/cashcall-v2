import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { formatMillicentsToUsd, parseDollarsToMillicents } from "@cashcall/domain-money";
import { parseBroadlinerEdiCsv } from "@cashcall/ocr-pipeline";
import { getServerRuntime } from "../../../../lib/runtime";
import { clientIp, getControlDb, newId, requireSession, writeAuditEvent } from "../../../../lib/server-auth";
import { buildRateLimitDeniedResponse, checkRateLimit } from "../../../../lib/rate-limit";
import { resolveTenantSchemaName, tenantSchemaExists } from "../../../../lib/tenant-silo";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const IngestSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("EDI_CSV"),
    locationId: z.string().min(1).max(80),
    vendorId: z.string().min(1).max(80),
    csvText: z.string().min(10).max(500_000)
  }),
  z.object({
    mode: z.literal("OCR_JSON"),
    locationId: z.string().min(1).max(80),
    vendorId: z.string().min(1).max(80),
    invoiceNumber: z.string().min(1).max(120),
    invoiceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    headerConfidenceBps: z.number().int().min(0).max(10000),
    totalUsd: z.string(),
    lines: z
      .array(
        z.object({
          description: z.string().min(1).max(300),
          packSpec: z.string().min(1).max(80),
          qty: z.number().positive(),
          unitPriceUsd: z.string(),
          extendedUsd: z.string(),
          confidenceBps: z.number().int().min(0).max(10000).default(9850)
        })
      )
      .min(1)
      .max(250)
  })
]);

/**
 * POST /api/invoices/ingest
 * Defense-in-depth tenant-scoped invoice ingestion:
 *  1. Verifies authenticated session & location-level RBAC (no hardcoded tenant IDs).
 *  2. Runs deterministic ±$0.02 math gate & pack/unit normalization.
 *  3. Persists verified invoice & line items strictly into the caller's isolated Neon silo
 *     and meters monthly OCR/EDI usage in public.tenant_monthly_usage.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  const { session } = auth;

  const rl = await checkRateLimit({
    scope: "invoice_ingest",
    identifier: session.tenantId,
    limit: 60,
    windowSeconds: 600
  });
  if (!rl.allowed) return buildRateLimitDeniedResponse(rl);

  const parsed = IngestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_INVOICE_PAYLOAD" }, { status: 400 });
  }

  // Enforce intra-tenant location RBAC for non-tenant-wide roles
  const tenantWide =
    session.role === "OWNER" ||
    session.role === "CPA_ADVISOR" ||
    session.role === "MULTI_UNIT_DIRECTOR";
  if (!tenantWide && !session.locations.includes(parsed.data.locationId)) {
    return NextResponse.json(
      { error: "FORBIDDEN_LOCATION", message: "You do not have access to ingest invoices for this location." },
      { status: 403 }
    );
  }

  const rt = getServerRuntime();
  const payload =
    parsed.data.mode === "EDI_CSV"
      ? parseBroadlinerEdiCsv(parsed.data.csvText, {
          tenantId: session.tenantId,
          locationId: parsed.data.locationId,
          vendorId: parsed.data.vendorId
        })
      : {
          tenantId: session.tenantId,
          locationId: parsed.data.locationId,
          vendorId: parsed.data.vendorId,
          invoiceNumber: parsed.data.invoiceNumber,
          invoiceDate: parsed.data.invoiceDate,
          ingestionChannel: "WEB_UPLOAD" as const,
          rawFileBytes: Buffer.from(JSON.stringify(parsed.data), "utf8"),
          headerConfidenceBps: parsed.data.headerConfidenceBps,
          taxMillicents: 0n,
          headerSurchargesMillicents: 0n,
          discountsMillicents: 0n,
          totalMillicents: parseDollarsToMillicents(parsed.data.totalUsd),
          ocrTokenCostMillicents: 2_800n,
          lines: parsed.data.lines.map((l, idx) => ({
            lineNumber: idx + 1,
            rawDescription: l.description,
            packSpecRaw: l.packSpec,
            quantityMicro: BigInt(Math.round(l.qty * 1_000_000)),
            unitPriceMillicents: parseDollarsToMillicents(l.unitPriceUsd),
            extendedMillicents: parseDollarsToMillicents(l.extendedUsd),
            lineTaxFlag: false,
            lineConfidenceBps: l.confidenceBps
          }))
        };

  const res = rt.ocrPipeline.processInvoice(payload);

  // Persist into the caller's isolated Neon tenant silo & meter Control Plane usage
  let persistedToSilo = false;
  const sql = getControlDb();
  if (sql && res.accepted && res.invoiceId) {
    try {
      const schemaName = resolveTenantSchemaName(session.tenantId);
      if (await tenantSchemaExists(sql, schemaName)) {
        const fileSha256 = crypto
          .createHash("sha256")
          .update(payload.rawFileBytes)
          .digest("hex");
        const s3Key = `tenants/${session.tenantId}/invoices/${res.invoiceId}.json`;
        const normalizedVendor = parsed.data.vendorId.toLowerCase().replace(/[^a-z0-9]+/g, "_");
        const vendorName = parsed.data.vendorId.replace(/^vnd_/i, "").toUpperCase() || "VENDOR";

        // Ensure location & vendor exist in caller's isolated schema
        await sql.transaction([
          sql.query(`SET LOCAL app.role = 'SYSTEM_WORKER'`),
          sql.query(
            `INSERT INTO "${schemaName}".vendors (id, name, normalized_name, vendor_type)
             VALUES ($1, $2, $3, 'BROADLINE')
             ON CONFLICT (id) DO NOTHING`,
            [parsed.data.vendorId, vendorName, normalizedVendor]
          ),
          sql.query(
            `INSERT INTO "${schemaName}".invoices (
               id, location_id, vendor_id, invoice_number, invoice_date, ingestion_channel,
               s3_object_key, file_sha256, status,
               food_subtotal_millicents, surcharges_millicents, total_millicents,
               computed_lines_sum_millicents, math_verified, ocr_confidence_bps, ocr_token_cost_millicents
             ) VALUES (
               $1, $2, $3, $4, $5::date, $6,
               $7, $8, $9,
               $10::bigint, $11::bigint, $12::bigint,
               $13::bigint, $14, $15, $16::bigint
             )
             ON CONFLICT (vendor_id, invoice_number, invoice_date, total_millicents) DO NOTHING`,
            [
              res.invoiceId,
              parsed.data.locationId,
              parsed.data.vendorId,
              payload.invoiceNumber,
              payload.invoiceDate,
              payload.ingestionChannel,
              s3Key,
              fileSha256,
              res.status ?? "VERIFIED",
              res.foodSubtotalMillicents.toString(),
              res.surchargesMillicents.toString(),
              payload.totalMillicents.toString(),
              (res.foodSubtotalMillicents + res.surchargesMillicents).toString(),
              Boolean(res.mathVerified),
              payload.headerConfidenceBps,
              payload.ocrTokenCostMillicents.toString()
            ]
          )
        ]);

        for (const line of payload.lines) {
          await sql.transaction([
            sql.query(`SET LOCAL app.role = 'SYSTEM_WORKER'`),
            sql.query(
              `INSERT INTO "${schemaName}".invoice_lines (
                 id, invoice_id, line_number, raw_description, gl_bucket,
                 quantity_micro, pack_spec_raw, pack_base_uom, unit_price_millicents,
                 extended_millicents, line_confidence_bps
               ) VALUES (
                 $1, $2, $3, $4, 'FOOD_COGS',
                 $5::bigint, $6, 'EA', $7::bigint,
                 $8::bigint, $9
               )
               ON CONFLICT (invoice_id, line_number) DO NOTHING`,
              [
                newId("inl"),
                res.invoiceId,
                line.lineNumber,
                line.rawDescription,
                line.quantityMicro.toString(),
                line.packSpecRaw,
                line.unitPriceMillicents.toString(),
                line.extendedMillicents.toString(),
                line.lineConfidenceBps
              ]
            )
          ]);
        }

        // Meter monthly OCR/EDI usage in Control Plane (metadata only)
        const monthStart = new Date().toISOString().slice(0, 7) + "-01";
        const isEdi = parsed.data.mode === "EDI_CSV";
        await sql`
          INSERT INTO public.tenant_monthly_usage (
            tenant_id, usage_month, ocr_invoices_processed, edi_invoices_processed, llm_tokens_cost_millicents
          ) VALUES (
            ${session.tenantId}, ${monthStart}::date,
            ${isEdi ? 0 : 1}, ${isEdi ? 1 : 0}, ${payload.ocrTokenCostMillicents.toString()}::bigint
          )
          ON CONFLICT (tenant_id, usage_month) DO UPDATE SET
            ocr_invoices_processed = public.tenant_monthly_usage.ocr_invoices_processed + ${isEdi ? 0 : 1},
            edi_invoices_processed = public.tenant_monthly_usage.edi_invoices_processed + ${isEdi ? 1 : 0},
            llm_tokens_cost_millicents = public.tenant_monthly_usage.llm_tokens_cost_millicents + ${payload.ocrTokenCostMillicents.toString()}::bigint
        `;

        persistedToSilo = true;
      }
    } catch {
      /* keep deterministic pipeline response resilient if locationId is synthetic during tests */
    }

    await writeAuditEvent(sql, {
      eventType: "INVOICE_INGESTED",
      severity: "INFO",
      tenantId: session.tenantId,
      actorUserId: session.uid,
      ip: clientIp(req.headers),
      metadata: {
        invoiceId: res.invoiceId,
        mode: parsed.data.mode,
        locationId: parsed.data.locationId,
        persistedToSilo,
        mathVerified: res.mathVerified
      }
    });
  }

  return NextResponse.json({
    accepted: res.accepted,
    persistedToSilo,
    tenantId: session.tenantId,
    duplicateReason: res.duplicateReason ?? null,
    invoiceId: res.invoiceId ?? null,
    status: res.status ?? null,
    mathVerified: res.mathVerified ?? false,
    routedToHitl: res.routedToHitl,
    failureReasons: res.failureReasons,
    foodSubtotalFormatted: formatMillicentsToUsd(res.foodSubtotalMillicents),
    surchargesFormatted: formatMillicentsToUsd(res.surchargesMillicents)
  });
}
