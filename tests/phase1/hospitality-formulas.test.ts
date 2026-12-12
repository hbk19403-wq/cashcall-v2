import { describe, expect, it } from "vitest";
import {
  MILLICENTS_PER_CENT,
  parseDollarsToMillicents,
  sumBigInts
} from "@cashcall/domain-money";
import {
  accrueAmountOverServicePeriod,
  computeHotelDailyKpis,
  computeHotelRollupKpis,
  computeHousekeepingMinutesPerRoom,
  computeRestaurantDailyKpisV2,
  computeRestaurantNetSalesV2,
  computeRestaurantRollupKpis
} from "@cashcall/domain-accounting";

describe("Phase 1: Hand-Reconciled Hotel KPI Formulas (Occupancy, ADR, RevPAR, CPOR, Net RevPAR)", () => {
  it("reconciles Worked Example 1 (85-key motel, USALI defaults, Operating & Post-OTA Net RevPAR)", () => {
    // Property: 85 physical rooms, 5 OOO -> 80 available rooms
    // Occupied: 60 paid (+2 comp excluded, +1 house-use does not shrink available by default)
    // Room Revenue: $7,500.00 (occupancy tax $900, resort fees $480, non-room $310 excluded)
    // Daily Accrued CPOR Inputs:
    //   Housekeeping $960 + Linens $270 + Breakfast $330 + Utilities $240 = $1,800.00
    // Daily Accrued OTA Commissions: $560.00
    //
    // Hand-verified expectations:
    //   Occupancy = 60 / 80 = 75.00% = 7500 bps
    //   ADR       = $7,500.00 / 60 = $125.00 (12,500,000 millicents)
    //   RevPAR    = $7,500.00 / 80 = $93.75  (9,375,000 millicents) == $125.00 * 0.75
    //   CPOR      = $1,800.00 / 60 = $30.00  (3,000,000 millicents)
    //   Net RevPAR (Operating) = ($7,500 - $1,800) / 80 = $5,700 / 80 = $71.25 == $93.75 - ($30 * 0.75)
    //   Net RevPAR (Post-OTA)  = ($7,500 - $1,800 - $560) / 80 = $5,140 / 80 = $64.25 == $71.25 - $7.00
    const res = computeHotelDailyKpis({
      locationId: "loc_motel_01",
      businessDate: "2026-10-15",
      totalPhysicalRooms: 85,
      outOfOrderRooms: 5,
      paidOccupiedRooms: 60,
      compRooms: 2,
      houseUseRooms: 1,
      roomRevenueMillicents: parseDollarsToMillicents("7500.00"),
      resortFeesMillicents: parseDollarsToMillicents("480.00"),
      occupancyTaxMillicents: parseDollarsToMillicents("900.00"),
      nonRoomRevenueMillicents: parseDollarsToMillicents("310.00"),
      accruedHousekeepingLaborMillicents: parseDollarsToMillicents("960.00"),
      accruedLinensAmenitiesMillicents: parseDollarsToMillicents("270.00"),
      accruedBreakfastFnbMillicents: parseDollarsToMillicents("330.00"),
      accruedRoomUtilitiesMillicents: parseDollarsToMillicents("240.00"),
      accruedOtaCommissionsMillicents: parseDollarsToMillicents("560.00")
    });

    expect(res.dayState).toBe("SYNCED");
    expect(res.missingInputs).toEqual([]);
    expect(res.optionalMissingInputs).toEqual([]);
    expect(res.availableRooms).toBe(80);
    expect(res.occupiedRooms).toBe(60);
    expect(res.effectiveRoomRevenueMillicents).toBe(750_000_000n);
    expect(res.totalCporCostMillicents).toBe(180_000_000n);

    expect(res.occupancyBps).toBe(7500);
    expect(res.adrMillicents).toBe(12_500_000n); // $125.00
    expect(res.revparMillicents).toBe(9_375_000n); // $93.75
    expect(res.cporMillicents).toBe(3_000_000n); // $30.00
    expect(res.netRevparOperatingMillicents).toBe(7_125_000n); // $71.25
    expect(res.netRevparPostOtaMillicents).toBe(6_425_000n); // $64.25
  });

  it("reconciles Worked Example 2 (configurable comp rooms, house-use, and resort fee policy)", () => {
    // Available = 85 - 5 OOO - 1 house-use = 79
    // Occupied  = 60 paid + 2 comp = 62
    // Effective Room Revenue = $7,500 + $480 resort fees = $7,980.00
    // Occupancy = 62 / 79 = 0.784810126... -> 7848 bps
    // ADR       = 798,000,000 / 62 = 12,870,967.7419... -> 12,870,968 millicents ($128.71)
    // RevPAR    = 798,000,000 / 79 = 10,101,265.8227... -> 10,101,266 millicents ($101.01)
    const res = computeHotelDailyKpis({
      locationId: "loc_hotel_02",
      businessDate: "2026-10-15",
      totalPhysicalRooms: 85,
      outOfOrderRooms: 5,
      paidOccupiedRooms: 60,
      compRooms: 2,
      houseUseRooms: 1,
      roomRevenueMillicents: parseDollarsToMillicents("7500.00"),
      resortFeesMillicents: parseDollarsToMillicents("480.00"),
      accruedHousekeepingLaborMillicents: parseDollarsToMillicents("960.00"),
      accruedLinensAmenitiesMillicents: parseDollarsToMillicents("270.00"),
      accruedBreakfastFnbMillicents: parseDollarsToMillicents("330.00"),
      accruedRoomUtilitiesMillicents: parseDollarsToMillicents("240.00"),
      policy: {
        compRoomsInOccupancy: true,
        houseUseReducesAvailable: true,
        includeResortFeesInRoomRev: true
      }
    });

    expect(res.dayState).toBe("SYNCED");
    expect(res.availableRooms).toBe(79);
    expect(res.occupiedRooms).toBe(62);
    expect(res.effectiveRoomRevenueMillicents).toBe(798_000_000n);
    expect(res.occupancyBps).toBe(7848);
    expect(res.adrMillicents).toBe(12_870_968n);
    expect(res.revparMillicents).toBe(10_101_266n);
    // OTA commissions omitted -> Post-OTA Net RevPAR MUST be null (never assumed $0)
    expect(res.netRevparPostOtaMillicents).toBeNull();
    expect(res.optionalMissingInputs).toContain("ota_commissions");
  });

  it("strictly distinguishes CLOSED, UNSYNCED, ZERO_ACTIVITY, PARTIAL, and zero-denominator nulls", () => {
    const closed = computeHotelDailyKpis({
      locationId: "loc_h1",
      businessDate: "2026-12-25",
      isClosedDay: true,
      totalPhysicalRooms: 50,
      outOfOrderRooms: 0,
      paidOccupiedRooms: null,
      roomRevenueMillicents: null,
      accruedHousekeepingLaborMillicents: null,
      accruedLinensAmenitiesMillicents: null,
      accruedBreakfastFnbMillicents: null,
      accruedRoomUtilitiesMillicents: null
    });
    expect(closed.dayState).toBe("CLOSED");
    expect(closed.occupancyBps).toBeNull();
    expect(closed.missingInputs).toEqual([]);

    const unsynced = computeHotelDailyKpis({
      locationId: "loc_h1",
      businessDate: "2026-10-16",
      isSynced: false,
      totalPhysicalRooms: null,
      outOfOrderRooms: null,
      paidOccupiedRooms: null,
      roomRevenueMillicents: null,
      accruedHousekeepingLaborMillicents: null,
      accruedLinensAmenitiesMillicents: null,
      accruedBreakfastFnbMillicents: null,
      accruedRoomUtilitiesMillicents: null
    });
    expect(unsynced.dayState).toBe("UNSYNCED");
    expect(unsynced.missingInputs).toEqual(["pms_night_audit"]);
    expect(unsynced.revparMillicents).toBeNull();

    // $0 day (open & synced, 0 occupied rooms, $0 revenue, $0 variable room costs)
    const zeroDay = computeHotelDailyKpis({
      locationId: "loc_h1",
      businessDate: "2026-10-17",
      totalPhysicalRooms: 40,
      outOfOrderRooms: 0,
      paidOccupiedRooms: 0,
      roomRevenueMillicents: 0n,
      accruedHousekeepingLaborMillicents: 0n,
      accruedLinensAmenitiesMillicents: 0n,
      accruedBreakfastFnbMillicents: 0n,
      accruedRoomUtilitiesMillicents: 0n
    });
    expect(zeroDay.dayState).toBe("ZERO_ACTIVITY");
    expect(zeroDay.occupancyBps).toBe(0); // 0 / 40 = 0.00%
    expect(zeroDay.revparMillicents).toBe(0n); // $0 / 40 = $0.00
    expect(zeroDay.adrMillicents).toBeNull(); // $0 / 0 = undefined -> null!
    expect(zeroDay.cporMillicents).toBeNull(); // $0 / 0 = undefined -> null!

    // Partial day: PMS synced, but room utilities missing -> MUST mark PARTIAL and name missing input
    const partial = computeHotelDailyKpis({
      locationId: "loc_h1",
      businessDate: "2026-10-18",
      totalPhysicalRooms: 40,
      outOfOrderRooms: 0,
      paidOccupiedRooms: 30,
      roomRevenueMillicents: parseDollarsToMillicents("3600.00"),
      accruedHousekeepingLaborMillicents: parseDollarsToMillicents("400.00"),
      accruedLinensAmenitiesMillicents: parseDollarsToMillicents("120.00"),
      accruedBreakfastFnbMillicents: parseDollarsToMillicents("150.00"),
      accruedRoomUtilitiesMillicents: null
    });
    expect(partial.dayState).toBe("PARTIAL");
    expect(partial.missingInputs).toEqual(["room_utilities"]);
    expect(partial.occupancyBps).toBe(7500);
    expect(partial.adrMillicents).toBe(12_000_000n); // $120.00
    expect(partial.revparMillicents).toBe(9_000_000n); // $90.00
    expect(partial.cporMillicents).toBeNull();
    expect(partial.netRevparOperatingMillicents).toBeNull();

    // All rooms OOO -> availableRooms === 0 -> Occupancy & RevPAR MUST be null
    const allOoo = computeHotelDailyKpis({
      locationId: "loc_h1",
      businessDate: "2026-10-19",
      totalPhysicalRooms: 40,
      outOfOrderRooms: 40,
      paidOccupiedRooms: 0,
      roomRevenueMillicents: 0n,
      accruedHousekeepingLaborMillicents: 0n,
      accruedLinensAmenitiesMillicents: 0n,
      accruedBreakfastFnbMillicents: 0n,
      accruedRoomUtilitiesMillicents: 0n
    });
    expect(allOoo.availableRooms).toBe(0);
    expect(allOoo.occupancyBps).toBeNull();
    expect(allOoo.revparMillicents).toBeNull();
    expect(allOoo.netRevparOperatingMillicents).toBeNull();
  });

  it("reconciles Worked Example 4 (Hotel Roll-Up sums raw totals and NEVER averages percentages)", () => {
    // Day 1: 10 avail, 10 occ (100%), Rev $2,000 ($200 ADR, $200 RevPAR), CPOR cost $200
    const day1 = computeHotelDailyKpis({
      locationId: "loc_h1",
      businessDate: "2026-10-01",
      totalPhysicalRooms: 10,
      outOfOrderRooms: 0,
      paidOccupiedRooms: 10,
      roomRevenueMillicents: parseDollarsToMillicents("2000.00"),
      accruedHousekeepingLaborMillicents: parseDollarsToMillicents("100.00"),
      accruedLinensAmenitiesMillicents: parseDollarsToMillicents("40.00"),
      accruedBreakfastFnbMillicents: parseDollarsToMillicents("30.00"),
      accruedRoomUtilitiesMillicents: parseDollarsToMillicents("30.00"),
      accruedOtaCommissionsMillicents: parseDollarsToMillicents("150.00")
    });
    // Day 2: 90 avail, 45 occ (50%), Rev $4,500 ($100 ADR, $50 RevPAR), CPOR cost $1,450
    const day2 = computeHotelDailyKpis({
      locationId: "loc_h1",
      businessDate: "2026-10-02",
      totalPhysicalRooms: 90,
      outOfOrderRooms: 0,
      paidOccupiedRooms: 45,
      roomRevenueMillicents: parseDollarsToMillicents("4500.00"),
      accruedHousekeepingLaborMillicents: parseDollarsToMillicents("700.00"),
      accruedLinensAmenitiesMillicents: parseDollarsToMillicents("250.00"),
      accruedBreakfastFnbMillicents: parseDollarsToMillicents("300.00"),
      accruedRoomUtilitiesMillicents: parseDollarsToMillicents("200.00"),
      accruedOtaCommissionsMillicents: parseDollarsToMillicents("450.00")
    });

    // Naive average would wrongly say Occ = 75.0% and ADR = $150.00!
    // True Roll-Up: Avail=100, Occ=55, Rev=$6,500, CPORCost=$1,650, OTA=$600
    //   Occ = 55/100 = 5500 bps (55.0%)
    //   ADR = 650,000,000 / 55 = 11,818,181.818... -> 11,818,182 millicents ($118.18)
    //   RevPAR = 650,000,000 / 100 = 6,500,000 millicents ($65.00)
    //   CPOR = 165,000,000 / 55 = 3,000,000 millicents ($30.00)
    //   Net RevPAR (Op) = ($6,500 - $1,650) / 100 = $48.50 (4,850,000)
    //   Net RevPAR (Post-OTA) = ($6,500 - $1,650 - $600) / 100 = $42.50 (4,250,000)
    const rollup = computeHotelRollupKpis([day1, day2]);
    expect(rollup.isPartial).toBe(false);
    expect(rollup.totalAvailableRooms).toBe(100);
    expect(rollup.totalOccupiedRooms).toBe(55);
    expect(rollup.occupancyBps).toBe(5500);
    expect(rollup.adrMillicents).toBe(11_818_182n);
    expect(rollup.revparMillicents).toBe(6_500_000n);
    expect(rollup.cporMillicents).toBe(3_000_000n);
    expect(rollup.netRevparOperatingMillicents).toBe(4_850_000n);
    expect(rollup.netRevparPostOtaMillicents).toBe(4_250_000n);
  });

  it("reconciles Worked Example 5 (Housekeeping Minutes-per-Room exact boundary)", () => {
    // 20 check-outs * 30 min + 10 stayovers * 15 min = 750 expected min across 30 rooms
    const onTarget = computeHousekeepingMinutesPerRoom({
      checkoutsCount: 20,
      stayoversCount: 10,
      housekeepingWorkedMinutes: 750
    });
    expect(onTarget.expectedTotalMinutes).toBe(750);
    expect(onTarget.varianceMinutes).toBe(0);
    expect(onTarget.actualMinutesPerRoomTenths).toBe(250); // 25.0 min/room
    expect(onTarget.minutesPerCheckoutEquivalentTenths).toBe(300); // 30.0 min/checkout-eq
    expect(onTarget.isOverTarget).toBe(false);

    const overTarget = computeHousekeepingMinutesPerRoom({
      checkoutsCount: 20,
      stayoversCount: 10,
      housekeepingWorkedMinutes: 751
    });
    expect(overTarget.varianceMinutes).toBe(1);
    expect(overTarget.isOverTarget).toBe(true);

    const zeroRooms = computeHousekeepingMinutesPerRoom({
      checkoutsCount: 0,
      stayoversCount: 0,
      housekeepingWorkedMinutes: 120
    });
    expect(zeroRooms.actualMinutesPerRoomTenths).toBeNull();
    expect(zeroRooms.minutesPerCheckoutEquivalentTenths).toBeNull();
    expect(zeroRooms.varianceBps).toBeNull();
    expect(zeroRooms.isOverTarget).toBe(false);
  });

  it("reconciles Worked Example 6 (Service-Period Utility & Payroll Accruals — zero spikes, zero drift)", () => {
    // $1,000.00 water bill over 30 days in November -> 10 days @ $33.34 + 20 days @ $33.33 = $1,000.00
    const totalWater = parseDollarsToMillicents("1000.00");
    const waterSlices = accrueAmountOverServicePeriod({
      totalAmountMillicents: totalWater,
      servicePeriodStart: "2026-11-01",
      servicePeriodEnd: "2026-11-30"
    });
    expect(waterSlices.length).toBe(30);
    expect(waterSlices[0]!.businessDate).toBe("2026-11-01");
    expect(waterSlices[29]!.businessDate).toBe("2026-11-30");
    expect(sumBigInts(waterSlices.map((s) => s.accruedMillicents))).toBe(totalWater);

    const daysAt3334 = waterSlices.filter((s) => s.accruedMillicents === 3_334_000n).length;
    const daysAt3333 = waterSlices.filter((s) => s.accruedMillicents === 3_333_000n).length;
    expect(daysAt3334).toBe(10);
    expect(daysAt3333).toBe(20);
    // Max spread between any two days is strictly <= 1 cent (zero lump spike!)
    const maxDay = waterSlices.reduce((m, s) => (s.accruedMillicents > m ? s.accruedMillicents : m), 0n);
    const minDay = waterSlices.reduce((m, s) => (s.accruedMillicents < m ? s.accruedMillicents : m), maxDay);
    expect(maxDay - minDay).toBeLessThanOrEqual(MILLICENTS_PER_CENT);

    // Bi-weekly payroll $4,200.00 spread across 4 worked shifts weighted by minutes [600, 1200, 600, 1800] = 4200 min ($1/min!)
    const payrollSlices = accrueAmountOverServicePeriod({
      totalAmountMillicents: parseDollarsToMillicents("4200.00"),
      servicePeriodStart: "2026-10-01",
      servicePeriodEnd: "2026-10-04",
      dailyWeights: [600n, 1200n, 600n, 1800n]
    });
    expect(payrollSlices.map((s) => s.accruedMillicents)).toEqual([
      parseDollarsToMillicents("600.00"),
      parseDollarsToMillicents("1200.00"),
      parseDollarsToMillicents("600.00"),
      parseDollarsToMillicents("1800.00")
    ]);
  });
});

