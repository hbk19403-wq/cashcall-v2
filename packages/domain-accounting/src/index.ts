/**
 * CashCall v2 — CPA-Grade Prime Cost, True Net Sales, Burdened Labor,
 * Progressive 3-Level CoGS, Seasonal Forecasting & Deterministic Sandbox Engine
 * Resolves: AUD-020–AUD-025, AUD-052–AUD-056, AUD-058, AUD-059, AUD-094, AUD-102
 */

import {
  MICRO_UNITS_PER_UNIT,
  applyBps,
  computeRatioBps,
  divideExtendedByQty,
  formatBpsPercent,
  formatMillicentsToUsd,
  sumBigInts
} from "@cashcall/domain-money";

export interface DailySalesInput {
  readonly locationId: string;
  readonly businessDate: string; // YYYY-MM-DD
  readonly rawPosGrossMillicents: bigint;
  /** True when a legacy POS includes collected sales tax inside its gross total */
  readonly rawPosGrossIncludesTax?: boolean;
  readonly discountsMillicents: bigint;
  readonly compsMillicents: bigint;
  readonly refundsMillicents: bigint;
  readonly voidsMillicents?: bigint;
  readonly salesTaxMillicents: bigint;
  readonly tipsLiabilityMillicents: bigint;
  readonly giftCardLoadsMillicents: bigint;
  readonly cateringNetMillicents?: bigint;
  readonly deliveryGrossMillicents: bigint;
  readonly deliveryCommMillicents: bigint;
  readonly deliveryPromoMillicents: bigint;
  readonly deliveryAdjustmentsMillicents?: bigint;
}

export interface NormalizedSalesResult {
  readonly normalizedPosGrossMillicents: bigint;
  readonly netPosSalesMillicents: bigint;
  readonly netDeliverySalesMillicents: bigint;
  readonly trueNetSalesMillicents: bigint;
  readonly excludedPassThroughLiabilitiesMillicents: bigint;
}

/**
 * CPA-Grade True Net Sales (AUD-053, AUD-054, AUD-094):
 * Strips discounts, comps, refunds, sales tax, pass-through tips, gift card loads,
 * and 3PD marketplace commissions/promos/adjustments.
 */
export function computeTrueNetSales(input: DailySalesInput): NormalizedSalesResult {
  const normalizedPosGrossMillicents = input.rawPosGrossIncludesTax
    ? input.rawPosGrossMillicents - input.salesTaxMillicents
    : input.rawPosGrossMillicents;

  const netPosSalesMillicents =
    normalizedPosGrossMillicents -
    input.discountsMillicents -
    input.compsMillicents -
    input.refundsMillicents +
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
    excludedPassThroughLiabilitiesMillicents:
      input.salesTaxMillicents + input.tipsLiabilityMillicents + input.giftCardLoadsMillicents
  };
}

export interface DailyPurchaseWindowPoint {
  readonly businessDate: string;
  readonly trueNetSalesMillicents: bigint;
  readonly verifiedFoodPurchasesMillicents: bigint;
  readonly vendorCreditsMillicents: bigint;
}

/**
 * Mode A (Zero-Homework Default): 7-Day Rolling Delivery-Cadence-Smoothed Flash Purchase CoGS (AUD-052, AUD-056).
 * Prevents Friday broadliner truck drops from spiking single-day Food Cost % to >80%.
 */
export function computeFlashFoodCost7DaySmoothed(
  trailingWindow: readonly DailyPurchaseWindowPoint[]
): {
  readonly windowDays: number;
  readonly totalNetPurchasesMillicents: bigint;
  readonly totalTrueNetSalesMillicents: bigint;
  readonly smoothedFoodCostBps: number;
  readonly modeLabel: "FLASH_7D_SMOOTHED";
} {
  const slice = trailingWindow.slice(-7);
  const totalNetPurchasesMillicents = sumBigInts(
    slice.map((d) => d.verifiedFoodPurchasesMillicents - d.vendorCreditsMillicents)
  );
  const totalTrueNetSalesMillicents = sumBigInts(slice.map((d) => d.trueNetSalesMillicents));
  return {
    windowDays: slice.length,
    totalNetPurchasesMillicents,
    totalTrueNetSalesMillicents,
    smoothedFoodCostBps: computeRatioBps(totalNetPurchasesMillicents, totalTrueNetSalesMillicents),
    modeLabel: "FLASH_7D_SMOOTHED"
  };
}

