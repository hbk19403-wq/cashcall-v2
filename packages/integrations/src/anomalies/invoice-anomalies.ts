/**
 * CashCall v2.0 — Phase 6 Invoice-Line Anomaly Detectors:
 *   1. Normalized Unit-Cost Price Creep & Pack-Size Shrink ("Shrinkflation")
 *   2. Vendor SKU Substitution Upcharge Detection
 *   3. Short-Ship Quantity Variance Detection
 *
 * All calculations use BigInt millicents, micro-units (10^6), round half-even,
 * and strict zero/missing baseline silence.
 */

import {
  computeRatioBpsOrNull,
  divRoundHalfEven,
  formatBpsPercentOrNoData,
  formatMillicentsToUsdOrNoData,
  MICRO_UNITS_PER_UNIT,
  multiplyQtyByPrice,
  parsePackSpec,
  type BaseUom,
  type UomDimension
} from "@cashcall/domain-money";
import { computeMedianBigInt } from "../price-guard-whatsapp-gpo.js";
import type { AnomalyDetectionResult } from "./types.js";

export interface NormalizedCaseUnitCost {
  readonly ok: true;
  readonly baseUom: BaseUom;
  readonly dimension: UomDimension;
  readonly totalBaseQtyMicro: bigint;
  readonly normalizedUnitCostMillicents: bigint;
}

export interface NormalizedCaseFailure {
  readonly ok: false;
  readonly reason: string;
}

/**
 * Normalizes a case/pack price into exact integer millicents per canonical base unit
 * (LB for weight, GAL for volume, EA for count) using round half-even.
 * Uses `catchWeightMicro` when provided for variable-weight protein cases.
 */
export function normalizeCaseToUnitCost(params: {
  readonly casePriceMillicents: bigint;
  readonly packSpecRaw: string;
  readonly catchWeightMicro?: bigint | null;
}): NormalizedCaseUnitCost | NormalizedCaseFailure {
  if (params.casePriceMillicents <= 0n) {
    return { ok: false, reason: "Case price must be strictly positive." };
  }
  const parsed = parsePackSpec(params.packSpecRaw);
  if (!parsed.ok) {
    return { ok: false, reason: parsed.reason };
  }
  const effectiveQtyMicro =
    params.catchWeightMicro !== undefined &&
    params.catchWeightMicro !== null &&
    params.catchWeightMicro > 0n
      ? params.catchWeightMicro
      : parsed.totalBaseQtyMicro;

  if (effectiveQtyMicro <= 0n) {
    return { ok: false, reason: "Normalized base quantity must be positive." };
  }

  const unitCost = divRoundHalfEven(
    params.casePriceMillicents * MICRO_UNITS_PER_UNIT,
    effectiveQtyMicro
  );
  if (unitCost === null) {
    return { ok: false, reason: "Zero base quantity." };
  }

  return {
    ok: true,
    baseUom: parsed.baseUom,
    dimension: parsed.dimension,
    totalBaseQtyMicro: effectiveQtyMicro,
    normalizedUnitCostMillicents: unitCost
  };
}

export interface HistoricalPackObservation {
  readonly casePriceMillicents: bigint;
  readonly packSpecRaw: string;
  readonly catchWeightMicro?: bigint | null;
}

/**
 * Detects BOTH direct unit-price creep (`PRICE_CREEP`) AND silent pack-size shrinkage
 * (`PACK_SIZE_SHRINK` — e.g. same $120 case shrunk from 40 LB to 36 LB = +11.11% / lb!).
 *
 * Guarantees:
 *   - Zero or missing baseline -> `shouldAlert: false` (`NO_VALID_BASELINE`).
 *   - Strict threshold boundary: `varianceBps < thresholdBps` is silent (e.g. 290 bps = 2.9%
 *     does NOT alert when `thresholdBps = 300` = 3.0%).
 *   - Dimension mismatch (e.g. EA vs LB) -> silent (`INCOMPATIBLE_UOM_DIMENSION`).
 */
