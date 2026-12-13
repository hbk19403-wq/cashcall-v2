/**
 * CashCall v2.0 — Phase 6 Hotel Utility-per-Occupied-Room Spike &
 * Dual-Vertical Labor Overtime Drift Detectors.
 *
 * Engineering Rules enforced:
 *   - Integer minor units (BigInt millicents), round half-even, zero floats.
 *   - Zero denominator (0 occupied rooms or 0 worked minutes) -> silent, null metric.
 *   - Zero or missing trailing baseline -> silent (`NO_VALID_BASELINE`).
 */

import {
  computeRatioBpsOrNull,
  divRoundHalfEven,
  formatBpsPercentOrNoData,
  formatMillicentsToUsdOrNoData
} from "@cashcall/domain-money";
import { computeMedianBigInt } from "../price-guard-whatsapp-gpo.js";
import type { AnomalyDetectionResult } from "./types.js";

export interface DailyUtilityObservation {
  readonly businessDate: string;
  readonly accruedUtilityMillicents: bigint;
  readonly occupiedRooms: number;
}

/**
 * Normalizes hotel water, sewer, electric, or gas spend per occupied room and alerts
 * when cost per occupied room spikes above the property's trailing median baseline.
 * Surfaces hidden plumbing leaks, stuck PTACs, and HVAC runaways before month-end.
 */
export function detectUtilityPerOccupiedRoomSpike(params: {
  readonly businessDate: string;
  readonly referenceKey: string;
  readonly utilityLabel: string; // e.g. "Water / Sewer" or "Electric / HVAC"
  readonly currentAccruedUtilityMillicents: bigint;
  readonly currentOccupiedRooms: number;
  readonly trailingObservations: readonly DailyUtilityObservation[];
  readonly thresholdBps?: number; // Default 1500 (15.00%)
}): AnomalyDetectionResult {
  const thresholdBps = params.thresholdBps ?? 1500;

  if (params.currentOccupiedRooms <= 0) {
    return {
      shouldAlert: false,
      silenceReason: "ZERO_OCCUPIED_ROOMS",
      currentMetricMillicents: null,
      baselineMetricMillicents: null,
      varianceBps: null
    };
  }

  const currentPerOccRoom = divRoundHalfEven(
    params.currentAccruedUtilityMillicents,
    BigInt(params.currentOccupiedRooms)
  );
  if (currentPerOccRoom === null) {
    return {
      shouldAlert: false,
      silenceReason: "ZERO_OCCUPIED_ROOMS",
      currentMetricMillicents: null,
      baselineMetricMillicents: null,
      varianceBps: null
    };
  }

  const trailingRates: bigint[] = [];
  for (const obs of params.trailingObservations) {
    if (obs.occupiedRooms <= 0 || obs.accruedUtilityMillicents <= 0n) continue;
    const rate = divRoundHalfEven(obs.accruedUtilityMillicents, BigInt(obs.occupiedRooms));
    if (rate !== null && rate > 0n) trailingRates.push(rate);
  }

  if (trailingRates.length === 0) {
    return {
      shouldAlert: false,
      silenceReason: "NO_VALID_BASELINE",
      currentMetricMillicents: currentPerOccRoom,
      baselineMetricMillicents: null,
      varianceBps: null
    };
  }

  const baselinePerOccRoom = computeMedianBigInt(trailingRates);
  if (baselinePerOccRoom <= 0n) {
    return {
      shouldAlert: false,
      silenceReason: "NO_VALID_BASELINE",
      currentMetricMillicents: currentPerOccRoom,
      baselineMetricMillicents: 0n,
      varianceBps: null
    };
  }

  const deltaPerRoom = currentPerOccRoom - baselinePerOccRoom;
  const varianceBps = computeRatioBpsOrNull(deltaPerRoom, baselinePerOccRoom);

  if (varianceBps === null || varianceBps < thresholdBps) {
    return {
      shouldAlert: false,
      silenceReason: "BELOW_THRESHOLD",
      currentMetricMillicents: currentPerOccRoom,
      baselineMetricMillicents: baselinePerOccRoom,
      varianceBps
    };
  }

  const excessCostDay = deltaPerRoom * BigInt(params.currentOccupiedRooms);
  const pctFmt = formatBpsPercentOrNoData(varianceBps, { decimals: 2 });

  return {
    shouldAlert: true,
    currentMetricMillicents: currentPerOccRoom,
    baselineMetricMillicents: baselinePerOccRoom,
    varianceBps,
    alert: {
      vertical: "HOTEL",
      businessDate: params.businessDate,
      alertCategory: "UTILITY_PER_OCC_ROOM_SPIKE",
      severity: varianceBps >= 2500 || excessCostDay >= 5_000_000n ? "CRITICAL" : "WARN",
      referenceKey: params.referenceKey,
      vendorName: null,
      itemLabel: `${params.utilityLabel} ($/Occupied Room)`,
      currentMetricMillicents: currentPerOccRoom,
      baselineMetricMillicents: baselinePerOccRoom,
      varianceBps,
      estimatedImpactMillicents: excessCostDay,
      thresholdBps,
      summaryText: `${params.utilityLabel} spike on ${params.businessDate}: ${formatMillicentsToUsdOrNoData(currentPerOccRoom)}/occ room vs ${formatMillicentsToUsdOrNoData(baselinePerOccRoom)}/occ room baseline (+${pctFmt}, +${formatMillicentsToUsdOrNoData(excessCostDay)} excess across ${params.currentOccupiedRooms} rooms).`,
      evidence: {
        utilityLabel: params.utilityLabel,
        occupiedRooms: params.currentOccupiedRooms,
        currentDailyUtilityUsd: formatMillicentsToUsdOrNoData(params.currentAccruedUtilityMillicents),
        currentPerOccRoomUsd: formatMillicentsToUsdOrNoData(currentPerOccRoom),
        baselinePerOccRoomUsd: formatMillicentsToUsdOrNoData(baselinePerOccRoom),
        variancePct: pctFmt,
        excessDailyCostUsd: formatMillicentsToUsdOrNoData(excessCostDay),
        trailingSampleDays: trailingRates.length
      }
    }
  };
}

