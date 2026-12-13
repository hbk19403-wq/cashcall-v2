import { NextResponse, type NextRequest } from "next/server";
import {
  formatBpsPercentOrNoData,
  formatMillicentsToUsdOrNoData
} from "@cashcall/domain-money";
import { renderTaxExportCsv } from "@cashcall/domain-accounting";
import { getControlDb, requireSession } from "../../../../lib/server-auth";
import {
  canReadCpaExports,
  computeLocationPeriodBundle
} from "../../../../lib/cpa-exports-repo";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * GET /api/cpa/tax-export
 * Generates a Sales Tax (Restaurant) or Occupancy / Transient Tax (Hotel) filing export
 * in JSON or formula-safe CSV (`?format=csv`). Strictly read-only safe.
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  const { session } = auth;

  if (!canReadCpaExports(session)) {
    return NextResponse.json({ error: "FORBIDDEN_CPA_EXPORT_ROLE" }, { status: 403 });
  }

  const locationId = req.nextUrl.searchParams.get("locationId")?.trim() || "";
  const periodStart = req.nextUrl.searchParams.get("periodStart")?.trim() || "";
  const periodEnd = req.nextUrl.searchParams.get("periodEnd")?.trim() || "";
  const format = (req.nextUrl.searchParams.get("format") ?? "json").trim().toLowerCase();

  if (!locationId || !DATE_RE.test(periodStart) || !DATE_RE.test(periodEnd) || periodEnd < periodStart) {
    return NextResponse.json({ error: "INVALID_TAX_EXPORT_PARAMS" }, { status: 400 });
  }

  const sql = getControlDb();
  if (!sql) {
    return NextResponse.json({ error: "DATABASE_UNAVAILABLE" }, { status: 503 });
  }

  const bundle = await computeLocationPeriodBundle({
    sql,
    session,
    locationId,
    periodStart,
    periodEnd
  });
  if (!bundle) {
    return NextResponse.json({ error: "LOCATION_NOT_FOUND_OR_FORBIDDEN" }, { status: 404 });
  }

  const { taxReport } = bundle;
  if (format === "csv") {
    const csv = renderTaxExportCsv(taxReport);
    const filename = `cashcall-${taxReport.taxKind.toLowerCase()}-${taxReport.locationId}-${periodStart}-${periodEnd}.csv`;
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store"
      }
    });
  }

  const res = NextResponse.json({
    vertical: taxReport.vertical,
    taxKind: taxReport.taxKind,
    locationId: taxReport.locationId,
    locationName: taxReport.locationName,
    stateCode: taxReport.stateCode,
    periodStart: taxReport.periodStart,
    periodEnd: taxReport.periodEnd,
    configuredTaxRateFormatted: formatBpsPercentOrNoData(taxReport.configuredTaxRateBps, { decimals: 2 }),
    totals: {
      taxableBaseFormatted: formatMillicentsToUsdOrNoData(taxReport.totals.taxableBaseMillicents),
      nonTaxableOrOtherFormatted: formatMillicentsToUsdOrNoData(
        taxReport.totals.nonTaxableOrOtherMillicents
      ),
      collectedTaxFormatted: formatMillicentsToUsdOrNoData(taxReport.totals.collectedTaxMillicents),
      expectedTaxFormatted: formatMillicentsToUsdOrNoData(
        taxReport.totals.expectedTaxAtConfiguredRateMillicents
      ),
      platformRemittedTaxFormatted: formatMillicentsToUsdOrNoData(
        taxReport.totals.platformRemittedTaxMillicents
      ),
      netDirectRemittanceDueFormatted: formatMillicentsToUsdOrNoData(
        taxReport.totals.netDirectRemittanceDueMillicents
      ),
      effectiveTaxRateFormatted: formatBpsPercentOrNoData(taxReport.totals.effectiveTaxRateBps, {
        decimals: 2
      })
    },
    rows: taxReport.rows.map((r) => ({
      businessDate: r.businessDate,
      taxableBaseFormatted: formatMillicentsToUsdOrNoData(r.taxableBaseMillicents),
      collectedTaxFormatted: formatMillicentsToUsdOrNoData(r.collectedTaxMillicents),
      platformRemittedTaxFormatted: formatMillicentsToUsdOrNoData(r.platformRemittedTaxMillicents),
      netDirectRemittanceDueFormatted: formatMillicentsToUsdOrNoData(r.netDirectRemittanceDueMillicents),
      effectiveTaxRateFormatted: formatBpsPercentOrNoData(r.effectiveTaxRateBps, { decimals: 2 })
    }))
  });
  res.headers.set("Cache-Control", "no-store");
  return res;
}
