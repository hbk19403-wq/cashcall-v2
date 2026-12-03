import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { PLANS } from "@cashcall/pricing-config";
import { clientIp, getControlDb, requireSession, writeAuditEvent } from "../../../../lib/server-auth";
import { buildRateLimitDeniedResponse, checkRateLimit } from "../../../../lib/rate-limit";
import {
  StripeApiError,
  createOrGetStripeCustomer,
  createStripeTrialCheckoutSession,
  isStripeConfigured,
  type PaidPlanCode
} from "../../../../lib/stripe";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const CheckoutRequestSchema = z.object({
  planCode: z.enum([
    "CORE_149_ANNUAL",
    "CORE_169_M2M",
    "PRO_219_ANNUAL",
    "PRO_249_M2M",
    "CPA_119_ANNUAL",
    "CPA_139_M2M"
  ]),
  locationCount: z.coerce.number().int().min(1).max(500).default(1),
  includeTrial: z.boolean().default(true)
});

/**
 * POST /api/billing/checkout
 * Creates a live Stripe Checkout Subscription Session that captures credit card details
 * upfront with $0.00 due today for the 30-day free trial (or remaining trial days) and
 * allows 1-click cancellation anytime.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  const { session } = auth;

  const rl = await checkRateLimit({
    scope: "billing_checkout",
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
      { error: "FORBIDDEN", message: "Only restaurant owners or billing directors can manage subscriptions." },
      { status: 403 }
    );
  }

  if (!isStripeConfigured()) {
    return NextResponse.json(
      { error: "STRIPE_NOT_CONFIGURED", message: "Stripe billing is not yet configured on this environment." },
      { status: 503 }
    );
  }

  const sql = getControlDb();
  if (!sql) {
    return NextResponse.json({ error: "DB_UNAVAILABLE" }, { status: 503 });
  }

  const parsed = CheckoutRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_BILLING_SELECTION" }, { status: 400 });
  }

  const planCode: PaidPlanCode = parsed.data.planCode;
  const locationCount = parsed.data.locationCount;
  const ip = clientIp(req.headers);

  try {
    const rows = (await sql`
      SELECT
        t.id AS tenant_id,
        t.slug,
        t.legal_name,
        t.display_name,
        t.status AS tenant_status,
        s.stripe_customer_id,
        s.stripe_subscription_id,
        s.trial_ends_at
      FROM tenants t
      LEFT JOIN subscriptions s ON s.tenant_id = t.id
      WHERE t.id = ${session.tenantId}
      LIMIT 1
    `) as Array<{
      tenant_id: string;
      slug: string;
      legal_name: string;
      display_name: string;
      tenant_status: string;
      stripe_customer_id: string | null;
      stripe_subscription_id: string | null;
      trial_ends_at: string | null;
    }>;

    const tenant = rows[0];
    if (!tenant) {
      return NextResponse.json({ error: "TENANT_NOT_FOUND" }, { status: 404 });
    }

    const customerId = await createOrGetStripeCustomer({
      email: session.email,
      name: tenant.display_name || tenant.legal_name,
      tenantId: tenant.tenant_id,
      tenantSlug: tenant.slug,
      existingCustomerId: tenant.stripe_customer_id
    });

    // Honor remaining trial days if currently in a 30-day trial and no prior paid Stripe subscription exists
    let trialDays = 0;
    if (parsed.data.includeTrial && !tenant.stripe_subscription_id) {
      if (tenant.trial_ends_at) {
        const remaining = Math.ceil((new Date(tenant.trial_ends_at).getTime() - Date.now()) / (24 * 3600 * 1000));
        trialDays = remaining > 0 ? Math.min(30, Math.max(1, remaining)) : 0;
      } else {
        trialDays = 30;
      }
    }

    const appUrl = (process.env["NEXT_PUBLIC_APP_URL"] || req.nextUrl.origin).replace(/\/$/, "");
    const checkout = await createStripeTrialCheckoutSession({
      customerId,
      tenantId: tenant.tenant_id,
      tenantSlug: tenant.slug,
      legalName: tenant.legal_name,
      planCode,
      locationCount,
      trialDays,
      successUrl: `${appUrl}/settings/billing?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
      cancelUrl: `${appUrl}/settings/billing?checkout=canceled`
    });

    const plan = PLANS[planCode];
    await sql`
      UPDATE subscriptions
      SET stripe_customer_id = ${customerId},
          stripe_checkout_session_id = ${checkout.sessionId},
          pending_plan_code = ${planCode},
          licensed_locations = ${locationCount},
          billing_interval = ${plan.billingInterval},
          updated_at = NOW()
      WHERE tenant_id = ${tenant.tenant_id}
    `;

    await writeAuditEvent(sql, {
      eventType: "STRIPE_CHECKOUT_SESSION_CREATED",
      severity: "INFO",
      tenantId: tenant.tenant_id,
      actorUserId: session.uid,
      ip,
      metadata: {
        planCode,
        locationCount,
        trialDays,
        checkoutSessionId: checkout.sessionId,
        stripeCustomerId: customerId
      }
    });

    const res = NextResponse.json({
      checkoutUrl: checkout.url,
      sessionId: checkout.sessionId,
      trialDays,
      dueTodayUsd: trialDays > 0 ? 0 : plan.monthlyPriceUsd * locationCount
    });
    res.headers.set("Cache-Control", "no-store");
    return res;
  } catch (err: unknown) {
    if (err instanceof StripeApiError) {
      return NextResponse.json(
        { error: "STRIPE_CHECKOUT_ERROR", message: err.message, stripeCode: err.stripeCode },
        { status: err.status >= 400 && err.status < 600 ? err.status : 502 }
      );
    }
    return NextResponse.json(
      { error: "CHECKOUT_FAILED", message: "Could not initialize Stripe checkout. Please try again." },
      { status: 503 }
    );
  }
}
