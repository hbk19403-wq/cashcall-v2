import { NextResponse, type NextRequest } from "next/server";
import { PLANS, type PlanCode } from "@cashcall/pricing-config";
import { getControlDb, requireSession } from "../../../../lib/server-auth";
import { getStripeMode, isStripeConfigured } from "../../../../lib/stripe";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/billing/subscription
 * Returns the authenticated tenant's live subscription, card-on-file summary,
 * 30-day free trial countdown, and cancel-anytime state.
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  const { session } = auth;
  const sql = getControlDb();
  if (!sql) {
    return NextResponse.json({ error: "DB_UNAVAILABLE" }, { status: 503 });
  }

  try {
    const rows = (await sql`
      SELECT
        t.id AS tenant_id,
        t.display_name,
        t.slug,
        t.status AS tenant_status,
        s.plan_code,
        s.pending_plan_code,
        s.billing_interval,
        s.licensed_locations,
        s.ocr_monthly_cap_per_loc,
        s.stripe_customer_id,
        s.stripe_subscription_id,
        s.stripe_status,
        s.card_brand,
        s.card_last4,
        s.trial_starts_at,
        s.trial_ends_at,
        s.current_period_start,
        s.current_period_end,
        s.cancel_at_period_end,
        s.canceled_at
      FROM tenants t
      LEFT JOIN subscriptions s ON s.tenant_id = t.id
      WHERE t.id = ${session.tenantId}
      LIMIT 1
    `) as Array<{
      tenant_id: string;
      display_name: string;
      slug: string;
      tenant_status: string;
      plan_code: PlanCode | null;
      pending_plan_code: PlanCode | null;
      billing_interval: string | null;
      licensed_locations: number | null;
      ocr_monthly_cap_per_loc: number | null;
      stripe_customer_id: string | null;
      stripe_subscription_id: string | null;
      stripe_status: string | null;
      card_brand: string | null;
      card_last4: string | null;
      trial_starts_at: string | null;
      trial_ends_at: string | null;
      current_period_start: string | null;
      current_period_end: string | null;
      cancel_at_period_end: boolean | null;
      canceled_at: string | null;
    }>;

    const row = rows[0];
    if (!row) {
      return NextResponse.json({ error: "TENANT_NOT_FOUND" }, { status: 404 });
    }

    const planCode: PlanCode = row.plan_code && row.plan_code in PLANS ? row.plan_code : "TRIAL_30D";
    const targetPlanCode: PlanCode =
      row.pending_plan_code && row.pending_plan_code in PLANS
        ? row.pending_plan_code
        : planCode === "TRIAL_30D"
          ? "PRO_219_ANNUAL"
          : planCode;
    const plan = PLANS[planCode];
    const targetPlan = PLANS[targetPlanCode];
    const licensedLocations = row.licensed_locations ?? 1;

    const isTrial =
      row.stripe_status === "trialing" ||
      planCode === "TRIAL_30D" ||
      row.tenant_status === "TRIAL";
    const endMs = row.trial_ends_at ? new Date(row.trial_ends_at).getTime() : null;
    const daysRemaining =
      isTrial && endMs !== null ? Math.max(0, Math.ceil((endMs - Date.now()) / (24 * 3600 * 1000))) : null;

    const res = NextResponse.json({
      stripeConfigured: isStripeConfigured(),
      stripeMode: getStripeMode(),
      tenantId: row.tenant_id,
      tenantName: row.display_name,
      tenantSlug: row.slug,
      tenantStatus: row.tenant_status,
      planCode,
      planDisplayName: plan.displayName,
      pendingPlanCode: targetPlanCode,
      pendingPlanDisplayName: targetPlan.displayName,
      pendingMonthlyUsdPerLocation: targetPlan.monthlyPriceUsd,
      billingInterval: row.billing_interval ?? plan.billingInterval,
      licensedLocations,
      ocrMonthlyAllowance: (row.ocr_monthly_cap_per_loc ?? 500) * licensedLocations,
      stripeCustomerId: row.stripe_customer_id,
      stripeSubscriptionId: row.stripe_subscription_id,
      stripeStatus: row.stripe_status ?? (isTrial ? "trialing" : "active"),
      hasPaymentMethod: Boolean(row.stripe_subscription_id || row.card_last4),
      cardBrand: row.card_brand,
      cardLast4: row.card_last4,
      isTrial,
      daysRemaining,
      trialStartsAt: row.trial_starts_at,
      trialEndsAt: row.trial_ends_at,
      currentPeriodStart: row.current_period_start,
      currentPeriodEnd: row.current_period_end,
      cancelAtPeriodEnd: Boolean(row.cancel_at_period_end),
      canceledAt: row.canceled_at,
      canManageBilling:
        session.role === "OWNER" ||
        session.role === "MULTI_UNIT_DIRECTOR" ||
        session.role === "CPA_ADVISOR" ||
        Boolean(session.isSuperAdmin)
    });
    res.headers.set("Cache-Control", "no-store");
    return res;
  } catch {
    return NextResponse.json({ error: "BILLING_STATUS_FAILED" }, { status: 503 });
  }
}