export interface DailyLaborOtObservation {
  readonly businessDate: string;
  readonly totalWorkedMinutes: number;
  readonly overtimeMinutes: number;
  readonly overtimeCostMillicents: bigint;
}

/**
 * Detects labor overtime drift for BOTH Restaurant kitchen/FOH and Hotel housekeeping
 * by comparing today's overtime share of worked minutes against the location's trailing
 * positive baseline OT share.
 *
 * Guarantees:
 *   - Zero worked minutes -> silent (`ZERO_WORKED_MINUTES`).
 *   - Missing or zero trailing baseline OT share -> silent (`NO_VALID_BASELINE`).
 *   - Strict threshold boundary: `varianceBps < thresholdBps` is silent.
 */
export function detectLaborOvertimeDrift(params: {
  readonly vertical: "RESTAURANT" | "HOTEL";
  readonly businessDate: string;
  readonly referenceKey: string;
  readonly departmentLabel: string; // e.g. "Kitchen / BOH" or "Housekeeping"
  readonly currentTotalWorkedMinutes: number;
  readonly currentOvertimeMinutes: number;
  readonly currentOvertimeCostMillicents: bigint;
  readonly trailingObservations: readonly DailyLaborOtObservation[];
  /** Relative % increase in OT share above trailing median OT share (default 1500 = +15.0%). */
  readonly thresholdBps?: number;
}): AnomalyDetectionResult {
  const thresholdBps = params.thresholdBps ?? 1500;

  if (params.currentTotalWorkedMinutes <= 0) {
    return {
      shouldAlert: false,
      silenceReason: "ZERO_WORKED_MINUTES",
      currentMetricMillicents: null,
      baselineMetricMillicents: null,
      varianceBps: null
    };
  }

  const currentOtShareBps = computeRatioBpsOrNull(
    BigInt(params.currentOvertimeMinutes),
    BigInt(params.currentTotalWorkedMinutes)
  );
  if (currentOtShareBps === null) {
    return {
      shouldAlert: false,
      silenceReason: "ZERO_WORKED_MINUTES",
      currentMetricMillicents: null,
      baselineMetricMillicents: null,
      varianceBps: null
    };
  }

  const trailingOtShares: bigint[] = [];
  const trailingOtCosts: bigint[] = [];
  for (const obs of params.trailingObservations) {
    if (obs.totalWorkedMinutes <= 0 || obs.overtimeMinutes <= 0) continue;
    const share = computeRatioBpsOrNull(
      BigInt(obs.overtimeMinutes),
      BigInt(obs.totalWorkedMinutes)
    );
    if (share !== null && share > 0) {
      trailingOtShares.push(BigInt(share));
      if (obs.overtimeCostMillicents > 0n) {
        trailingOtCosts.push(obs.overtimeCostMillicents);
      }
    }
  }

  if (trailingOtShares.length === 0) {
    return {
      shouldAlert: false,
      silenceReason: "NO_VALID_BASELINE",
      currentMetricMillicents: params.currentOvertimeCostMillicents,
      baselineMetricMillicents: null,
      varianceBps: null
    };
  }

  const baselineOtShareBps = computeMedianBigInt(trailingOtShares);
  if (baselineOtShareBps <= 0n) {
    return {
      shouldAlert: false,
      silenceReason: "NO_VALID_BASELINE",
      currentMetricMillicents: params.currentOvertimeCostMillicents,
      baselineMetricMillicents: 0n,
      varianceBps: null
    };
  }

  const baselineOtCostMc =
    trailingOtCosts.length > 0 ? computeMedianBigInt(trailingOtCosts) : 0n;

  const varianceBps = computeRatioBpsOrNull(
    BigInt(currentOtShareBps) - baselineOtShareBps,
    baselineOtShareBps
  );

  if (varianceBps === null || varianceBps < thresholdBps) {
    return {
      shouldAlert: false,
      silenceReason: "BELOW_THRESHOLD",
      currentMetricMillicents: params.currentOvertimeCostMillicents,
      baselineMetricMillicents: baselineOtCostMc,
      varianceBps
    };
  }

  const excessOtCost =
    params.currentOvertimeCostMillicents > baselineOtCostMc
      ? params.currentOvertimeCostMillicents - baselineOtCostMc
      : params.currentOvertimeCostMillicents;
  const pctFmt = formatBpsPercentOrNoData(varianceBps, { decimals: 2 });

  return {
    shouldAlert: true,
    currentMetricMillicents: params.currentOvertimeCostMillicents,
    baselineMetricMillicents: baselineOtCostMc,
    varianceBps,
    alert: {
      vertical: params.vertical,
      businessDate: params.businessDate,
      alertCategory: "LABOR_OVERTIME_DRIFT",
      severity: varianceBps >= 3000 || excessOtCost >= 10_000_000n ? "CRITICAL" : "WARN",
      referenceKey: params.referenceKey,
      vendorName: null,
      itemLabel: `${params.departmentLabel} Overtime Drift`,
      currentMetricMillicents: params.currentOvertimeCostMillicents,
      baselineMetricMillicents: baselineOtCostMc,
      varianceBps,
      estimatedImpactMillicents: excessOtCost,
      thresholdBps,
      summaryText: `${params.departmentLabel} overtime drift on ${params.businessDate}: OT share rose to ${formatBpsPercentOrNoData(currentOtShareBps, { decimals: 2 })} vs ${formatBpsPercentOrNoData(Number(baselineOtShareBps), { decimals: 2 })} baseline (+${pctFmt} relative, ${params.currentOvertimeMinutes} OT min).`,
      evidence: {
        departmentLabel: params.departmentLabel,
        currentWorkedMinutes: params.currentTotalWorkedMinutes,
        currentOvertimeMinutes: params.currentOvertimeMinutes,
        currentOtSharePct: formatBpsPercentOrNoData(currentOtShareBps, { decimals: 2 }),
        baselineOtSharePct: formatBpsPercentOrNoData(Number(baselineOtShareBps), { decimals: 2 }),
        relativeDriftPct: pctFmt,
        currentOvertimeCostUsd: formatMillicentsToUsdOrNoData(params.currentOvertimeCostMillicents),
        baselineOvertimeCostUsd: formatMillicentsToUsdOrNoData(baselineOtCostMc),
        excessOvertimeCostUsd: formatMillicentsToUsdOrNoData(excessOtCost)
      }
    }
  };
}