export function evaluateNormalizedPriceCreep(params: {
  readonly vertical: "RESTAURANT" | "HOTEL";
  readonly businessDate: string;
  readonly referenceKey: string;
  readonly vendorName: string;
  readonly itemLabel: string;
  readonly currentCasePriceMillicents: bigint;
  readonly currentPackSpecRaw: string;
  readonly currentCatchWeightMicro?: bigint | null;
  /** Either historical pack observations OR pre-normalized positive trailing unit costs. */
  readonly historicalObservations?: readonly HistoricalPackObservation[];
  readonly trailingNormalizedUnitCostsMillicents?: readonly bigint[];
  /** Optional weekly base quantity consumed (micro-units) to compute weekly dollar impact. */
  readonly estimatedWeeklyBaseQtyMicro?: bigint;
  readonly thresholdBps?: number; // Default 300 (3.00%)
  readonly minImpactMillicents?: bigint; // Default 0n (configurable e.g. $25 = 2_500_000n)
}): AnomalyDetectionResult {
  const thresholdBps = params.thresholdBps ?? 300;
  const minImpact = params.minImpactMillicents ?? 0n;

  const currentNorm = normalizeCaseToUnitCost({
    casePriceMillicents: params.currentCasePriceMillicents,
    packSpecRaw: params.currentPackSpecRaw,
    ...(params.currentCatchWeightMicro !== undefined
      ? { catchWeightMicro: params.currentCatchWeightMicro }
      : {})
  });
  if (!currentNorm.ok) {
    return {
      shouldAlert: false,
      silenceReason: "UNPARSEABLE_PACK_SPEC",
      currentMetricMillicents: null,
      baselineMetricMillicents: null,
      varianceBps: null
    };
  }

  // Build baseline unit costs strictly from valid positive observations matching dimension
  const baselineUnitCosts: bigint[] = [];
  const baselinePackQtys: bigint[] = [];
  const baselineCasePrices: bigint[] = [];
  let sawIncompatibleDimension = false;

  if (params.historicalObservations && params.historicalObservations.length > 0) {
    for (const obs of params.historicalObservations) {
      const norm = normalizeCaseToUnitCost(obs);
      if (!norm.ok) continue;
      if (norm.dimension !== currentNorm.dimension) {
        sawIncompatibleDimension = true;
        continue;
      }
      if (norm.normalizedUnitCostMillicents > 0n) {
        baselineUnitCosts.push(norm.normalizedUnitCostMillicents);
        baselinePackQtys.push(norm.totalBaseQtyMicro);
        baselineCasePrices.push(obs.casePriceMillicents);
      }
    }
  } else if (params.trailingNormalizedUnitCostsMillicents) {
    for (const cost of params.trailingNormalizedUnitCostsMillicents) {
      if (cost > 0n) baselineUnitCosts.push(cost);
    }
  }

  if (baselineUnitCosts.length === 0) {
    return {
      shouldAlert: false,
      silenceReason: sawIncompatibleDimension
        ? "INCOMPATIBLE_UOM_DIMENSION"
        : "NO_VALID_BASELINE",
      currentMetricMillicents: currentNorm.normalizedUnitCostMillicents,
      baselineMetricMillicents: null,
      varianceBps: null
    };
  }

  const baselineUnitCost = computeMedianBigInt(baselineUnitCosts);
  if (baselineUnitCost <= 0n) {
    return {
      shouldAlert: false,
      silenceReason: "NO_VALID_BASELINE",
      currentMetricMillicents: currentNorm.normalizedUnitCostMillicents,
      baselineMetricMillicents: 0n,
      varianceBps: null
    };
  }

  const deltaPerUnit = currentNorm.normalizedUnitCostMillicents - baselineUnitCost;
  const varianceBps = computeRatioBpsOrNull(deltaPerUnit, baselineUnitCost);

  if (varianceBps === null || varianceBps < thresholdBps) {
    return {
      shouldAlert: false,
      silenceReason: "BELOW_THRESHOLD",
      currentMetricMillicents: currentNorm.normalizedUnitCostMillicents,
      baselineMetricMillicents: baselineUnitCost,
      varianceBps
    };
  }

  const qtyForImpact = params.estimatedWeeklyBaseQtyMicro ?? currentNorm.totalBaseQtyMicro;
  const impactMc = multiplyQtyByPrice(qtyForImpact, deltaPerUnit);
  if (impactMc < minImpact) {
    return {
      shouldAlert: false,
      silenceReason: "BELOW_MIN_IMPACT_FLOOR",
      currentMetricMillicents: currentNorm.normalizedUnitCostMillicents,
      baselineMetricMillicents: baselineUnitCost,
      varianceBps
    };
  }

  // Detect Pack-Size Shrink ("shrinkflation"): base pack weight/volume dropped while case price stayed flat or barely moved
  const medianBaselinePackQty =
    baselinePackQtys.length > 0 ? computeMedianBigInt(baselinePackQtys) : null;
  const medianBaselineCasePrice =
    baselineCasePrices.length > 0 ? computeMedianBigInt(baselineCasePrices) : null;

  const isPackSizeShrink =
    medianBaselinePackQty !== null &&
    currentNorm.totalBaseQtyMicro < medianBaselinePackQty &&
    (medianBaselineCasePrice === null ||
      params.currentCasePriceMillicents <= medianBaselineCasePrice);

  const alertCategory = isPackSizeShrink ? "PACK_SIZE_SHRINK" : "PRICE_CREEP";
  const severity = varianceBps >= 800 || impactMc >= 10_000_000n ? "CRITICAL" : "WARN";

  const curUnitFmt = formatMillicentsToUsdOrNoData(currentNorm.normalizedUnitCostMillicents);
  const baseUnitFmt = formatMillicentsToUsdOrNoData(baselineUnitCost);
  const pctFmt = formatBpsPercentOrNoData(varianceBps, { decimals: 2 });

  const summaryText = isPackSizeShrink
    ? `Pack-size shrink on ${params.itemLabel} (${params.vendorName}): case pack shrank (${params.currentPackSpecRaw}) at ${formatMillicentsToUsdOrNoData(params.currentCasePriceMillicents)}/case, raising normalized cost to ${curUnitFmt}/${currentNorm.baseUom} vs ${baseUnitFmt}/${currentNorm.baseUom} baseline (+${pctFmt}).`
    : `Unit price creep on ${params.itemLabel} (${params.vendorName}): ${curUnitFmt}/${currentNorm.baseUom} vs ${baseUnitFmt}/${currentNorm.baseUom} baseline (+${pctFmt}, est. ${formatMillicentsToUsdOrNoData(impactMc)} impact).`;

  return {
    shouldAlert: true,
    currentMetricMillicents: currentNorm.normalizedUnitCostMillicents,
    baselineMetricMillicents: baselineUnitCost,
    varianceBps,
    alert: {
      vertical: params.vertical,
      businessDate: params.businessDate,
      alertCategory,
      severity,
      referenceKey: params.referenceKey,
      vendorName: params.vendorName,
      itemLabel: params.itemLabel,
      currentMetricMillicents: currentNorm.normalizedUnitCostMillicents,
      baselineMetricMillicents: baselineUnitCost,
      varianceBps,
      estimatedImpactMillicents: impactMc,
      thresholdBps,
      summaryText,
      evidence: {
        baseUom: currentNorm.baseUom,
        currentPackSpec: params.currentPackSpecRaw,
        currentCasePriceUsd: formatMillicentsToUsdOrNoData(params.currentCasePriceMillicents),
        baselineCasePriceUsd: formatMillicentsToUsdOrNoData(medianBaselineCasePrice),
        currentBaseQtyMicro: currentNorm.totalBaseQtyMicro.toString(),
        baselineBaseQtyMicro: medianBaselinePackQty ? medianBaselinePackQty.toString() : null,
        currentUnitCostUsd: curUnitFmt,
        baselineUnitCostUsd: baseUnitFmt,
        variancePct: pctFmt,
        thresholdPct: formatBpsPercentOrNoData(thresholdBps, { decimals: 2 }),
        estimatedImpactUsd: formatMillicentsToUsdOrNoData(impactMc)
      }
    }
  };
}

