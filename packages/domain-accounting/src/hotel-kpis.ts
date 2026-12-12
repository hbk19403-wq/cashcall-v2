/**
 * CashCall v2.0 — Hotels & Motels Daily KPI Engine, Roll-Ups,
 * Housekeeping Minutes-per-Room & Service-Period Accrual Primitives
 *
 * Engineering Rules enforced here:
 *   - Integer minor units (BigInt millicents, 1 USD = 100,000) end-to-end; zero floats.
 *   - Round half-even (banker's rounding) ONLY at the final step.
 *   - Zero denominator -> `null` (never `0`).
 *   - Explicit day states: SYNCED | ZERO_ACTIVITY | CLOSED | UNSYNCED | PARTIAL.
 *   - Missing inputs are NEVER replaced with estimates, defaults, or zeros;
 *     results are marked PARTIAL and every missing input is named explicitly.
 *   - Roll-ups sum underlying numerators & denominators and recompute ratios;
 *     percentages/averages are NEVER averaged.
 */

import {
  MILLICENTS_PER_CENT,
  allocateLargestRemainder,
  computeRatioBpsOrNull,
  divRoundHalfEven,
  sumBigInts
} from "@cashcall/domain-money";

export type LocationVertical = "RESTAURANT" | "HOTEL";

export type DayDataState =
  | "SYNCED"
  | "ZERO_ACTIVITY"
  | "CLOSED"
  | "UNSYNCED"
  | "PARTIAL";

export interface HotelRoomAccountingPolicy {
  /** Include complimentary rooms in Occupied Rooms? Default false (USALI 12th Ed. paid occupancy). */
  readonly compRoomsInOccupancy: boolean;
  /** Subtract house-use rooms from Available Rooms? Default false. */
  readonly houseUseReducesAvailable: boolean;
  /** Include resort/amenity fees in Room Revenue? Default false. */
  readonly includeResortFeesInRoomRev: boolean;
}

export const DEFAULT_HOTEL_ROOM_POLICY: HotelRoomAccountingPolicy = {
  compRoomsInOccupancy: false,
  houseUseReducesAvailable: false,
  includeResortFeesInRoomRev: false
};

export interface HotelDailyKpiInput {
  readonly locationId: string;
  /** PMS night-audit business date (YYYY-MM-DD). Never UTC-derived. */
  readonly businessDate: string;
  /** True when the property was intentionally closed (seasonal closure, renovation shutdown). */
  readonly isClosedDay?: boolean;
  /** False when PMS night-audit data has not yet been imported/synced for this business date. */
  readonly isSynced?: boolean;
  readonly totalPhysicalRooms: number | null;
  readonly outOfOrderRooms: number | null;
  readonly paidOccupiedRooms: number | null;
  readonly compRooms?: number | null;
  readonly houseUseRooms?: number | null;
  /** Pure room revenue excluding occupancy taxes and non-room F&B/parking/pet revenue. */
  readonly roomRevenueMillicents: bigint | null;
  readonly resortFeesMillicents?: bigint | null;
  readonly occupancyTaxMillicents?: bigint | null;
  readonly nonRoomRevenueMillicents?: bigint | null;
  /** Daily accrued CPOR cost inputs (monthly bills & bi-weekly payroll must be accrued first). */
  readonly accruedHousekeepingLaborMillicents: bigint | null;
  readonly accruedLinensAmenitiesMillicents: bigint | null;
  readonly accruedBreakfastFnbMillicents: bigint | null;
  readonly accruedRoomUtilitiesMillicents: bigint | null;
  /** Optional OTA commissions accrued for this night-audit date (used for Post-OTA Net RevPAR). */
  readonly accruedOtaCommissionsMillicents?: bigint | null;
  readonly policy?: Partial<HotelRoomAccountingPolicy>;
}

