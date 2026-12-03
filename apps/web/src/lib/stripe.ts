/**
 * CashCall v2 — Server-Only Stripe Payment Gateway Client
 *
 * Uses Stripe's official REST API directly over HTTPS (zero extra runtime dependencies,
 * strict TypeScript types, idempotent requests) powered by process.env.STRIPE_SECRET_KEY.
 *
 * Supports:
 *  - Customer creation & reuse
 *  - Stripe Checkout Subscription Sessions with card-upfront 30-day free trial ($0 due today)
 *  - Seamless 1-click Cancel Anytime (cancel_at_period_end) & Resume Subscription
 *  - Stripe Customer Billing Portal (update card, download invoices, manage billing)
 *  - Trial extension sync from Super-Admin
 */

import { URLSearchParams } from "node:url";
import { PLANS, type PlanCode } from "@cashcall/pricing-config";

const STRIPE_API_BASE = "https://api.stripe.com/v1";
const STRIPE_API_VERSION = "2024-06-20";

export type PaidPlanCode =
  | "CORE_149_ANNUAL"
  | "CORE_169_M2M"
  | "PRO_219_ANNUAL"
  | "PRO_249_M2M"
  | "CPA_119_ANNUAL"
  | "CPA_139_M2M";

export const PAID_PLAN_CODES: readonly PaidPlanCode[] = [
  "CORE_149_ANNUAL",
  "CORE_169_M2M",
  "PRO_219_ANNUAL",
  "PRO_249_M2M",
  "CPA_119_ANNUAL",
  "CPA_139_M2M"
] as const;

export function isPaidPlanCode(code: string | null | undefined): code is PaidPlanCode {
  return typeof code === "string" && (PAID_PLAN_CODES as readonly string[]).includes(code);
}

export function getStripeSecretKey(): string | null {
  const key = (process.env["STRIPE_SECRET_KEY"] ?? "").trim();
  return key.startsWith("sk_") || key.startsWith("rk_") ? key : null;
}

export function isStripeConfigured(): boolean {
  return getStripeSecretKey() !== null;
}

export function getStripeMode(): "live" | "test" | "unconfigured" {
  const key = getStripeSecretKey();
  if (!key) return "unconfigured";
  if (key.includes("_live_")) return "live";
  return "test";
}

export interface StripeCardSummary {
  readonly paymentMethodId: string | null;
  readonly brand: string | null;
  readonly last4: string | null;
}

export interface StripeSubscriptionRecord {
  readonly id: string;
  readonly customer: string;
  readonly status: string;
  readonly cancel_at_period_end: boolean;
  readonly trial_start: number | null;
  readonly trial_end: number | null;
  readonly current_period_start: number | null;
  readonly current_period_end: number | null;
  readonly canceled_at: number | null;
  readonly metadata: Record<string, string>;
  readonly default_payment_method?:
    | string
    | {
        readonly id?: string;
        readonly card?: { readonly brand?: string; readonly last4?: string };
      }
    | null;
}

export interface StripeCheckoutSessionRecord {
  readonly id: string;
  readonly url: string | null;
  readonly status: string | null;
  readonly payment_status: string | null;
  readonly customer: string | { readonly id: string } | null;
  readonly subscription: string | StripeSubscriptionRecord | null;
  readonly metadata: Record<string, string>;
}

export class StripeApiError extends Error {
  readonly status: number;
  readonly stripeCode: string | null;

  constructor(message: string, status: number, stripeCode: string | null = null) {
    super(message);
    this.name = "StripeApiError";
    this.status = status;
    this.stripeCode = stripeCode;
  }
}

