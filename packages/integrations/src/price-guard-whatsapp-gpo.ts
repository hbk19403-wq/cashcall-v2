/**
 * CashCall v2 — Price Guard Engine, K-Anonymous Regional Peer Benchmarks (k >= 5),
 * 1-Click Vendor Dispute Email Generator, Interactive 7:00 AM Twilio WhatsApp Loop,
 * Day-1 Dining Alliance GPO Integration & Par-Based Smart Order Guides
 * Resolves: AUD-029, AUD-030, AUD-031, AUD-068, AUD-069, AUD-070, AUD-076, AUD-079, AUD-080, AUD-096
 */

import crypto from "node:crypto";
import {
  computeRatioBps,
  formatBpsPercent,
  formatMillicentsToUsd,
  multiplyQtyByPrice
} from "@cashcall/domain-money";

export function computeMedianBigInt(values: readonly bigint[]): bigint {
  if (values.length === 0) return 0n;
  const sorted = [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid]!;
  }
  return (sorted[mid - 1]! + sorted[mid]!) / 2n;
}

/**
 * Strict K-Anonymous Regional Commodity Benchmark Mart (AUD-069):
 * Hard privacy invariant: NEVER returns peer pricing unless at least k >= 5 distinct tenants
 * purchased the canonical SKU in the target region.
 */
export interface RegionalPriceObservation {
  readonly tenantId: string;
  readonly regionCode: string;
  readonly canonicalSkuId: string;
  readonly normalizedUnitCostMillicents: bigint;
}

export type RegionalBenchmarkResult =
  | {
      readonly ok: true;
      readonly regionCode: string;
      readonly canonicalSkuId: string;
      readonly contributingTenants: number;
      readonly p25UnitMillicents: bigint;
      readonly p50UnitMillicents: bigint;
      readonly p75UnitMillicents: bigint;
    }
  | {
      readonly ok: false;
      readonly code: "INSUFFICIENT_PEER_SAMPLE";
      readonly contributingTenants: number;
    };

export const MIN_K_ANONYMITY_TENANTS = 5;