/**
 * Detects vendor SKU substitution upcharges: when a vendor delivers a different SKU
 * for the same canonical item at a higher normalized unit cost.
 */
export function detectSubstitutionUpcharge(params: {
  readonly vertical: "RESTAURANT" | "HOTEL";
  readonly businessDate: string;
  readonly referenceKey: string;
  readonly vendorName: string;
  readonly itemLabel: string;
  readonly orderedVendorSku: string;
  readonly billedVendorSku: string;
  readonly orderedNormalizedUnitCostMillicents: bigint | null;
  readonly billedNormalizedUnitCostMillicents: bigint;
  readonly billedBaseQtyMicro: bigint;
  readonly baseUom: BaseUom;
  readonly thresholdBps?: number; // Default 300 (3.00%)
}): AnomalyDetectionResult {
  const thresholdBps = params.thresholdBps ?? 300;
  const ordSku = params.orderedVendorSku.trim().toUpperCase();
  const billSku = params.billedVendorSku.trim().toUpperCase();

  if (!ordSku || !billSku || ordSku === billSku) {
    return {
      shouldAlert: false,
      silenceReason: "NO_SUBSTITUTION",
      currentMetricMillicents: params.billedNormalizedUnitCostMillicents,
      baselineMetricMillicents: params.orderedNormalizedUnitCostMillicents,
      varianceBps: null
    };
  }

  if (
    params.orderedNormalizedUnitCostMillicents === null ||
    params.orderedNormalizedUnitCostMillicents <= 0n
  ) {
    return {
      shouldAlert: false,
      silenceReason: "NO_VALID_BASELINE",
      currentMetricMillicents: params.billedNormalizedUnitCostMillicents,
      baselineMetricMillicents: params.orderedNormalizedUnitCostMillicents,
      varianceBps: null
    };
  }

  const delta = params.billedNormalizedUnitCostMillicents - params.orderedNormalizedUnitCostMillicents;
  const varianceBps = computeRatioBpsOrNull(delta, params.orderedNormalizedUnitCostMillicents);
  if (varianceBps === null || varianceBps < thresholdBps) {
    return {
      shouldAlert: false,
      silenceReason: "BELOW_THRESHOLD",
      currentMetricMillicents: params.billedNormalizedUnitCostMillicents,
      baselineMetricMillicents: params.orderedNormalizedUnitCostMillicents,
      varianceBps
    };
  }

  const overchargeMc = multiplyQtyByPrice(params.billedBaseQtyMicro, delta);
  const pctFmt = formatBpsPercentOrNoData(varianceBps, { decimals: 2 });

  return {
    shouldAlert: true,
    currentMetricMillicents: params.billedNormalizedUnitCostMillicents,
    baselineMetricMillicents: params.orderedNormalizedUnitCostMillicents,
    varianceBps,
    alert: {
      vertical: params.vertical,
      businessDate: params.businessDate,
      alertCategory: "SUBSTITUTION_UPCHARGE",
      severity: varianceBps >= 1000 || overchargeMc >= 5_000_000n ? "CRITICAL" : "WARN",
      referenceKey: params.referenceKey,
      vendorName: params.vendorName,
      itemLabel: params.itemLabel,
      currentMetricMillicents: params.billedNormalizedUnitCostMillicents,
      baselineMetricMillicents: params.orderedNormalizedUnitCostMillicents,
      varianceBps,
      estimatedImpactMillicents: overchargeMc,
      thresholdBps,
      summaryText: `Substitution upcharge on ${params.itemLabel} (${params.vendorName}): substituted SKU ${billSku} for ordered ${ordSku} (+${pctFmt} / ${params.baseUom}, +${formatMillicentsToUsdOrNoData(overchargeMc)}).`,
      evidence: {
        orderedVendorSku: ordSku,
        billedVendorSku: billSku,
        baseUom: params.baseUom,
        orderedUnitCostUsd: formatMillicentsToUsdOrNoData(params.orderedNormalizedUnitCostMillicents),
        billedUnitCostUsd: formatMillicentsToUsdOrNoData(params.billedNormalizedUnitCostMillicents),
        variancePct: pctFmt,
        upchargeUsd: formatMillicentsToUsdOrNoData(overchargeMc)
      }
    }
  };
}

