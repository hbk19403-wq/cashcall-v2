/**
 * CashCall v2.0 — Restaurant v2 Daily & Roll-Up KPI Engine
 *
 * Extends the core restaurant formulas to enforce all CashCall v2.0 engineering rules:
 *   - Explicit POS connector declarations for tax, tips, voids, and gift-card loads.
 *   - Voids are explicitly subtracted when not already netted by the POS connector.
 *   - Round half-even at the final step; zero denominator returns `null` (never `0`).
 *   - Explicit day states: SYNCED | ZERO_ACTIVITY | CLOSED | UNSYNCED | PARTIAL.
 *   - Missing inputs are named explicitly — NEVER defaulted to estimates or zeros.
 *   - Multi-day / multi-location roll-ups sum underlying amounts and recompute ratios.
 */

import {
  MICRO_UNITS_PER_UNIT,
  computeRatioBpsOrNull,
  divRoundHalfEven
} from "@cashcall/domain-money";
import type { DayDataState } from "./hotel-kpis.js";

export interface PosConnectorSalesFlags {
  /** True if rawPosGrossMillicents includes collected sales tax. */
  readonly rawPosGrossIncludesTax: boolean;
  /** True if rawPosGrossMillicents includes pass-through employee tips. */
  readonly rawPosGrossIncludesTips: boolean;
  /** True if rawPosGrossMillicents already excludes voids (do not double-subtract). */
  readonly rawPosGrossAlreadyNetsVoids: boolean;
  /** True if rawPosGrossMillicents includes gift card loads/activations. */
  readonly rawPosGrossIncludesGiftCardLoads?: boolean;
}

export interface RestaurantNetSalesV2Input {
  readonly locationId: string;
  readonly businessDate: string; // Location business date (YYYY-MM-DD)
  readonly rawPosGrossMillicents: bigint;
  readonly discountsMillicents: bigint;
  readonly compsMillicents: bigint;
  readonly refundsMillicents: bigint;
  readonly voidsMillicents: bigint;
  readonly salesTaxMillicents: bigint;
  readonly tipsLiabilityMillicents: bigint;
  readonly giftCardLoadsMillicents: bigint;
  readonly cateringNetMillicents?: bigint;
  readonly deliveryGrossMillicents: bigint;
  readonly deliveryCommMillicents: bigint;
  readonly deliveryPromoMillicents: bigint;
  readonly deliveryAdjustmentsMillicents?: bigint;
  readonly connectorFlags: PosConnectorSalesFlags;
}

export interface RestaurantNetSalesV2Result {
  readonly normalizedPosGrossMillicents: bigint;
  readonly netPosSalesMillicents: bigint;
  readonly netDeliverySalesMillicents: bigint;
  readonly trueNetSalesMillicents: bigint;
  readonly subtractedVoidsMillicents: bigint;
  readonly excludedPassThroughLiabilitiesMillicents: bigint;
}

/**
 * Restaurant Net Sales v2:
 * Excludes sales tax, pass-through tips, and gift-card loads (stripping them from gross
 * whenever the POS connector declares them included), and subtracts discounts, comps,
 * refunds, and voids (unless already netted by the POS connector).
 */
export function computeRestaurantNetSalesV2(
  input: RestaurantNetSalesV2Input
): RestaurantNetSalesV2Result {
  let normalizedPosGrossMillicents = input.rawPosGrossMillicents;
  if (input.connectorFlags.rawPosGrossIncludesTax) {
    normalizedPosGrossMillicents -= input.salesTaxMillicents;
  }
  if (input.connectorFlags.rawPosGrossIncludesTips) {
    normalizedPosGrossMillicents -= input.tipsLiabilityMillicents;
  }
  if (input.connectorFlags.rawPosGrossIncludesGiftCardLoads) {
    normalizedPosGrossMillicents -= input.giftCardLoadsMillicents;
  }

  const subtractedVoidsMillicents = input.connectorFlags.rawPosGrossAlreadyNetsVoids
    ? 0n
    : input.voidsMillicents;

  const netPosSalesMillicents =
    normalizedPosGrossMillicents -
    input.discountsMillicents -
    input.compsMillicents -
    input.refundsMillicents -
    subtractedVoidsMillicents +
    (input.cateringNetMillicents ?? 0n);

  const netDeliverySalesMillicents =
    input.deliveryGrossMillicents -
    input.deliveryCommMillicents -
    input.deliveryPromoMillicents -
    (input.deliveryAdjustmentsMillicents ?? 0n);

  return {
    normalizedPosGrossMillicents,
    netPosSalesMillicents,
    netDeliverySalesMillicents,
    trueNetSalesMillicents: netPosSalesMillicents + netDeliverySalesMillicents,
    subtractedVoidsMillicents,
    excludedPassThroughLiabilitiesMillicents:
      input.salesTaxMillicents + input.tipsLiabilityMillicents + input.giftCardLoadsMillicents
  };
}

