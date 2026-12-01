/**
 * Single Source of Truth for CashCall v2 Pricing, Feature Entitlements & Investor Metrics
 * Reconciles AUD-083, AUD-084, AUD-085, AUD-090, AUD-098 across website, Stripe, contracts, and deck.
 */

export type PlanCode =
  | "TRIAL_30D"
  | "CORE_149_ANNUAL"
  | "CORE_169_M2M"
  | "PRO_219_ANNUAL"
  | "PRO_249_M2M"
  | "CPA_119_ANNUAL"
  | "CPA_139_M2M"
  | "INTERNAL_CANARY";

export interface PlanDefinition {
  readonly code: PlanCode;
  readonly displayName: string;
  readonly tier: "CORE" | "PRO" | "CPA" | "TRIAL" | "INTERNAL";
  readonly billingInterval: "ANNUAL" | "MONTHLY";
  readonly monthlyPriceUsd: number;
  readonly monthlyPriceMillicents: bigint;
  readonly onboardingFeeUsd: number;
  readonly onboardingFeeWaived: boolean;
  readonly ocrMonthlyCapPerLocation: number;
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
  };
}

const USD = 100_000n;

export const PLANS: Record<PlanCode, PlanDefinition> = {
  TRIAL_30D: {
    code: "TRIAL_30D",
    displayName: "30-Day Guided Trial",
    tier: "TRIAL",
    billingInterval: "MONTHLY",
    monthlyPriceUsd: 0,
    monthlyPriceMillicents: 0n,
    onboardingFeeUsd: 0,
    onboardingFeeWaived: true,
    ocrMonthlyCapPerLocation: 200,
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
      multiTenantCpaConsole: false
    }
  },
  CORE_149_ANNUAL: {
    code: "CORE_149_ANNUAL",
    displayName: "Core (Annual)",
    tier: "CORE",
    billingInterval: "ANNUAL",
    monthlyPriceUsd: 149,
    monthlyPriceMillicents: 149n * USD,
    onboardingFeeUsd: 199,
    onboardingFeeWaived: true,
    ocrMonthlyCapPerLocation: 500,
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
      multiTenantCpaConsole: false
    }
  },
  CORE_169_M2M: {
    code: "CORE_169_M2M",
    displayName: "Core (Month-to-Month)",
    tier: "CORE",
    billingInterval: "MONTHLY",
    monthlyPriceUsd: 169,
    monthlyPriceMillicents: 169n * USD,
    onboardingFeeUsd: 199,
    onboardingFeeWaived: false,
    ocrMonthlyCapPerLocation: 500,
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
      multiTenantCpaConsole: false
    }
  },
  PRO_219_ANNUAL: {
    code: "PRO_219_ANNUAL",
    displayName: "Pro (Annual)",
    tier: "PRO",
    billingInterval: "ANNUAL",
    monthlyPriceUsd: 219,
    monthlyPriceMillicents: 219n * USD,
    onboardingFeeUsd: 199,
    onboardingFeeWaived: true,
    ocrMonthlyCapPerLocation: 500,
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
      multiTenantCpaConsole: false
    }
  },
  PRO_249_M2M: {
    code: "PRO_249_M2M",
    displayName: "Pro (Month-to-Month)",
    tier: "PRO",
    billingInterval: "MONTHLY",
    monthlyPriceUsd: 249,
    monthlyPriceMillicents: 249n * USD,
    onboardingFeeUsd: 199,
    onboardingFeeWaived: false,
    ocrMonthlyCapPerLocation: 500,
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
      multiTenantCpaConsole: false
    }
  },
  CPA_119_ANNUAL: {
    code: "CPA_119_ANNUAL",
    displayName: "CPA Partner Wholesale (Annual)",
    tier: "CPA",
    billingInterval: "ANNUAL",
    monthlyPriceUsd: 119,
    monthlyPriceMillicents: 119n * USD,
    onboardingFeeUsd: 199,
    onboardingFeeWaived: true,
    ocrMonthlyCapPerLocation: 500,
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
      multiTenantCpaConsole: true
    }
  },
  CPA_139_M2M: {
    code: "CPA_139_M2M",
    displayName: "CPA Partner Wholesale (M2M)",
    tier: "CPA",
    billingInterval: "MONTHLY",
    monthlyPriceUsd: 139,
    monthlyPriceMillicents: 139n * USD,
    onboardingFeeUsd: 199,
    onboardingFeeWaived: true,
    ocrMonthlyCapPerLocation: 500,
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
      multiTenantCpaConsole: true
    }
  },
  INTERNAL_CANARY: {
    code: "INTERNAL_CANARY",
    displayName: "Internal Canary (HBK Group)",
    tier: "INTERNAL",
    billingInterval: "ANNUAL",
    monthlyPriceUsd: 0,
    monthlyPriceMillicents: 0n,
    onboardingFeeUsd: 0,
    onboardingFeeWaived: true,
    ocrMonthlyCapPerLocation: 2000,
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
      multiTenantCpaConsole: true
    }
  }
};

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
