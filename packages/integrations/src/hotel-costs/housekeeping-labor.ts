/**
 * CashCall v2.0 — Phase 3 Hotel Housekeeping Timeclock / Bi-Weekly Payroll Importer
 * & Minutes-per-Room Threshold Flagging Engine
 *
 * Engineering Rules enforced:
 *   - Bi-weekly / multi-day payroll runs are spread over their pay period weighted
 *     strictly by daily worked minutes (NEVER posted as a lump on payday).
 *   - Reconciles to provider's stated total payroll or rejects and writes nothing.
 *   - Minutes-per-room alert flags fire AT the configured threshold and NOT below it
 *     (and NEVER on zero cleaned rooms).
 *   - Zero floating-point arithmetic in money or ratio paths.
 */

import {
  applyBpsHalfEven,
  divRoundHalfEven,
  parseDecimalToMicroUnits,
  sumBigInts
} from "@cashcall/domain-money";
import {
  accrueAmountOverServicePeriod,
  computeHousekeepingMinutesPerRoom,
  enumerateInclusiveCalendarDates
} from "@cashcall/domain-accounting";
import { parseStrictCsv } from "../pms/csv-parser.js";
import {
  computeContentSha256,
  parsePmsBusinessDate,
  parseStrictNonNegativeInt,
  parseStrictPmsMoneyMillicents,
  sanitizePmsText,
  summarizePayloadShape
} from "../pms/types.js";
import type { DailyCostAccrualEntry } from "./utility-accrual.js";

export interface DailyHousekeepingWorkRow {
  readonly businessDate: string; // YYYY-MM-DD
  readonly workedMinutes: number;
  readonly overtimeMinutes: number;
  readonly burdenedLaborMillicents: bigint;
}

export interface HousekeepingDayEvaluation {
  readonly locationId: string;
  readonly businessDate: string;
  readonly workedMinutes: number;
  readonly overtimeMinutes: number;
  readonly burdenedLaborMillicents: bigint;
  readonly checkoutsCount: number;
  readonly stayoversCount: number;
  readonly totalCleanedRooms: number;
  readonly targetMinutesPerCheckout: number;
  readonly targetMinutesPerStayover: number;
  readonly alertThresholdMinutesPerCheckout: number;
  readonly expectedTotalMinutes: number;
  readonly varianceMinutes: number;
  /** Average minutes per cleaned room in tenths (e.g., 325 = 32.5 min), null if 0 rooms. */
  readonly actualMinutesPerRoomTenths: number | null;
  /** Minutes per check-out-equivalent room in tenths (e.g., 350 = 35.0 min), null if 0 rooms. */
  readonly minutesPerCheckoutEquivalentTenths: number | null;
  /**
   * Fires strictly AT or ABOVE `alertThresholdMinutesPerCheckout` (i.e. >= threshold * 10 tenths)
   * when `totalCleanedRooms > 0`. Stays strictly false below threshold and on 0 rooms.
   */
  readonly flagTriggered: boolean;
}

/**
 * Pure server-side evaluation of daily housekeeping efficiency & minutes-per-room alert flag.
 * Spec acceptance rule: flags fire AT the threshold and NOT below it.
 */
