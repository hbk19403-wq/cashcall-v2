import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ALL_PLAN_CODES,
  PAID_PLAN_CODES,
  PLANS,
  calculateOnboardingFeeMillicents,
  canConnectPos,
  getPaidPlansByVertical
} from "@cashcall/pricing-config";
import { isPaidPlanCode } from "../../apps/web/src/lib/stripe";

const REPO_ROOT = path.resolve(__dirname, "../..");

describe("Phase 1: Two-Vertical Competitive Pricing (Single Source of Truth)", () => {
  it("defines separate competitive Restaurant and Hotel tiers priced below market benchmarks", () => {
    const restaurantPlans = getPaidPlansByVertical("RESTAURANT");
    const hotelPlans = getPaidPlansByVertical("HOTEL");

    expect(restaurantPlans.length).toBe(6);
    expect(hotelPlans.length).toBe(6);
    expect(PAID_PLAN_CODES.length).toBe(12);

    // Restaurant Annual / M2M pricing
    expect(PLANS.CORE_149_ANNUAL.monthlyPriceUsd).toBe(149);
    expect(PLANS.CORE_169_M2M.monthlyPriceUsd).toBe(169);
    expect(PLANS.PRO_219_ANNUAL.monthlyPriceUsd).toBe(219);
    expect(PLANS.PRO_249_M2M.monthlyPriceUsd).toBe(249);
    expect(PLANS.CPA_119_ANNUAL.monthlyPriceUsd).toBe(119);
    expect(PLANS.CPA_139_M2M.monthlyPriceUsd).toBe(139);

    // Hotel & Motel Annual / M2M pricing (competitively below $199 annual Core & $349 Pro market ceiling)
    expect(PLANS.HOTEL_CORE_179_ANNUAL.monthlyPriceUsd).toBe(179);
    expect(PLANS.HOTEL_CORE_199_M2M.monthlyPriceUsd).toBe(199);
    expect(PLANS.HOTEL_PRO_299_ANNUAL.monthlyPriceUsd).toBe(299);
    expect(PLANS.HOTEL_PRO_339_M2M.monthlyPriceUsd).toBe(339);
    expect(PLANS.HOTEL_CPA_149_ANNUAL.monthlyPriceUsd).toBe(149);
    expect(PLANS.HOTEL_CPA_169_M2M.monthlyPriceUsd).toBe(169);

    expect(PLANS.HOTEL_CORE_179_ANNUAL.monthlyPriceUsd).toBeLessThan(199);
    expect(PLANS.HOTEL_PRO_299_ANNUAL.monthlyPriceUsd).toBeLessThan(349);
    expect(PLANS.HOTEL_PRO_339_M2M.monthlyPriceUsd).toBeLessThan(349);
  });

  it("enforces millicent parity, onboarding waiver rules, and Stripe PaidPlanCode recognition", () => {
    for (const code of ALL_PLAN_CODES) {
      const p = PLANS[code];
      expect(p.code).toBe(code);
      expect(p.monthlyPriceMillicents).toBe(BigInt(p.monthlyPriceUsd) * 100_000n);
      expect(canConnectPos(code)).toBe(true);
      if (p.vertical === "HOTEL") {
        expect(p.entitlements.pmsNightAuditSync).toBe(true);
        expect(p.unitLabel).toBe("property");
      }
    }

    for (const code of PAID_PLAN_CODES) {
      expect(isPaidPlanCode(code)).toBe(true);
    }
    expect(isPaidPlanCode("TRIAL_30D")).toBe(false);
    expect(isPaidPlanCode("INTERNAL_CANARY")).toBe(false);
    expect(isPaidPlanCode("UNKNOWN_PLAN")).toBe(false);

    // Annual & CPA plans waive onboarding; Hotel M2M Core/Pro charge $199/property
    expect(calculateOnboardingFeeMillicents("HOTEL_CORE_179_ANNUAL", 5)).toBe(0n);
    expect(calculateOnboardingFeeMillicents("HOTEL_PRO_299_ANNUAL", 5)).toBe(0n);
    expect(calculateOnboardingFeeMillicents("HOTEL_CPA_169_M2M", 10)).toBe(0n);
    expect(calculateOnboardingFeeMillicents("HOTEL_CORE_199_M2M", 2)).toBe(39_800_000n);
  });

  it("keeps ALL_PLAN_CODES in exact sync with Control Plane SQL 0008 CHECK constraint", () => {
    const sql0008 = fs.readFileSync(
      path.join(REPO_ROOT, "packages/control-db/sql/0008_hospitality_v2_plans.sql"),
      "utf8"
    );
    for (const code of ALL_PLAN_CODES) {
      expect(sql0008).toContain(`'${code}'`);
    }
  });
});
