import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { formatMillicentsToUsd, parseDollarsToMillicents } from "@cashcall/domain-money";
import { parseBroadlinerEdiCsv } from "@cashcall/ocr-pipeline";
import { getServerRuntime } from "../../../../lib/runtime";

const IngestSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("EDI_CSV"),
    locationId: z.string().min(1),
    vendorId: z.string().min(1),
    csvText: z.string().min(10)
  }),
  z.object({
    mode: z.literal("OCR_JSON"),
    locationId: z.string().min(1),
    vendorId: z.string().min(1),
    invoiceNumber: z.string().min(1),
    invoiceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    headerConfidenceBps: z.number().int().min(0).max(10000),
    totalUsd: z.string(),
    lines: z
      .array(
        z.object({
          description: z.string().min(1),
          packSpec: z.string().min(1),
          qty: z.number().positive(),
          unitPriceUsd: z.string(),
          extendedUsd: z.string(),
          confidenceBps: z.number().int().min(0).max(10000).default(9850)
        })
      )
      .min(1)
  })
]);

export async function POST(req: NextRequest): Promise<NextResponse> {
  const parsed = IngestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_INVOICE_PAYLOAD" }, { status: 400 });
  }

  const rt = getServerRuntime();
  const payload =
    parsed.data.mode === "EDI_CSV"
      ? parseBroadlinerEdiCsv(parsed.data.csvText, {
          tenantId: "tnt_hbk",
          locationId: parsed.data.locationId,
          vendorId: parsed.data.vendorId
        })
      : {
          tenantId: "tnt_hbk",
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
  return NextResponse.json({
    accepted: res.accepted,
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
