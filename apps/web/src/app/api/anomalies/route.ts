import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getControlDb, requireSession } from "../../../lib/server-auth";
import { canWriteHotelNightAudit } from "../../../lib/hotel-night-audit-repo";
import {
  loadOperationalAnomalies,
  updateOperationalAnomalyStatus
} from "../../../lib/anomalies-repo";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const PatchAnomalySchema = z.object({
  alertId: z.string().trim().min(3).max(80),
  locationId: z.string().trim().min(2).max(80),
  status: z.enum(["ACKNOWLEDGED", "DISPUTED", "RESOLVED", "DISMISSED"])
});

/**
 * GET /api/anomalies
 * Returns server-computed operational anomaly alerts (pack-size shrink, price creep,
 * substitutions, short-ships, hotel utility $/occ-room spikes, labor OT drift).
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  const { session } = auth;

  const locationId = req.nextUrl.searchParams.get("locationId")?.trim() || undefined;
  const vertParam = req.nextUrl.searchParams.get("vertical")?.trim().toUpperCase();
  const vertical = vertParam === "HOTEL" || vertParam === "RESTAURANT" ? vertParam : undefined;

  const sql = getControlDb();
  const state = await loadOperationalAnomalies({
    sql,
    session,
    ...(locationId ? { locationId } : {}),
    ...(vertical ? { vertical } : {})
  });

  const res = NextResponse.json(state);
  res.headers.set("Cache-Control", "no-store");
  return res;
}

/**
 * PATCH /api/anomalies
 * Updates an anomaly alert's workflow status (`ACKNOWLEDGED`, `DISPUTED`, `RESOLVED`, `DISMISSED`).
 */
export async function PATCH(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  const { session } = auth;

  const parsed = PatchAnomalySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_ANOMALY_STATUS_PAYLOAD" }, { status: 400 });
  }

  if (!canWriteHotelNightAudit(session, parsed.data.locationId)) {
    return NextResponse.json({ error: "FORBIDDEN_LOCATION_SCOPE" }, { status: 403 });
  }

  const sql = getControlDb();
  if (!sql) {
    return NextResponse.json({ error: "DATABASE_UNAVAILABLE" }, { status: 503 });
  }

  const updated = await updateOperationalAnomalyStatus({
    sql,
    session,
    alertId: parsed.data.alertId,
    status: parsed.data.status
  });

  if (!updated) {
    return NextResponse.json({ error: "ANOMALY_NOT_FOUND" }, { status: 404 });
  }

  return NextResponse.json({ ok: true, alertId: parsed.data.alertId, status: parsed.data.status });
}