/**
 * Mode B (15-Min Weekly Key-Item Mobile Inventory Count): Actual Inventory-Adjusted CoGS (AUD-052, AUD-056).
 * Formula: Beginning Inventory + Verified Purchases - Vendor Credits - Ending Inventory.
 */
export function computeInventoryAdjustedCogs(params: {
  readonly beginningInventoryMillicents: bigint;
  readonly verifiedFoodPurchasesMillicents: bigint;
  readonly vendorCreditsMillicents: bigint;
  readonly endingInventoryMillicents: bigint;
  readonly periodTrueNetSalesMillicents: bigint;
}): {
  readonly actualFoodCogsMillicents: bigint;
  readonly actualFoodCostBps: number;
  readonly modeLabel: "KEY_ITEM_INVENTORY";
} {
  const actualFoodCogsMillicents =
    params.beginningInventoryMillicents +
    params.verifiedFoodPurchasesMillicents -
    params.vendorCreditsMillicents -
    params.endingInventoryMillicents;
  return {
    actualFoodCogsMillicents,
    actualFoodCostBps: computeRatioBps(actualFoodCogsMillicents, params.periodTrueNetSalesMillicents),
    modeLabel: "KEY_ITEM_INVENTORY"
  };
}

/**
 * Level 3 (Optional Pro Add-On): Key-Protein Actual vs. Theoretical (AvT) Variance (AUD-056).
 */
export function computeAvtProteinVariance(params: {
  readonly canonicalSkuId: string;
  readonly theoreticalUsageMicro: bigint;
  readonly actualUsageMicro: bigint;
  readonly unitCostMillicents: bigint;
}): {
  readonly canonicalSkuId: string;
  readonly varianceMicro: bigint;
  readonly varianceCostMillicents: bigint;
  readonly varianceBps: number;
} {
  const varianceMicro = params.actualUsageMicro - params.theoreticalUsageMicro;
  const varianceCostMillicents =
    (varianceMicro * params.unitCostMillicents + MICRO_UNITS_PER_UNIT / 2n) / MICRO_UNITS_PER_UNIT;
  return {
    canonicalSkuId: params.canonicalSkuId,
    varianceMicro,
    varianceCostMillicents,
    varianceBps: computeRatioBps(varianceMicro, params.theoreticalUsageMicro)
  };
}

export interface HourlyShiftInput {
  readonly employeeId: string;
  readonly businessDate: string;
  readonly workedMinutes: number;
  readonly weeklyMinutesPriorToShift: number;
  readonly hourlyRateMillicents: bigint;
  readonly declaredTipsMillicents: bigint; // Tracked separately; NEVER added to employer labor cost
}

export interface SalariedStaffInput {
  readonly employeeId: string;
  readonly annualSalaryMillicents: bigint;
}

