import { NextResponse, type NextRequest } from "next/server";
import { getControlDb, requireSession } from "../../../../lib/server-auth";
import { loadReconciliationWorkspaceState } from "../../../../lib/reconciliation-repo";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/reconciliation/mismatches
 * Returns server-computed OTA & Delivery payout reconciliation mismatches, leakage totals,
 * evidence records, and statement history scoped to the caller's tenant silo.
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  const { session } = auth;

  const locationId = req.nextUrl.searchParams.get("locationId")?.trim() || undefined;
  const verticalParam = req.nextUrl.searchParams.get("vertical")?.trim().toUpperCase();
  const vertical =
    verticalParam === "HOTEL" || verticalParam === "RESTAURANT" ? verticalParam : undefined;

  const sql = getControlDb();
  const state = await loadReconciliationWorkspaceState({
    sql,
    session,
    ...(locationId ? { locationId } : {}),
    ...(vertical ? { vertical } : {})
  });

  const res = NextResponse.json(state);
  res.headers.set("Cache-Control", "no-store");
  return res;
}
