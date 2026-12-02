import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { verifyStripeWebhookSignature } from "@cashcall/security-vault";
import { PLANS, type PlanCode } from "@cashcall/pricing-config";
import { getServerRuntime } from "../../../../lib/runtime";
import { getControlDb, writeAuditEvent } from "../../../../lib/server-auth";
import {
  extractCardFromSubscription,
  isPaidPlanCode,
  isStripeConfigured,
  mapStripeStatusToTenantStatus,
  retrieveStripeSubscription
} from "../../../../lib/stripe";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const StripeEventSchema = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  data: z.object({
    object: z.record(z.unknown())
  })
});

function toIsoFromUnix(epochSec: unknown): string | null {
  if (typeof epochSec !== "number" || !Number.isFinite(epochSec) || epochSec <= 0) return null;
  return new Date(epochSec * 1000).toISOString();
}

/**
 * POST /api/webhooks/stripe (AUD-027, AUD-043)
 * Verifies Stripe-Signature HMAC-SHA256 and handles:
 *  - checkout.session.completed (links Stripe customer/subscription/card to tenant + Tenant Provisioning Saga)
 *  - customer.subscription.created / updated (syncs trialing/active/past_due/cancel_at_period_end/card)
 *  - customer.subscription.deleted (marks canceled & transitions tenant to read-only OFFBOARDING)
 *  - customer.subscription.trial_will_end (audit logs Day-27 3-day pre-charge reminder)
 *  - invoice.paid (activates paid plan on Day-30 trial conversion or monthly/annual renewal)
 *  - invoice.payment_failed (marks tenant PAST_DUE for dunning)
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const rawBody = await req.text();
  const sigHeader = req.headers.get("stripe-signature") ?? "";
  const webhookSecret = process.env["STRIPE_WEBHOOK_SECRET"];
  if (!webhookSecret) {
    return NextResponse.json({ error: "WEBHOOK_NOT_CONFIGURED" }, { status: 503 });
  }

  const valid = verifyStripeWebhookSignature({
    rawBody,
    signatureHeader: sigHeader,
    webhookSecret
  });
  if (!valid) {
    return NextResponse.json({ error: "INVALID_STRIPE_SIGNATURE" }, { status: 401 });
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "INVALID_EVENT_PAYLOAD" }, { status: 400 });
  }

  const parsed = StripeEventSchema.safeParse(parsedJson);
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_EVENT_PAYLOAD" }, { status: 400 });
  }

  const event = parsed.data;
  const obj = event.data.object;
  const meta = (typeof obj["metadata"] === "object" && obj["metadata"] !== null
    ? (obj["metadata"] as Record<string, unknown>)
    : {}) as Record<string, unknown>;

  const sql = getControlDb();

  // 1. Checkout Session Completed (Card attached at start of 30-day free trial OR direct paid signup)
  if (event.type === "checkout.session.completed") {
    const tenantId = typeof meta["tenantId"] === "string" ? meta["tenantId"] : null;
    const customerId = typeof obj["customer"] === "string" ? obj["customer"] : null;
    const subscriptionId = typeof obj["subscription"] === "string" ? obj["subscription"] : null;
    const chosenPlan = isPaidPlanCode(String(meta["planCode"] ?? ""))
      ? (String(meta["planCode"]) as PlanCode)
      : "PRO_219_ANNUAL";
    const locations = Math.max(1, Math.min(500, Number(meta["locationCount"] ?? 1) || 1));

    if (sql && tenantId) {
      try {
        let stripeStatus = "trialing";
        let trialStartIso: string | null = null;
        let trialEndIso: string | null = null;
        let periodStartIso: string | null = null;
        let periodEndIso: string | null = null;
        let cancelAtPeriodEnd = false;
        let cardBrand: string | null = null;
        let cardLast4: string | null = null;
        let paymentMethodId: string | null = null;

        if (subscriptionId && isStripeConfigured()) {
          const liveSub = await retrieveStripeSubscription(subscriptionId).catch(() => null);
          if (liveSub) {
            stripeStatus = liveSub.status;
            trialStartIso = toIsoFromUnix(liveSub.trial_start);
            trialEndIso = toIsoFromUnix(liveSub.trial_end);
            periodStartIso = toIsoFromUnix(liveSub.current_period_start);
            periodEndIso = toIsoFromUnix(liveSub.current_period_end);
            cancelAtPeriodEnd = liveSub.cancel_at_period_end;
            const card = extractCardFromSubscription(liveSub);
            cardBrand = card.brand;
            cardLast4 = card.last4;
            paymentMethodId = card.paymentMethodId;
          }
        }

        const activePlanCode = stripeStatus === "trialing" ? "TRIAL_30D" : chosenPlan;
        const planDef = PLANS[chosenPlan];
        const tenantStatus = mapStripeStatusToTenantStatus(stripeStatus);

        await sql`
          UPDATE subscriptions
          SET stripe_customer_id = COALESCE(${customerId}, stripe_customer_id),
              stripe_subscription_id = COALESCE(${subscriptionId}, stripe_subscription_id),
              stripe_checkout_session_id = ${String(obj["id"] ?? "")},
              stripe_status = ${stripeStatus},
              stripe_payment_method_id = COALESCE(${paymentMethodId}, stripe_payment_method_id),
              card_brand = COALESCE(${cardBrand}, card_brand),
              card_last4 = COALESCE(${cardLast4}, card_last4),
              plan_code = ${activePlanCode},
              pending_plan_code = ${chosenPlan},
              billing_interval = ${planDef.billingInterval},
              licensed_locations = ${locations},
              trial_starts_at = COALESCE(${trialStartIso}::timestamptz, trial_starts_at),
              trial_ends_at = COALESCE(${trialEndIso}::timestamptz, trial_ends_at),
              current_period_start = COALESCE(${periodStartIso}::timestamptz, current_period_start),
              current_period_end = COALESCE(${periodEndIso}::timestamptz, current_period_end),
              cancel_at_period_end = ${cancelAtPeriodEnd},
              updated_at = NOW()
          WHERE tenant_id = ${tenantId}
        `;
        await sql`
          UPDATE tenants SET status = ${tenantStatus}, updated_at = NOW() WHERE id = ${tenantId}
        `;
        await writeAuditEvent(sql, {
          eventType: "STRIPE_WEBHOOK_CHECKOUT_COMPLETED",
          severity: "INFO",
          tenantId,
          metadata: {
            stripeEventId: event.id,
            stripeCustomerId: customerId,
            stripeSubscriptionId: subscriptionId,
            stripeStatus,
            chosenPlan,
            cardLast4
          }
        });
      } catch {
        /* keep webhook resilient */
      }
    }

    // Preserve Tenant Provisioning Saga contract for new checkout sessions with slug + legalName
    const slug = typeof meta["slug"] === "string" ? meta["slug"] : null;
    const legalName = typeof meta["legalName"] === "string" ? meta["legalName"] : null;
    if (slug && slug.length >= 3 && legalName && legalName.length >= 2) {
      const rt = getServerRuntime();
      const regionCode = typeof meta["regionCode"] === "string" ? meta["regionCode"] : "US-SE";
      const planCode = (typeof meta["planCode"] === "string" ? meta["planCode"] : "CORE_149_ANNUAL") as PlanCode;
      const tenant = await rt.provisioner.provisionTenant({
        idempotencyKey: event.id,
        slug,
        legalName,
        regionCode,
        planCode
      });
      return NextResponse.json({
        received: true,
        provisioned: true,
        tenantId: tenant.tenantId,
        host: tenant.host,
        neonProjectId: tenant.neonProjectId,
        inboundEmailAddress: tenant.inboundEmailAddress
      });
    }

    return NextResponse.json({ received: true, synced: Boolean(sql && tenantId) });
  }

  // 2. Subscription lifecycle sync (trialing -> active -> past_due -> canceled / cancel_at_period_end)
  if (
    sql &&
    (event.type === "customer.subscription.created" ||
      event.type === "customer.subscription.updated" ||
      event.type === "customer.subscription.deleted")
  ) {
    const subscriptionId = typeof obj["id"] === "string" ? obj["id"] : null;
    const customerId = typeof obj["customer"] === "string" ? obj["customer"] : null;
    const stripeStatus =
      event.type === "customer.subscription.deleted"
        ? "canceled"
        : String(obj["status"] ?? "active");
    const cancelAtPeriodEnd = Boolean(obj["cancel_at_period_end"]);
    const trialStartIso = toIsoFromUnix(obj["trial_start"]);
    const trialEndIso = toIsoFromUnix(obj["trial_end"]);
    const periodStartIso = toIsoFromUnix(obj["current_period_start"]);
    const periodEndIso = toIsoFromUnix(obj["current_period_end"]);
    const canceledAtIso = toIsoFromUnix(obj["canceled_at"]);
    const tenantStatus = mapStripeStatusToTenantStatus(stripeStatus);
    const metaTenantId = typeof meta["tenantId"] === "string" ? meta["tenantId"] : null;
    const metaPlan = isPaidPlanCode(String(meta["planCode"] ?? ""))
      ? (String(meta["planCode"]) as PlanCode)
      : null;

    try {
      const updatedRows = (await sql`
        UPDATE subscriptions
        SET stripe_customer_id = COALESCE(${customerId}, stripe_customer_id),
            stripe_subscription_id = COALESCE(${subscriptionId}, stripe_subscription_id),
            stripe_status = ${stripeStatus},
            plan_code = CASE
              WHEN ${stripeStatus} = 'active' AND COALESCE(${metaPlan}, pending_plan_code) IS NOT NULL
              THEN COALESCE(${metaPlan}, pending_plan_code)
              ELSE plan_code
            END,
            trial_starts_at = COALESCE(${trialStartIso}::timestamptz, trial_starts_at),
            trial_ends_at = COALESCE(${trialEndIso}::timestamptz, trial_ends_at),
            current_period_start = COALESCE(${periodStartIso}::timestamptz, current_period_start),
            current_period_end = COALESCE(${periodEndIso}::timestamptz, current_period_end),
            cancel_at_period_end = ${cancelAtPeriodEnd},
            canceled_at = COALESCE(${canceledAtIso}::timestamptz, canceled_at),
            updated_at = NOW()
        WHERE (${metaTenantId !== null} AND tenant_id = ${metaTenantId})
           OR (${subscriptionId !== null} AND stripe_subscription_id = ${subscriptionId})
           OR (${customerId !== null} AND stripe_customer_id = ${customerId})
        RETURNING tenant_id
      `) as Array<{ tenant_id: string }>;

      const syncedTenantId = updatedRows[0]?.tenant_id ?? metaTenantId;
      if (syncedTenantId) {
        await sql`
          UPDATE tenants SET status = ${tenantStatus}, updated_at = NOW() WHERE id = ${syncedTenantId}
        `;
        await writeAuditEvent(sql, {
          eventType: `STRIPE_WEBHOOK_${event.type.toUpperCase().replace(/\./g, "_")}`,
          severity: stripeStatus === "canceled" || stripeStatus === "past_due" ? "WARN" : "INFO",
          tenantId: syncedTenantId,
          metadata: {
            stripeEventId: event.id,
            stripeSubscriptionId: subscriptionId,
            stripeStatus,
            cancelAtPeriodEnd
          }
        });
      }
      return NextResponse.json({ received: true, synced: Boolean(syncedTenantId) });
    } catch {
      return NextResponse.json({ received: true, synced: false });
    }
  }

  // 3. Trial Will End (Day 27 — 3 days before Day 30 automatic billing)
  if (sql && event.type === "customer.subscription.trial_will_end") {
    const subscriptionId = typeof obj["id"] === "string" ? obj["id"] : null;
    const customerId = typeof obj["customer"] === "string" ? obj["customer"] : null;
    try {
      const rows = (await sql`
        UPDATE subscriptions
        SET trial_reminder_28_sent_at = COALESCE(trial_reminder_28_sent_at, NOW()),
            updated_at = NOW()
        WHERE stripe_subscription_id = ${subscriptionId} OR stripe_customer_id = ${customerId}
        RETURNING tenant_id
      `) as Array<{ tenant_id: string }>;
      if (rows[0]?.tenant_id) {
        await writeAuditEvent(sql, {
          eventType: "STRIPE_TRIAL_WILL_END_NOTICE",
          severity: "INFO",
          tenantId: rows[0].tenant_id,
          metadata: { stripeEventId: event.id, stripeSubscriptionId: subscriptionId }
        });
      }
    } catch {
      /* non-fatal */
    }
    return NextResponse.json({ received: true });
  }

  // 4. Invoice Paid / Payment Failed (Day 30 conversion & recurring billing dunning)
  if (sql && (event.type === "invoice.paid" || event.type === "invoice.payment_failed")) {
    const customerId = typeof obj["customer"] === "string" ? obj["customer"] : null;
    const subscriptionId = typeof obj["subscription"] === "string" ? obj["subscription"] : null;
    const amountPaidCents = typeof obj["amount_paid"] === "number" ? obj["amount_paid"] : 0;
    const isPaid = event.type === "invoice.paid";

    try {
      const rows = (await sql`
        UPDATE subscriptions
        SET stripe_status = ${isPaid ? (amountPaidCents > 0 ? "active" : "trialing") : "past_due"},
            plan_code = CASE
              WHEN ${isPaid && amountPaidCents > 0} AND pending_plan_code IS NOT NULL
              THEN pending_plan_code
              ELSE plan_code
            END,
            updated_at = NOW()
        WHERE (${subscriptionId !== null} AND stripe_subscription_id = ${subscriptionId})
           OR (${customerId !== null} AND stripe_customer_id = ${customerId})
        RETURNING tenant_id
      `) as Array<{ tenant_id: string }>;

      const syncedTenantId = rows[0]?.tenant_id ?? null;
      if (syncedTenantId) {
        const nextTenantStatus = isPaid ? (amountPaidCents > 0 ? "ACTIVE" : "TRIAL") : "PAST_DUE";
        await sql`
          UPDATE tenants SET status = ${nextTenantStatus}, updated_at = NOW() WHERE id = ${syncedTenantId}
        `;
        await writeAuditEvent(sql, {
          eventType: isPaid ? "STRIPE_INVOICE_PAID" : "STRIPE_INVOICE_PAYMENT_FAILED",
          severity: isPaid ? "INFO" : "CRITICAL",
          tenantId: syncedTenantId,
          metadata: {
            stripeEventId: event.id,
            amountPaidCents,
            stripeSubscriptionId: subscriptionId
          }
        });
      }
    } catch {
      /* non-fatal */
    }
    return NextResponse.json({ received: true });
  }

  return NextResponse.json({ received: true, provisioned: false });
}