export function computeKAnonymousRegionalBenchmark(
  observations: readonly RegionalPriceObservation[],
  regionCode: string,
  canonicalSkuId: string
): RegionalBenchmarkResult {
  const perTenantLatest = new Map<string, bigint>();
  for (const obs of observations) {
    if (obs.regionCode === regionCode && obs.canonicalSkuId === canonicalSkuId) {
      perTenantLatest.set(obs.tenantId, obs.normalizedUnitCostMillicents);
    }
  }
  const distinctCount = perTenantLatest.size;
  if (distinctCount < MIN_K_ANONYMITY_TENANTS) {
    return {
      ok: false,
      code: "INSUFFICIENT_PEER_SAMPLE",
      contributingTenants: distinctCount
    };
  }
  const sorted = [...perTenantLatest.values()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const idx25 = Math.floor((sorted.length - 1) * 0.25);
  const idx75 = Math.floor((sorted.length - 1) * 0.75);
  return {
    ok: true,
    regionCode,
    canonicalSkuId,
    contributingTenants: distinctCount,
    p25UnitMillicents: sorted[idx25]!,
    p50UnitMillicents: computeMedianBigInt(sorted),
    p75UnitMillicents: sorted[idx75]!
  };
}

/**
 * Price Guard Anomaly Detector (AUD-068, AUD-096):
 *   - Default threshold: >3% (300 bps) above 90-day trailing median normalized $/base-unit
 *   - Minimum weekly dollar impact floor (default $25/wk) to eliminate penny-spice alert fatigue
 *   - Bid-sheet contract price variance auditing
 *   - Separates Vendor Creep from Macro Market Inflation using k>=5 regional peer medians
 */
export interface PriceGuardEvaluation {
  readonly shouldAlert: boolean;
  readonly alertType?: "MEDIAN_90D_SPIKE" | "CONTRACT_BID_VARIANCE";
  readonly varianceBps: number;
  readonly estWeeklyImpactMillicents: bigint;
  readonly inflationClassification: "LIKELY_VENDOR_CREEP" | "MACRO_MARKET_INFLATION" | "CONTRACT_BREACH" | "UNKNOWN";
}

export function evaluatePriceGuard(params: {
  readonly currentUnitCostMillicents: bigint;
  readonly trailing90dUnitCostsMillicents: readonly bigint[];
  readonly estimatedWeeklyBaseQtyMicro: bigint;
  readonly contractedUnitCostMillicents?: bigint;
  readonly peerBenchmark?: RegionalBenchmarkResult;
  readonly thresholdBps?: number;         // Default 300 (>3.0%)
  readonly minWeeklyImpactMillicents?: bigint; // Default $25.00 (2,500,000)
}): PriceGuardEvaluation {
  const thresholdBps = params.thresholdBps ?? 300;
  const minImpact = params.minWeeklyImpactMillicents ?? 2_500_000n;

  // 1. Contract / Bid-Sheet Variance takes top priority
  if (
    params.contractedUnitCostMillicents !== undefined &&
    params.currentUnitCostMillicents > params.contractedUnitCostMillicents
  ) {
    const delta = params.currentUnitCostMillicents - params.contractedUnitCostMillicents;
    const varianceBps = computeRatioBps(delta, params.contractedUnitCostMillicents);
    const weeklyImpact = multiplyQtyByPrice(params.estimatedWeeklyBaseQtyMicro, delta);
    if (varianceBps > 0 && weeklyImpact >= minImpact) {
      return {
        shouldAlert: true,
        alertType: "CONTRACT_BID_VARIANCE",
        varianceBps,
        estWeeklyImpactMillicents: weeklyImpact,
        inflationClassification: "CONTRACT_BREACH"
      };
    }
  }

  // 2. 90-day trailing median comparison
  const baseline = computeMedianBigInt(params.trailing90dUnitCostsMillicents);
  if (baseline <= 0n) {
    return {
      shouldAlert: false,
      varianceBps: 0,
      estWeeklyImpactMillicents: 0n,
      inflationClassification: "UNKNOWN"
    };
  }
  const delta = params.currentUnitCostMillicents - baseline;
  const varianceBps = computeRatioBps(delta, baseline);
  const weeklyImpact = multiplyQtyByPrice(params.estimatedWeeklyBaseQtyMicro, delta);

  if (varianceBps <= thresholdBps || weeklyImpact < minImpact) {
    return {
      shouldAlert: false,
      varianceBps,
      estWeeklyImpactMillicents: weeklyImpact,
      inflationClassification: "UNKNOWN"
    };
  }

  let classification: PriceGuardEvaluation["inflationClassification"] = "UNKNOWN";
  if (params.peerBenchmark?.ok) {
    // If operator's current cost exceeds regional peer p50 by >5%, it's rep-level creep; else macro market inflation
    const vsPeerBps = computeRatioBps(
      params.currentUnitCostMillicents - params.peerBenchmark.p50UnitMillicents,
      params.peerBenchmark.p50UnitMillicents
    );
    classification = vsPeerBps > 500 ? "LIKELY_VENDOR_CREEP" : "MACRO_MARKET_INFLATION";
  }

  return {
    shouldAlert: true,
    alertType: "MEDIAN_90D_SPIKE",
    varianceBps,
    estWeeklyImpactMillicents: weeklyImpact,
    inflationClassification: classification
  };
}

/**
 * 1-Click Vendor Dispute / Credit Request Email Generator (AUD-070).
 */
export function buildVendorDisputeEmail(params: {
  readonly restaurantName: string;
  readonly vendorName: string;
  readonly vendorRepEmail: string;
  readonly ownerEmail: string;
  readonly invoiceNumber: string;
  readonly itemDescription: string;
  readonly currentUnitCostMillicents: bigint;
  readonly baselineUnitCostMillicents: bigint;
  readonly varianceBps: number;
  readonly weeklyImpactMillicents: bigint;
  readonly croppedInvoiceS3Key: string;
}): {
  readonly to: string;
  readonly cc: readonly string[];
  readonly subject: string;
  readonly bodyMarkdown: string;
  readonly attachmentKey: string;
} {
  const curFmt = formatMillicentsToUsd(params.currentUnitCostMillicents);
  const baseFmt = formatMillicentsToUsd(params.baselineUnitCostMillicents);
  const pctFmt = formatBpsPercent(params.varianceBps);
  const impactFmt = formatMillicentsToUsd(params.weeklyImpactMillicents);
  return {
    to: params.vendorRepEmail,
    cc: [params.ownerEmail],
    subject: `Credit Request: Price Variance (+${pctFmt}) on Invoice #${params.invoiceNumber} — ${params.restaurantName}`,
    bodyMarkdown: [
      `Hi ${params.vendorName} Account Team,`,
      "",
      `We noticed an unexpected unit price increase on **${params.itemDescription}** (Invoice #${params.invoiceNumber}):`,
      `- **Billed Unit Cost:** ${curFmt}`,
      `- **90-Day Baseline / Contract Cost:** ${baseFmt} (+${pctFmt}, ~${impactFmt}/week impact)`,
      "",
      "Please review the attached invoice crop and issue a credit memo or confirm contract pricing before our next delivery.",
      "",
      `Best regards,`,
      `${params.restaurantName} Management (sent via CashCall)`
    ].join("\n"),
    attachmentKey: params.croppedInvoiceS3Key
  };
}

/**
 * Interactive 7:00 AM Twilio WhatsApp/SMS Brief & Webhook Handler (AUD-031, AUD-076).
 * Validates X-Twilio-Signature (HMAC-SHA1), enforces replay idempotency via MessageSid,
 * and handles stateful quick-replies ("1" = send vendor dispute, "2" = shift overtime breakdown).
 */
export function computeTwilioSignature(
  authToken: string,
  webhookUrl: string,
  params: Record<string, string>
): string {
  const sortedKeys = Object.keys(params).sort();
  let data = webhookUrl;
  for (const k of sortedKeys) {
    data += k + (params[k] ?? "");
  }
  return crypto.createHmac("sha1", authToken).update(data, "utf8").digest("base64");
}

export function verifyTwilioSignature(
  authToken: string,
  webhookUrl: string,
  params: Record<string, string>,
  headerSignature: string
): boolean {
  const expected = computeTwilioSignature(authToken, webhookUrl, params);
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(headerSignature, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export interface DailyDigestFinancials {
  readonly restaurantName: string;
  readonly businessDate: string;
  readonly netSalesMillicents: bigint;
  readonly cogsMillicents: bigint;
  readonly burdenedLaborMillicents: bigint;
  /** Optional prorated daily fixed/operating overhead (rent, utilities, card fees). Defaults to 0n. */
  readonly dailyOperatingOverheadMillicents?: bigint;
}

export interface DailyProfitDigestSummary {
  readonly restaurantName: string;
  readonly businessDate: string;
  readonly netSalesMillicents: bigint;
  readonly cogsMillicents: bigint;
  readonly grossProfitMillicents: bigint;
  readonly grossMarginBps: number;
  readonly cogsPctBps: number;
  readonly burdenedLaborMillicents: bigint;
  readonly laborPctBps: number;
  readonly primeCostMillicents: bigint;
  readonly primeCostBps: number;
  readonly dailyOperatingOverheadMillicents: bigint;
  /** Exact daily owner take-home / net profit (Net Sales - CoGS - Burdened Labor - Daily Overhead). */
  readonly ownerDailyProfitMillicents: bigint;
  readonly ownerDailyProfitMarginBps: number;
  readonly formatted: {
    readonly netSales: string;
    readonly grossProfit: string;
    readonly grossMarginPct: string;
    readonly foodCostPct: string;
    readonly laborCostPct: string;
    readonly primeCostPct: string;
    readonly ownerMadePerDay: string;
    readonly ownerDailyProfitMarginPct: string;
  };
}

/**
 * Computes CPA-exact Daily Owner Profit ($/day) and Gross Margin % in BigInt millicents.
 *  - Gross Profit = True Net Sales - Food & Bev CoGS
 *  - Gross Margin % = Gross Profit / True Net Sales
 *  - Owner Daily Profit = True Net Sales - CoGS - Burdened Labor - Prorated Daily Overhead
 */
export function computeDailyProfitDigestSummary(
  input: DailyDigestFinancials
): DailyProfitDigestSummary {
  const overhead = input.dailyOperatingOverheadMillicents ?? 0n;
  const grossProfit = input.netSalesMillicents - input.cogsMillicents;
  const primeCost = input.cogsMillicents + input.burdenedLaborMillicents;
  const ownerDailyProfit = input.netSalesMillicents - primeCost - overhead;

  const grossMarginBps =
    input.netSalesMillicents > 0n ? computeRatioBps(grossProfit, input.netSalesMillicents) : 0;
  const cogsPctBps =
    input.netSalesMillicents > 0n ? computeRatioBps(input.cogsMillicents, input.netSalesMillicents) : 0;
  const laborPctBps =
    input.netSalesMillicents > 0n
      ? computeRatioBps(input.burdenedLaborMillicents, input.netSalesMillicents)
      : 0;
  const primeCostBps =
    input.netSalesMillicents > 0n ? computeRatioBps(primeCost, input.netSalesMillicents) : 0;
  const ownerDailyProfitMarginBps =
    input.netSalesMillicents > 0n
      ? computeRatioBps(ownerDailyProfit, input.netSalesMillicents)
      : 0;

  return {
    restaurantName: input.restaurantName,
    businessDate: input.businessDate,
    netSalesMillicents: input.netSalesMillicents,
    cogsMillicents: input.cogsMillicents,
    grossProfitMillicents: grossProfit,
    grossMarginBps,
    cogsPctBps,
    burdenedLaborMillicents: input.burdenedLaborMillicents,
    laborPctBps,
    primeCostMillicents: primeCost,
    primeCostBps,
    dailyOperatingOverheadMillicents: overhead,
    ownerDailyProfitMillicents: ownerDailyProfit,
    ownerDailyProfitMarginBps,
    formatted: {
      netSales: formatMillicentsToUsd(input.netSalesMillicents),
      grossProfit: formatMillicentsToUsd(grossProfit),
      grossMarginPct: formatBpsPercent(grossMarginBps),
      foodCostPct: formatBpsPercent(cogsPctBps),
      laborCostPct: formatBpsPercent(laborPctBps),
      primeCostPct: formatBpsPercent(primeCostBps),
      ownerMadePerDay: formatMillicentsToUsd(ownerDailyProfit),
      ownerDailyProfitMarginPct: formatBpsPercent(ownerDailyProfitMarginBps)
    }
  };
}

export interface WhatsAppSessionBinding {
  readonly phoneE164: string;
  readonly dailyFinancials?: DailyDigestFinancials;
  readonly disputeActionPayload?: Parameters<typeof buildVendorDisputeEmail>[0];
  readonly overtimeBreakdownLines: readonly string[];
}

export class InteractiveWhatsAppEngine {
  private readonly processedSids = new Set<string>();
  private readonly sessions = new Map<string, WhatsAppSessionBinding>();

  registerMorningBriefSession(binding: WhatsAppSessionBinding): string {
    this.sessions.set(binding.phoneE164, binding);
    const summary = binding.dailyFinancials
      ? computeDailyProfitDigestSummary(binding.dailyFinancials)
      : null;

    return [
      summary
        ? `CashCall 6:00 AM Daily Digest — ${summary.restaurantName} (${summary.businessDate}):`
        : `CashCall 6:00 AM Daily Digest:`,
      summary
        ? `You Made Yesterday: ${summary.formatted.ownerMadePerDay}/day (${summary.formatted.ownerDailyProfitMarginPct} Daily Net Profit)`
        : "",
      summary
        ? `Gross Margin: ${summary.formatted.grossMarginPct} (${summary.formatted.grossProfit} Gross Profit)`
        : "",
      summary
        ? `True Net Sales: ${summary.formatted.netSales} | Food: ${summary.formatted.foodCostPct} | Labor: ${summary.formatted.laborCostPct} | Prime Cost: ${summary.formatted.primeCostPct}`
        : "",
      binding.disputeActionPayload
        ? `Reply 1 to send Credit Request to ${binding.disputeActionPayload.vendorName} (${binding.disputeActionPayload.itemDescription})`
        : "",
      `Reply 2 to see yesterday's shift-by-shift overtime breakdown.`
    ]
      .filter(Boolean)
      .join("\n");
  }

  handleInboundWebhook(params: {
    authToken: string;
    webhookUrl: string;
    signatureHeader: string;
    body: { MessageSid: string; From: string; Body: string };
  }): {
    readonly statusCode: 200 | 401;
    readonly duplicate?: boolean;
    readonly replyText?: string;
    readonly disputeEmailTriggered?: ReturnType<typeof buildVendorDisputeEmail>;
  } {
    const valid = verifyTwilioSignature(
      params.authToken,
      params.webhookUrl,
      params.body,
      params.signatureHeader
    );
    if (!valid) {
      return { statusCode: 401 };
    }
    if (this.processedSids.has(params.body.MessageSid)) {
      return { statusCode: 200, duplicate: true };
    }
    this.processedSids.add(params.body.MessageSid);

    const session = this.sessions.get(params.body.From);
    const trimmed = params.body.Body.trim();

    if (trimmed === "1" && session?.disputeActionPayload) {
      const email = buildVendorDisputeEmail(session.disputeActionPayload);
      return {
        statusCode: 200,
        replyText: `Credit request email sent to ${email.to} (you are CC'd). Subject: ${email.subject}`,
        disputeEmailTriggered: email
      };
    }

    if (trimmed === "2" && session) {
      return {
        statusCode: 200,
        replyText: `Yesterday's Overtime Breakdown:\n${session.overtimeBreakdownLines.join("\n")}`
      };
    }

    return {
      statusCode: 200,
      replyText: "Reply 1 to dispute the top price spike, or Reply 2 for yesterday's overtime breakdown."
    };
  }
}

/**
 * Timezone-Aware 07:00 Local Batch Window Matcher (AUD-047, AUD-076):
 * Evaluates whether a location should be included in the current 15-min UTC cron tick
 * without waking sleeping tenant DBs outside their 07:00 local window.
 */
export function isInLocalMorningBriefWindow(
  utcDate: Date,
  ianaTimezone: string,
  targetHour = 7
): boolean {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: ianaTimezone,
    hour12: false,
    hour: "2-digit",
    minute: "2-digit"
  });
  const parts = formatter.formatToParts(utcDate);
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? -1);
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? -1);
  return hour === targetHour && minute < 15;
}

