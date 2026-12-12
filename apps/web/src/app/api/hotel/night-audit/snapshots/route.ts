import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  CLOUDBEDS_DEFAULT_FOLIO_MAPPING,
  CLOUDBEDS_DEFAULT_SUMMARY_MAPPING,
  OPERA_DEFAULT_SUMMARY_MAPPING
} from "@cashcall/integrations";
import { getControlDb, requireSession } from "../../../../../lib/server-auth";
import {
  canWriteHotelNightAudit,
  createHotelLocationInSilo,
  loadHotelWorkspaceState
} from "../../../../../lib/hotel-night-audit-repo";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const CreateHotelLocationSchema = z.object({
  name: z.string().trim().min(2).max(120),
  code: z
    .string()
    .trim()
    .min(2)
    .max(24)
    .regex(/^[A-Za-z0-9_-]+$/),
  stateCode: z.string().trim().length(2),
  timezone: z.string().trim().min(3).max(64).default("America/New_York"),
  totalRooms: z.coerce.number().int().min(1).max(2000),
  franchiseFlag: z.string().trim().max(80).optional(),
  salesTaxBps: z.coerce.number().int().min(0).max(2500).default(1200),
  compRoomsInOccupancy: z.boolean().default(false),
  houseUseReducesAvailable: z.boolean().default(false),
  includeResortFeesInRoomRev: z.boolean().default(false)
});

/**
 * GET /api/hotel/night-audit/snapshots
 * Returns hotel properties, saved PMS field mappings, recent import runs,
 * and server-computed Daily Hotel KPI Snapshots (Occupancy, ADR, RevPAR, CPOR).
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  const { session } = auth;

  const locationId = req.nextUrl.searchParams.get("locationId")?.trim() || undefined;
  const sql = getControlDb();
  const state = await loadHotelWorkspaceState({
    sql,
    session,
    ...(locationId ? { locationId } : {})
  });

  const res = NextResponse.json({
    ...state,
    defaultMappings: {
      CLOUDBEDS: CLOUDBEDS_DEFAULT_SUMMARY_MAPPING,
      OPERA: OPERA_DEFAULT_SUMMARY_MAPPING,
      MEWS: CLOUDBEDS_DEFAULT_SUMMARY_MAPPING,
      MAESTRO: CLOUDBEDS_DEFAULT_SUMMARY_MAPPING,
      CUSTOM_CSV: CLOUDBEDS_DEFAULT_SUMMARY_MAPPING,
      CLOUDBEDS_FOLIO: CLOUDBEDS_DEFAULT_FOLIO_MAPPING
    }
  });
  res.headers.set("Cache-Control", "no-store");
  return res;
}

/**
 * POST /api/hotel/night-audit/snapshots
 * Creates a new Hotel / Motel property (`vertical = 'HOTEL'`) in the caller's tenant silo.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  const { session } = auth;

  if (!canWriteHotelNightAudit(session, "*")) {
    return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
  }

  const parsed = CreateHotelLocationSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_HOTEL_LOCATION_PAYLOAD" }, { status: 400 });
  }

  const sql = getControlDb();
  if (!sql) {
    return NextResponse.json({ error: "DATABASE_UNAVAILABLE" }, { status: 503 });
  }

  const location = await createHotelLocationInSilo({
    sql,
    session,
    name: parsed.data.name,
    code: parsed.data.code,
    stateCode: parsed.data.stateCode,
    timezone: parsed.data.timezone,
    totalRooms: parsed.data.totalRooms,
    franchiseFlag: parsed.data.franchiseFlag || null,
    salesTaxBps: parsed.data.salesTaxBps,
    compRoomsInOccupancy: parsed.data.compRoomsInOccupancy,
    houseUseReducesAvailable: parsed.data.houseUseReducesAvailable,
    includeResortFeesInRoomRev: parsed.data.includeResortFeesInRoomRev
  });

  return NextResponse.json({ ok: true, location }, { status: 201 });
}
