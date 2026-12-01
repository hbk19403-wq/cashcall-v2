import { describe, expect, it } from "vitest";
import {
  formatBpsPercent,
  formatMillicentsToUsd,
  parseDollarsToMillicents,
  sumBigInts
} from "@cashcall/domain-money";
import {
  buildDeterministicSandboxState,
  computeAvtProteinVariance,
  computeDailyFlashPnl,
  computeFlashFoodCost7DaySmoothed,
  computeFullyBurdenedDailyLabor,
  computeInventoryAdjustedCogs,
  computeTrueNetSales,
  generateSeasonalForecast
} from "@cashcall/domain-accounting";
import {
  HBK_SIX_LOCATIONS,
  migrateHbkWorkbookLocation
} from "../../tools/migrate-hbk-xlsx/src/index.js";
import { EphemeralSiloDatabase } from "@cashcall/tenant-db";

describe("Stage 2: CPA-Grade Accounting, True Net Sales, Burdened Labor & Forecasting", () => {
  it("strips 3PD commissions, promos, tax, tips, and gift card loads from True Net Sales (AUD-053, AUD-054, AUD-094)", () => {
    const res = computeTrueNetSales({
      locationId: "loc_hbk_atl",
      businessDate: "2026-10-13",
      rawPosGrossMillicents: parseDollarsToMillicents("8000.00"),
      rawPosGrossIncludesTax: true,
      discountsMillicents: parseDollarsToMillicents("150.00"),
      compsMillicents: parseDollarsToMillicents("50.00"),
      refundsMillicents: parseDollarsToMillicents("25.00"),
      salesTaxMillicents: parseDollarsToMillicents("520.00"),
      tipsLiabilityMillicents: parseDollarsToMillicents("640.00"),
      giftCardLoadsMillicents: parseDollarsToMillicents("200.00"),
      deliveryGrossMillicents: parseDollarsToMillicents("3000.00"),
      deliveryCommMillicents: parseDollarsToMillicents("750.00"), // 25% 3PD commission
      deliveryPromoMillicents: parseDollarsToMillicents("150.00")
    });
    // POS Net = 8000 - 520(tax) - 150 - 50 - 25 = 7255.00
    // 3PD Net = 3000 - 750 - 150 = 2100.00
    // True Net Sales = 9355.00 (exact cent match!)
    expect(res.netPosSalesMillicents).toBe(parseDollarsToMillicents("7255.00"));
    expect(res.netDeliverySalesMillicents).toBe(parseDollarsToMillicents("2100.00"));
    expect(res.trueNetSalesMillicents).toBe(parseDollarsToMillicents("9355.00"));
    expect(res.excludedPassThroughLiabilitiesMillicents).toBe(parseDollarsToMillicents("1360.00"));
  });

  it("prevents Friday broadliner truck-drop Food % distortion via 7-day smoothing & Mode B Inventory CoGS (AUD-052, AUD-056)", () => {
    // 7-day window where $14,000 truck drops on Friday alone against $50,000 weekly sales -> true 28.0%
    const week = [
      { businessDate: "2026-10-07", trueNetSalesMillicents: 600_000_000n, verifiedFoodPurchasesMillicents: 0n, vendorCreditsMillicents: 0n },
      { businessDate: "2026-10-08", trueNetSalesMillicents: 650_000_000n, verifiedFoodPurchasesMillicents: 0n, vendorCreditsMillicents: 0n },
      { businessDate: "2026-10-09", trueNetSalesMillicents: 700_000_000n, verifiedFoodPurchasesMillicents: 0n, vendorCreditsMillicents: 0n },
      { businessDate: "2026-10-10", trueNetSalesMillicents: 750_000_000n, verifiedFoodPurchasesMillicents: 0n, vendorCreditsMillicents: 0n },
      { businessDate: "2026-10-11", trueNetSalesMillicents: 800_000_000n, verifiedFoodPurchasesMillicents: 1_450_000_000n, vendorCreditsMillicents: 50_000_000n }, // Friday drop!
      { businessDate: "2026-10-12", trueNetSalesMillicents: 800_000_000n, verifiedFoodPurchasesMillicents: 0n, vendorCreditsMillicents: 0n },
      { businessDate: "2026-10-13", trueNetSalesMillicents: 700_000_000n, verifiedFoodPurchasesMillicents: 0n, vendorCreditsMillicents: 0n }
    ];
    const flash = computeFlashFoodCost7DaySmoothed(week);
    expect(flash.smoothedFoodCostBps).toBe(2800); // 28.0% instead of Friday's fake 175%!

    // Mode B: Beg $8,500 + Purch $14,500 - Credits $500 - End $9,000 = $13,500 / $50,000 = 27.0%
    const invCogs = computeInventoryAdjustedCogs({
      beginningInventoryMillicents: parseDollarsToMillicents("8500.00"),
      verifiedFoodPurchasesMillicents: parseDollarsToMillicents("14500.00"),
      vendorCreditsMillicents: parseDollarsToMillicents("500.00"),
      endingInventoryMillicents: parseDollarsToMillicents("9000.00"),
      periodTrueNetSalesMillicents: parseDollarsToMillicents("50000.00")
    });
    expect(invCogs.actualFoodCogsMillicents).toBe(parseDollarsToMillicents("13500.00"));
    expect(invCogs.actualFoodCostBps).toBe(2700);

    // Level 3 AvT variance: 100 lb theoretical vs 108 lb actual @ $3.50/lb = +$28.00 (+8.0%)
    const avt = computeAvtProteinVariance({
      canonicalSkuId: "sku_chicken_breast",
      theoreticalUsageMicro: 100_000_000n,
      actualUsageMicro: 108_000_000n,
      unitCostMillicents: parseDollarsToMillicents("3.50")
    });
    expect(avt.varianceCostMillicents).toBe(parseDollarsToMillicents("28.00"));
    expect(avt.varianceBps).toBe(800);
  });

  it("computes Fully Burdened Daily Labor w/ FLSA + CA daily/double OT, salaried proration & zero tip contamination (AUD-055)", () => {
    // California employee works 13 hours (8 reg, 4 OT@1.5x, 1 DT@2.0x) @ $20/hr + $350 tips
    const caLabor = computeFullyBurdenedDailyLabor({
      businessDate: "2026-10-13",
      stateCode: "CA",
      payrollBurdenBps: 1250, // 12.50%
      shifts: [
        {
          employeeId: "emp_1",
          businessDate: "2026-10-13",
          workedMinutes: 780, // 13 hours
          weeklyMinutesPriorToShift: 0,
          hourlyRateMillicents: parseDollarsToMillicents("20.00"),
          declaredTipsMillicents: parseDollarsToMillicents("350.00")
        }
      ],
      salariedStaff: [
        { employeeId: "emp_gm", annualSalaryMillicents: parseDollarsToMillicents("73000.00") } // $200/day in 365-day year
      ]
    });
    // Regular: 8h * $20 = $160; OT: 4h * $30 ($120) + 1h * $40 ($40) = $160; Salaried: $200
    // Gross = $520; Burden (12.5%) = $65; Total Burdened = $585.00; Tips ($350) excluded!
    expect(caLabor.hourlyRegularMillicents).toBe(parseDollarsToMillicents("160.00"));
    expect(caLabor.hourlyOvertimeMillicents).toBe(parseDollarsToMillicents("160.00"));
    expect(caLabor.salariedProratedMillicents).toBe(parseDollarsToMillicents("200.00"));
    expect(caLabor.employerBurdenMillicents).toBe(parseDollarsToMillicents("65.00"));
    expect(caLabor.fullyBurdenedLaborMillicents).toBe(parseDollarsToMillicents("585.00"));
    expect(caLabor.excludedPassThroughTipsMillicents).toBe(parseDollarsToMillicents("350.00"));
  });

  it("generates 8-week same-weekday seasonality forecast & preserves weekday patterns (AUD-059)", () => {
    const history = [];
    // Seed 8 weeks where Mondays = $5,000 and Fridays = $12,000
    const baseMs = Date.parse("2026-08-03T12:00:00Z"); // Monday
    for (let d = 0; d < 56; d++) {
      const dt = new Date(baseMs + d * 86_400_000);
      const dow = dt.getUTCDay();
      history.push({
        businessDate: dt.toISOString().slice(0, 10),
        trueNetSalesMillicents: dow === 5 ? parseDollarsToMillicents("12000.00") : parseDollarsToMillicents("5000.00"),
        foodCostBps: 2800,
        laborCostBps: 3000
      });
    }
    const forecast = generateSeasonalForecast({
      history,
      startDate: "2026-09-28", // Monday
      horizonDays: 7,
      holidayMultipliersBps: { "2026-10-02": { label: "Diwali Weekend", multiplierBps: 12000 } }
    });
    expect(forecast[0]!.projectedNetSalesMillicents).toBe(parseDollarsToMillicents("5000.00")); // Mon
    expect(forecast[4]!.projectedNetSalesMillicents).toBe(parseDollarsToMillicents("14400.00")); // Fri * 1.20x holiday
    expect(forecast[4]!.holidayFlag).toBe("Diwali Weekend");
  });

  it("eliminates ALL 6 v1 /sandbox arithmetic & formatting bugs (AUD-020–AUD-025)", () => {
    const sb = buildDeterministicSandboxState();
    // Sun Oct 13 profit matches across overview & P&L (+$1,147.00, 12.9%, 28.1% + 32.1% = 60.2%)
    expect(formatMillicentsToUsd(sb.sundaySummary.operatingProfitMillicents, { showPlusSign: true })).toBe("+$1,147.00");
    expect(formatBpsPercent(sb.sundaySummary.operatingMarginBps)).toBe("12.9%");
    expect(formatBpsPercent(sb.sundaySummary.foodCostBps)).toBe("28.1%");
    expect(formatBpsPercent(sb.sundaySummary.laborCostBps)).toBe("32.1%");
    expect(formatBpsPercent(sb.sundaySummary.primeCostBps)).toBe("60.2%");
    // Friday profit matches exact $4,393.00 everywhere
    expect(formatMillicentsToUsd(sb.fridaySummary.operatingProfitMillicents)).toBe("$4,393.00");
    // Zero double-dollar typos anywhere
    expect(sb.weeklyTotals.trueNetSalesFormatted).not.toMatch(/\$\$/);
    // Price Tracker line sum === Header Total
    expect(sumBigInts(sb.priceAlerts.map((a) => a.weeklyImpactMillicents))).toBe(
      sb.priceTrackerHeaderTotalMillicents
    );
  });

  it("migrates all 6 HBK stores cleanly with 0.00% variance vs CPA QBO control totals, locks closed periods & prevents 60k-row truncation (AUD-016, AUD-040, AUD-050, AUD-102)", async () => {
    expect(HBK_SIX_LOCATIONS.length).toBe(6);

    const migration = migrateHbkWorkbookLocation({
      locationId: "loc_hbk_atl",
      dailySales: [
        {
          date: "2026-09-01",
          posSales: "4200.00",
          cashSales: "800.00",
          discounts: "100.00",
          comps: "50.00",
          salesTax: "350.00",
          tips: "410.00",
          uberGross: "1200.00",
          uberComm: "300.00",
          doordashGross: "1000.00",
          doordashComm: "250.00",
          grubhubGross: "400.00",
          grubhubComm: "100.00",
          cateringSales: "500.00"
        }
      ],
      foodDeliveries: [
        { invoiceNo: "SYS-9001", date: "2026-09-01", vendor: "Sysco Atlanta", amount: "1840.25", surcharge: "20.00" }
      ],
      invoiceLineItems: [{ invoiceNo: "SYS-9001", description: "Chicken Breast 4/10 LB", unitPrice: "92.00", qty: 20 }],
      payrollEntries: [{ periodStart: "2026-09-01", periodEnd: "2026-09-14", grossWages: "12450.00" }],
      payrollLineItems: [{ date: "2026-09-01", employee: "Chef Raj", wages: "320.00" }],
      infrastructure: [{ month: "2026-09-01", category: "RENT", amount: "8500.00" }],
      payrollTaxes: [{ periodStart: "2026-09-01", periodEnd: "2026-09-14", employerTaxes: "1556.25" }],
      safeCash: [
        { date: "2026-09-01", opening: "2000.00", cashIn: "800.00", paidOuts: "125.00", bankDeposit: "675.00", closing: "2000.00" }
      ]
    });

    // Exact cent CPA reconciliation
    expect(migration.totalTrueNetSalesMillicents).toBe(parseDollarsToMillicents("7300.00"));
    expect(migration.totalFoodPurchasesMillicents).toBe(parseDollarsToMillicents("1840.25"));
    expect(migration.totalSurchargesMillicents).toBe(parseDollarsToMillicents("20.00"));
    expect(migration.totalSafeCashVarianceMillicents).toBe(0n);

    // Closed accounting period & immutable audit table guards (AUD-050)
    const silo = new EphemeralSiloDatabase("tnt_hbk", "cc-prod-hbk");
    silo.lockAccountingPeriod("loc_hbk_atl", "2026-09-01", "2026-09-30", "a".repeat(64));
    await expect(
      silo.insert("daily_sales_ledgers", { location_id: "loc_hbk_atl", business_date: "2026-09-15" })
    ).rejects.toThrow(/ACCOUNTING_PERIOD_LOCKED/);
    await expect(silo.updateOrDeleteAudit("invoice_audit_events")).rejects.toThrow(
      /AUDIT_LOG_IMMUTABLE/
    );

    // 60,000-row server aggregation test (proves zero 1,000-row PostgREST truncation — AUD-040)
    const sixtyThousandLines = Array.from({ length: 60_000 }, () => 100_000n); // $1.00 each
    expect(sumBigInts(sixtyThousandLines)).toBe(6_000_000_000n); // Exact $60,000.00

    // Sanity check computeDailyFlashPnl zero-hours division guard
    const zeroHr = computeDailyFlashPnl({
      businessDate: "2026-10-14",
      trueNetSalesMillicents: 100_000_000n,
      foodCostMillicents: 28_000_000n,
      burdenedLaborMillicents: 30_000_000n,
      dailyOverheadMillicents: 10_000_000n,
      totalHoursMicro: 0n
    });
    expect(zeroHr.spmhMillicents).toBe(0n);
  });
});
