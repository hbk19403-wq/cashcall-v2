import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseDollarsToMillicents } from "@cashcall/domain-money";
import {
  InteractiveWhatsAppEngine,
  computeDailyProfitDigestSummary
} from "@cashcall/integrations";
import { classifyPath } from "../../apps/web/src/lib/auth-core";
import {
  extractCardFromSubscription,
  isPaidPlanCode,
  mapStripeStatusToTenantStatus
} from "../../apps/web/src/lib/stripe";
import {
  resolveTenantSchemaName,
  sealTenantEnvelope
} from "../../apps/web/src/lib/tenant-silo";
import { checkRateLimit } from "../../apps/web/src/lib/rate-limit";

describe("Stripe Payment Gateway & Daily Owner Profit / Gross Margin % Digest", () => {
  it("computes CPA-exact daily owner earnings ($/day) and gross margin % in BigInt millicents", () => {
    const summary = computeDailyProfitDigestSummary({
      restaurantName: "HBK Atlanta",
      businessDate: "2026-11-30",
      netSalesMillicents: parseDollarsToMillicents("6420.00"),
      cogsMillicents: parseDollarsToMillicents("1694.88"), // 26.40%
      burdenedLaborMillicents: parseDollarsToMillicents("1823.28"), // 28.40%
      dailyOperatingOverheadMillicents: parseDollarsToMillicents("961.04")
    });

    expect(summary.formatted.netSales).toBe("$6,420.00");
    expect(summary.formatted.grossProfit).toBe("$4,725.12");
    expect(summary.formatted.grossMarginPct).toBe("73.6%");
    expect(summary.formatted.foodCostPct).toBe("26.4%");
    expect(summary.formatted.laborCostPct).toBe("28.4%");
    expect(summary.formatted.primeCostPct).toBe("54.8%");
    expect(summary.formatted.ownerMadePerDay).toBe("$1,940.80");
    expect(summary.formatted.ownerDailyProfitMarginPct).toBe("30.2%");

    // Zero-sales day must never throw or divide by zero
    const zeroDay = computeDailyProfitDigestSummary({
      restaurantName: "Closed Monday",
      businessDate: "2026-12-01",
      netSalesMillicents: 0n,
      cogsMillicents: 0n,
      burdenedLaborMillicents: 0n
    });
    expect(zeroDay.grossMarginBps).toBe(0);
    expect(zeroDay.formatted.ownerMadePerDay).toBe("$0.00");
  });

  it("embeds You Made Yesterday ($/day) and Gross Margin % inside the 6:00 AM WhatsApp digest message", () => {
    const engine = new InteractiveWhatsAppEngine();
    const text = engine.registerMorningBriefSession({
      phoneE164: "+14045550199",
      dailyFinancials: {
        restaurantName: "Peachtree Bistro",
        businessDate: "2026-12-01",
        netSalesMillicents: parseDollarsToMillicents("6420.00"),
        cogsMillicents: parseDollarsToMillicents("1694.88"),
        burdenedLaborMillicents: parseDollarsToMillicents("1823.28"),
        dailyOperatingOverheadMillicents: parseDollarsToMillicents("961.04")
      },
      overtimeBreakdownLines: ["1. Line Cook A — 1.5h OT"]
    });

    expect(text).toContain("You Made Yesterday: $1,940.80/day");
    expect(text).toContain("Gross Margin: 73.6% ($4,725.12 Gross Profit)");
    expect(text).toContain("True Net Sales: $6,420.00");
    expect(text).toContain("Prime Cost: 54.8%");
  });

  it("maps Stripe statuses, card summaries, paid plans, and Edge auth classifications cleanly", () => {
    expect(mapStripeStatusToTenantStatus("trialing")).toBe("TRIAL");
    expect(mapStripeStatusToTenantStatus("active")).toBe("ACTIVE");
    expect(mapStripeStatusToTenantStatus("past_due")).toBe("PAST_DUE");
    expect(mapStripeStatusToTenantStatus("canceled")).toBe("OFFBOARDING");

    expect(isPaidPlanCode("PRO_219_ANNUAL")).toBe(true);
    expect(isPaidPlanCode("CORE_149_ANNUAL")).toBe(true);
    expect(isPaidPlanCode("TRIAL_30D")).toBe(false);

    const card = extractCardFromSubscription({
      id: "sub_123",
      customer: "cus_123",
      status: "trialing",
      cancel_at_period_end: false,
      trial_start: 1700000000,
      trial_end: 1702592000,
      current_period_start: 1700000000,
      current_period_end: 1702592000,
      canceled_at: null,
      metadata: {},
      default_payment_method: {
        id: "pm_card_visa",
        card: { brand: "visa", last4: "4242" }
      }
    });
    expect(card).toEqual({
      paymentMethodId: "pm_card_visa",
      brand: "visa",
      last4: "4242"
    });

    // All new billing & digest routes MUST require authentication; Stripe webhook stays signature-gated
    expect(classifyPath("/api/billing/subscription")).toBe("protected-api");
    expect(classifyPath("/api/billing/checkout")).toBe("protected-api");
    expect(classifyPath("/api/billing/verify-session")).toBe("protected-api");
    expect(classifyPath("/api/billing/cancel")).toBe("protected-api");
    expect(classifyPath("/api/billing/portal")).toBe("protected-api");
    expect(classifyPath("/api/notifications/digest-preview")).toBe("protected-api");
    expect(classifyPath("/api/webhooks/stripe")).toBe("webhook");
    expect(classifyPath("/partners")).toBe("public");
  });

  it("enforces Priority 1 tenant silo schema safety, AES-256-GCM envelope sealing, 17 FORCE RLS tables & rate limiting", async () => {
    expect(resolveTenantSchemaName("ten_hbk_canary")).toBe("tenant_hbk");
    expect(resolveTenantSchemaName("ten_abc123def456")).toBe("tenant_ten_abc123def456");
    expect(() => resolveTenantSchemaName("; DROP TABLE users;--")).toThrow();

    const env = sealTenantEnvelope({
      tenantId: "ten_demo_restaurant",
      schemaName: "tenant_ten_demo_restaurant",
      masterSecret: "test-master-secret-at-least-32-chars-long!!"
    });
    expect(env.wrappedDekHex.length).toBeGreaterThanOrEqual(120); // 12B IV + 16B Tag + 32B CT = 60 bytes = 120 hex
    expect(env.connIvHex.length).toBe(24);
    expect(env.connTagHex.length).toBe(32);

    const rlsSql = fs.readFileSync(
      path.join(process.cwd(), "packages/tenant-db/sql/0002_tenant_rls_hardening.sql"),
      "utf8"
    );
    expect((rlsSql.match(/ALTER TABLE [a-z_]+ FORCE ROW LEVEL SECURITY;/g) ?? []).length).toBe(17);
    expect((rlsSql.match(/CREATE POLICY rls_loc_/g) ?? []).length).toBe(10);

    const scope = `test_rl_${Date.now()}`;
    const r1 = await checkRateLimit({ scope, identifier: "ten_1", limit: 2, windowSeconds: 60 });
    const r2 = await checkRateLimit({ scope, identifier: "ten_1", limit: 2, windowSeconds: 60 });
    const r3 = await checkRateLimit({ scope, identifier: "ten_1", limit: 2, windowSeconds: 60 });
    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);
    expect(r3.remaining).toBe(0);
  });
});