export interface RestaurantDailyKpiV2Input {
  readonly locationId: string;
  readonly businessDate: string;
  readonly isClosedDay?: boolean;
  readonly isSynced?: boolean;
  readonly trueNetSalesMillicents: bigint | null;
  /** Daily food/supply COGS (or rolling 7d implied share for the day) — null if invoice/inventory feed missing. */
  readonly foodCostMillicents: bigint | null;
  /** Trailing 7-day verified net food purchases (headline rolling 7-day ratio numerator). */
  readonly rolling7dFoodPurchasesMillicents?: bigint | null;
  /** Trailing 7-day true net sales (headline rolling 7-day ratio denominator). */
  readonly rolling7dTrueNetSalesMillicents?: bigint | null;
  readonly burdenedLaborMillicents: bigint | null;
  readonly dailyOverheadMillicents: bigint | null;
  readonly totalHoursMicro: bigint | null;
}

export interface RestaurantDailyKpiV2Result {
  readonly vertical: "RESTAURANT";
  readonly locationId: string;
  readonly businessDate: string;
  readonly dayState: DayDataState;
  readonly missingInputs: readonly string[];
  readonly trueNetSalesMillicents: bigint | null;
  readonly foodCostMillicents: bigint | null;
  readonly burdenedLaborMillicents: bigint | null;
  readonly dailyOverheadMillicents: bigint | null;
  readonly primeCostMillicents: bigint | null;
  readonly operatingProfitMillicents: bigint | null;
  readonly totalHoursMicro: bigint | null;
  /** Daily food cost % (bps, half-even), null on missing input or $0 sales. */
  readonly foodCostBps: number | null;
  /** Rolling 7-day headline food cost % (bps, half-even), null if 7d window missing or $0 sales. */
  readonly rolling7dFoodCostBps: number | null;
  readonly laborCostBps: number | null;
  readonly primeCostBps: number | null;
  readonly operatingMarginBps: number | null;
  /** Sales Per Man-Hour in millicents, null if hours === 0 or missing. */
  readonly spmhMillicents: bigint | null;
}

