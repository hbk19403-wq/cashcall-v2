/**
 * Single Source of Truth for CashCall v2.0 Pricing, Feature Entitlements & Investor Metrics
 * Reconciles AUD-083, AUD-084, AUD-085, AUD-090, AUD-098 across website, Stripe, contracts, and deck.
 *
 * Two-Vertical Competitive Positioning (2026-12-12):
 *   - Restaurants (Annual / M2M):
 *       Core $149 / $169, Pro $219 / $249, CPA Wholesale $119 / $139
 *       (undercuts Restaurant365 / MarginEdge $300-$450+/store)
 *   - Hotels & Motels, 20-150 keys (Annual / M2M):
 *       Hotel Core $179 / $199, Hotel Pro $299 / $339, Hotel CPA Wholesale $149 / $169
 *       (undercuts spec $199/$349-$399 and hotel legacy suites M3/HotelIQ $400-$600+/property)
 */

export type PlanVertical = "RESTAURANT" | "HOTEL" | "ALL";

export const PAID_PLAN_CODES = [
  "CORE_149_ANNUAL",
  "CORE_169_M2M",
  "PRO_219_ANNUAL",
  "PRO_249_M2M",
  "CPA_119_ANNUAL",
  "CPA_139_M2M",
  "HOTEL_CORE_179_ANNUAL",
  "HOTEL_CORE_199_M2M",
  "HOTEL_PRO_299_ANNUAL",
  "HOTEL_PRO_339_M2M",
  "HOTEL_CPA_149_ANNUAL",
  "HOTEL_CPA_169_M2M"
] as const;

export type PaidPlanCode = (typeof PAID_PLAN_CODES)[number];

export const ALL_PLAN_CODES = [
  "TRIAL_30D",
  ...PAID_PLAN_CODES,
  "INTERNAL_CANARY"
] as const;

export type PlanCode = (typeof ALL_PLAN_CODES)[number];

export interface PlanDefinition {
  readonly code: PlanCode;
  readonly vertical: PlanVertical;
  readonly displayName: string;
  readonly tier: "CORE" | "PRO" | "CPA" | "TRIAL" | "INTERNAL";
  readonly billingInterval: "ANNUAL" | "MONTHLY";
  readonly monthlyPriceUsd: number;
  readonly monthlyPriceMillicents: bigint;
  readonly onboardingFeeUsd: number;
  readonly onboardingFeeWaived: boolean;
  readonly ocrMonthlyCapPerLocation: number;
  readonly unitLabel: "location" | "property";
  readonly entitlements: {
    readonly isolatedTenantDbAndKms: true;
    readonly posAndPayrollSync: true; // AUD-085: NEVER paywalled! Included on every plan.
    readonly unlimitedVerifiedOcr: true;
    readonly twoWayQboXeroSync: true;
    readonly dailyWhatsappBrief: true;
    readonly vendorDisputeEmails: true;
    readonly freeGpoRebateEnrollment: true;
    readonly keyItemInventoryCogs: boolean;
    readonly regionalKAnonPeerBenchmarks: boolean;
    readonly shortPayCreditMemoRecovery: boolean;
    readonly multiStoreRollupAndLeaderboard: boolean;
    readonly seasonalForecasting: boolean;
    readonly dualControlApApprovals: boolean;
    readonly multiTenantCpaConsole: boolean;
    readonly pmsNightAuditSync: boolean;
    readonly otaPayoutReconciliation: boolean;
    readonly housekeepingLaborAndUtilityCpor: boolean;
    readonly readOnlyCpaAndLenderExports: boolean;
  };
}

const USD = 100_000n;

