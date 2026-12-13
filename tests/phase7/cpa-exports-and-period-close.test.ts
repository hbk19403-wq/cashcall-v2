import { describe, expect, it } from "vitest";
import { parseDollarsToMillicents } from "@cashcall/domain-money";
import {
  buildMonthlyLenderPnl,
  buildTaxExportReport,
  computePeriodCloseControlHash,
  escapeSafeCsvText,
  renderLenderPnlCsv,
  renderTaxExportCsv
} from "@cashcall/domain-accounting";

describe("Phase 7: Lender-Ready Monthly P&L (OpEx vs CapEx/PIP), Period Close Control Hash & Tax Exports", () => {
  it("separates Hotel Routine OpEx from Below-the-Line CapEx/PIP and reconciles USALI NOI & roll-up KPIs by hand", () => {
    const pnl = buildMonthlyLenderPnl({
      vertical: "HOTEL",
      locationId: "loc_htl_oak",
      locationName: "Oakridge Inn & Suites",
      stateCode: "GA",
      periodStart: "2026-11-01",
      periodEnd: "2026-11-30",
      daysWithData: 30,
      availableRoomNights: 2400,
      occupiedRoomNights: 1800,
      roomRevenueMillicents: parseDollarsToMillicents("240000.00"),
      resortFeesIncludedMillicents: 0n,
      nonRoomRevenueMillicents: parseDollarsToMillicents("10000.00"),
      occupancyTaxCollectedMillicents: parseDollarsToMillicents("28800.00"),
      housekeepingLaborMillicents: parseDollarsToMillicents("28800.00"),
      linensAmenitiesMillicents: parseDollarsToMillicents("9600.00"),
      breakfastFnbMillicents: parseDollarsToMillicents("6000.00"),
      roomUtilitiesMillicents: parseDollarsToMillicents("4500.00"),
      routineMaintenanceMillicents: parseDollarsToMillicents("3100.00"),
      otaCommissionsMillicents: parseDollarsToMillicents("18000.00"),
      isolatedSurchargesMillicents: parseDollarsToMillicents("500.00"),
      capexPipFfeMillicents: parseDollarsToMillicents("12000.00"),
      capexPipPtacMillicents: parseDollarsToMillicents("9800.00"),
      capexPipSignageMillicents: parseDollarsToMillicents("4200.00"),
      capexPipBeddingMillicents: parseDollarsToMillicents("3000.00")
    });

    // Operating Revenue excludes pass-through occupancy tax ($28,800)
    expect(pnl.totalOperatingRevenueMillicents).toBe(parseDollarsToMillicents("250000.00"));
    expect(pnl.passThroughTaxCollectedMillicents).toBe(parseDollarsToMillicents("28800.00"));

    // Routine OpEx = 28800 + 9600 + 6000 + 4500 + 3100 + 18000 + 500 = $70,500.00 (28.20%)
    expect(pnl.totalOpexMillicents).toBe(parseDollarsToMillicents("70500.00"));
    expect(pnl.opexRatioBps).toBe(2820);

    // NOI = $250,000 - $70,500 = $179,500.00 (71.80%) — UNPOLLUTED by $29,000 CapEx/PIP!
    expect(pnl.noiMillicents).toBe(parseDollarsToMillicents("179500.00"));
    expect(pnl.noiMarginBps).toBe(7180);

    // Below-the-line CapEx/PIP = $12,000 + $9,800 + $4,200 + $3,000 = $29,000.00
    expect(pnl.totalCapexPipMillicents).toBe(parseDollarsToMillicents("29000.00"));
    expect(pnl.netCashFlowAfterCapexMillicents).toBe(parseDollarsToMillicents("150500.00"));

    // Hotel Sum-Based Roll-Up KPIs
    expect(pnl.hotelKpis?.occupancyBps).toBe(7500); // 1800 / 2400 = 75.00%
    expect(pnl.hotelKpis?.revparMillicents).toBe(parseDollarsToMillicents("100.00")); // 240000 / 2400
    expect(pnl.hotelKpis?.adrMillicents).toBe(13_333_333n); // $133.33333 (half-even)
    expect(pnl.hotelKpis?.cporMillicents).toBe(2_716_667n); // $48,900 / 1800 = $27.16667
    expect(pnl.hotelKpis?.netRevparOperatingMillicents).toBe(7_962_500n); // ($240k - $48.9k) / 2400 = $79.625
    expect(pnl.hotelKpis?.netRevparPostOtaMillicents).toBe(7_212_500n); // ($240k - $48.9k - $18k) / 2400 = $72.125
  });

  it("produces deterministic, order-independent, 1-millicent tamper-sensitive SHA-256 Period Close Control Hashes", () => {
    const restPnl = buildMonthlyLenderPnl({
      vertical: "RESTAURANT",
      locationId: "loc_rest_atl",
      locationName: "Peachtree Bistro",
      stateCode: "GA",
      periodStart: "2026-11-01",
      periodEnd: "2026-11-30",
      daysWithData: 30,
      trueNetSalesMillicents: parseDollarsToMillicents("160000.00"),
      deliveryGrossMillicents: parseDollarsToMillicents("24000.00"),
      salesTaxCollectedMillicents: parseDollarsToMillicents("14240.00"),
      foodAndBevCogsMillicents: parseDollarsToMillicents("44800.00"), // 28.00%
      paperAndSuppliesMillicents: parseDollarsToMillicents("4800.00"),
      burdenedLaborMillicents: parseDollarsToMillicents("46400.00"), // 29.00% -> Prime 57.00%
      deliveryCommissionsMillicents: parseDollarsToMillicents("6000.00"),
      allocatedOverheadMillicents: parseDollarsToMillicents("24000.00"),
      isolatedSurchargesMillicents: parseDollarsToMillicents("400.00"),
      capexRemodelMillicents: parseDollarsToMillicents("18500.00")
    });

    expect(restPnl.restaurantKpis?.primeCostBps).toBe(5700);
    expect(restPnl.noiMillicents).toBe(parseDollarsToMillicents("33600.00"));
    expect(restPnl.netCashFlowAfterCapexMillicents).toBe(parseDollarsToMillicents("15100.00"));

    const dayA = {
      businessDate: "2026-11-01",
      revenueMillicents: parseDollarsToMillicents("5000.00"),
      taxMillicents: parseDollarsToMillicents("445.00"),
      operatingCostMillicents: parseDollarsToMillicents("2850.00")
    };
    const dayB = {
      businessDate: "2026-11-02",
      revenueMillicents: parseDollarsToMillicents("6200.00"),
      taxMillicents: parseDollarsToMillicents("551.80"),
      operatingCostMillicents: parseDollarsToMillicents("3410.00")
    };
    const inv1 = {
      invoiceId: "inv_001",
      invoiceDate: "2026-11-01",
      fileSha256: "a".repeat(64),
      opexSubtotalMillicents: parseDollarsToMillicents("2200.00"),
      capexPipSubtotalMillicents: 0n,
      surchargesMillicents: parseDollarsToMillicents("25.00"),
      taxMillicents: 0n,
      totalMillicents: parseDollarsToMillicents("2225.00")
    };
    const inv2 = {
      invoiceId: "inv_002",
      invoiceDate: "2026-11-15",
      fileSha256: "b".repeat(64),
      opexSubtotalMillicents: 0n,
      capexPipSubtotalMillicents: parseDollarsToMillicents("18500.00"),
      surchargesMillicents: 0n,
      taxMillicents: 0n,
      totalMillicents: parseDollarsToMillicents("18500.00")
    };

    const h1 = computePeriodCloseControlHash({
      pnl: restPnl,
      dailyFingerprints: [dayA, dayB],
      invoiceFingerprints: [inv1, inv2]
    });
    const h2 = computePeriodCloseControlHash({
      pnl: restPnl,
      dailyFingerprints: [dayB, dayA], // Reversed order -> MUST produce identical SHA-256!
      invoiceFingerprints: [inv2, inv1]
    });

    expect(h1.ledgerSha256Checksum).toMatch(/^[0-9a-f]{64}$/);
    expect(h1.ledgerSha256Checksum).toBe(h2.ledgerSha256Checksum);

    // Tamper 1 single millicent on inv1 -> MUST produce a completely different SHA-256!
    const hTampered = computePeriodCloseControlHash({
      pnl: restPnl,
      dailyFingerprints: [dayA, dayB],
      invoiceFingerprints: [{ ...inv1, opexSubtotalMillicents: inv1.opexSubtotalMillicents + 1n }, inv2]
    });
    expect(hTampered.ledgerSha256Checksum).not.toBe(h1.ledgerSha256Checksum);
  });

  it("generates Sales Tax (Restaurant) and Occupancy Tax (Hotel) exports and neutralizes CSV formula injection", () => {
    const occTax = buildTaxExportReport({
      vertical: "HOTEL",
      locationId: "loc_htl_oak",
      locationName: "=CMD|' /C calc'!A0 Inn",
      stateCode: "GA",
      periodStart: "2026-11-01",
      periodEnd: "2026-11-02",
      configuredTaxRateBps: 1200, // 12.00% combined state + local hotel occupancy tax
      dailyRows: [
        {
          businessDate: "2026-11-01",
          taxableBaseMillicents: parseDollarsToMillicents("8000.00"),
          nonTaxableOrOtherMillicents: parseDollarsToMillicents("350.00"),
          collectedTaxMillicents: parseDollarsToMillicents("960.00"),
          platformRemittedTaxMillicents: parseDollarsToMillicents("120.00")
        },
        {
          businessDate: "2026-11-02",
          taxableBaseMillicents: parseDollarsToMillicents("10000.00"),
          nonTaxableOrOtherMillicents: parseDollarsToMillicents("400.00"),
          collectedTaxMillicents: parseDollarsToMillicents("1200.00"),
          platformRemittedTaxMillicents: parseDollarsToMillicents("180.00")
        }
      ]
    });

    expect(occTax.taxKind).toBe("OCCUPANCY_TAX");
    expect(occTax.totals.taxableBaseMillicents).toBe(parseDollarsToMillicents("18000.00"));
    expect(occTax.totals.collectedTaxMillicents).toBe(parseDollarsToMillicents("2160.00"));
    expect(occTax.totals.expectedTaxAtConfiguredRateMillicents).toBe(parseDollarsToMillicents("2160.00"));
    expect(occTax.totals.platformRemittedTaxMillicents).toBe(parseDollarsToMillicents("300.00"));
    expect(occTax.totals.netDirectRemittanceDueMillicents).toBe(parseDollarsToMillicents("1860.00"));
    expect(occTax.totals.effectiveTaxRateBps).toBe(1200);

    const taxCsv = renderTaxExportCsv(occTax);
    expect(taxCsv).toContain("OCCUPANCY_TAX");
    expect(taxCsv).toContain("PERIOD_TOTAL");
    expect(taxCsv).toContain("$1,860.00");
    // Formula injection MUST be neutralized with a leading single quote!
    expect(escapeSafeCsvText("=SUM(A1:A10)")).toBe("'=SUM(A1:A10)");
    expect(taxCsv).toContain("'=CMD|' /C calc'!A0 Inn");
    expect(taxCsv).not.toMatch(/^=CMD/m);

    // Also confirm Lender P&L CSV renders OpEx & CapEx/PIP sections cleanly
    const salesTax = buildTaxExportReport({
      vertical: "RESTAURANT",
      locationId: "loc_rest_atl",
      locationName: "Peachtree Bistro",
      stateCode: "GA",
      periodStart: "2026-11-01",
      periodEnd: "2026-11-01",
      configuredTaxRateBps: 890,
      dailyRows: [
        {
          businessDate: "2026-11-01",
          taxableBaseMillicents: parseDollarsToMillicents("10000.00"),
          nonTaxableOrOtherMillicents: 0n,
          collectedTaxMillicents: parseDollarsToMillicents("890.00"),
          platformRemittedTaxMillicents: parseDollarsToMillicents("89.00")
        }
      ]
    });
    expect(salesTax.taxKind).toBe("SALES_TAX");
    expect(salesTax.totals.netDirectRemittanceDueMillicents).toBe(parseDollarsToMillicents("801.00"));

    const samplePnlCsv = renderLenderPnlCsv(
      buildMonthlyLenderPnl({
        vertical: "HOTEL",
        locationId: "loc_1",
        locationName: "=HYPERLINK(\"http://evil\")",
        stateCode: "GA",
        periodStart: "2026-11-01",
        periodEnd: "2026-11-30",
        daysWithData: 1,
        availableRoomNights: 100,
        occupiedRoomNights: 80,
        roomRevenueMillicents: parseDollarsToMillicents("10000.00"),
        resortFeesIncludedMillicents: 0n,
        nonRoomRevenueMillicents: 0n,
        occupancyTaxCollectedMillicents: parseDollarsToMillicents("1200.00"),
        housekeepingLaborMillicents: parseDollarsToMillicents("1200.00"),
        linensAmenitiesMillicents: 0n,
        breakfastFnbMillicents: 0n,
        roomUtilitiesMillicents: 0n,
        routineMaintenanceMillicents: 0n,
        otaCommissionsMillicents: 0n,
        isolatedSurchargesMillicents: 0n,
        capexPipFfeMillicents: parseDollarsToMillicents("5000.00"),
        capexPipPtacMillicents: 0n,
        capexPipSignageMillicents: 0n,
        capexPipBeddingMillicents: 0n
      }),
      "a".repeat(64)
    );
    expect(samplePnlCsv).toContain("TOTAL_OPEX");
    expect(samplePnlCsv).toContain("TOTAL_CAPEX_PIP");
    expect(samplePnlCsv).toContain(`SHA256:${"a".repeat(64)}`);
    expect(samplePnlCsv).toContain("'=HYPERLINK");
  });
});