export interface HotelDailyKpiResult {
  readonly vertical: "HOTEL";
  readonly locationId: string;
  readonly businessDate: string;
  readonly dayState: DayDataState;
  readonly policy: HotelRoomAccountingPolicy;
  readonly missingInputs: readonly string[];
  readonly optionalMissingInputs: readonly string[];
  readonly totalPhysicalRooms: number | null;
  readonly outOfOrderRooms: number | null;
  readonly availableRooms: number | null;
  readonly occupiedRooms: number | null;
  readonly effectiveRoomRevenueMillicents: bigint | null;
  readonly totalCporCostMillicents: bigint | null;
  readonly accruedOtaCommissionsMillicents: bigint | null;
  /** Occupancy % in integer basis points (7500 = 75.00%), null when availableRooms === 0 or missing. */
  readonly occupancyBps: number | null;
  /** ADR = Room Revenue / Occupied Rooms (millicents, half-even), null when occupiedRooms === 0 or missing. */
  readonly adrMillicents: bigint | null;
  /** RevPAR = Room Revenue / Available Rooms (millicents, half-even), null when availableRooms === 0 or missing. */
  readonly revparMillicents: bigint | null;
  /** CPOR = (Housekeeping + Linens/Amenities + Breakfast/F&B + Room Utilities) / Occupied Rooms. */
  readonly cporMillicents: bigint | null;
  /**
   * Operating Net RevPAR = RevPAR - (CPOR * Occupancy %) = (RoomRev - DirectRoomCosts) / AvailableRooms.
   * Computed in a single final half-even division to prevent intermediate rounding drift.
   */
  readonly netRevparOperatingMillicents: bigint | null;
  /**
   * Post-OTA Net RevPAR = Operating Net RevPAR - (OTA Commissions / AvailableRooms)
   * = (RoomRev - DirectRoomCosts - OtaCommissions) / AvailableRooms.
   * Null when OTA commission data is not provided (never assumed $0).
   */
  readonly netRevparPostOtaMillicents: bigint | null;
}

function assertNonNegativeInteger(value: number, fieldName: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`INVALID_NON_NEGATIVE_INTEGER_${fieldName.toUpperCase()}: ${value}`);
  }
}

/**
 * Pure server-side computation of all 5 daily Hotel KPIs (Occupancy, ADR, RevPAR, CPOR, Net RevPAR).
 */