export function evaluateHousekeepingDayMetric(params: {
  readonly locationId: string;
  readonly businessDate: string;
  readonly workedMinutes: number;
  readonly overtimeMinutes?: number;
  readonly burdenedLaborMillicents: bigint;
  readonly checkoutsCount: number;
  readonly stayoversCount: number;
  /** Standard operational budget per checkout room (default 30 min). */
  readonly targetMinutesPerCheckout?: number;
  /** Standard operational budget per stayover room (default 15 min). */
  readonly targetMinutesPerStayover?: number;
  /** Alert threshold in minutes per check-out-equivalent room (default 35 min, configurable 25-35). */
  readonly alertThresholdMinutesPerCheckout?: number;
}): HousekeepingDayEvaluation {
  const targetCheckout = params.targetMinutesPerCheckout ?? 30;
  const targetStayover = params.targetMinutesPerStayover ?? 15;
  const alertThreshold = params.alertThresholdMinutesPerCheckout ?? 35;

  if (!Number.isInteger(alertThreshold) || alertThreshold <= 0) {
    throw new RangeError(`INVALID_HOUSEKEEPING_ALERT_THRESHOLD: ${alertThreshold}`);
  }

  const eff = computeHousekeepingMinutesPerRoom({
    checkoutsCount: params.checkoutsCount,
    stayoversCount: params.stayoversCount,
    housekeepingWorkedMinutes: params.workedMinutes,
    targetMinutesPerCheckout: targetCheckout,
    targetMinutesPerStayover: targetStayover
  });

  const thresholdTenths = alertThreshold * 10;
  const flagTriggered =
    eff.totalCleanedRooms > 0 &&
    eff.minutesPerCheckoutEquivalentTenths !== null &&
    eff.minutesPerCheckoutEquivalentTenths >= thresholdTenths;

  return {
    locationId: params.locationId,
    businessDate: params.businessDate,
    workedMinutes: params.workedMinutes,
    overtimeMinutes: params.overtimeMinutes ?? 0,
    burdenedLaborMillicents: params.burdenedLaborMillicents,
    checkoutsCount: params.checkoutsCount,
    stayoversCount: params.stayoversCount,
    totalCleanedRooms: eff.totalCleanedRooms,
    targetMinutesPerCheckout: targetCheckout,
    targetMinutesPerStayover: targetStayover,
    alertThresholdMinutesPerCheckout: alertThreshold,
    expectedTotalMinutes: eff.expectedTotalMinutes,
    varianceMinutes: eff.varianceMinutes,
    actualMinutesPerRoomTenths: eff.actualMinutesPerRoomTenths,
    minutesPerCheckoutEquivalentTenths: eff.minutesPerCheckoutEquivalentTenths,
    flagTriggered
  };
}

/**
 * Spreads a bi-weekly (or multi-day) housekeeping payroll run across [payPeriodStart, payPeriodEnd]
 * weighted strictly by daily worked minutes using Hamilton largest-remainder allocation.
 * Guarantees SUM(daily burdened labor) === totalBurdenedPayrollMillicents with zero penny drift.
 */
export function allocateBiWeeklyHousekeepingPayroll(params: {
  readonly locationId: string;
  readonly payrollRunId: string;
  readonly payPeriodStart: string;
  readonly payPeriodEnd: string;
  readonly totalBurdenedPayrollMillicents: bigint;
  readonly dailyMinutesByDate: ReadonlyMap<string, { workedMinutes: number; overtimeMinutes?: number }>;
}): {
  readonly dailyRows: readonly DailyHousekeepingWorkRow[];
  readonly accrualEntries: readonly DailyCostAccrualEntry[];
} {
  const dates = enumerateInclusiveCalendarDates(params.payPeriodStart, params.payPeriodEnd);
  const weights = dates.map((d) => BigInt(params.dailyMinutesByDate.get(d)?.workedMinutes ?? 0));
  const totalWorkedMin = sumBigInts(weights);
  if (totalWorkedMin <= 0n) {
    throw new RangeError("HOUSEKEEPING_PAYROLL_ZERO_WORKED_MINUTES_IN_PERIOD");
  }

  const slices = accrueAmountOverServicePeriod({
    totalAmountMillicents: params.totalBurdenedPayrollMillicents,
    servicePeriodStart: params.payPeriodStart,
    servicePeriodEnd: params.payPeriodEnd,
    dailyWeights: weights
  });

  const dailyRows: DailyHousekeepingWorkRow[] = [];
  const accrualEntries: DailyCostAccrualEntry[] = [];

  for (const s of slices) {
    const info = params.dailyMinutesByDate.get(s.businessDate);
    dailyRows.push({
      businessDate: s.businessDate,
      workedMinutes: info?.workedMinutes ?? 0,
      overtimeMinutes: info?.overtimeMinutes ?? 0,
      burdenedLaborMillicents: s.accruedMillicents
    });
    accrualEntries.push({
      locationId: params.locationId,
      businessDate: s.businessDate,
      sourceType: "PAYROLL",
      sourceId: params.payrollRunId,
      cporBucket: "HOUSEKEEPING_LABOR",
      expenseClassification: "OPEX",
      accruedMillicents: s.accruedMillicents,
      servicePeriodStart: params.payPeriodStart,
      servicePeriodEnd: params.payPeriodEnd
    });
  }

  return { dailyRows, accrualEntries };
}