export const PLANS: Record<PlanCode, PlanDefinition> = {
  TRIAL_30D: {
    code: "TRIAL_30D",
    vertical: "ALL",
    displayName: "30-Day Guided Trial",
    tier: "TRIAL",
    billingInterval: "MONTHLY",
    monthlyPriceUsd: 0,
    monthlyPriceMillicents: 0n,
    onboardingFeeUsd: 0,
    onboardingFeeWaived: true,
    ocrMonthlyCapPerLocation: 200,
    unitLabel: "location",
    entitlements: {
      isolatedTenantDbAndKms: true,
      posAndPayrollSync: true,
      unlimitedVerifiedOcr: true,
      twoWayQboXeroSync: true,
      dailyWhatsappBrief: true,
      vendorDisputeEmails: true,
      freeGpoRebateEnrollment: true,
      keyItemInventoryCogs: true,
      regionalKAnonPeerBenchmarks: true,
      shortPayCreditMemoRecovery: true,
      multiStoreRollupAndLeaderboard: true,
      seasonalForecasting: true,
      dualControlApApprovals: false,
      multiTenantCpaConsole: false,
      pmsNightAuditSync: true,
      otaPayoutReconciliation: true,
      housekeepingLaborAndUtilityCpor: true,
      readOnlyCpaAndLenderExports: true
    }
  },
  CORE_149_ANNUAL: {
    code: "CORE_149_ANNUAL",
    vertical: "RESTAURANT",
    displayName: "Restaurant Core (Annual)",
    tier: "CORE",
    billingInterval: "ANNUAL",
    monthlyPriceUsd: 149,
    monthlyPriceMillicents: 149n * USD,
    onboardingFeeUsd: 199,
    onboardingFeeWaived: true,
    ocrMonthlyCapPerLocation: 500,
    unitLabel: "location",
    entitlements: {
      isolatedTenantDbAndKms: true,
      posAndPayrollSync: true,
      unlimitedVerifiedOcr: true,
      twoWayQboXeroSync: true,
      dailyWhatsappBrief: true,
      vendorDisputeEmails: true,
      freeGpoRebateEnrollment: true,
      keyItemInventoryCogs: false,
      regionalKAnonPeerBenchmarks: false,
      shortPayCreditMemoRecovery: false,
      multiStoreRollupAndLeaderboard: false,
      seasonalForecasting: false,
      dualControlApApprovals: false,
      multiTenantCpaConsole: false,
      pmsNightAuditSync: false,
      otaPayoutReconciliation: false,
      housekeepingLaborAndUtilityCpor: false,
      readOnlyCpaAndLenderExports: false
    }
  },
  CORE_169_M2M: {
    code: "CORE_169_M2M",
    vertical: "RESTAURANT",
    displayName: "Restaurant Core (Month-to-Month)",
    tier: "CORE",
    billingInterval: "MONTHLY",
    monthlyPriceUsd: 169,
    monthlyPriceMillicents: 169n * USD,
    onboardingFeeUsd: 199,
    onboardingFeeWaived: false,
    ocrMonthlyCapPerLocation: 500,
    unitLabel: "location",
    entitlements: {
      isolatedTenantDbAndKms: true,
      posAndPayrollSync: true,
      unlimitedVerifiedOcr: true,
      twoWayQboXeroSync: true,
      dailyWhatsappBrief: true,
      vendorDisputeEmails: true,
      freeGpoRebateEnrollment: true,
      keyItemInventoryCogs: false,
      regionalKAnonPeerBenchmarks: false,
      shortPayCreditMemoRecovery: false,
      multiStoreRollupAndLeaderboard: false,
      seasonalForecasting: false,
      dualControlApApprovals: false,
      multiTenantCpaConsole: false,
      pmsNightAuditSync: false,
      otaPayoutReconciliation: false,
      housekeepingLaborAndUtilityCpor: false,
      readOnlyCpaAndLenderExports: false
    }
  },
  PRO_219_ANNUAL: {
    code: "PRO_219_ANNUAL",
    vertical: "RESTAURANT",
    displayName: "Restaurant Pro (Annual)",
    tier: "PRO",
    billingInterval: "ANNUAL",
    monthlyPriceUsd: 219,
    monthlyPriceMillicents: 219n * USD,
    onboardingFeeUsd: 199,
    onboardingFeeWaived: true,
    ocrMonthlyCapPerLocation: 500,
    unitLabel: "location",
    entitlements: {
      isolatedTenantDbAndKms: true,
      posAndPayrollSync: true,
      unlimitedVerifiedOcr: true,
      twoWayQboXeroSync: true,
      dailyWhatsappBrief: true,
      vendorDisputeEmails: true,
      freeGpoRebateEnrollment: true,
      keyItemInventoryCogs: true,
      regionalKAnonPeerBenchmarks: true,
      shortPayCreditMemoRecovery: true,
      multiStoreRollupAndLeaderboard: true,
      seasonalForecasting: true,
      dualControlApApprovals: true,
      multiTenantCpaConsole: false,
      pmsNightAuditSync: false,
      otaPayoutReconciliation: false,
      housekeepingLaborAndUtilityCpor: false,
      readOnlyCpaAndLenderExports: true
    }
  },
  PRO_249_M2M: {
    code: "PRO_249_M2M",
    vertical: "RESTAURANT",
    displayName: "Restaurant Pro (Month-to-Month)",
    tier: "PRO",
    billingInterval: "MONTHLY",
    monthlyPriceUsd: 249,
    monthlyPriceMillicents: 249n * USD,
    onboardingFeeUsd: 199,
    onboardingFeeWaived: false,
    ocrMonthlyCapPerLocation: 500,
    unitLabel: "location",
    entitlements: {
      isolatedTenantDbAndKms: true,
      posAndPayrollSync: true,
      unlimitedVerifiedOcr: true,
      twoWayQboXeroSync: true,
      dailyWhatsappBrief: true,
      vendorDisputeEmails: true,
      freeGpoRebateEnrollment: true,
      keyItemInventoryCogs: true,
      regionalKAnonPeerBenchmarks: true,
      shortPayCreditMemoRecovery: true,
      multiStoreRollupAndLeaderboard: true,
      seasonalForecasting: true,
      dualControlApApprovals: true,
      multiTenantCpaConsole: false,
      pmsNightAuditSync: false,
      otaPayoutReconciliation: false,
      housekeepingLaborAndUtilityCpor: false,
      readOnlyCpaAndLenderExports: true
    }
  },
  CPA_119_ANNUAL: {
    code: "CPA_119_ANNUAL",
    vertical: "RESTAURANT",
    displayName: "Restaurant CPA Partner Wholesale (Annual)",
    tier: "CPA",
    billingInterval: "ANNUAL",
    monthlyPriceUsd: 119,
    monthlyPriceMillicents: 119n * USD,
    onboardingFeeUsd: 199,
    onboardingFeeWaived: true,
    ocrMonthlyCapPerLocation: 500,
    unitLabel: "location",
    entitlements: {
      isolatedTenantDbAndKms: true,
      posAndPayrollSync: true,
      unlimitedVerifiedOcr: true,
      twoWayQboXeroSync: true,
      dailyWhatsappBrief: true,
      vendorDisputeEmails: true,
      freeGpoRebateEnrollment: true,
      keyItemInventoryCogs: true,
      regionalKAnonPeerBenchmarks: true,
      shortPayCreditMemoRecovery: true,
      multiStoreRollupAndLeaderboard: true,
      seasonalForecasting: true,
      dualControlApApprovals: true,
      multiTenantCpaConsole: true,
      pmsNightAuditSync: false,
      otaPayoutReconciliation: false,
      housekeepingLaborAndUtilityCpor: false,
      readOnlyCpaAndLenderExports: true
    }
  },
  CPA_139_M2M: {
    code: "CPA_139_M2M",
    vertical: "RESTAURANT",
    displayName: "Restaurant CPA Partner Wholesale (M2M)",
    tier: "CPA",
    billingInterval: "MONTHLY",
    monthlyPriceUsd: 139,
    monthlyPriceMillicents: 139n * USD,
    onboardingFeeUsd: 199,
    onboardingFeeWaived: true,
    ocrMonthlyCapPerLocation: 500,
    unitLabel: "location",
    entitlements: {
      isolatedTenantDbAndKms: true,
      posAndPayrollSync: true,
      unlimitedVerifiedOcr: true,
      twoWayQboXeroSync: true,
      dailyWhatsappBrief: true,
      vendorDisputeEmails: true,
      freeGpoRebateEnrollment: true,
      keyItemInventoryCogs: true,
      regionalKAnonPeerBenchmarks: true,
      shortPayCreditMemoRecovery: true,
      multiStoreRollupAndLeaderboard: true,
      seasonalForecasting: true,
      dualControlApApprovals: true,
      multiTenantCpaConsole: true,
      pmsNightAuditSync: false,
      otaPayoutReconciliation: false,
      housekeepingLaborAndUtilityCpor: false,
      readOnlyCpaAndLenderExports: true
    }
  },
  HOTEL_CORE_179_ANNUAL: {
    code: "HOTEL_CORE_179_ANNUAL",
    vertical: "HOTEL",
    displayName: "Hotel & Motel Core (Annual)",
    tier: "CORE",
    billingInterval: "ANNUAL",
    monthlyPriceUsd: 179,
    monthlyPriceMillicents: 179n * USD,
    onboardingFeeUsd: 199,
    onboardingFeeWaived: true,
    ocrMonthlyCapPerLocation: 500,
    unitLabel: "property",
    entitlements: {
      isolatedTenantDbAndKms: true,
      posAndPayrollSync: true,
      unlimitedVerifiedOcr: true,
      twoWayQboXeroSync: true,
      dailyWhatsappBrief: true,
      vendorDisputeEmails: true,
      freeGpoRebateEnrollment: true,
      keyItemInventoryCogs: false,
      regionalKAnonPeerBenchmarks: false,
      shortPayCreditMemoRecovery: false,
      multiStoreRollupAndLeaderboard: false,
      seasonalForecasting: false,
      dualControlApApprovals: false,
      multiTenantCpaConsole: false,
      pmsNightAuditSync: true,
      otaPayoutReconciliation: false,
      housekeepingLaborAndUtilityCpor: false,
      readOnlyCpaAndLenderExports: false
    }
  },
  HOTEL_CORE_199_M2M: {
    code: "HOTEL_CORE_199_M2M",
    vertical: "HOTEL",
    displayName: "Hotel & Motel Core (Month-to-Month)",
    tier: "CORE",
    billingInterval: "MONTHLY",
    monthlyPriceUsd: 199,
    monthlyPriceMillicents: 199n * USD,
    onboardingFeeUsd: 199,
    onboardingFeeWaived: false,
    ocrMonthlyCapPerLocation: 500,
    unitLabel: "property",
    entitlements: {
      isolatedTenantDbAndKms: true,
      posAndPayrollSync: true,
      unlimitedVerifiedOcr: true,
      twoWayQboXeroSync: true,
      dailyWhatsappBrief: true,
      vendorDisputeEmails: true,
      freeGpoRebateEnrollment: true,
      keyItemInventoryCogs: false,
      regionalKAnonPeerBenchmarks: false,
      shortPayCreditMemoRecovery: false,
      multiStoreRollupAndLeaderboard: false,
      seasonalForecasting: false,
      dualControlApApprovals: false,
      multiTenantCpaConsole: false,
      pmsNightAuditSync: true,
      otaPayoutReconciliation: false,
      housekeepingLaborAndUtilityCpor: false,
      readOnlyCpaAndLenderExports: false
    }
  },
  HOTEL_PRO_299_ANNUAL: {
    code: "HOTEL_PRO_299_ANNUAL",
    vertical: "HOTEL",
    displayName: "Hotel & Motel Pro (Annual)",
    tier: "PRO",
    billingInterval: "ANNUAL",
    monthlyPriceUsd: 299,
    monthlyPriceMillicents: 299n * USD,
    onboardingFeeUsd: 199,
    onboardingFeeWaived: true,
    ocrMonthlyCapPerLocation: 750,
    unitLabel: "property",
    entitlements: {
      isolatedTenantDbAndKms: true,
      posAndPayrollSync: true,
      unlimitedVerifiedOcr: true,
      twoWayQboXeroSync: true,
      dailyWhatsappBrief: true,
      vendorDisputeEmails: true,
      freeGpoRebateEnrollment: true,
      keyItemInventoryCogs: true,
      regionalKAnonPeerBenchmarks: true,
      shortPayCreditMemoRecovery: true,
      multiStoreRollupAndLeaderboard: true,
      seasonalForecasting: true,
      dualControlApApprovals: true,
      multiTenantCpaConsole: false,
      pmsNightAuditSync: true,
      otaPayoutReconciliation: true,
      housekeepingLaborAndUtilityCpor: true,
      readOnlyCpaAndLenderExports: true
    }
  },
  HOTEL_PRO_339_M2M: {
    code: "HOTEL_PRO_339_M2M",
    vertical: "HOTEL",
    displayName: "Hotel & Motel Pro (Month-to-Month)",
    tier: "PRO",
    billingInterval: "MONTHLY",
    monthlyPriceUsd: 339,
    monthlyPriceMillicents: 339n * USD,
    onboardingFeeUsd: 199,
    onboardingFeeWaived: false,
    ocrMonthlyCapPerLocation: 750,
    unitLabel: "property",
    entitlements: {
      isolatedTenantDbAndKms: true,
      posAndPayrollSync: true,
      unlimitedVerifiedOcr: true,
      twoWayQboXeroSync: true,
      dailyWhatsappBrief: true,
      vendorDisputeEmails: true,
      freeGpoRebateEnrollment: true,
      keyItemInventoryCogs: true,
      regionalKAnonPeerBenchmarks: true,
      shortPayCreditMemoRecovery: true,
      multiStoreRollupAndLeaderboard: true,
      seasonalForecasting: true,
      dualControlApApprovals: true,
      multiTenantCpaConsole: false,
      pmsNightAuditSync: true,
      otaPayoutReconciliation: true,
      housekeepingLaborAndUtilityCpor: true,
      readOnlyCpaAndLenderExports: true
    }
  },
  HOTEL_CPA_149_ANNUAL: {
    code: "HOTEL_CPA_149_ANNUAL",
    vertical: "HOTEL",
    displayName: "Hotel & Motel CPA Wholesale (Annual)",
    tier: "CPA",
    billingInterval: "ANNUAL",
    monthlyPriceUsd: 149,
    monthlyPriceMillicents: 149n * USD,
    onboardingFeeUsd: 199,
    onboardingFeeWaived: true,
    ocrMonthlyCapPerLocation: 750,
    unitLabel: "property",
    entitlements: {
      isolatedTenantDbAndKms: true,
      posAndPayrollSync: true,
      unlimitedVerifiedOcr: true,
      twoWayQboXeroSync: true,
      dailyWhatsappBrief: true,
      vendorDisputeEmails: true,
      freeGpoRebateEnrollment: true,
      keyItemInventoryCogs: true,
      regionalKAnonPeerBenchmarks: true,
      shortPayCreditMemoRecovery: true,
      multiStoreRollupAndLeaderboard: true,
      seasonalForecasting: true,
      dualControlApApprovals: true,
      multiTenantCpaConsole: true,
      pmsNightAuditSync: true,
      otaPayoutReconciliation: true,
      housekeepingLaborAndUtilityCpor: true,
      readOnlyCpaAndLenderExports: true
    }
  },
  HOTEL_CPA_169_M2M: {
    code: "HOTEL_CPA_169_M2M",
    vertical: "HOTEL",
    displayName: "Hotel & Motel CPA Wholesale (M2M)",
    tier: "CPA",
    billingInterval: "MONTHLY",
    monthlyPriceUsd: 169,
    monthlyPriceMillicents: 169n * USD,
    onboardingFeeUsd: 199,
    onboardingFeeWaived: true,
    ocrMonthlyCapPerLocation: 750,
    unitLabel: "property",
    entitlements: {
      isolatedTenantDbAndKms: true,
      posAndPayrollSync: true,
      unlimitedVerifiedOcr: true,
      twoWayQboXeroSync: true,
      dailyWhatsappBrief: true,
      vendorDisputeEmails: true,
      freeGpoRebateEnrollment: true,
      keyItemInventoryCogs: true,
      regionalKAnonPeerBenchmarks: true,
      shortPayCreditMemoRecovery: true,
      multiStoreRollupAndLeaderboard: true,
      seasonalForecasting: true,
      dualControlApApprovals: true,
      multiTenantCpaConsole: true,
      pmsNightAuditSync: true,
      otaPayoutReconciliation: true,
      housekeepingLaborAndUtilityCpor: true,
      readOnlyCpaAndLenderExports: true
    }
  },
  INTERNAL_CANARY: {
    code: "INTERNAL_CANARY",
    vertical: "ALL",
    displayName: "Internal Canary (Founder Properties)",
    tier: "INTERNAL",
    billingInterval: "ANNUAL",
    monthlyPriceUsd: 0,
    monthlyPriceMillicents: 0n,
    onboardingFeeUsd: 0,
    onboardingFeeWaived: true,
    ocrMonthlyCapPerLocation: 2000,
    unitLabel: "location",
    entitlements: {
      isolatedTenantDbAndKms: true,
      posAndPayrollSync: true,
      unlimitedVerifiedOcr: true,
      twoWayQboXeroSync: true,
      dailyWhatsappBrief: true,
      vendorDisputeEmails: true,
      freeGpoRebateEnrollment: true,
      keyItemInventoryCogs: true,
      regionalKAnonPeerBenchmarks: true,
      shortPayCreditMemoRecovery: true,
      multiStoreRollupAndLeaderboard: true,
      seasonalForecasting: true,
      dualControlApApprovals: true,
      multiTenantCpaConsole: true,
      pmsNightAuditSync: true,
      otaPayoutReconciliation: true,
      housekeepingLaborAndUtilityCpor: true,
      readOnlyCpaAndLenderExports: true
    }
  }
};