export function computeHotelDailyKpis(input: HotelDailyKpiInput): HotelDailyKpiResult {
  const policy: HotelRoomAccountingPolicy = {
    compRoomsInOccupancy:
      input.policy?.compRoomsInOccupancy ?? DEFAULT_HOTEL_ROOM_POLICY.compRoomsInOccupancy,
    houseUseReducesAvailable:
      input.policy?.houseUseReducesAvailable ??
      DEFAULT_HOTEL_ROOM_POLICY.houseUseReducesAvailable,
    includeResortFeesInRoomRev:
      input.policy?.includeResortFeesInRoomRev ??
      DEFAULT_HOTEL_ROOM_POLICY.includeResortFeesInRoomRev
  };

  if (input.isClosedDay) {
    return {
      vertical: "HOTEL",
      locationId: input.locationId,
      businessDate: input.businessDate,
      dayState: "CLOSED",
      policy,
      missingInputs: [],
      optionalMissingInputs: [],
      totalPhysicalRooms: input.totalPhysicalRooms,
      outOfOrderRooms: input.outOfOrderRooms,
      availableRooms: null,
      occupiedRooms: null,
      effectiveRoomRevenueMillicents: null,
      totalCporCostMillicents: null,
      accruedOtaCommissionsMillicents: null,
      occupancyBps: null,
      adrMillicents: null,
      revparMillicents: null,
      cporMillicents: null,
      netRevparOperatingMillicents: null,
      netRevparPostOtaMillicents: null
    };
  }

  const allPmsMissing =
    input.totalPhysicalRooms === null &&
    input.outOfOrderRooms === null &&
    input.paidOccupiedRooms === null &&
    input.roomRevenueMillicents === null;

  if (input.isSynced === false || allPmsMissing) {
    return {
      vertical: "HOTEL",
      locationId: input.locationId,
      businessDate: input.businessDate,
      dayState: "UNSYNCED",
      policy,
      missingInputs: ["pms_night_audit"],
      optionalMissingInputs: [],
      totalPhysicalRooms: null,
      outOfOrderRooms: null,
      availableRooms: null,
      occupiedRooms: null,
      effectiveRoomRevenueMillicents: null,
      totalCporCostMillicents: null,
      accruedOtaCommissionsMillicents: null,
      occupancyBps: null,
      adrMillicents: null,
      revparMillicents: null,
      cporMillicents: null,
      netRevparOperatingMillicents: null,
      netRevparPostOtaMillicents: null
    };
  }

  const missingInputs: string[] = [];
  const optionalMissingInputs: string[] = [];

  if (input.totalPhysicalRooms === null) {
    missingInputs.push("total_physical_rooms");
  } else {
    assertNonNegativeInteger(input.totalPhysicalRooms, "total_physical_rooms");
  }

  if (input.outOfOrderRooms === null) {
    missingInputs.push("out_of_order_rooms");
  } else {
    assertNonNegativeInteger(input.outOfOrderRooms, "out_of_order_rooms");
  }

  if (input.paidOccupiedRooms === null) {
    missingInputs.push("paid_occupied_rooms");
  } else {
    assertNonNegativeInteger(input.paidOccupiedRooms, "paid_occupied_rooms");
  }

  if (input.compRooms !== undefined && input.compRooms !== null) {
    assertNonNegativeInteger(input.compRooms, "comp_rooms");
  } else if (policy.compRoomsInOccupancy) {
    missingInputs.push("comp_rooms");
  }

  if (input.houseUseRooms !== undefined && input.houseUseRooms !== null) {
    assertNonNegativeInteger(input.houseUseRooms, "house_use_rooms");
  } else if (policy.houseUseReducesAvailable) {
    missingInputs.push("house_use_rooms");
  }

  if (input.roomRevenueMillicents === null) {
    missingInputs.push("room_revenue");
  }

  if (policy.includeResortFeesInRoomRev && input.resortFeesMillicents == null) {
    missingInputs.push("resort_fees");
  }

  // Compute Available Rooms = Total - OOO (- HouseUse if configured)
  let availableRooms: number | null = null;
  if (
    input.totalPhysicalRooms !== null &&
    input.outOfOrderRooms !== null &&
    (!policy.houseUseReducesAvailable || input.houseUseRooms != null)
  ) {
    const houseDeduction = policy.houseUseReducesAvailable ? (input.houseUseRooms ?? 0) : 0;
    const avail = input.totalPhysicalRooms - input.outOfOrderRooms - houseDeduction;
    if (avail < 0) {
      throw new RangeError(
        `NEGATIVE_AVAILABLE_ROOMS: total=${input.totalPhysicalRooms}, ooo=${input.outOfOrderRooms}, house=${houseDeduction}`
      );
    }
    availableRooms = avail;
  }

  // Compute Occupied Rooms = Paid (+ Comp if configured)
  let occupiedRooms: number | null = null;
  if (
    input.paidOccupiedRooms !== null &&
    (!policy.compRoomsInOccupancy || input.compRooms != null)
  ) {
    occupiedRooms =
      input.paidOccupiedRooms + (policy.compRoomsInOccupancy ? (input.compRooms ?? 0) : 0);
  }

  // Compute Effective Room Revenue (strictly excluding taxes and non-room revenue)
  let effectiveRoomRevenueMillicents: bigint | null = null;
  if (
    input.roomRevenueMillicents !== null &&
    (!policy.includeResortFeesInRoomRev || input.resortFeesMillicents != null)
  ) {
    effectiveRoomRevenueMillicents =
      input.roomRevenueMillicents +
      (policy.includeResortFeesInRoomRev ? (input.resortFeesMillicents ?? 0n) : 0n);
  }

  // Validate 4 CPOR components — never default a missing cost component to 0
  if (input.accruedHousekeepingLaborMillicents === null) {
    missingInputs.push("housekeeping_labor");
  }
  if (input.accruedLinensAmenitiesMillicents === null) {
    missingInputs.push("linens_and_amenities");
  }
  if (input.accruedBreakfastFnbMillicents === null) {
    missingInputs.push("breakfast_and_fnb");
  }
  if (input.accruedRoomUtilitiesMillicents === null) {
    missingInputs.push("room_utilities");
  }

  const totalCporCostMillicents: bigint | null =
    input.accruedHousekeepingLaborMillicents !== null &&
    input.accruedLinensAmenitiesMillicents !== null &&
    input.accruedBreakfastFnbMillicents !== null &&
    input.accruedRoomUtilitiesMillicents !== null
      ? input.accruedHousekeepingLaborMillicents +
        input.accruedLinensAmenitiesMillicents +
        input.accruedBreakfastFnbMillicents +
        input.accruedRoomUtilitiesMillicents
      : null;

  const accruedOtaCommissionsMillicents = input.accruedOtaCommissionsMillicents ?? null;
  if (accruedOtaCommissionsMillicents === null) {
    optionalMissingInputs.push("ota_commissions");
  }

  // 1. Occupancy % (bps) = Occupied / Available
  const occupancyBps =
    occupiedRooms !== null && availableRooms !== null
      ? computeRatioBpsOrNull(BigInt(occupiedRooms), BigInt(availableRooms))
      : null;

  // 2. ADR = Room Revenue / Occupied Rooms
  const adrMillicents =
    effectiveRoomRevenueMillicents !== null && occupiedRooms !== null
      ? divRoundHalfEven(effectiveRoomRevenueMillicents, BigInt(occupiedRooms))
      : null;

  // 3. RevPAR = Room Revenue / Available Rooms
  const revparMillicents =
    effectiveRoomRevenueMillicents !== null && availableRooms !== null
      ? divRoundHalfEven(effectiveRoomRevenueMillicents, BigInt(availableRooms))
      : null;

  // 4. CPOR = Direct Occupied-Room Costs / Occupied Rooms
  const cporMillicents =
    totalCporCostMillicents !== null && occupiedRooms !== null
      ? divRoundHalfEven(totalCporCostMillicents, BigInt(occupiedRooms))
      : null;

  // 5a. Operating Net RevPAR = RevPAR - (CPOR * Occupancy %) = (RoomRev - DirectCosts) / AvailableRooms
  const netRevparOperatingMillicents =
    effectiveRoomRevenueMillicents !== null &&
    totalCporCostMillicents !== null &&
    availableRooms !== null
      ? divRoundHalfEven(
          effectiveRoomRevenueMillicents - totalCporCostMillicents,
          BigInt(availableRooms)
        )
      : null;

  // 5b. Post-OTA Net RevPAR = (RoomRev - DirectCosts - OTA Commissions) / AvailableRooms
  const netRevparPostOtaMillicents =
    effectiveRoomRevenueMillicents !== null &&
    totalCporCostMillicents !== null &&
    accruedOtaCommissionsMillicents !== null &&
    availableRooms !== null
      ? divRoundHalfEven(
          effectiveRoomRevenueMillicents -
            totalCporCostMillicents -
            accruedOtaCommissionsMillicents,
          BigInt(availableRooms)
        )
      : null;

  let dayState: DayDataState;
  if (missingInputs.length > 0) {
    dayState = "PARTIAL";
  } else if (occupiedRooms === 0 && effectiveRoomRevenueMillicents === 0n) {
    dayState = "ZERO_ACTIVITY";
  } else {
    dayState = "SYNCED";
  }

  return {
    vertical: "HOTEL",
    locationId: input.locationId,
    businessDate: input.businessDate,
    dayState,
    policy,
    missingInputs,
    optionalMissingInputs,
    totalPhysicalRooms: input.totalPhysicalRooms,
    outOfOrderRooms: input.outOfOrderRooms,
    availableRooms,
    occupiedRooms,
    effectiveRoomRevenueMillicents,
    totalCporCostMillicents,
    accruedOtaCommissionsMillicents,
    occupancyBps,
    adrMillicents,
    revparMillicents,
    cporMillicents,
    netRevparOperatingMillicents,
    netRevparPostOtaMillicents
  };
}