/**
 * Detects short-shipped deliveries where billed quantity exceeds received quantity
 * (or receiving clerk marked shorted units on delivery check-in).
 */
export function detectShortShipAnomaly(params: {
  readonly vertical: "RESTAURANT" | "HOTEL";
  readonly businessDate: string;
  readonly referenceKey: string;
  readonly vendorName: string;
  readonly itemLabel: string;
  readonly billedQtyMicro: bigint;
  readonly receivedQtyMicro: bigint;
  readonly unitPriceMillicents: bigint;
}): AnomalyDetectionResult {
  if (params.billedQtyMicro <= 0n || params.unitPriceMillicents <= 0n) {
    return {
      shouldAlert: false,
      silenceReason: "NO_VALID_BASELINE",
      currentMetricMillicents: null,
      baselineMetricMillicents: null,
      varianceBps: null
    };
  }

  const shortedQtyMicro = params.billedQtyMicro - params.receivedQtyMicro;
  if (shortedQtyMicro <= 0n) {
    return {
      shouldAlert: false,
      silenceReason: "NO_SHORT_SHIP",
      currentMetricMillicents: multiplyQtyByPrice(params.receivedQtyMicro, params.unitPriceMillicents),
      baselineMetricMillicents: multiplyQtyByPrice(params.billedQtyMicro, params.unitPriceMillicents),
      varianceBps: 0
    };
  }

  const billedExt = multiplyQtyByPrice(params.billedQtyMicro, params.unitPriceMillicents);
  const receivedExt = multiplyQtyByPrice(params.receivedQtyMicro, params.unitPriceMillicents);
  const claimableShortPay = multiplyQtyByPrice(shortedQtyMicro, params.unitPriceMillicents);
  const shortPctBps = computeRatioBpsOrNull(shortedQtyMicro, params.billedQtyMicro);

  return {
    shouldAlert: true,
    currentMetricMillicents: receivedExt,
    baselineMetricMillicents: billedExt,
    varianceBps: shortPctBps,
    alert: {
      vertical: params.vertical,
      businessDate: params.businessDate,
      alertCategory: "SHORT_SHIP",
      severity: claimableShortPay >= 5_000_000n ? "CRITICAL" : "WARN",
      referenceKey: params.referenceKey,
      vendorName: params.vendorName,
      itemLabel: params.itemLabel,
      currentMetricMillicents: receivedExt,
      baselineMetricMillicents: billedExt,
      varianceBps: shortPctBps,
      estimatedImpactMillicents: claimableShortPay,
      thresholdBps: null,
      summaryText: `Short-ship detected on ${params.itemLabel} (${params.vendorName}): billed ${formatMillicentsToUsdOrNoData(billedExt)}, received ${formatMillicentsToUsdOrNoData(receivedExt)} — ${formatMillicentsToUsdOrNoData(claimableShortPay)} short-pay credit due.`,
      evidence: {
        billedQtyMicro: params.billedQtyMicro.toString(),
        receivedQtyMicro: params.receivedQtyMicro.toString(),
        shortedQtyMicro: shortedQtyMicro.toString(),
        unitPriceUsd: formatMillicentsToUsdOrNoData(params.unitPriceMillicents),
        billedTotalUsd: formatMillicentsToUsdOrNoData(billedExt),
        receivedTotalUsd: formatMillicentsToUsdOrNoData(receivedExt),
        claimableCreditUsd: formatMillicentsToUsdOrNoData(claimableShortPay)
      }
    }
  };
}