async function stripeRequest<T>(
  method: "GET" | "POST" | "DELETE",
  path: string,
  params?: Record<string, string | number | boolean | undefined | null>,
  idempotencyKey?: string
): Promise<T> {
  const secretKey = getStripeSecretKey();
  if (!secretKey) {
    throw new StripeApiError("STRIPE_NOT_CONFIGURED", 503, "stripe_not_configured");
  }

  let url = `${STRIPE_API_BASE}${path}`;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${secretKey}`,
    "Stripe-Version": STRIPE_API_VERSION
  };
  if (idempotencyKey) {
    headers["Idempotency-Key"] = idempotencyKey;
  }

  let body: string | undefined;
  if (params) {
    const form = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v === undefined || v === null) continue;
      form.append(k, String(v));
    }
    const encoded = form.toString();
    if (method === "GET") {
      if (encoded.length > 0) {
        url += (url.includes("?") ? "&" : "?") + encoded;
      }
    } else {
      headers["Content-Type"] = "application/x-www-form-urlencoded";
      body = encoded;
    }
  }

  const res = await fetch(url, {
    method,
    headers,
    ...(body !== undefined ? { body } : {}),
    cache: "no-store"
  });

  const payload = (await res.json().catch(() => ({}))) as {
    error?: { message?: string; code?: string };
  };

  if (!res.ok) {
    throw new StripeApiError(
      payload.error?.message ?? `Stripe API error (${res.status})`,
      res.status,
      payload.error?.code ?? null
    );
  }

  return payload as T;
}

export function extractCardFromSubscription(
  sub: StripeSubscriptionRecord | null | undefined
): StripeCardSummary {
  if (!sub || !sub.default_payment_method) {
    return { paymentMethodId: null, brand: null, last4: null };
  }
  if (typeof sub.default_payment_method === "string") {
    return { paymentMethodId: sub.default_payment_method, brand: null, last4: null };
  }
  return {
    paymentMethodId: sub.default_payment_method.id ?? null,
    brand: sub.default_payment_method.card?.brand ?? null,
    last4: sub.default_payment_method.card?.last4 ?? null
  };
}

/**
 * Reuses an existing Stripe customer ID if present, otherwise creates a new Customer
 * tagged with tenant metadata.
 */
export async function createOrGetStripeCustomer(params: {
  readonly email: string;
  readonly name: string;
  readonly tenantId: string;
  readonly tenantSlug: string;
  readonly existingCustomerId?: string | null;
}): Promise<string> {
  if (params.existingCustomerId && params.existingCustomerId.startsWith("cus_")) {
    return params.existingCustomerId;
  }

  const customer = await stripeRequest<{ id: string }>(
    "POST",
    "/customers",
    {
      email: params.email,
      name: params.name,
      "metadata[tenantId]": params.tenantId,
      "metadata[slug]": params.tenantSlug
    },
    `cc-cust-${params.tenantId}`
  );
  return customer.id;
}

/**
 * Creates a seamless Stripe Checkout Session in `subscription` mode.
 * When `trialDays > 0`, collects the credit card upfront (`payment_method_collection=always`)
 * with `$0.00` due today and automatic conversion after the trial unless canceled.
 */
export async function createStripeTrialCheckoutSession(params: {
  readonly customerId: string;
  readonly tenantId: string;
  readonly tenantSlug: string;
  readonly legalName: string;
  readonly planCode: PaidPlanCode;
  readonly locationCount: number;
  readonly trialDays: number;
  readonly successUrl: string;
  readonly cancelUrl: string;
}): Promise<{ readonly sessionId: string; readonly url: string }> {
  const plan = PLANS[params.planCode];
  const isAnnual = plan.billingInterval === "ANNUAL";
  // Stripe unit_amount is in cents. Annual plans bill 12 months upfront after trial; monthly bills monthly.
  const unitAmountCents = isAnnual
    ? plan.monthlyPriceUsd * 12 * 100
    : plan.monthlyPriceUsd * 100;
  const interval = isAnnual ? "year" : "month";
  const locations = Math.max(1, Math.min(500, Math.round(params.locationCount)));
  const safeTrialDays = Math.max(0, Math.min(90, Math.round(params.trialDays)));

  const productDesc =
    safeTrialDays > 0
      ? `${safeTrialDays}-Day Full Access Free Trial ($0.00 due today) • Cancel anytime in 1 click • POS, Payroll, OCR & 6:00 AM Profit Brief included`
      : `POS, Payroll, Verified OCR & 6:00 AM Profit Brief included • Cancel anytime`;

  const body: Record<string, string | number | boolean | undefined> = {
    mode: "subscription",
    customer: params.customerId,
    payment_method_collection: "always",
    allow_promotion_codes: "true",
    billing_address_collection: "auto",
    "managed_payments[enabled]": "false",
    success_url: params.successUrl,
    cancel_url: params.cancelUrl,
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": unitAmountCents,
    "line_items[0][price_data][recurring][interval]": interval,
    "line_items[0][price_data][product_data][name]": `CashCall ${plan.displayName} (Per Location)`,
    "line_items[0][price_data][product_data][description]": productDesc,
    "line_items[0][price_data][product_data][tax_code]": "txcd_10103001",
    "line_items[0][quantity]": locations,
    "metadata[tenantId]": params.tenantId,
    "metadata[slug]": params.tenantSlug,
    "metadata[legalName]": params.legalName,
    "metadata[planCode]": params.planCode,
    "metadata[locationCount]": locations,
    "metadata[trialDays]": safeTrialDays,
    "subscription_data[metadata][tenantId]": params.tenantId,
    "subscription_data[metadata][slug]": params.tenantSlug,
    "subscription_data[metadata][legalName]": params.legalName,
    "subscription_data[metadata][planCode]": params.planCode,
    "subscription_data[metadata][locationCount]": locations,
    "subscription_data[description]": `CashCall ${plan.displayName} (${locations} ${locations === 1 ? "location" : "locations"})`
  };

  if (safeTrialDays > 0) {
    body["subscription_data[trial_period_days]"] = safeTrialDays;
    body["subscription_data[trial_settings][end_behavior][missing_payment_method]"] = "cancel";
  }

  const session = await stripeRequest<StripeCheckoutSessionRecord>(
    "POST",
    "/checkout/sessions",
    body
  );

  if (!session.url) {
    throw new StripeApiError("Stripe Checkout Session returned no redirect URL.", 502);
  }
  return { sessionId: session.id, url: session.url };
}

export async function retrieveStripeCheckoutSession(
  sessionId: string
): Promise<StripeCheckoutSessionRecord> {
  return stripeRequest<StripeCheckoutSessionRecord>(
    "GET",
    `/checkout/sessions/${encodeURIComponent(sessionId)}`,
    {
      "expand[0]": "subscription",
      "expand[1]": "subscription.default_payment_method"
    }
  );
}

export async function retrieveStripeSubscription(
  subscriptionId: string
): Promise<StripeSubscriptionRecord> {
  return stripeRequest<StripeSubscriptionRecord>(
    "GET",
    `/subscriptions/${encodeURIComponent(subscriptionId)}`,
    {
      "expand[0]": "default_payment_method"
    }
  );
}

/**
 * Seamless Cancel Anytime / Resume Subscription toggle.
 * Setting `cancelAtPeriodEnd = true` ensures $0 future charges while keeping full
 * access through the end of the 30-day free trial or current billing period.
 */
export async function updateStripeSubscriptionCancelAtPeriodEnd(
  subscriptionId: string,
  cancelAtPeriodEnd: boolean
): Promise<StripeSubscriptionRecord> {
  return stripeRequest<StripeSubscriptionRecord>(
    "POST",
    `/subscriptions/${encodeURIComponent(subscriptionId)}`,
    {
      cancel_at_period_end: cancelAtPeriodEnd ? "true" : "false",
      "expand[0]": "default_payment_method"
    }
  );
}

/**
 * Immediate cancellation (ends subscription right now with no future billing).
 */
export async function cancelStripeSubscriptionImmediately(
  subscriptionId: string
): Promise<StripeSubscriptionRecord> {
  return stripeRequest<StripeSubscriptionRecord>(
    "DELETE",
    `/subscriptions/${encodeURIComponent(subscriptionId)}`
  );
}

/**
 * Syncs an admin trial extension with Stripe when a Stripe subscription is active.
 */
export async function extendStripeSubscriptionTrial(
  subscriptionId: string,
  trialEndEpochSec: number
): Promise<StripeSubscriptionRecord> {
  return stripeRequest<StripeSubscriptionRecord>(
    "POST",
    `/subscriptions/${encodeURIComponent(subscriptionId)}`,
    {
      trial_end: Math.floor(trialEndEpochSec)
    }
  );
}

/**
 * Creates a Stripe Customer Billing Portal session so clients can update their credit card,
 * view/download invoices, or cancel anytime inside Stripe's hosted PCI-DSS portal.
 */
export async function createStripeBillingPortalSession(params: {
  readonly customerId: string;
  readonly returnUrl: string;
}): Promise<{ readonly url: string }> {
  const portal = await stripeRequest<{ url: string }>(
    "POST",
    "/billing_portal/sessions",
    {
      customer: params.customerId,
      return_url: params.returnUrl
    }
  );
  return { url: portal.url };
}

/** Maps a Stripe subscription status to CashCall Control Plane tenant status. */
export function mapStripeStatusToTenantStatus(
  stripeStatus: string
): "TRIAL" | "ACTIVE" | "PAST_DUE" | "OFFBOARDING" {
  switch (stripeStatus) {
    case "trialing":
      return "TRIAL";
    case "active":
      return "ACTIVE";
    case "past_due":
    case "unpaid":
    case "incomplete":
      return "PAST_DUE";
    case "canceled":
    case "incomplete_expired":
    default:
      return "OFFBOARDING";
  }
}

export function resolvePlanCodeOrDefault(
  candidate: string | null | undefined,
  fallback: PlanCode = "PRO_219_ANNUAL"
): PlanCode {
  if (candidate && candidate in PLANS) {
    return candidate as PlanCode;
  }
  return fallback;
}