describe("Phase 1: Hand-Reconciled Restaurant v2 Formulas (Voids, Flags, Partial States & Roll-Ups)", () => {
  it("reconciles Worked Example 7 (Restaurant Net Sales v2 subtracting voids, tax, tips, gift cards)", () => {
    // Raw POS Gross = $10,800.00 (includes $800 sales tax, $500 tips, $200 gift card loads; voids NOT pre-netted)
    // Normalized POS Gross = $10,800 - $800 - $500 - $200 = $9,300.00
    // Deductions: Discounts $400, Comps $150, Refunds $100, Voids $250 -> Net POS = $8,400.00
    // Delivery: Gross $2,000 - Comm $360 - Promo $40 = $1,600.00
    // True Net Sales = $8,400 + $1,600 = $10,000.00
    const res = computeRestaurantNetSalesV2({
      locationId: "loc_rest_01",
      businessDate: "2026-10-15",
      rawPosGrossMillicents: parseDollarsToMillicents("10800.00"),
      discountsMillicents: parseDollarsToMillicents("400.00"),
      compsMillicents: parseDollarsToMillicents("150.00"),
      refundsMillicents: parseDollarsToMillicents("100.00"),
      voidsMillicents: parseDollarsToMillicents("250.00"),
      salesTaxMillicents: parseDollarsToMillicents("800.00"),
      tipsLiabilityMillicents: parseDollarsToMillicents("500.00"),
      giftCardLoadsMillicents: parseDollarsToMillicents("200.00"),
      deliveryGrossMillicents: parseDollarsToMillicents("2000.00"),
      deliveryCommMillicents: parseDollarsToMillicents("360.00"),
      deliveryPromoMillicents: parseDollarsToMillicents("40.00"),
      connectorFlags: {
        rawPosGrossIncludesTax: true,
        rawPosGrossIncludesTips: true,
        rawPosGrossIncludesGiftCardLoads: true,
        rawPosGrossAlreadyNetsVoids: false
      }
    });

    expect(res.normalizedPosGrossMillicents).toBe(parseDollarsToMillicents("9300.00"));
    expect(res.subtractedVoidsMillicents).toBe(parseDollarsToMillicents("250.00"));
    expect(res.netPosSalesMillicents).toBe(parseDollarsToMillicents("8400.00"));
    expect(res.netDeliverySalesMillicents).toBe(parseDollarsToMillicents("1600.00"));
    expect(res.trueNetSalesMillicents).toBe(parseDollarsToMillicents("10000.00"));
    expect(res.excludedPassThroughLiabilitiesMillicents).toBe(parseDollarsToMillicents("1500.00"));

    // When POS already nets voids (e.g., Toast net-of-voids gross), do NOT double-subtract voids
    const preNetted = computeRestaurantNetSalesV2({
      locationId: "loc_rest_01",
      businessDate: "2026-10-15",
      rawPosGrossMillicents: parseDollarsToMillicents("9050.00"),
      discountsMillicents: parseDollarsToMillicents("400.00"),
      compsMillicents: parseDollarsToMillicents("150.00"),
      refundsMillicents: parseDollarsToMillicents("100.00"),
      voidsMillicents: parseDollarsToMillicents("250.00"),
      salesTaxMillicents: parseDollarsToMillicents("800.00"),
      tipsLiabilityMillicents: parseDollarsToMillicents("500.00"),
      giftCardLoadsMillicents: parseDollarsToMillicents("200.00"),
      deliveryGrossMillicents: parseDollarsToMillicents("2000.00"),
      deliveryCommMillicents: parseDollarsToMillicents("360.00"),
      deliveryPromoMillicents: parseDollarsToMillicents("40.00"),
      connectorFlags: {
        rawPosGrossIncludesTax: false,
        rawPosGrossIncludesTips: false,
        rawPosGrossAlreadyNetsVoids: true
      }
    });
    expect(preNetted.subtractedVoidsMillicents).toBe(0n);
    expect(preNetted.trueNetSalesMillicents).toBe(parseDollarsToMillicents("10000.00"));
  });

  it("marks missing restaurant inputs PARTIAL and recomputes roll-ups from underlying sums", () => {
    // Missing food_cogs -> MUST NOT invent 27.5% default; primeCost & profit MUST be null
    const partialDay = computeRestaurantDailyKpisV2({
      locationId: "loc_rest_01",
      businessDate: "2026-10-15",
      trueNetSalesMillicents: parseDollarsToMillicents("10000.00"),
      foodCostMillicents: null,
      burdenedLaborMillicents: parseDollarsToMillicents("3000.00"),
      dailyOverheadMillicents: parseDollarsToMillicents("1200.00"),
      totalHoursMicro: 125_000_000n // 125.00 hrs -> $80.00/hr SPMH
    });
    expect(partialDay.dayState).toBe("PARTIAL");
    expect(partialDay.missingInputs).toEqual(["food_cogs"]);
    expect(partialDay.foodCostBps).toBeNull();
    expect(partialDay.primeCostMillicents).toBeNull();
    expect(partialDay.primeCostBps).toBeNull();
    expect(partialDay.operatingProfitMillicents).toBeNull();
    expect(partialDay.laborCostBps).toBe(3000); // 30.00%
    expect(partialDay.spmhMillicents).toBe(parseDollarsToMillicents("80.00"));

    // Roll-up test vs naive average trap:
    // Mon: Sales $2,000, Food $800 (40%), Labor $800 (40%), Prime $1,600 (80%), Overhead $400, 40 hrs
    // Fri: Sales $8,000, Food $2,000 (25%), Labor $2,000 (25%), Prime $4,000 (50%), Overhead $400, 100 hrs
    // Naive average would wrongly claim Prime Cost = (80% + 50%) / 2 = 65.0%!
    // True Roll-up: Sales $10,000, Food $2,800 (28.0%), Labor $2,800 (28.0%), Prime $5,600 (56.0%), Profit $3,600 (36.0%)
    const mon = computeRestaurantDailyKpisV2({
      locationId: "loc_rest_01",
      businessDate: "2026-10-12",
      trueNetSalesMillicents: parseDollarsToMillicents("2000.00"),
      foodCostMillicents: parseDollarsToMillicents("800.00"),
      rolling7dFoodPurchasesMillicents: parseDollarsToMillicents("14000.00"),
      rolling7dTrueNetSalesMillicents: parseDollarsToMillicents("50000.00"),
      burdenedLaborMillicents: parseDollarsToMillicents("800.00"),
      dailyOverheadMillicents: parseDollarsToMillicents("400.00"),
      totalHoursMicro: 40_000_000n
    });
    const fri = computeRestaurantDailyKpisV2({
      locationId: "loc_rest_01",
      businessDate: "2026-10-16",
      trueNetSalesMillicents: parseDollarsToMillicents("8000.00"),
      foodCostMillicents: parseDollarsToMillicents("2000.00"),
      burdenedLaborMillicents: parseDollarsToMillicents("2000.00"),
      dailyOverheadMillicents: parseDollarsToMillicents("400.00"),
      totalHoursMicro: 100_000_000n
    });

    expect(mon.rolling7dFoodCostBps).toBe(2800); // $14k / $50k = 28.00%
    const rollup = computeRestaurantRollupKpis([mon, fri]);
    expect(rollup.isPartial).toBe(false);
    expect(rollup.totalNetSalesMillicents).toBe(parseDollarsToMillicents("10000.00"));
    expect(rollup.foodCostBps).toBe(2800);
    expect(rollup.laborCostBps).toBe(2800);
    expect(rollup.primeCostBps).toBe(5600);
    expect(rollup.operatingMarginBps).toBe(3600);
  });
});
