import { NextResponse, type NextRequest } from "next/server";
import { computeTenantDailyDigest } from "../../../../lib/daily-brief-dispatcher";
import { loadRoleRedactedLocationDigestPreview } from "../../../../lib/digest-repo";
import { getControlDb, requireSession } from "../../../../lib/server-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/notifications/digest-preview
 * Generates a role-redacted live preview of the 6:00 AM WhatsApp / SMS / Email Daily Digest
 * directly from stored `daily_kpi_snapshots` (for BOTH Hotel & Restaurant locations),
 * falling back cleanly to stored restaurant ledgers if no snapshot row exists yet.
 * Zero invented defaults, zero browser math.
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  const { session } = auth;
  const sql = getControlDb();
  const locationId = req.nextUrl.searchParams.get("locationId")?.trim() || undefined;

  const snapshotDigest = await loadRoleRedactedLocationDigestPreview({
    sql,
    session,
    ...(locationId ? { locationId } : {})
  });

  if (snapshotDigest && snapshotDigest.shouldSend) {
    const res = NextResponse.json({
      isLiveData: snapshotDigest.dayState !== "UNSYNCED",
      showingSample: false,
      vertical: snapshotDigest.vertical,
      locationId: snapshotDigest.locationId,
      dayState: snapshotDigest.dayState,
      missingInputs: snapshotDigest.missingInputs,
      redactedFields: snapshotDigest.redactedFields,
      deepLinkUrl: snapshotDigest.deepLinkUrl,
      reconciliationDeepLinkUrl: snapshotDigest.reconciliationDeepLinkUrl,
      restaurantName: snapshotDigest.subject,
      businessDate: snapshotDigest.businessDate,
      subject: snapshotDigest.subject,
      messageText: snapshotDigest.plainText,
      htmlEmail: snapshotDigest.htmlEmail
    });
    res.headers.set("Cache-Control", "no-store");
    return res;
  }

  const digest = await computeTenantDailyDigest({
    sql,
    tenantId: session.tenantId,
    fallbackName: session.tenantSlug || "Your Hospitality Group"
  });

  const res = NextResponse.json({
    isLiveData: digest.isLiveData,
    showingSample: false,
    vertical: "RESTAURANT",
    dayState: digest.dayState,
    missingInputs: digest.missingInputs,
    redactedFields: [],
    restaurantName: digest.restaurantName,
    businessDate: digest.businessDate,
    metrics: digest.formatted,
    messageText: digest.plainText
  });
  res.headers.set("Cache-Control", "no-store");
  return res;
}