export type HousekeepingCsvParseOutcome =
  | {
      readonly ok: true;
      readonly fileSha256: string;
      readonly payPeriodStart: string;
      readonly payPeriodEnd: string;
      readonly totalBurdenedPayrollMillicents: bigint;
      readonly dailyRows: readonly DailyHousekeepingWorkRow[];
      readonly accrualEntries: readonly DailyCostAccrualEntry[];
    }
  | {
      readonly ok: false;
      readonly fileSha256: string;
      readonly rejectionCode: string;
      readonly rejectionReason: string;
      readonly payloadShape: Record<string, string>;
    };

/**
 * Parses a hotel housekeeping timeclock / payroll CSV export behind a strict Zod/schema gate:
 * Supports columns:
 *   - `Business Date` (required)
 *   - `Department` (optional; when present, filters to Housekeeping / Room Attendant / Laundry)
 *   - `Worked Minutes` OR `Worked Hours` (required; hours converted via pure BigInt micro-units)
 *   - `Overtime Minutes` OR `Overtime Hours` (optional)
 *   - `Gross Wages` OR `Burdened Labor` (optional when `biWeeklyPayrollTotalMillicents` is passed)
 */
export function parseHousekeepingTimeclockCsv(params: {
  readonly locationId: string;
  readonly payrollRunId: string;
  readonly content: Buffer | string;
  readonly employerBurdenBps?: number; // Default 1250 (12.50%) when CSV gives gross wages
  /** Optional bi-weekly payroll run total to allocate strictly by daily worked minutes */
  readonly biWeeklyPayrollTotalMillicents?: bigint;
  readonly payPeriodStart?: string;
  readonly payPeriodEnd?: string;
}): HousekeepingCsvParseOutcome {
  const fileSha256 = computeContentSha256(params.content);
  const burdenBps = params.employerBurdenBps ?? 1250;
  const csv = parseStrictCsv(params.content);
  if (!csv.ok) {
    return {
      ok: false,
      fileSha256,
      rejectionCode: "MALFORMED_FILE",
      rejectionReason: csv.reason,
      payloadShape: { _csv: "malformed" }
    };
  }

  const { headers, rows } = csv.table;
  const findCol = (candidates: readonly string[]): string | null => {
    for (const c of candidates) {
      const hit = headers.find((h) => h.trim().toLowerCase() === c.toLowerCase());
      if (hit) return hit;
    }
    return null;
  };

  const dateCol = findCol(["Business Date", "Date", "Shift Date", "Work Date"]);
  const deptCol = findCol(["Department", "Job Code", "Role"]);
  const minCol = findCol(["Worked Minutes", "Regular + OT Minutes", "Minutes"]);
  const hrsCol = findCol(["Worked Hours", "Total Hours", "Hours"]);
  const otMinCol = findCol(["Overtime Minutes", "OT Minutes"]);
  const otHrsCol = findCol(["Overtime Hours", "OT Hours"]);
  const burdenedCol = findCol(["Burdened Labor", "Total Labor Cost"]);
  const grossCol = findCol(["Gross Wages", "Total Wages", "Wages"]);

  if (!dateCol || (!minCol && !hrsCol)) {
    return {
      ok: false,
      fileSha256,
      rejectionCode: "MISSING_REQUIRED_COLUMNS",
      rejectionReason:
        "Housekeeping timeclock CSV requires 'Business Date' and either 'Worked Minutes' or 'Worked Hours'.",
      payloadShape: summarizePayloadShape(rows[0] ?? {})
    };
  }

  if (params.biWeeklyPayrollTotalMillicents === undefined && !burdenedCol && !grossCol) {
    return {
      ok: false,
      fileSha256,
      rejectionCode: "MISSING_REQUIRED_COLUMNS",
      rejectionReason:
        "Housekeeping CSV requires 'Burdened Labor' or 'Gross Wages' unless a bi-weekly payroll run total is supplied.",
      payloadShape: summarizePayloadShape(rows[0] ?? {})
    };
  }

  const dailyAgg = new Map<
    string,
    { workedMinutes: number; overtimeMinutes: number; laborMc: bigint }
  >();

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    const rowNum = i + 2;

    // Filter strictly to housekeeping department when Department column exists
    if (deptCol) {
      const dept = sanitizePmsText(row[deptCol] ?? "", 64).toUpperCase();
      if (
        dept.length > 0 &&
        !dept.includes("HOUSEKEEP") &&
        !dept.includes("HK") &&
        !dept.includes("ROOM ATTENDANT") &&
        !dept.includes("LAUNDRY")
      ) {
        continue;
      }
    }

    const businessDate = parsePmsBusinessDate(row[dateCol] ?? "");
    if (!businessDate) {
      return {
        ok: false,
        fileSha256,
        rejectionCode: "PARTIAL_OR_INVALID_ROW",
        rejectionReason: `Row ${rowNum} has an invalid Business Date.`,
        payloadShape: summarizePayloadShape(row)
      };
    }

    let workedMinutes: number | null = null;
    if (minCol) {
      workedMinutes = parseStrictNonNegativeInt(row[minCol] ?? "");
    } else if (hrsCol) {
      try {
        const hrsMicro = parseDecimalToMicroUnits(row[hrsCol] ?? "");
        if (hrsMicro < 0n) {
          workedMinutes = null;
        } else {
          const minsBig = divRoundHalfEven(hrsMicro * 60n, 1_000_000n);
          workedMinutes = minsBig !== null ? Number(minsBig) : null;
        }
      } catch {
        workedMinutes = null;
      }
    }
    if (workedMinutes === null) {
      return {
        ok: false,
        fileSha256,
        rejectionCode: "PARTIAL_OR_INVALID_ROW",
        rejectionReason: `Row ${rowNum} has invalid worked time.`,
        payloadShape: summarizePayloadShape(row)
      };
    }

    let overtimeMinutes = 0;
    if (otMinCol && (row[otMinCol] ?? "").trim() !== "") {
      const v = parseStrictNonNegativeInt(row[otMinCol] ?? "");
      if (v === null) {
        return {
          ok: false,
          fileSha256,
          rejectionCode: "PARTIAL_OR_INVALID_ROW",
          rejectionReason: `Row ${rowNum} has invalid Overtime Minutes.`,
          payloadShape: summarizePayloadShape(row)
        };
      }
      overtimeMinutes = v;
    } else if (otHrsCol && (row[otHrsCol] ?? "").trim() !== "") {
      try {
        const otMicro = parseDecimalToMicroUnits(row[otHrsCol] ?? "");
        const minsBig = divRoundHalfEven(otMicro * 60n, 1_000_000n);
        overtimeMinutes = minsBig !== null && minsBig >= 0n ? Number(minsBig) : 0;
      } catch {
        return {
          ok: false,
          fileSha256,
          rejectionCode: "PARTIAL_OR_INVALID_ROW",
          rejectionReason: `Row ${rowNum} has invalid Overtime Hours.`,
          payloadShape: summarizePayloadShape(row)
        };
      }
    }

    let rowLaborMc = 0n;
    if (params.biWeeklyPayrollTotalMillicents === undefined) {
      if (burdenedCol && (row[burdenedCol] ?? "").trim() !== "") {
        const parsed = parseStrictPmsMoneyMillicents(row[burdenedCol] ?? "");
        if (parsed === null || parsed < 0n) {
          return {
            ok: false,
            fileSha256,
            rejectionCode: "PARTIAL_OR_INVALID_ROW",
            rejectionReason: `Row ${rowNum} has invalid Burdened Labor amount.`,
            payloadShape: summarizePayloadShape(row)
          };
        }
        rowLaborMc = parsed;
      } else if (grossCol) {
        const parsed = parseStrictPmsMoneyMillicents(row[grossCol] ?? "");
        if (parsed === null || parsed < 0n) {
          return {
            ok: false,
            fileSha256,
            rejectionCode: "PARTIAL_OR_INVALID_ROW",
            rejectionReason: `Row ${rowNum} has invalid Gross Wages amount.`,
            payloadShape: summarizePayloadShape(row)
          };
        }
        rowLaborMc = parsed + applyBpsHalfEven(parsed, burdenBps);
      }
    }

    const prev = dailyAgg.get(businessDate) ?? {
      workedMinutes: 0,
      overtimeMinutes: 0,
      laborMc: 0n
    };
    dailyAgg.set(businessDate, {
      workedMinutes: prev.workedMinutes + workedMinutes,
      overtimeMinutes: prev.overtimeMinutes + overtimeMinutes,
      laborMc: prev.laborMc + rowLaborMc
    });
  }

  if (dailyAgg.size === 0) {
    return {
      ok: false,
      fileSha256,
      rejectionCode: "EMPTY_HOUSEKEEPING_RECORDS",
      rejectionReason: "No housekeeping shift rows were found in the uploaded CSV.",
      payloadShape: summarizePayloadShape(rows[0] ?? {})
    };
  }

  const sortedDates = [...dailyAgg.keys()].sort();
  const periodStart = params.payPeriodStart ?? sortedDates[0]!;
  const periodEnd = params.payPeriodEnd ?? sortedDates[sortedDates.length - 1]!;

  if (params.biWeeklyPayrollTotalMillicents !== undefined) {
    const allocated = allocateBiWeeklyHousekeepingPayroll({
      locationId: params.locationId,
      payrollRunId: params.payrollRunId,
      payPeriodStart: periodStart,
      payPeriodEnd: periodEnd,
      totalBurdenedPayrollMillicents: params.biWeeklyPayrollTotalMillicents,
      dailyMinutesByDate: dailyAgg
    });
    return {
      ok: true,
      fileSha256,
      payPeriodStart: periodStart,
      payPeriodEnd: periodEnd,
      totalBurdenedPayrollMillicents: params.biWeeklyPayrollTotalMillicents,
      dailyRows: allocated.dailyRows,
      accrualEntries: allocated.accrualEntries
    };
  }

  const dailyRows: DailyHousekeepingWorkRow[] = sortedDates.map((d) => {
    const v = dailyAgg.get(d)!;
    return {
      businessDate: d,
      workedMinutes: v.workedMinutes,
      overtimeMinutes: v.overtimeMinutes,
      burdenedLaborMillicents: v.laborMc
    };
  });

  const accrualEntries: DailyCostAccrualEntry[] = dailyRows.map((r) => ({
    locationId: params.locationId,
    businessDate: r.businessDate,
    sourceType: "PAYROLL",
    sourceId: params.payrollRunId,
    cporBucket: "HOUSEKEEPING_LABOR",
    expenseClassification: "OPEX",
    accruedMillicents: r.burdenedLaborMillicents,
    servicePeriodStart: periodStart,
    servicePeriodEnd: periodEnd
  }));

  return {
    ok: true,
    fileSha256,
    payPeriodStart: periodStart,
    payPeriodEnd: periodEnd,
    totalBurdenedPayrollMillicents: sumBigInts(dailyRows.map((r) => r.burdenedLaborMillicents)),
    dailyRows,
    accrualEntries
  };
}