export function computeRestaurantDailyKpisV2(
  input: RestaurantDailyKpiV2Input
): RestaurantDailyKpiV2Result {
  if (input.isClosedDay) {
    return {
      vertical: "RESTAURANT",
      locationId: input.locationId,
      businessDate: input.businessDate,
      dayState: "CLOSED",
      missingInputs: [],
      trueNetSalesMillicents: null,
      foodCostMillicents: null,
      burdenedLaborMillicents: null,
      dailyOverheadMillicents: null,
      primeCostMillicents: null,
      operatingProfitMillicents: null,
      totalHoursMicro: null,
      foodCostBps: null,
      rolling7dFoodCostBps: null,
      laborCostBps: null,
      primeCostBps: null,
      operatingMarginBps: null,
      spmhMillicents: null
    };
  }

  const allMissing =
    input.trueNetSalesMillicents === null &&
    input.foodCostMillicents === null &&
    input.burdenedLaborMillicents === null &&
    input.dailyOverheadMillicents === null;

  if (input.isSynced === false || allMissing) {
    return {
      vertical: "RESTAURANT",
      locationId: input.locationId,
      businessDate: input.businessDate,
      dayState: "UNSYNCED",
      missingInputs: ["pos_sales", "food_cogs", "payroll_labor", "overhead_allocation"],
      trueNetSalesMillicents: null,
      foodCostMillicents: null,
      burdenedLaborMillicents: null,
      dailyOverheadMillicents: null,
      primeCostMillicents: null,
      operatingProfitMillicents: null,
      totalHoursMicro: null,
      foodCostBps: null,
      rolling7dFoodCostBps: null,
      laborCostBps: null,
      primeCostBps: null,
      operatingMarginBps: null,
      spmhMillicents: null
    };
  }

  const missingInputs: string[] = [];
  if (input.trueNetSalesMillicents === null) missingInputs.push("pos_sales");
  if (input.foodCostMillicents === null) missingInputs.push("food_cogs");
  if (input.burdenedLaborMillicents === null) missingInputs.push("payroll_labor");
  if (input.dailyOverheadMillicents === null) missingInputs.push("overhead_allocation");

  const primeCostMillicents =
    input.foodCostMillicents !== null && input.burdenedLaborMillicents !== null
      ? input.foodCostMillicents + input.burdenedLaborMillicents
      : null;

  const operatingProfitMillicents =
    input.trueNetSalesMillicents !== null &&
    primeCostMillicents !== null &&
    input.dailyOverheadMillicents !== null
      ? input.trueNetSalesMillicents - primeCostMillicents - input.dailyOverheadMillicents
      : null;

  const foodCostBps =
    input.foodCostMillicents !== null && input.trueNetSalesMillicents !== null
      ? computeRatioBpsOrNull(input.foodCostMillicents, input.trueNetSalesMillicents)
      : null;

  const rolling7dFoodCostBps =
    input.rolling7dFoodPurchasesMillicents != null &&
    input.rolling7dTrueNetSalesMillicents != null
      ? computeRatioBpsOrNull(
          input.rolling7dFoodPurchasesMillicents,
          input.rolling7dTrueNetSalesMillicents
        )
      : null;

  const laborCostBps =
    input.burdenedLaborMillicents !== null && input.trueNetSalesMillicents !== null
      ? computeRatioBpsOrNull(input.burdenedLaborMillicents, input.trueNetSalesMillicents)
      : null;

  const primeCostBps =
    primeCostMillicents !== null && input.trueNetSalesMillicents !== null
      ? computeRatioBpsOrNull(primeCostMillicents, input.trueNetSalesMillicents)
      : null;

  const operatingMarginBps =
    operatingProfitMillicents !== null && input.trueNetSalesMillicents !== null
      ? computeRatioBpsOrNull(operatingProfitMillicents, input.trueNetSalesMillicents)
      : null;

  const spmhMillicents =
    input.trueNetSalesMillicents !== null &&
    input.totalHoursMicro !== null &&
    input.totalHoursMicro > 0n
      ? divRoundHalfEven(
          input.trueNetSalesMillicents * MICRO_UNITS_PER_UNIT,
          input.totalHoursMicro
        )
      : null;

  let dayState: DayDataState;
  if (missingInputs.length > 0) {
    dayState = "PARTIAL";
  } else if (input.trueNetSalesMillicents === 0n) {
    dayState = "ZERO_ACTIVITY";
  } else {
    dayState = "SYNCED";
  }

  return {
    vertical: "RESTAURANT",
    locationId: input.locationId,
    businessDate: input.businessDate,
    dayState,
    missingInputs,
    trueNetSalesMillicents: input.trueNetSalesMillicents,
    foodCostMillicents: input.foodCostMillicents,
    burdenedLaborMillicents: input.burdenedLaborMillicents,
    dailyOverheadMillicents: input.dailyOverheadMillicents,
    primeCostMillicents,
    operatingProfitMillicents,
    totalHoursMicro: input.totalHoursMicro,
    foodCostBps,
    rolling7dFoodCostBps,
    laborCostBps,
    primeCostBps,
    operatingMarginBps,
    spmhMillicents
  };
}

export interface RestaurantRollupKpiResult {
  readonly dayCount: number;
  readonly syncedOrZeroDays: number;
  readonly closedDays: number;
  readonly unsyncedDays: number;
  readonly partialDays: number;
  readonly isPartial: boolean;
  readonly missingInputs: readonly string[];
  readonly totalNetSalesMillicents: bigint;
  readonly totalFoodCostMillicents: bigint | null;
  readonly totalBurdenedLaborMillicents: bigint | null;
  readonly totalOverheadMillicents: bigint | null;
  readonly totalPrimeCostMillicents: bigint | null;
  readonly totalOperatingProfitMillicents: bigint | null;
  readonly totalHoursMicro: bigint | null;
  readonly foodCostBps: number | null;
  readonly laborCostBps: number | null;
  readonly primeCostBps: number | null;
  readonly operatingMarginBps: number | null;
  readonly spmhMillicents: bigint | null;
}