export interface HotelRollupKpiResult {
  readonly dayCount: number;
  readonly syncedOrZeroDays: number;
  readonly closedDays: number;
  readonly unsyncedDays: number;
  readonly partialDays: number;
  readonly isPartial: boolean;
  readonly missingInputs: readonly string[];
  readonly totalAvailableRooms: number;
  readonly totalOccupiedRooms: number;
  readonly totalRoomRevenueMillicents: bigint;
  readonly totalCporCostMillicents: bigint | null;
  readonly totalOtaCommissionsMillicents: bigint | null;
  readonly occupancyBps: number | null;
  readonly adrMillicents: bigint | null;
  readonly revparMillicents: bigint | null;
  readonly cporMillicents: bigint | null;
  readonly netRevparOperatingMillicents: bigint | null;
  readonly netRevparPostOtaMillicents: bigint | null;
}

/**
 * Multi-day or multi-property Hotel Roll-Up.
 * Strictly sums underlying room nights and millicent amounts and recomputes every ratio
 * from the summed totals — NEVER averages daily percentages or per-room rates.
 */
export function computeHotelRollupKpis(
  snapshots: readonly HotelDailyKpiResult[]
): HotelRollupKpiResult {
  let syncedOrZeroDays = 0;
  let closedDays = 0;
  let unsyncedDays = 0;
  let partialDays = 0;

  let totalAvailableRooms = 0;
  let totalOccupiedRooms = 0;
  let totalRoomRevenueMillicents = 0n;

  let hasAllCporCosts = true;
  let cporCostSum = 0n;
  let activeDaysWithRooms = 0;

  let hasAllOtaCommissions = true;
  let otaSum = 0n;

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

    if (
      snap.availableRooms !== null &&
      snap.occupiedRooms !== null &&
      snap.effectiveRoomRevenueMillicents !== null
    ) {
      activeDaysWithRooms++;
      totalAvailableRooms += snap.availableRooms;
      totalOccupiedRooms += snap.occupiedRooms;
      totalRoomRevenueMillicents += snap.effectiveRoomRevenueMillicents;

      if (snap.totalCporCostMillicents !== null) {
        cporCostSum += snap.totalCporCostMillicents;
      } else {
        hasAllCporCosts = false;
      }

      if (snap.accruedOtaCommissionsMillicents !== null) {
        otaSum += snap.accruedOtaCommissionsMillicents;
      } else {
        hasAllOtaCommissions = false;
      }
    } else {
      hasAllCporCosts = false;
      hasAllOtaCommissions = false;
    }
  }

  const totalCporCostMillicents =
    activeDaysWithRooms > 0 && hasAllCporCosts ? cporCostSum : null;
  const totalOtaCommissionsMillicents =
    activeDaysWithRooms > 0 && hasAllOtaCommissions ? otaSum : null;

  const availBig = BigInt(totalAvailableRooms);
  const occBig = BigInt(totalOccupiedRooms);

  const occupancyBps = computeRatioBpsOrNull(occBig, availBig);
  const adrMillicents = divRoundHalfEven(totalRoomRevenueMillicents, occBig);
  const revparMillicents = divRoundHalfEven(totalRoomRevenueMillicents, availBig);
  const cporMillicents =
    totalCporCostMillicents !== null
      ? divRoundHalfEven(totalCporCostMillicents, occBig)
      : null;
  const netRevparOperatingMillicents =
    totalCporCostMillicents !== null
      ? divRoundHalfEven(totalRoomRevenueMillicents - totalCporCostMillicents, availBig)
      : null;
  const netRevparPostOtaMillicents =
    totalCporCostMillicents !== null && totalOtaCommissionsMillicents !== null
      ? divRoundHalfEven(
          totalRoomRevenueMillicents -
            totalCporCostMillicents -
            totalOtaCommissionsMillicents,
          availBig
        )
      : null;

  const isPartial = unsyncedDays > 0 || partialDays > 0;

  return {
    dayCount: snapshots.length,
    syncedOrZeroDays,
    closedDays,
    unsyncedDays,
    partialDays,
    isPartial,
    missingInputs: [...missingSet],
    totalAvailableRooms,
    totalOccupiedRooms,
    totalRoomRevenueMillicents,
    totalCporCostMillicents,
    totalOtaCommissionsMillicents,
    occupancyBps,
    adrMillicents,
    revparMillicents,
    cporMillicents,
    netRevparOperatingMillicents,
    netRevparPostOtaMillicents
  };
}