export function getPaidPlansByVertical(
  vertical: "RESTAURANT" | "HOTEL"
): PlanDefinition[] {
  return PAID_PLAN_CODES.map((code) => PLANS[code]).filter(
    (plan) => plan.vertical === vertical
  );
}

export function canConnectPos(planCode: PlanCode): boolean {
  return PLANS[planCode].entitlements.posAndPayrollSync;
}

export function calculateOnboardingFeeMillicents(
  planCode: PlanCode,
  locationCount: number
): bigint {
  const plan = PLANS[planCode];
  if (plan.onboardingFeeWaived || locationCount <= 0) {
    return 0n;
  }
  return BigInt(plan.onboardingFeeUsd) * USD * BigInt(locationCount);
}

/**
 * Single-Truth Investor & Unit Economics Constants (Locked to Doc 05 — resolves AUD-083, AUD-090, AUD-098)
 */
export const SINGLE_TRUTH_METRICS = {
  serviceableRooftopsUs: 350_000,
  horizon1BlendedSaasArpuUsd: 178,
  horizon2BlendedArpuUsd: 275, // $185 SaaS + $32 GPO + $58 Embedded AP
  annualizedArpuUsd: 3_300,
  usSamBillionsUsd: 1.155, // 350,000 * $3,300
  year1Rooftops: 210,
  year1ArrUsd: 534_200,
  month18Rooftops: 550,
  month18ArrUsd: 1_650_000,
  year3Rooftops: 2_600,
  year3ArrUsd: 8_580_000,
  seedOptionA: {
    raiseUsd: 1_250_000,
    preMoneyUsd: 5_500_000,
    postMoneyUsd: 6_750_000,
    runwayMonths: 20,
    useOfFundsPct: {
      engineeringAiIsolation: 48,
      gtmAndCpaChannel: 34,
      fintechComplianceLegalOps: 18
    }
  },
  preSeedOptionB: {
    raiseRangeUsd: [400_000, 500_000] as const,
    valuationCapUsd: 4_000_000
  },
  infraCostPerStoreMonthlyUsd: 1.18
} as const;
