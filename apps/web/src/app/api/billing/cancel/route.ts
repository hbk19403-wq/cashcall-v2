import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { clientIp, getControlDb, requireSession, writeAuditEvent } from "../../../../lib/server-auth";
import { buildRateLimitDeniedResponse, checkRateLimit } from "../../../../lib/rate-limit";
import {
  StripeApiError,
  cancelStripeSubscriptionImmediately,
  isStripeConfigured,
  updateStripeSubscriptionCancelAtPeriodEnd
} from "../../../../lib/stripe";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const CancelActionSchema = z.object({
  action: z.enum(["CANCEL_AT_PERIOD_END", "RESUME", "CANCEL_IMMEDIATELY"]),
  reason: z.string().trim().max(240).optional()
});

/**
 * POST /api/billing/cancel
 * Seamless 1-click Cancel Anytime (or Resume) for any active trial or paid subscriber.
 * Updates Stripe immediately AND persists state + immutable audit record in Neon Postgres.
 * Canceling during the 30-day free trial guarantees $0.00 charged while keeping full access
 * until the trial end date (or ends immediately if CANCEL_IMMEDIATELY is selected).
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  const { session } = auth;

  const rl = await checkRateLimit({
    scope: "billing_cancel",
    identifier: session.tenantId,
    limit: 20,
    windowSeconds: 600
  });
  if (!rl.allowed) return buildRateLimitDeniedResponse(rl);

  if (
    session.role !== "OWNER" &&
    session.role !== "MULTI_UNIT_DIRECTOR" &&
    session.role !== "CPA_ADVISOR" &&
    !session.isSuperAdmin
  ) {
    return NextResponse.json(
      { error: "FORBIDDEN", message: "Only restaurant owners or billing directors can cancel or resume subscriptions." },
      { status: 403 }
    );
  }

  const sql = getControlDb();
  if (!sql) {
    return NextResponse.json({ error: "DB_UNAVAILABLE" }, { status: 503 });
  }

  const parsed = CancelActionSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_CANCEL_ACTION" }, { status: 400 });
  }

  const { action, reason } = parsed.data;
  const ip = clientIp(req.headers);

  try {
    const rows = (await sql`
      SELECT stripe_subscription_id, stripe_status, trial_ends_at, current_period_end, cancel_at_period_end
      FROM subscriptions
      WHERE tenant_id = ${session.tenantId}
      LIMIT 1
    `) as Array<{
      stripe_subscription_id: string | null;
      stripe_status: string | null;
      trial_ends_at: string | null;
      current_period_end: string | null;
      cancel_at_period_end: boolean;
    }>;

    const sub = rows[0];
    if (!sub) {
      return NextResponse.json({ error: "SUBSCRIPTION_NOT_FOUND" }, { status: 404 });
    }

    let syncedWithStripe = false;
    let nextStripeStatus = sub.stripe_status ?? "trialing";
    let nextCancelAtPeriodEnd = action === "CANCEL_AT_PERIOD_END";

    if (sub.stripe_subscription_id && isStripeConfigured()) {
      if (action === "CANCEL_IMMEDIATELY") {
        const updated = await cancelStripeSubscriptionImmediately(sub.stripe_subscription_id);
        nextStripeStatus = updated.status;
        nextCancelAtPeriodEnd = false;
        syncedWithStripe = true;
      } else {
        const updated = await updateStripeSubscriptionCancelAtPeriodEnd(
          sub.stripe_subscription_id,
          action === "CANCEL_AT_PERIOD_END"
        );
        nextStripeStatus = updated.status;
        nextCancelAtPeriodEnd = updated.cancel_at_period_end;
        syncedWithStripe = true;
      }
    } else if (action === "CANCEL_IMMEDIATELY") {
      nextStripeStatus = "canceled";
      nextCancelAtPeriodEnd = false;
    }

    if (action === "CANCEL_IMMEDIATELY") {
      await sql`
        UPDATE subscriptions
        SET stripe_status = 'canceled',
            cancel_at_period_end = FALSE,
            canceled_at = NOW(),
            updated_at = NOW()
        WHERE tenant_id = ${session.tenantId}
      `;
      await sql`
        UPDATE tenants
        SET status = 'OFFBOARDING', updated_at = NOW()
        WHERE id = ${session.tenantId}
      `;
    } else {
      await sql`
        UPDATE subscriptions
        SET stripe_status = ${nextStripeStatus},
            cancel_at_period_end = ${nextCancelAtPeriodEnd},
            canceled_at = ${nextCancelAtPeriodEnd ? new Date().toISOString() : null}::timestamptz,
            updated_at = NOW()
        WHERE tenant_id = ${session.tenantId}
      `;
    }

    await writeAuditEvent(sql, {
      eventType: `SUBSCRIPTION_${action}`,
      severity: "WARN",
      tenantId: session.tenantId,
      actorUserId: session.uid,
      ip,
      metadata: {
        email: session.email,
        stripeSubscriptionId: sub.stripe_subscription_id,
        syncedWithStripe,
        nextStripeStatus,
        nextCancelAtPeriodEnd,
        reason: reason ?? "Self-service cancel anytime"
      }
    });

    const accessUntil = sub.trial_ends_at ?? sub.current_period_end;
    const message =
      action === "CANCEL_AT_PERIOD_END"
        ? "Subscription canceled — $0.00 will be charged at renewal. You keep full access through the end of your current period."
        : action === "RESUME"
          ? "Subscription resumed — your plan will continue seamlessly with zero interruption."
          : "Subscription canceled immediately. Your Document Vault and historical data remain preserved in read-only mode.";

    const res = NextResponse.json({
      ok: true,
      action,
      syncedWithStripe,
      stripeStatus: nextStripeStatus,
      cancelAtPeriodEnd: nextCancelAtPeriodEnd,
      accessUntil,
      message
    });
    res.headers.set("Cache-Control", "no-store");
    return res;
  } catch (err: unknown) {
    if (err instanceof StripeApiError) {
      return NextResponse.json(
        { error: "STRIPE_CANCEL_FAILED", message: err.message },
        { status: err.status >= 400 && err.status < 600 ? err.status : 502 }
      );
    }
    return NextResponse.json({ error: "CANCEL_SUBSCRIPTION_FAILED" }, { status: 503 });
  }
}