export interface HousekeepingEfficiencyInput {
  readonly checkoutsCount: number;
  readonly stayoversCount: number;
  readonly housekeepingWorkedMinutes: number;
  /** Target minutes per check-out room (default 30 min, typically 25–35 min). */
  readonly targetMinutesPerCheckout?: number;
  /** Target minutes per stayover room (default 15 min). */
  readonly targetMinutesPerStayover?: number;
}

export interface HousekeepingEfficiencyResult {
  readonly totalCleanedRooms: number;
  readonly expectedTotalMinutes: number;
  readonly actualWorkedMinutes: number;
  /** Positive = over budget (excess minutes); negative = faster than standard. */
  readonly varianceMinutes: number;
  /** Average minutes per cleaned room in tenths of a minute (e.g. 325 = 32.5 min), null when 0 rooms. */
  readonly actualMinutesPerRoomTenths: number | null;
  /** Actual minutes per weighted check-out-equivalent room in tenths of a minute, null when expectedTotalMinutes === 0. */
  readonly minutesPerCheckoutEquivalentTenths: number | null;
  /** Variance as integer basis points vs. expected standard (e.g., 1000 = +10.0% over budget), null when expected === 0. */
  readonly varianceBps: number | null;
  /** True strictly when worked minutes exceed expected standard on >0 rooms cleaned. */
  readonly isOverTarget: boolean;
}

