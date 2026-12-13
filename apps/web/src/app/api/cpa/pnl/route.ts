import { NextResponse, type NextRequest } from "next/server";
import { renderLenderPnlCsv } from "@cashcall/domain-accounting";
import { getControlDb, requireSession } from "../../../../lib/server-auth";
import {
  canReadCpaExports,
  computeLocationPeriodBundle,
  formatPnlBundleForJson,
  loadCpaPortalOverview
} from "../../../../lib/cpa-exports-repo";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * GET /api/cpa/pnl
 * Read-only Lender-Ready Monthly P&L (OpEx vs. CapEx/PIP) endpoint accessible to
 * OWNER, CPA_ADVISOR, CPA_READONLY, LENDER_VIEWER, and MULTI_UNIT_DIRECTOR.
 * Supports `?format=csv` for formula-safe RFC-4180 CSV download.
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  const { session } = auth;

  if (!canReadCpaExports(session)) {
    return NextResponse.json({ error: "FORBIDDEN_CPA_EXPORT_ROLE" }, { status: 403 });
  }

  const sql = getControlDb();
  const locationId = req.nextUrl.searchParams.get("locationId")?.trim() || "";
  const periodStart = req.nextUrl.searchParams.get("periodStart")?.trim() || "";
  const periodEnd = req.nextUrl.searchParams.get("periodEnd")?.trim() || "";
  const format = (req.nextUrl.searchParams.get("format") ?? "json").trim().toLowerCase();

  if (!locationId || !periodStart || !periodEnd) {
    const overview = await loadCpaPortalOverview({ sql, session });
    const res = NextResponse.json(overview);
    res.headers.set("Cache-Control", "no-store");
    return res;
  }

  if (!DATE_RE.test(periodStart) || !DATE_RE.test(periodEnd) || periodEnd < periodStart) {
    return NextResponse.json({ error: "INVALID_PERIOD_RANGE" }, { status: 400 });
  }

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

  if (format === "csv") {
    const csv = renderLenderPnlCsv(
      bundle.pnl,
      bundle.storedControlHash ?? bundle.controlHash
    );
    const filename = `cashcall-lender-pnl-${bundle.pnl.locationId}-${periodStart}-${periodEnd}.csv`;
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store"
      }
    });
  }

  const res = NextResponse.json(formatPnlBundleForJson(bundle));
  res.headers.set("Cache-Control", "no-store");
  return res;
}