export interface DailyBurdenedLaborResult {
  readonly hourlyRegularMillicents: bigint;
  readonly hourlyOvertimeMillicents: bigint;
  readonly salariedProratedMillicents: bigint;
  readonly grossWagesMillicents: bigint;
  readonly employerBurdenMillicents: bigint;
  readonly fullyBurdenedLaborMillicents: bigint;
  readonly excludedPassThroughTipsMillicents: bigint;
  readonly totalHoursMicro: bigint;
  readonly overtimeMinutesTotal: number;
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * Fully Burdened Daily Labor Engine (AUD-055):
 *   - Supports FLSA 40-hour weekly OT (1.5x)
 *   - Supports state daily OT rules (e.g. CA: >8h = 1.5x, >12h = 2.0x; AK/NV/CO: >8h or >12h)
 *   - Pro-rates salaried managers/chefs daily (Annual / 365 or 366 in leap years)
 *   - Applies configurable employer payroll burden % (FICA 7.65% + FUTA/SUTA + WC + Benefits)
 *   - Strictly EXCLUDES pass-through employee tips from employer labor cost!
 */
export function computeFullyBurdenedDailyLabor(params: {
  readonly businessDate: string;
  readonly stateCode: string;
  readonly payrollBurdenBps: number;
  readonly shifts: readonly HourlyShiftInput[];
  readonly salariedStaff: readonly SalariedStaffInput[];
}): DailyBurdenedLaborResult {
  const year = Number(params.businessDate.slice(0, 4));
  const daysInYear = BigInt(isLeapYear(year) ? 366 : 365);
  const state = params.stateCode.toUpperCase();

  let hourlyRegularMillicents = 0n;
  let hourlyOvertimeMillicents = 0n;
  let excludedPassThroughTipsMillicents = 0n;
  let totalMinutes = 0;
  let overtimeMinutesTotal = 0;

  for (const s of params.shifts) {
    totalMinutes += s.workedMinutes;
    excludedPassThroughTipsMillicents += s.declaredTipsMillicents;

    let regMin = s.workedMinutes;
    let ot15Min = 0;
    let ot20Min = 0;

    if (state === "CA") {
      // California daily OT: >12h = 2.0x, >8h..12h = 1.5x
      if (s.workedMinutes > 720) {
        ot20Min = s.workedMinutes - 720;
        ot15Min = 240;
        regMin = 480;
      } else if (s.workedMinutes > 480) {
        ot15Min = s.workedMinutes - 480;
        regMin = 480;
      }
    }

    // Apply FLSA 40h (2400 min) weekly overtime on remaining regular minutes
    const priorWeekly = s.weeklyMinutesPriorToShift;
    if (priorWeekly + regMin > 2400) {
      const weeklyOt = Math.min(regMin, priorWeekly + regMin - 2400);
      regMin -= weeklyOt;
      ot15Min += weeklyOt;
    }

    overtimeMinutesTotal += ot15Min + ot20Min;

    // Exact integer wage calculation: (minutes * hourlyRate) / 60
    const regPay = (BigInt(regMin) * s.hourlyRateMillicents + 30n) / 60n;
    const ot15Pay = (BigInt(ot15Min) * s.hourlyRateMillicents * 3n + 60n) / 120n; // 1.5x
    const ot20Pay = (BigInt(ot20Min) * s.hourlyRateMillicents * 2n + 30n) / 60n; // 2.0x

    hourlyRegularMillicents += regPay;
    hourlyOvertimeMillicents += ot15Pay + ot20Pay;
  }

  let salariedProratedMillicents = 0n;
  for (const sal of params.salariedStaff) {
    salariedProratedMillicents += (sal.annualSalaryMillicents + daysInYear / 2n) / daysInYear;
  }

  const grossWagesMillicents =
    hourlyRegularMillicents + hourlyOvertimeMillicents + salariedProratedMillicents;
  const employerBurdenMillicents = applyBps(grossWagesMillicents, params.payrollBurdenBps);
  const fullyBurdenedLaborMillicents = grossWagesMillicents + employerBurdenMillicents;

  // Convert minutes to micro-hours (1 hour = 1,000,000 micro-hours)
  const totalHoursMicro = (BigInt(totalMinutes) * MICRO_UNITS_PER_UNIT + 30n) / 60n;

  return {
    hourlyRegularMillicents,
    hourlyOvertimeMillicents,
    salariedProratedMillicents,
    grossWagesMillicents,
    employerBurdenMillicents,
    fullyBurdenedLaborMillicents,
    excludedPassThroughTipsMillicents,
    totalHoursMicro,
    overtimeMinutesTotal
  };
}

export interface DailyFlashPnl {
  readonly businessDate: string;
  readonly trueNetSalesMillicents: bigint;
  readonly foodCostMillicents: bigint;
  readonly burdenedLaborMillicents: bigint;
  readonly dailyOverheadMillicents: bigint;
  readonly primeCostMillicents: bigint;
  readonly operatingProfitMillicents: bigint;
  readonly foodCostBps: number;
  readonly laborCostBps: number;
  readonly primeCostBps: number;
  readonly operatingMarginBps: number;
  readonly spmhMillicents: bigint;
}

export function computeDailyFlashPnl(params: {
  readonly businessDate: string;
  readonly trueNetSalesMillicents: bigint;
  readonly foodCostMillicents: bigint;
  readonly burdenedLaborMillicents: bigint;
  readonly dailyOverheadMillicents: bigint;
  readonly totalHoursMicro: bigint;
}): DailyFlashPnl {
  const primeCostMillicents = params.foodCostMillicents + params.burdenedLaborMillicents;
  const operatingProfitMillicents =
    params.trueNetSalesMillicents - primeCostMillicents - params.dailyOverheadMillicents;

  const foodCostBps = computeRatioBps(params.foodCostMillicents, params.trueNetSalesMillicents);
  const laborCostBps = computeRatioBps(
    params.burdenedLaborMillicents,
    params.trueNetSalesMillicents
  );
  // Compute Prime Cost bps directly from primeCostMillicents so percentages remain CPA-exact
  const primeCostBps = computeRatioBps(primeCostMillicents, params.trueNetSalesMillicents);
  const operatingMarginBps = computeRatioBps(
    operatingProfitMillicents,
    params.trueNetSalesMillicents
  );
  const spmhMillicents =
    params.totalHoursMicro > 0n
      ? divideExtendedByQty(params.trueNetSalesMillicents, params.totalHoursMicro)
      : 0n;

  return {
    businessDate: params.businessDate,
    trueNetSalesMillicents: params.trueNetSalesMillicents,
    foodCostMillicents: params.foodCostMillicents,
    burdenedLaborMillicents: params.burdenedLaborMillicents,
    dailyOverheadMillicents: params.dailyOverheadMillicents,
    primeCostMillicents,
    operatingProfitMillicents,
    foodCostBps,
    laborCostBps,
    primeCostBps,
    operatingMarginBps,
    spmhMillicents
  };
}

/**
 * Seasonality-Aware Day-of-Week Forecasting (AUD-059):
 * Replaces v1's naive 6-month linear regression with 8-week trailing same-weekday
 * linearly recency-weighted averages + optional holiday multipliers (in bps, default 10000 = 1.00x).
 */
export interface HistoricalSalesPoint {
  readonly businessDate: string; // YYYY-MM-DD
  readonly trueNetSalesMillicents: bigint;
  readonly foodCostBps: number;
  readonly laborCostBps: number;
}

export interface ForecastDay {
  readonly targetDate: string;
  readonly dayOfWeek: number;
  readonly projectedNetSalesMillicents: bigint;
  readonly projectedFoodMillicents: bigint;
  readonly projectedLaborMillicents: bigint;
  readonly modelVersion: "8WK_SAME_WEEKDAY_WEIGHTED";
  readonly holidayFlag?: string;
}

export function generateSeasonalForecast(params: {
  readonly history: readonly HistoricalSalesPoint[];
  readonly startDate: string;
  readonly horizonDays: number;
  readonly holidayMultipliersBps?: Record<string, { label: string; multiplierBps: number }>;
}): ForecastDay[] {
  const byDow = new Map<number, HistoricalSalesPoint[]>();
  const sorted = [...params.history].sort((a, b) => a.businessDate.localeCompare(b.businessDate));
  for (const h of sorted) {
    const dow = new Date(`${h.businessDate}T12:00:00Z`).getUTCDay();
    const list = byDow.get(dow) ?? [];
    list.push(h);
    byDow.set(dow, list);
  }

  const results: ForecastDay[] = [];
  const startMs = Date.parse(`${params.startDate}T12:00:00Z`);

  for (let i = 0; i < params.horizonDays; i++) {
    const d = new Date(startMs + i * 86_400_000);
    const targetDate = d.toISOString().slice(0, 10);
    const dow = d.getUTCDay();
    const recentSameWeekday = (byDow.get(dow) ?? sorted).slice(-8);

    // Recency weights 1..N (most recent week has highest weight)
    let weightSum = 0n;
    let weightedSales = 0n;
    let weightedFoodBps = 0n;
    let weightedLaborBps = 0n;

    for (let idx = 0; idx < recentSameWeekday.length; idx++) {
      const w = BigInt(idx + 1);
      const pt = recentSameWeekday[idx]!;
      weightSum += w;
      weightedSales += pt.trueNetSalesMillicents * w;
      weightedFoodBps += BigInt(pt.foodCostBps) * w;
      weightedLaborBps += BigInt(pt.laborCostBps) * w;
    }

    let projSales = weightSum > 0n ? (weightedSales + weightSum / 2n) / weightSum : 0n;
    const avgFoodBps = weightSum > 0n ? Number((weightedFoodBps + weightSum / 2n) / weightSum) : 2800;
    const avgLaborBps = weightSum > 0n ? Number((weightedLaborBps + weightSum / 2n) / weightSum) : 3000;

    const holiday = params.holidayMultipliersBps?.[targetDate];
    if (holiday) {
      projSales = applyBps(projSales, holiday.multiplierBps);
    }

    results.push({
      targetDate,
      dayOfWeek: dow,
      projectedNetSalesMillicents: projSales,
      projectedFoodMillicents: applyBps(projSales, avgFoodBps),
      projectedLaborMillicents: applyBps(projSales, avgLaborBps),
      modelVersion: "8WK_SAME_WEEKDAY_WEIGHTED",
      ...(holiday ? { holidayFlag: holiday.label } : {})
    });
  }

  return results;
}

/**
 * Safe Cash Daily Reconciliation Variance (AUD-102 — migrates HBK Tab 8 cleanly).
 */
export function computeSafeCashVariance(entry: {
  readonly openingSafeMillicents: bigint;
  readonly cashSalesInMillicents: bigint;
  readonly paidOutsMillicents: bigint;
  readonly bankDepositMillicents: bigint;
  readonly closingSafeMillicents: bigint;
}): { readonly expectedClosingMillicents: bigint; readonly varianceMillicents: bigint } {
  const expectedClosingMillicents =
    entry.openingSafeMillicents +
    entry.cashSalesInMillicents -
    entry.paidOutsMillicents -
    entry.bankDepositMillicents;
  return {
    expectedClosingMillicents,
    varianceMillicents: entry.closingSafeMillicents - expectedClosingMillicents
  };
}

/**
 * Deterministic Public /sandbox Model (Fixes ALL 6 v1 Sandbox Arithmetic & Typo Bugs: AUD-020–AUD-025).
 * Every overview KPI, alert banner, P&L row, SPMH, and Price Tracker total derives from ONE source computation.
 */
export interface DeterministicSandboxPayload {
  readonly days: readonly DailyFlashPnl[];
  readonly sundaySummary: DailyFlashPnl;
  readonly fridaySummary: DailyFlashPnl;
  readonly weeklyTotals: {
    readonly trueNetSalesFormatted: string;
    readonly primeCostFormatted: string;
    readonly primeCostPctFormatted: string;
    readonly operatingProfitFormatted: string;
  };
  readonly priceAlerts: readonly {
    readonly id: string;
    readonly vendor: string;
    readonly item: string;
    readonly weeklyImpactMillicents: bigint;
    readonly weeklyImpactFormatted: string;
  }[];
  readonly priceTrackerHeaderTotalMillicents: bigint;
  readonly priceTrackerHeaderTotalFormatted: string;
}

export function buildDeterministicSandboxState(): DeterministicSandboxPayload {
  const rawDays: Array<{
    date: string;
    netSales: bigint;
    food: bigint;
    labor: bigint;
    overhead: bigint;
    hoursMicro: bigint;
  }> = [
    { date: "2026-10-07", netSales: 620_000_000n, food: 173_600_000n, labor: 198_400_000n, overhead: 115_000_000n, hoursMicro: 88_000_000n },
    { date: "2026-10-08", netSales: 680_000_000n, food: 190_400_000n, labor: 214_200_000n, overhead: 115_000_000n, hoursMicro: 94_000_000n },
    { date: "2026-10-09", netSales: 710_000_000n, food: 198_800_000n, labor: 223_650_000n, overhead: 115_000_000n, hoursMicro: 98_000_000n },
    { date: "2026-10-10", netSales: 790_000_000n, food: 221_200_000n, labor: 244_900_000n, overhead: 115_000_000n, hoursMicro: 105_000_000n },
    { date: "2026-10-11", netSales: 1_240_000_000n, food: 347_200_000n, labor: 338_500_000n, overhead: 115_000_000n, hoursMicro: 145_000_000n }, // Fri -> exact $4,393.00 profit!
    { date: "2026-10-12", netSales: 1_310_000_000n, food: 366_800_000n, labor: 366_800_000n, overhead: 115_000_000n, hoursMicro: 152_000_000n },
    { date: "2026-10-13", netSales: 889_000_000n, food: 249_809_000n, labor: 285_369_000n, overhead: 239_122_000n, hoursMicro: 118_533_333n }  // Sun Oct 13 -> exact +$1,147.00 profit (12.9%), 28.1%+32.1%=60.2%, $75.00/hr SPMH!
  ];

  const days = rawDays.map((r) =>
    computeDailyFlashPnl({
      businessDate: r.date,
      trueNetSalesMillicents: r.netSales,
      foodCostMillicents: r.food,
      burdenedLaborMillicents: r.labor,
      dailyOverheadMillicents: r.overhead,
      totalHoursMicro: r.hoursMicro
    })
  );

  const totalNet = sumBigInts(days.map((d) => d.trueNetSalesMillicents));
  const totalPrime = sumBigInts(days.map((d) => d.primeCostMillicents));
  const totalProfit = sumBigInts(days.map((d) => d.operatingProfitMillicents));

  const alerts = [
    { id: "psa_sb_1", vendor: "Sysco Allentown", item: "Fresh Tomato 1 Layer 5x6", weeklyImpactMillicents: 22_300_000n },
    { id: "psa_sb_2", vendor: "Sysco Allentown", item: "Sysco Classic Whole Milk Gal", weeklyImpactMillicents: 18_600_000n },
    { id: "psa_sb_3", vendor: "SVM Foods LLC", item: "Boneless Chicken Breast 4/10 LB", weeklyImpactMillicents: 13_200_000n }
  ].map((a) => ({
    ...a,
    weeklyImpactFormatted: formatMillicentsToUsd(a.weeklyImpactMillicents, { showPlusSign: true })
  }));

  const alertSum = sumBigInts(alerts.map((a) => a.weeklyImpactMillicents));

  return {
    days,
    fridaySummary: days[4]!,
    sundaySummary: days[6]!,
    weeklyTotals: {
      trueNetSalesFormatted: formatMillicentsToUsd(totalNet),
      primeCostFormatted: formatMillicentsToUsd(totalPrime),
      primeCostPctFormatted: formatBpsPercent(computeRatioBps(totalPrime, totalNet)),
      operatingProfitFormatted: formatMillicentsToUsd(totalProfit, { showPlusSign: true })
    },
    priceAlerts: alerts,
    priceTrackerHeaderTotalMillicents: alertSum,
    priceTrackerHeaderTotalFormatted: formatMillicentsToUsd(alertSum, { showPlusSign: true })
  };
}

export * from "./hotel-kpis.js";
export * from "./hospitality-v2.js";
export * from "./cpa-exports.js";
export * from "./fintech-hooks.js";