/**
 * Pure integer Housekeeping Minutes-per-Room Efficiency Calculator.
 */
export function computeHousekeepingMinutesPerRoom(
  input: HousekeepingEfficiencyInput
): HousekeepingEfficiencyResult {
  assertNonNegativeInteger(input.checkoutsCount, "checkouts_count");
  assertNonNegativeInteger(input.stayoversCount, "stayovers_count");
  assertNonNegativeInteger(input.housekeepingWorkedMinutes, "housekeeping_worked_minutes");

  const targetCheckout = input.targetMinutesPerCheckout ?? 30;
  const targetStayover = input.targetMinutesPerStayover ?? 15;
  if (!Number.isInteger(targetCheckout) || targetCheckout <= 0) {
    throw new RangeError(`INVALID_TARGET_CHECKOUT_MINUTES: ${targetCheckout}`);
  }
  if (!Number.isInteger(targetStayover) || targetStayover < 0) {
    throw new RangeError(`INVALID_TARGET_STAYOVER_MINUTES: ${targetStayover}`);
  }

  const totalCleanedRooms = input.checkoutsCount + input.stayoversCount;
  const expectedTotalMinutes =
    input.checkoutsCount * targetCheckout + input.stayoversCount * targetStayover;
  const varianceMinutes = input.housekeepingWorkedMinutes - expectedTotalMinutes;

  const actualMinutesPerRoomTenthsBig = divRoundHalfEven(
    BigInt(input.housekeepingWorkedMinutes) * 10n,
    BigInt(totalCleanedRooms)
  );

  // Equivalent checkout rooms = expectedTotalMinutes / targetCheckout
  // Minutes per checkout-equivalent = workedMinutes / (expectedTotalMinutes / targetCheckout)
  //                                 = (workedMinutes * targetCheckout) / expectedTotalMinutes
  const minutesPerCheckoutEqTenthsBig = divRoundHalfEven(
    BigInt(input.housekeepingWorkedMinutes) * BigInt(targetCheckout) * 10n,
    BigInt(expectedTotalMinutes)
  );

  const varianceBps = computeRatioBpsOrNull(
    BigInt(varianceMinutes),
    BigInt(expectedTotalMinutes)
  );

  return {
    totalCleanedRooms,
    expectedTotalMinutes,
    actualWorkedMinutes: input.housekeepingWorkedMinutes,
    varianceMinutes,
    actualMinutesPerRoomTenths:
      actualMinutesPerRoomTenthsBig !== null ? Number(actualMinutesPerRoomTenthsBig) : null,
    minutesPerCheckoutEquivalentTenths:
      minutesPerCheckoutEqTenthsBig !== null ? Number(minutesPerCheckoutEqTenthsBig) : null,
    varianceBps,
    isOverTarget: totalCleanedRooms > 0 && input.housekeepingWorkedMinutes > expectedTotalMinutes
  };
}