/**
 * Day-1 Partner GPO Rebate Engine (Dining Alliance / Buyers Edge — AUD-029, AUD-079)
 */
export function calculateGpoQuarterlyRebate(params: {
  readonly eligibleSpendMillicents: bigint;
  readonly operatorRebateBps?: number; // Default 200 bps = 2.0%
  readonly platformShareBps?: number;  // Default 50 bps = 0.5% partner rev-share
}): {
  readonly operatorRebateMillicents: bigint;
  readonly platformRevShareMillicents: bigint;
} {
  const opBps = BigInt(params.operatorRebateBps ?? 200);
  const platBps = BigInt(params.platformShareBps ?? 50);
  return {
    operatorRebateMillicents: (params.eligibleSpendMillicents * opBps) / 10_000n,
    platformRevShareMillicents: (params.eligibleSpendMillicents * platBps) / 10_000n
  };
}

/**
 * Par-Based Smart Order Guide Comparing Live Vendor Unit Prices (AUD-030, AUD-080).
 */
export interface OrderGuideQuote {
  readonly vendorId: string;
  readonly vendorName: string;
  readonly unitCostMillicents: bigint;
}

export function buildSmartOrderLine(params: {
  readonly canonicalSkuId: string;
  readonly parLevelMicro: bigint;
  readonly onHandMicro: bigint;
  readonly currentVendorId: string;
  readonly quotes: readonly OrderGuideQuote[];
}): {
  readonly suggestedOrderMicro: bigint;
  readonly bestQuote: OrderGuideQuote;
  readonly estimatedSavingsMillicents: bigint;
} {
  const suggestedOrderMicro =
    params.parLevelMicro > params.onHandMicro ? params.parLevelMicro - params.onHandMicro : 0n;
  const sorted = [...params.quotes].sort((a, b) =>
    a.unitCostMillicents < b.unitCostMillicents ? -1 : a.unitCostMillicents > b.unitCostMillicents ? 1 : 0
  );
  const bestQuote = sorted[0]!;
  const currentQuote = params.quotes.find((q) => q.vendorId === params.currentVendorId) ?? bestQuote;
  const unitSavings =
    currentQuote.unitCostMillicents > bestQuote.unitCostMillicents
      ? currentQuote.unitCostMillicents - bestQuote.unitCostMillicents
      : 0n;
  return {
    suggestedOrderMicro,
    bestQuote,
    estimatedSavingsMillicents: multiplyQtyByPrice(suggestedOrderMicro, unitSavings)
  };
}
