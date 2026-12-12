import { NextResponse, type NextRequest } from "next/server";
import { getControlDb, requireSession } from "../../../../../lib/server-auth";
import { loadHotelCostSummary } from "../../../../../lib/hotel-costs-repo";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/hotel/costs/summary
 * Returns server-computed OpEx vs. CapEx/PIP totals, daily accrual bucket totals,
 * and recent housekeeping minutes-per-room evaluations for the caller's tenant silo.
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  const { session } = auth;

  const locationId = req.nextUrl.searchParams.get("locationId")?.trim() || undefined;
  const sql = getControlDb();
  const summary = await loadHotelCostSummary({
    sql,
    session,
    ...(locationId ? { locationId } : {})
  });

  const res = NextResponse.json(summary);
  res.headers.set("Cache-Control", "no-store");
  return res;
}
