import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  formatMillicentsToUsdOrNoData,
  parseDecimalToMicroUnits,
  parseDollarsToMillicents
} from "@cashcall/domain-money";
import {
  verifyAndProcessHotelInvoice,
  type HotelGlBucket
} from "@cashcall/ocr-pipeline";
import { getControlDb, requireSession } from "../../../../../lib/server-auth";
import { canWriteHotelNightAudit } from "../../../../../lib/hotel-night-audit-repo";
import { persistHotelInvoiceAndAccruals } from "../../../../../lib/hotel-costs-repo";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const HOTEL_GL_BUCKETS = [
  "HOTEL_LINENS_AMENITIES",
  "HOTEL_BREAKFAST_FNB",
  "HOTEL_UTILITIES_WATER_SEWER",
  "HOTEL_UTILITIES_ELECTRIC_GAS",
  "HOTEL_MAINTENANCE",
  "CAPEX_PIP_FFE",
  "CAPEX_PIP_PTAC",
  "CAPEX_PIP_SIGNAGE",
  "CAPEX_PIP_BEDDING",
  "SURCHARGE_FEE"
] as const;

const HotelInvoiceBodySchema = z.object({
  locationId: z.string().trim().min(2).max(80),
  vendorName: z.string().trim().min(2).max(120),
  invoiceNumber: z.string().trim().min(1).max(80),
  invoiceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  servicePeriodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  servicePeriodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  taxUsd: z.string().default("0.00"),
  headerSurchargesUsd: z.string().default("0.00"),
  discountsUsd: z.string().default("0.00"),
  totalUsd: z.string().min(1),
  lines: z
    .array(
      z.object({
        rawDescription: z.string().trim().min(2).max(200),
        quantity: z.string().default("1"),
        unitPriceUsd: z.string().min(1),
        extendedUsd: z.string().min(1),
        explicitGlBucket: z.enum(HOTEL_GL_BUCKETS).optional()
      })
    )
    .min(1)
    .max(200)
});

/**
 * POST /api/hotel/costs/invoices
 * Verifies line & header arithmetic, separates OpEx vs. CapEx/PIP, isolates surcharges,
 * spreads utility/service-period bills across service days, and recomputes CPOR/Net RevPAR.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  const { session } = auth;

  const parsed = HotelInvoiceBodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_HOTEL_INVOICE_PAYLOAD" }, { status: 400 });
  }

  if (!canWriteHotelNightAudit(session, parsed.data.locationId)) {
    return NextResponse.json({ error: "FORBIDDEN_LOCATION_SCOPE" }, { status: 403 });
  }

  let processed;
  try {
    processed = verifyAndProcessHotelInvoice({
      tenantId: session.tenantId,
      locationId: parsed.data.locationId,
      vendorId: `vnd_${parsed.data.vendorName.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`,
      vendorName: parsed.data.vendorName,
      invoiceNumber: parsed.data.invoiceNumber,
      invoiceDate: parsed.data.invoiceDate,
      ...(parsed.data.servicePeriodStart
        ? { servicePeriodStart: parsed.data.servicePeriodStart }
        : {}),
      ...(parsed.data.servicePeriodEnd
        ? { servicePeriodEnd: parsed.data.servicePeriodEnd }
        : {}),
      ingestionChannel: "WEB_UPLOAD",
      rawFileBytes: Buffer.from(JSON.stringify(parsed.data), "utf8"),
      headerConfidenceBps: 10000,
      taxMillicents: parseDollarsToMillicents(parsed.data.taxUsd),
      headerSurchargesMillicents: parseDollarsToMillicents(parsed.data.headerSurchargesUsd),
      discountsMillicents: parseDollarsToMillicents(parsed.data.discountsUsd),
      totalMillicents: parseDollarsToMillicents(parsed.data.totalUsd),
      lines: parsed.data.lines.map((l, idx) => ({
        lineNumber: idx + 1,
        rawDescription: l.rawDescription,
        quantityMicro: parseDecimalToMicroUnits(l.quantity),
        unitPriceMillicents: parseDollarsToMillicents(l.unitPriceUsd),
        extendedMillicents: parseDollarsToMillicents(l.extendedUsd),
        lineConfidenceBps: 10000,
        ...(l.explicitGlBucket
          ? { explicitGlBucket: l.explicitGlBucket as HotelGlBucket }
          : {})
      }))
    });
  } catch {
    return NextResponse.json({ error: "INVALID_MONEY_OR_QTY_FORMAT" }, { status: 400 });
  }

  const sql = getControlDb();
  let accrualRowsCreated = 0;
  let snapshotsRecomputed = 0;
  if (sql) {
    const persisted = await persistHotelInvoiceAndAccruals({
      sql,
      session,
      locationId: parsed.data.locationId,
      vendorName: parsed.data.vendorName,
      invoiceNumber: parsed.data.invoiceNumber,
      invoiceDate: parsed.data.invoiceDate,
      processed
    });
    accrualRowsCreated = persisted.accrualRowsCreated;
    snapshotsRecomputed = persisted.snapshotsRecomputed;
  }

  return NextResponse.json(
    {
      invoiceId: processed.invoiceId,
      status: processed.status,
      mathVerified: processed.mathVerified,
      eligibleForPnlAndCpor: processed.eligibleForPnlAndCpor,
      failureReasons: processed.failureReasons,
      expenseClassification: processed.expenseClassification,
      servicePeriodStart: processed.servicePeriodStart,
      servicePeriodEnd: processed.servicePeriodEnd,
      opexSubtotalFormatted: formatMillicentsToUsdOrNoData(processed.opexSubtotalMillicents),
      capexPipSubtotalFormatted: formatMillicentsToUsdOrNoData(
        processed.capexPipSubtotalMillicents
      ),
      surchargesFormatted: formatMillicentsToUsdOrNoData(processed.surchargesMillicents),
      totalFormatted: formatMillicentsToUsdOrNoData(processed.totalMillicents),
      accrualRowsCreated,
      snapshotsRecomputed,
      lines: processed.lines.map((l) => ({
        lineNumber: l.lineNumber,
        rawDescription: l.rawDescription,
        glBucket: l.glBucket,
        expenseClassification: l.expenseClassification,
        cporBucket: l.cporBucket,
        extendedFormatted: formatMillicentsToUsdOrNoData(l.extendedMillicents),
        lineMathOk: l.lineMathOk
      }))
    },
    { status: processed.eligibleForPnlAndCpor ? 200 : 422 }
  );
}