export interface DailyAccrualSlice {
  readonly businessDate: string; // YYYY-MM-DD
  readonly accruedMillicents: bigint;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseCalendarDateUtcMs(isoDate: string): number {
  if (!ISO_DATE_RE.test(isoDate)) {
    throw new RangeError(`INVALID_ISO_DATE: "${isoDate}"`);
  }
  const [yStr, mStr, dStr] = isoDate.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  const utc = Date.UTC(y, m - 1, d);
  const verify = new Date(utc);
  if (
    verify.getUTCFullYear() !== y ||
    verify.getUTCMonth() !== m - 1 ||
    verify.getUTCDate() !== d
  ) {
    throw new RangeError(`NON_EXISTENT_CALENDAR_DATE: "${isoDate}"`);
  }
  return utc;
}

/**
 * Enumerate inclusive calendar dates [startDate, endDate] cleanly without DST drift.
 */
export function enumerateInclusiveCalendarDates(
  startDate: string,
  endDate: string
): string[] {
  const startMs = parseCalendarDateUtcMs(startDate);
  const endMs = parseCalendarDateUtcMs(endDate);
  if (endMs < startMs) {
    throw new RangeError(`SERVICE_PERIOD_END_BEFORE_START: ${startDate}..${endDate}`);
  }
  const dates: string[] = [];
  for (let ms = startMs; ms <= endMs; ms += 86_400_000) {
    dates.push(new Date(ms).toISOString().slice(0, 10));
  }
  return dates;
}

/**
 * Spread a utility bill or bi-weekly payroll run across its inclusive service/pay period
 * using Hamilton largest-remainder allocation so SUM(daily accruals) === totalAmountMillicents
 * with ZERO penny drift and ZERO single-day lump spikes.
 */
export function accrueAmountOverServicePeriod(params: {
  readonly totalAmountMillicents: bigint;
  readonly servicePeriodStart: string;
  readonly servicePeriodEnd: string;
  /** Optional per-day weights (e.g., daily worked minutes for payroll). Defaults to equal daily spread. */
  readonly dailyWeights?: readonly bigint[];
}): DailyAccrualSlice[] {
  const dates = enumerateInclusiveCalendarDates(
    params.servicePeriodStart,
    params.servicePeriodEnd
  );
  const weights =
    params.dailyWeights ?? dates.map(() => 1n);

  if (weights.length !== dates.length) {
    throw new RangeError(
      `DAILY_WEIGHTS_LENGTH_MISMATCH: expected ${dates.length}, got ${weights.length}`
    );
  }

  const quantum =
    params.totalAmountMillicents % MILLICENTS_PER_CENT === 0n ? MILLICENTS_PER_CENT : 1n;

  const shares = allocateLargestRemainder(params.totalAmountMillicents, weights, quantum);
  // Sanity invariant: exact conservation of money
  if (sumBigInts(shares) !== params.totalAmountMillicents) {
    throw new Error("ACCRUAL_CONSERVATION_INVARIANT_FAILED");
  }

  return dates.map((businessDate, i) => ({
    businessDate,
    accruedMillicents: shares[i]!
  }));
}