/**
 * Multi-day or multi-store Restaurant Roll-Up:
 * Strictly sums underlying dollar amounts and hours, then recomputes ratios from the sums.
 * NEVER averages daily percentages.
 */
export function computeRestaurantRollupKpis(
  snapshots: readonly RestaurantDailyKpiV2Result[]
): RestaurantRollupKpiResult {
  let syncedOrZeroDays = 0;
  let closedDays = 0;
  let unsyncedDays = 0;
  let partialDays = 0;
  let activeDays = 0;

  let totalNetSalesMillicents = 0n;
  let foodSum = 0n;
  let laborSum = 0n;
  let overheadSum = 0n;
  let hoursSum = 0n;

  let hasAllFood = true;
  let hasAllLabor = true;
  let hasAllOverhead = true;
  let hasAllHours = true;
  const missingSet = new Set<string>();

  for (const snap of snapshots) {
    if (snap.dayState === "CLOSED") {
      closedDays++;
      continue;
    }
    if (snap.dayState === "UNSYNCED") {
      unsyncedDays++;
      for (const m of snap.missingInputs) missingSet.add(m);
      continue;
    }
    if (snap.dayState === "PARTIAL") {
      partialDays++;
      for (const m of snap.missingInputs) missingSet.add(m);
    } else {
      syncedOrZeroDays++;
    }

    if (snap.trueNetSalesMillicents !== null) {
      activeDays++;
      totalNetSalesMillicents += snap.trueNetSalesMillicents;
    } else {
      hasAllFood = false;
      hasAllLabor = false;
      hasAllOverhead = false;
      hasAllHours = false;
    }

    if (snap.foodCostMillicents !== null) foodSum += snap.foodCostMillicents;
    else hasAllFood = false;

    if (snap.burdenedLaborMillicents !== null) laborSum += snap.burdenedLaborMillicents;
    else hasAllLabor = false;

    if (snap.dailyOverheadMillicents !== null) overheadSum += snap.dailyOverheadMillicents;
    else hasAllOverhead = false;

    if (snap.totalHoursMicro !== null) hoursSum += snap.totalHoursMicro;
    else hasAllHours = false;
  }

  const totalFoodCostMillicents = activeDays > 0 && hasAllFood ? foodSum : null;
  const totalBurdenedLaborMillicents = activeDays > 0 && hasAllLabor ? laborSum : null;
  const totalOverheadMillicents = activeDays > 0 && hasAllOverhead ? overheadSum : null;
  const totalHoursMicro = activeDays > 0 && hasAllHours ? hoursSum : null;

  const totalPrimeCostMillicents =
    totalFoodCostMillicents !== null && totalBurdenedLaborMillicents !== null
      ? totalFoodCostMillicents + totalBurdenedLaborMillicents
      : null;

  const totalOperatingProfitMillicents =
    totalPrimeCostMillicents !== null && totalOverheadMillicents !== null
      ? totalNetSalesMillicents - totalPrimeCostMillicents - totalOverheadMillicents
      : null;

  return {
    dayCount: snapshots.length,
    syncedOrZeroDays,
    closedDays,
    unsyncedDays,
    partialDays,
    isPartial: unsyncedDays > 0 || partialDays > 0,
    missingInputs: [...missingSet],
    totalNetSalesMillicents,
    totalFoodCostMillicents,
    totalBurdenedLaborMillicents,
    totalOverheadMillicents,
    totalPrimeCostMillicents,
    totalOperatingProfitMillicents,
    totalHoursMicro,
    foodCostBps:
      totalFoodCostMillicents !== null
        ? computeRatioBpsOrNull(totalFoodCostMillicents, totalNetSalesMillicents)
        : null,
    laborCostBps:
      totalBurdenedLaborMillicents !== null
        ? computeRatioBpsOrNull(totalBurdenedLaborMillicents, totalNetSalesMillicents)
        : null,
    primeCostBps:
      totalPrimeCostMillicents !== null
        ? computeRatioBpsOrNull(totalPrimeCostMillicents, totalNetSalesMillicents)
        : null,
    operatingMarginBps:
      totalOperatingProfitMillicents !== null
        ? computeRatioBpsOrNull(totalOperatingProfitMillicents, totalNetSalesMillicents)
        : null,
    spmhMillicents:
      totalHoursMicro !== null && totalHoursMicro > 0n
        ? divRoundHalfEven(totalNetSalesMillicents * MICRO_UNITS_PER_UNIT, totalHoursMicro)
        : null
  };
}
