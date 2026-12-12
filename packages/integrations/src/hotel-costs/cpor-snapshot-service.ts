/**
 * CashCall v2.0 — Phase 3 Full Daily Hotel CPOR & Net RevPAR Recompute Engine
 *
 * Joins frozen PMS night-audit snapshots with accrued daily OpEx costs
 * (HOUSEKEEPING_LABOR, LINENS_AMENITIES, BREAKFAST_FNB, ROOM_UTILITIES) while
 * strictly excluding CAPEX_PIP, MAINTENANCE_OPEX, surcharges, and unverified invoices.
 *
 * Never substitutes $0 for a missing CPOR category: if any of the 4 buckets has no
 * accrued entries on a given date, it passes `null` to `computeHotelDailyKpis` so
 * `dayState` remains `PARTIAL` and names the exact missing bucket.
 */

import {
  computeHotelDailyKpis,
  computeHotelRollupKpis,
  type HotelDailyKpiResult,
  type HotelRollupKpiResult,
  type HotelRoomAccountingPolicy
} from "@cashcall/domain-accounting";
import type { NormalizedHotelNightAuditRecord } from "../pms/types.js";
import type { DailyCostAccrualEntry } from "./utility-accrual.js";

export interface RecomputedHotelPeriodResult {
  readonly dailySnapshots: readonly HotelDailyKpiResult[];
  readonly rollup: HotelRollupKpiResult;
  readonly totalAccruedOpexCporMillicents: bigint;
  readonly totalAccruedCapexPipMillicents: bigint;
}

export function recomputeHotelDailySnapshotsWithCosts(params: {
  readonly locationId: string;
  readonly nightAudits: readonly NormalizedHotelNightAuditRecord[];
  readonly dailyAccruals: readonly DailyCostAccrualEntry[];
  readonly otaCommissionsByDate?: ReadonlyMap<string, bigint>;
  readonly policy?: Partial<HotelRoomAccountingPolicy>;
}): RecomputedHotelPeriodResult {
  type BucketTotals = {
    housekeeping: bigint | null;
    linens: bigint | null;
    breakfast: bigint | null;
    utilities: bigint | null;
  };

  const byDate = new Map<string, BucketTotals>();
  let totalAccruedOpexCporMillicents = 0n;
  let totalAccruedCapexPipMillicents = 0n;

  for (const a of params.dailyAccruals) {
    if (a.locationId !== params.locationId) continue;

    // Strictly separate CapEx/PIP from daily CPOR — CapEx NEVER enters CPOR!
    if (a.expenseClassification === "CAPEX_PIP" || a.cporBucket === "CAPEX_PIP") {
      totalAccruedCapexPipMillicents += a.accruedMillicents;
      continue;
    }

    // Routine maintenance is OpEx on the monthly P&L, not part of the 4 CPOR room-cost inputs
    if (a.cporBucket === "MAINTENANCE_OPEX") {
      continue;
    }

    totalAccruedOpexCporMillicents += a.accruedMillicents;
    const cur = byDate.get(a.businessDate) ?? {
      housekeeping: null,
      linens: null,
      breakfast: null,
      utilities: null
    };

    switch (a.cporBucket) {
      case "HOUSEKEEPING_LABOR":
        cur.housekeeping = (cur.housekeeping ?? 0n) + a.accruedMillicents;
        break;
      case "LINENS_AMENITIES":
        cur.linens = (cur.linens ?? 0n) + a.accruedMillicents;
        break;
      case "BREAKFAST_FNB":
        cur.breakfast = (cur.breakfast ?? 0n) + a.accruedMillicents;
        break;
      case "ROOM_UTILITIES":
        cur.utilities = (cur.utilities ?? 0n) + a.accruedMillicents;
        break;
    }
    byDate.set(a.businessDate, cur);
  }

  const sortedAudits = [...params.nightAudits].sort((a, b) =>
    a.businessDate.localeCompare(b.businessDate)
  );

  const dailySnapshots: HotelDailyKpiResult[] = sortedAudits.map((na) => {
    const costs = byDate.get(na.businessDate);
    const ota = params.otaCommissionsByDate?.get(na.businessDate) ?? null;

    return computeHotelDailyKpis({
      locationId: params.locationId,
      businessDate: na.businessDate,
      totalPhysicalRooms: na.totalPhysicalRooms,
      outOfOrderRooms: na.outOfOrderRooms,
      paidOccupiedRooms: na.paidOccupiedRooms,
      compRooms: na.compRooms,
      houseUseRooms: na.houseUseRooms,
      roomRevenueMillicents: na.roomRevenueMillicents,
      resortFeesMillicents: na.resortFeesMillicents,
      occupancyTaxMillicents: na.occupancyTaxMillicents,
      nonRoomRevenueMillicents: na.nonRoomRevenueMillicents,
      accruedHousekeepingLaborMillicents: costs?.housekeeping ?? null,
      accruedLinensAmenitiesMillicents: costs?.linens ?? null,
      accruedBreakfastFnbMillicents: costs?.breakfast ?? null,
      accruedRoomUtilitiesMillicents: costs?.utilities ?? null,
      accruedOtaCommissionsMillicents: ota,
      ...(params.policy ? { policy: params.policy } : {})
    });
  });

  const rollup = computeHotelRollupKpis(dailySnapshots);

  return {
    dailySnapshots,
    rollup,
    totalAccruedOpexCporMillicents,
    totalAccruedCapexPipMillicents
  };
}
