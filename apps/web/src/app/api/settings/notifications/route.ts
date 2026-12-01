import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getServerRuntime } from "../../../../lib/runtime";

const NotificationPrefsSchema = z.object({
  whatsappEnabled: z.boolean(),
  whatsappPhoneE164: z.string().regex(/^\+[1-9]\d{6,14}$/),
  smsFallbackEnabled: z.boolean(),
  emailEnabled: z.boolean(),
  dailyBriefLocalTime: z.string().regex(/^\d{2}:\d{2}$/),
  priceAlertThresholdBps: z.number().int().min(100).max(2500),
  minWeeklyImpactUsd: z.string()
});

export async function GET(): Promise<NextResponse> {
  return NextResponse.json(getServerRuntime().notificationPrefs);
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const parsed = NotificationPrefsSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_NOTIFICATION_PREFS" }, { status: 400 });
  }
  const rt = getServerRuntime();
  rt.notificationPrefs = parsed.data;
  return NextResponse.json({ saved: true, preferences: rt.notificationPrefs });
}
