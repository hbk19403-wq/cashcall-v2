import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { PLANS } from "@cashcall/pricing-config";
import { clientIp, getControlDb, requireSession, writeAuditEvent } from "../../../../lib/server-auth";
import {
  StripeApiError,
  extractCardFromSubscription,
  isPaidPlanCode,
  isStripeConfigured,
  mapStripeStatusToTenantStatus,
  retrieveStripeCheckoutSession,
  retrieveStripeSubscription,
  type StripeSubscriptionRecord
} from "../../../../lib/stripe";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const VerifySchema = z.object({
  sessionId: z.string().startsWith("cs_").max(200)
});

/**
 * POST /api/billing/verify-session
 * Called after Stripe redirects back to /settings/billing?checkout=success&session_id=cs_...
 * Verifies tenant ownership and immediately syncs Stripe customer, subscription, card brand/last4,
 * and 30-day free trial dates into public.subscriptions (even before webhook delivery).
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  const { session } = auth;

  if (!isStripeConfigured()) {
    return NextResponse.json({ error: "STRIPE_NOT_CONFIGURED" }, { status: 503 });
  }
  const sql = getControlDb();
  if (!sql) {
    return NextResponse.json({ error: "DB_UNAVAILABLE" }, { status: 503 });
  }

  const parsed = VerifySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_SESSION_ID" }, { status: 400 });
  }

  const ip = clientIp(req.headers);

  try {
    const cs = await retrieveStripeCheckoutSession(parsed.data.sessionId);
    const metaTenantId = cs.metadata?.["tenantId"];
    if (metaTenantId && metaTenantId !== session.tenantId) {
      return NextResponse.json({ error: "TENANT_MISMATCH" }, { status: 403 });
    }

    const customerId =
      typeof cs.customer === "string" ? cs.customer : cs.customer?.id ?? null;

    let subObj: StripeSubscriptionRecord | null = null;
    if (cs.subscription && typeof cs.subscription === "object") {
      subObj = cs.subscription;
    } else if (typeof cs.subscription === "string") {
      subObj = await retrieveStripeSubscription(cs.subscription);
    }

    const card = extractCardFromSubscription(subObj);
    const stripeStatus = subObj?.status ?? (cs.payment_status === "paid" ? "active" : "trialing");
    const tenantStatus = mapStripeStatusToTenantStatus(stripeStatus);
    const chosenPlan = isPaidPlanCode(cs.metadata?.["planCode"])
      ? cs.metadata["planCode"]
      : "PRO_219_ANNUAL";
    const activePlanCode = stripeStatus === "trialing" ? "TRIAL_30D" : chosenPlan;
    const planDef = PLANS[chosenPlan];
    const locations = Math.max(1, Math.min(500, Number(cs.metadata?.["locationCount"] || 1)));

    const trialStartIso = subObj?.trial_start ? new Date(subObj.trial_start * 1000).toISOString() : null;
    const trialEndIso = subObj?.trial_end ? new Date(subObj.trial_end * 1000).toISOString() : null;
    const periodStartIso = subObj?.current_period_start
      ? new Date(subObj.current_period_start * 1000).toISOString()
      : null;
    const periodEndIso = subObj?.current_period_end
      ? new Date(subObj.current_period_end * 1000).toISOString()
      : null;

    await sql`
      UPDATE subscriptions
      SET stripe_customer_id = COALESCE(${customerId}, stripe_customer_id),
          stripe_subscription_id = COALESCE(${subObj?.id ?? null}, stripe_subscription_id),
          stripe_checkout_session_id = ${cs.id},
          stripe_status = ${stripeStatus},
          stripe_payment_method_id = COALESCE(${card.paymentMethodId}, stripe_payment_method_id),
          card_brand = COALESCE(${card.brand}, card_brand),
          card_last4 = COALESCE(${card.last4}, card_last4),
          plan_code = ${activePlanCode},
          pending_plan_code = ${chosenPlan},
          billing_interval = ${planDef.billingInterval},
          licensed_locations = ${locations},
          onboarding_fee_waived = ${planDef.onboardingFeeWaived},
          trial_starts_at = COALESCE(${trialStartIso}::timestamptz, trial_starts_at),
          trial_ends_at = COALESCE(${trialEndIso}::timestamptz, trial_ends_at),
          current_period_start = COALESCE(${periodStartIso}::timestamptz, current_period_start),
          current_period_end = COALESCE(${periodEndIso}::timestamptz, current_period_end),
          cancel_at_period_end = ${Boolean(subObj?.cancel_at_period_end)},
          updated_at = NOW()
      WHERE tenant_id = ${session.tenantId}
    `;

    await sql`
      UPDATE tenants
      SET status = ${tenantStatus}, updated_at = NOW()
      WHERE id = ${session.tenantId}
    `;

    await writeAuditEvent(sql, {
      eventType: "STRIPE_CHECKOUT_VERIFIED",
      severity: "INFO",
      tenantId: session.tenantId,
      actorUserId: session.uid,
      ip,
      metadata: {
        checkoutSessionId: cs.id,
        stripeSubscriptionId: subObj?.id ?? null,
        stripeStatus,
        chosenPlan,
        cardBrand: card.brand,
        cardLast4: card.last4
      }
    });

    const res = NextResponse.json({
      verified: true,
      stripeStatus,
      planCode: activePlanCode,
      pendingPlanCode: chosenPlan,
      cardBrand: card.brand,
      cardLast4: card.last4,
      trialEndsAt: trialEndIso,
      cancelAtPeriodEnd: Boolean(subObj?.cancel_at_period_end)
    });
    res.headers.set("Cache-Control", "no-store");
    return res;
  } catch (err: unknown) {
    if (err instanceof StripeApiError) {
      return NextResponse.json(
        { error: "STRIPE_VERIFY_FAILED", message: err.message },
        { status: err.status >= 400 && err.status < 600 ? err.status : 502 }
      );
    }
    return NextResponse.json({ error: "VERIFY_SESSION_FAILED" }, { status: 503 });
  }
}
