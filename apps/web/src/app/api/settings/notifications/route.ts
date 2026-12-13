import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { isValidIanaTimeZone } from "@cashcall/integrations";
import { getControlDb, requireSession } from "../../../../lib/server-auth";
import {
  loadUserNotificationPreferences,
  saveUserNotificationPreferences
} from "../../../../lib/digest-repo";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NotificationPrefsSchema = z.object({
  locationId: z.string().trim().min(2).max(80).nullable().optional(),
  whatsappEnabled: z.boolean(),
  whatsappPhoneE164: z
    .string()
    .trim()
    .refine((v) => v === "" || /^\+[1-9]\d{6,14}$/.test(v), "INVALID_E164"),
  smsFallbackEnabled: z.boolean(),
  smsPhoneE164: z
    .string()
    .trim()
    .refine((v) => v === "" || /^\+[1-9]\d{6,14}$/.test(v), "INVALID_E164")
    .optional(),
  emailEnabled: z.boolean(),
  dailyBriefLocalTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  skipWhenPartial: z.boolean().optional().default(false),
  timezoneOverride: z.string().trim().nullable().optional(),
  alertOnPriceSpike: z.boolean().optional().default(true),
  alertOnOvertime: z.boolean().optional().default(true),
  priceAlertThresholdBps: z.number().int().min(100).max(2500).optional(),
  minWeeklyImpactUsd: z.string().optional()
});

/**
 * GET /api/settings/notifications
 * Reads the caller's persistent digest schedule & channel preferences from PostgreSQL.
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  const { session } = auth;

  const locationId = req.nextUrl.searchParams.get("locationId")?.trim() || null;
  const sql = getControlDb();
  const prefs = await loadUserNotificationPreferences({ sql, session, locationId });

  const res = NextResponse.json(prefs);
  res.headers.set("Cache-Control", "no-store");
  return res;
}

/**
 * POST /api/settings/notifications
 * Persists per-user 6:00 AM local send time, IANA timezone override, and channel preferences
 * in PostgreSQL `notification_preferences` (strict RLS, zero server-memory state).
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  const { session } = auth;

  const parsed = NotificationPrefsSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_NOTIFICATION_PREFS" }, { status: 400 });
  }

  const tzOverride = parsed.data.timezoneOverride?.trim() || null;
  if (tzOverride && !isValidIanaTimeZone(tzOverride)) {
    return NextResponse.json({ error: "INVALID_IANA_TIMEZONE" }, { status: 400 });
  }

  const sql = getControlDb();
  if (!sql) {
    return NextResponse.json({ error: "DATABASE_UNAVAILABLE" }, { status: 503 });
  }

  const saved = await saveUserNotificationPreferences({
    sql,
    session,
    prefs: {
      locationId: parsed.data.locationId ?? null,
      whatsappEnabled: parsed.data.whatsappEnabled,
      whatsappPhoneE164: parsed.data.whatsappPhoneE164,
      smsFallbackEnabled: parsed.data.smsFallbackEnabled,
      smsPhoneE164: parsed.data.smsPhoneE164 ?? parsed.data.whatsappPhoneE164,
      emailEnabled: parsed.data.emailEnabled,
      dailyBriefLocalTime: parsed.data.dailyBriefLocalTime,
      skipWhenPartial: parsed.data.skipWhenPartial,
      timezoneOverride: tzOverride,
      alertOnPriceSpike: parsed.data.alertOnPriceSpike,
      alertOnOvertime: parsed.data.alertOnOvertime
    }
  });

  return NextResponse.json({ saved: true, preferences: saved });
}
