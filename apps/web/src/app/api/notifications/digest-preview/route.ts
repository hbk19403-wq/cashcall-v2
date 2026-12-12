import { NextResponse, type NextRequest } from "next/server";
import { computeTenantDailyDigest } from "../../../../lib/daily-brief-dispatcher";
import { getControlDb, requireSession } from "../../../../lib/server-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/notifications/digest-preview
 * Generates a live tenant-scoped preview of the 6:00 AM WhatsApp / SMS / Email Daily Digest
 * directly from stored tenant-silo ledgers (zero invented defaults, zero tenant special cases).
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  const { session } = auth;
  const sql = getControlDb();

  const digest = await computeTenantDailyDigest({
    sql,
    tenantId: session.tenantId,
    fallbackName: session.tenantSlug || "Your Hospitality Group"
  });

  const res = NextResponse.json({
    isLiveData: digest.isLiveData,
    showingSample: false,
    dayState: digest.dayState,
    missingInputs: digest.missingInputs,
    restaurantName: digest.restaurantName,
    businessDate: digest.businessDate,
    metrics: digest.formatted,
    messageText: digest.plainText
  });
  res.headers.set("Cache-Control", "no-store");
  return res;
}
