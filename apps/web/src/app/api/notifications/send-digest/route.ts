import { NextResponse, type NextRequest } from "next/server";
import { clientIp, getControlDb, requireSession, writeAuditEvent } from "../../../../lib/server-auth";
import { buildRateLimitDeniedResponse, checkRateLimit } from "../../../../lib/rate-limit";
import {
  computeTenantDailyDigest,
  sendDailyBriefEmailViaResend
} from "../../../../lib/daily-brief-dispatcher";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST /api/notifications/send-digest
 * Lets any authenticated operator send their live 6:00 AM Daily Profit Brief to their email
 * immediately on demand via Resend.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  const { session } = auth;

  const rl = await checkRateLimit({
    scope: "send_daily_digest",
    identifier: session.uid,
    limit: 5,
    windowSeconds: 600
  });
  if (!rl.allowed) return buildRateLimitDeniedResponse(rl);

  const sql = getControlDb();
  const digest = await computeTenantDailyDigest({
    sql,
    tenantId: session.tenantId,
    fallbackName: session.tenantSlug
  });

  const subject = `⚡ 6:00 AM Profit Brief: ${digest.summary.formatted.ownerMadePerDay}/day · ${digest.summary.formatted.grossMarginPct} Gross Margin — ${digest.restaurantName}`;
  const delivery = await sendDailyBriefEmailViaResend({
    to: session.email,
    subject,
    html: digest.htmlEmail,
    text: digest.plainText
  });

  if (sql && delivery.sent) {
    const monthStart = new Date().toISOString().slice(0, 7) + "-01";
    try {
      await sql`
        INSERT INTO public.tenant_monthly_usage (
          tenant_id, usage_month, whatsapp_messages_sent
        ) VALUES (
          ${session.tenantId}, ${monthStart}::date, 1
        )
        ON CONFLICT (tenant_id, usage_month) DO UPDATE SET
          whatsapp_messages_sent = public.tenant_monthly_usage.whatsapp_messages_sent + 1
      `;
    } catch {
      /* non-blocking */
    }
    await writeAuditEvent(sql, {
      eventType: "DAILY_PROFIT_BRIEF_SENT",
      severity: "INFO",
      tenantId: session.tenantId,
      actorUserId: session.uid,
      ip: clientIp(req.headers),
      metadata: {
        to: session.email,
        businessDate: digest.businessDate,
        ownerMadePerDay: digest.summary.formatted.ownerMadePerDay,
        grossMarginPct: digest.summary.formatted.grossMarginPct,
        providerId: delivery.providerId ?? null
      }
    });
  }

  return NextResponse.json(
    {
      ok: delivery.sent,
      sentTo: session.email,
      providerId: delivery.providerId ?? null,
      reason: delivery.reason ?? null,
      restaurantName: digest.restaurantName,
      businessDate: digest.businessDate,
      metrics: digest.summary.formatted
    },
    { status: delivery.sent ? 200 : 503 }
  );
}
