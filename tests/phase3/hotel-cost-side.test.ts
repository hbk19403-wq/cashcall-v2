import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  MILLICENTS_PER_CENT,
  parseDollarsToMillicents,
  sumBigInts
} from "@cashcall/domain-money";
import { enumerateInclusiveCalendarDates } from "@cashcall/domain-accounting";
import {
  classifyHotelInvoiceLine,
  verifyAndProcessHotelInvoice,
  type HotelInvoiceInput
} from "@cashcall/ocr-pipeline";
import {
  allocateBiWeeklyHousekeepingPayroll,
  buildDailyAccrualsForVerifiedHotelInvoice,
  evaluateHousekeepingDayMetric,
  parseHousekeepingTimeclockCsv,
  recomputeHotelDailySnapshotsWithCosts,
  reconcileHotelInvoiceOpexCapex,
  type DailyCostAccrualEntry,
  type NormalizedHotelNightAuditRecord
} from "@cashcall/integrations";

const FIXTURES_DIR = path.resolve(__dirname, "../fixtures/pms");
const ONE_UNIT = 1_000_000n;

function makeFixtureNovemberAudits(): NormalizedHotelNightAuditRecord[] {
  const dates = enumerateInclusiveCalendarDates("2026-11-01", "2026-11-30");
  return dates.map((d) => ({
    businessDate: d,
    totalPhysicalRooms: 85,
    outOfOrderRooms: 5,
    outOfServiceRooms: 0,
    availableRooms: 80,
    paidOccupiedRooms: 60,
    compRooms: 0,
    houseUseRooms: 0,
    checkoutsCount: 24,
    stayoversCount: 36,
    arrivalsCount: 24,
    noShowsCount: 0,
    roomRevenueMillicents: parseDollarsToMillicents("7500.00"),
    resortFeesMillicents: 0n,
    occupancyTaxMillicents: parseDollarsToMillicents("900.00"),
    nonRoomRevenueMillicents: 0n,
    computedTotalRevenueMillicents: parseDollarsToMillicents("8400.00"),
    providerReportedTotalMillicents: parseDollarsToMillicents("8400.00"),
    providerReportedAdrMillicents: parseDollarsToMillicents("125.00"),
    providerReportedRevparMillicents: parseDollarsToMillicents("93.75"),
    providerReportedOccupancyBps: 7500
  }));
}

function makeInvoice(
  partial: Partial<HotelInvoiceInput> & Pick<HotelInvoiceInput, "invoiceNumber" | "vendorName" | "lines" | "totalMillicents">
): HotelInvoiceInput {
  return {
    tenantId: "ten_oakridge",
    locationId: "loc_htl_oak",
    vendorId: `vnd_${partial.vendorName.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`,
    invoiceDate: "2026-11-30",
    ingestionChannel: "WEB_UPLOAD",
    rawFileBytes: Buffer.from(`fixture-${partial.invoiceNumber}`, "utf8"),
    headerConfidenceBps: 9900,
    taxMillicents: 0n,
    headerSurchargesMillicents: 0n,
    discountsMillicents: 0n,
    ...partial
  };
}

describe("Phase 3: Hotel Cost Side (Utility Accruals, OpEx/CapEx-PIP Split, Housekeeping & CPOR)", () => {
  it("fixture month: a single monthly electric & water bill spreads across all 30 days with ZERO single-day CPOR spike", () => {
    const audits = makeFixtureNovemberAudits();
    const locationId = "loc_htl_oak";

    // 1. Single monthly Electric bill ($4,500.00) arriving Nov 30 covering Nov 1..Nov 30
    const electricInv = verifyAndProcessHotelInvoice(
      makeInvoice({
        invoiceNumber: "GA-PWR-2026-11",
        vendorName: "Georgia Power Utility",
        invoiceDate: "2026-11-30",
        servicePeriodStart: "2026-11-01",
        servicePeriodEnd: "2026-11-30",
        totalMillicents: parseDollarsToMillicents("4500.00"),
        lines: [
          {
            lineNumber: 1,
            rawDescription: "Commercial Electric kWh Service 11/01-11/30",
            quantityMicro: ONE_UNIT,
            unitPriceMillicents: parseDollarsToMillicents("4500.00"),
            extendedMillicents: parseDollarsToMillicents("4500.00"),
            lineConfidenceBps: 9950
          }
        ]
      })
    );
    expect(electricInv.eligibleForPnlAndCpor).toBe(true);
    expect(electricInv.opexUtilitiesMillicents).toBe(parseDollarsToMillicents("4500.00"));

    // 2. Single monthly Water/Sewer bill ($1,500.00) arriving Nov 30 covering Nov 1..Nov 30
    const waterInv = verifyAndProcessHotelInvoice(
      makeInvoice({
        invoiceNumber: "MUNI-WTR-2026-11",
        vendorName: "Municipal Water & Sewer",
        invoiceDate: "2026-11-30",
        servicePeriodStart: "2026-11-01",
        servicePeriodEnd: "2026-11-30",
        totalMillicents: parseDollarsToMillicents("1500.00"),
        lines: [
          {
            lineNumber: 1,
            rawDescription: "Municipal Water & Sewer Charge",
            quantityMicro: ONE_UNIT,
            unitPriceMillicents: parseDollarsToMillicents("1500.00"),
            extendedMillicents: parseDollarsToMillicents("1500.00"),
            lineConfidenceBps: 9900
          }
        ]
      })
    );
    expect(waterInv.eligibleForPnlAndCpor).toBe(true);

    // 3. HD Supply Linens & Amenities ($4,200 OpEx + $85 Fuel Surcharge + $336 Tax = $4,621)
    const linensInv = verifyAndProcessHotelInvoice(
      makeInvoice({
        invoiceNumber: "HDS-88412",
        vendorName: "HD Supply",
        servicePeriodStart: "2026-11-01",
        servicePeriodEnd: "2026-11-30",
        taxMillicents: parseDollarsToMillicents("336.00"),
        totalMillicents: parseDollarsToMillicents("4621.00"),
        lines: [
          {
            lineNumber: 1,
            rawDescription: "Commercial Laundry & Bath Towel Replenishment",
            quantityMicro: ONE_UNIT,
            unitPriceMillicents: parseDollarsToMillicents("2700.00"),
            extendedMillicents: parseDollarsToMillicents("2700.00"),
            lineConfidenceBps: 9900
          },
          {
            lineNumber: 2,
            rawDescription: "Guest Amenity Shampoo & Bar Soap Case Pack",
            quantityMicro: ONE_UNIT,
            unitPriceMillicents: parseDollarsToMillicents("1500.00"),
            extendedMillicents: parseDollarsToMillicents("1500.00"),
            lineConfidenceBps: 9900
          },
          {
            lineNumber: 3,
            rawDescription: "Fuel Surcharge & Delivery Fee",
            quantityMicro: ONE_UNIT,
            unitPriceMillicents: parseDollarsToMillicents("85.00"),
            extendedMillicents: parseDollarsToMillicents("85.00"),
            lineConfidenceBps: 9900
          }
        ]
      })
    );
    expect(linensInv.eligibleForPnlAndCpor).toBe(true);
    expect(linensInv.opexLinensAmenitiesMillicents).toBe(parseDollarsToMillicents("4200.00"));
    expect(linensInv.surchargesMillicents).toBe(parseDollarsToMillicents("85.00"));

    // 4. Sysco Breakfast F&B ($5,400 OpEx + $45 Drop Fee = $5,445)
    const breakfastInv = verifyAndProcessHotelInvoice(
      makeInvoice({
        invoiceNumber: "SYS-99104",
        vendorName: "Sysco",
        servicePeriodStart: "2026-11-01",
        servicePeriodEnd: "2026-11-30",
        totalMillicents: parseDollarsToMillicents("5445.00"),
        lines: [
          {
            lineNumber: 1,
            rawDescription: "Breakfast Waffle Mix, Liquid Egg & Whole Milk",
            quantityMicro: ONE_UNIT,
            unitPriceMillicents: parseDollarsToMillicents("5400.00"),
            extendedMillicents: parseDollarsToMillicents("5400.00"),
            lineConfidenceBps: 9950
          },
          {
            lineNumber: 2,
            rawDescription: "Drop Fee",
            quantityMicro: ONE_UNIT,
            unitPriceMillicents: parseDollarsToMillicents("45.00"),
            extendedMillicents: parseDollarsToMillicents("45.00"),
            lineConfidenceBps: 9950
          }
        ]
      })
    );
    expect(breakfastInv.eligibleForPnlAndCpor).toBe(true);

    // 5. Routine Maintenance OpEx ($1,200)
    const maintInv = verifyAndProcessHotelInvoice(
      makeInvoice({
        invoiceNumber: "MNT-102",
        vendorName: "Apex Mechanical",
        invoiceDate: "2026-11-15",
        totalMillicents: parseDollarsToMillicents("1200.00"),
        lines: [
          {
            lineNumber: 1,
            rawDescription: "Preventive Maintenance Plumbing & Pool Service",
            quantityMicro: ONE_UNIT,
            unitPriceMillicents: parseDollarsToMillicents("1200.00"),
            extendedMillicents: parseDollarsToMillicents("1200.00"),
            lineConfidenceBps: 9850
          }
        ]
      })
    );
    expect(maintInv.eligibleForPnlAndCpor).toBe(true);

    // 6. Mixed OpEx + CapEx/PIP invoice (12 PTAC units $14,400 CapEx + HVAC filters $300 OpEx + $120 Freight = $14,820)
    const mixedPipInv = verifyAndProcessHotelInvoice(
      makeInvoice({
        invoiceNumber: "PIP-PTAC-01",
        vendorName: "Amana Hospitality Supply",
        invoiceDate: "2026-11-18",
        totalMillicents: parseDollarsToMillicents("14820.00"),
        lines: [
          {
            lineNumber: 1,
            rawDescription: "Amana PTAC Packaged Terminal HVAC Unit 12000 BTU",
            quantityMicro: 12n * ONE_UNIT,
            unitPriceMillicents: parseDollarsToMillicents("1200.00"),
            extendedMillicents: parseDollarsToMillicents("14400.00"),
            lineConfidenceBps: 9900
          },
          {
            lineNumber: 2,
            rawDescription: "HVAC Air Filter Replacement Box",
            quantityMicro: 6n * ONE_UNIT,
            unitPriceMillicents: parseDollarsToMillicents("50.00"),
            extendedMillicents: parseDollarsToMillicents("300.00"),
            lineConfidenceBps: 9900
          },
          {
            lineNumber: 3,
            rawDescription: "Freight Charge",
            quantityMicro: ONE_UNIT,
            unitPriceMillicents: parseDollarsToMillicents("120.00"),
            extendedMillicents: parseDollarsToMillicents("120.00"),
            lineConfidenceBps: 9900
          }
        ]
      })
    );
    expect(mixedPipInv.eligibleForPnlAndCpor).toBe(true);
    expect(mixedPipInv.expenseClassification).toBe("MIXED");
    expect(mixedPipInv.capexPipSubtotalMillicents).toBe(parseDollarsToMillicents("14400.00"));
    expect(mixedPipInv.opexMaintenanceMillicents).toBe(parseDollarsToMillicents("300.00"));
    expect(mixedPipInv.surchargesMillicents).toBe(parseDollarsToMillicents("120.00"));

    // 7. Pure CapEx / PIP renovation invoice ($19,600: FF&E + Pylon Sign + Mattresses)
    const capexPipInv = verifyAndProcessHotelInvoice(
      makeInvoice({
        invoiceNumber: "PIP-RENOV-09",
        vendorName: "Hospitality Interiors LLC",
        invoiceDate: "2026-11-20",
        totalMillicents: parseDollarsToMillicents("19600.00"),
        lines: [
          {
            lineNumber: 1,
            rawDescription: "Lobby Renovation FF&E Casegoods Package",
            quantityMicro: ONE_UNIT,
            unitPriceMillicents: parseDollarsToMillicents("8500.00"),
            extendedMillicents: parseDollarsToMillicents("8500.00"),
            lineConfidenceBps: 9950
          },
          {
            lineNumber: 2,
            rawDescription: "Franchise Brand Signage Exterior Pylon Sign",
            quantityMicro: ONE_UNIT,
            unitPriceMillicents: parseDollarsToMillicents("4200.00"),
            extendedMillicents: parseDollarsToMillicents("4200.00"),
            lineConfidenceBps: 9950
          },
          {
            lineNumber: 3,
            rawDescription: "Serta Hospitality Mattress PIP Bedding Replacement",
            quantityMicro: 20n * ONE_UNIT,
            unitPriceMillicents: parseDollarsToMillicents("345.00"),
            extendedMillicents: parseDollarsToMillicents("6900.00"),
            lineConfidenceBps: 9950
          }
        ]
      })
    );
    expect(capexPipInv.eligibleForPnlAndCpor).toBe(true);
    expect(capexPipInv.expenseClassification).toBe("CAPEX_PIP");
    expect(capexPipInv.capexPipSubtotalMillicents).toBe(parseDollarsToMillicents("19600.00"));

    // 8. Bad-math invoice -> MUST route to HITL and NEVER reach OpEx, CapEx, or CPOR
    const badMathInv = verifyAndProcessHotelInvoice(
      makeInvoice({
        invoiceNumber: "BAD-MATH-99",
        vendorName: "Broken Vendor",
        invoiceDate: "2026-11-22",
        totalMillicents: parseDollarsToMillicents("999.99"),
        lines: [
          {
            lineNumber: 1,
            rawDescription: "Bath Towel Pack",
            quantityMicro: 10n * ONE_UNIT,
            unitPriceMillicents: parseDollarsToMillicents("50.00"),
            extendedMillicents: parseDollarsToMillicents("500.00"),
            lineConfidenceBps: 9900
          }
        ]
      })
    );
    expect(badMathInv.status).toBe("PENDING_HITL_REVIEW");
    expect(badMathInv.eligibleForPnlAndCpor).toBe(false);
    expect(badMathInv.failureReasons).toContain("INVOICE_TOTAL_MATH_MISMATCH");
    expect(buildDailyAccrualsForVerifiedHotelInvoice(locationId, badMathInv)).toEqual([]);

    // 9. Utility bill MISSING service period -> MUST route to HITL (never dump as 1-day lump!)
    const noPeriodElectric = verifyAndProcessHotelInvoice(
      makeInvoice({
        invoiceNumber: "NO-PERIOD-ELEC",
        vendorName: "Power Utility",
        invoiceDate: "2026-11-28",
        totalMillicents: parseDollarsToMillicents("3000.00"),
        lines: [
          {
            lineNumber: 1,
            rawDescription: "Electric kWh Billing",
            quantityMicro: ONE_UNIT,
            unitPriceMillicents: parseDollarsToMillicents("3000.00"),
            extendedMillicents: parseDollarsToMillicents("3000.00"),
            lineConfidenceBps: 9900
          }
        ]
      })
    );
    expect(noPeriodElectric.eligibleForPnlAndCpor).toBe(false);
    expect(noPeriodElectric.failureReasons).toContain("MISSING_UTILITY_SERVICE_PERIOD");

    // Verify exact OpEx + CapEx/PIP reconciliation to printed invoice totals
    const allInvoices = [
      electricInv,
      waterInv,
      linensInv,
      breakfastInv,
      maintInv,
      mixedPipInv,
      capexPipInv,
      badMathInv,
      noPeriodElectric
    ];
    const recon = reconcileHotelInvoiceOpexCapex(allInvoices);
    expect(recon.verifiedInvoiceCount).toBe(7);
    expect(recon.excludedHitlInvoiceCount).toBe(2);
    expect(recon.totalOpexMillicents).toBe(parseDollarsToMillicents("17100.00"));
    expect(recon.totalCapexPipMillicents).toBe(parseDollarsToMillicents("34000.00"));
    expect(recon.totalSurchargesMillicents).toBe(parseDollarsToMillicents("250.00"));
    expect(recon.totalTaxMillicents).toBe(parseDollarsToMillicents("336.00"));
    expect(recon.printedInvoicesTotalMillicents).toBe(parseDollarsToMillicents("51686.00"));
    expect(recon.reconciledPartsTotalMillicents).toBe(parseDollarsToMillicents("51686.00"));
    expect(recon.varianceMillicents).toBe(0n);
    expect(recon.reconcilesExact).toBe(true);

    // Build all invoice daily accruals + two 15-day housekeeping payroll runs ($14,400 each = $28,800)
    const accruals: DailyCostAccrualEntry[] = [];
    for (const inv of allInvoices) {
      accruals.push(...buildDailyAccrualsForVerifiedHotelInvoice(locationId, inv));
    }

    const csvFirstHalf = fs.readFileSync(
      path.join(FIXTURES_DIR, "housekeeping-timeclock-nov-2026.csv")
    );
    const hkFirstHalf = parseHousekeepingTimeclockCsv({
      locationId,
      payrollRunId: "pr_hk_nov_h1",
      content: csvFirstHalf,
      biWeeklyPayrollTotalMillicents: parseDollarsToMillicents("14400.00"),
      payPeriodStart: "2026-11-01",
      payPeriodEnd: "2026-11-15"
    });
    expect(hkFirstHalf.ok).toBe(true);
    if (!hkFirstHalf.ok) return;
    // Front Desk row was filtered out cleanly; only Housekeeping minutes counted
    expect(hkFirstHalf.dailyRows.length).toBe(15);
    expect(hkFirstHalf.dailyRows[0]!.workedMinutes).toBe(1260);
    expect(hkFirstHalf.dailyRows[0]!.burdenedLaborMillicents).toBe(parseDollarsToMillicents("960.00"));
    accruals.push(...hkFirstHalf.accrualEntries);

    const secondHalfMinutes = new Map<string, { workedMinutes: number }>();
    for (const d of enumerateInclusiveCalendarDates("2026-11-16", "2026-11-30")) {
      secondHalfMinutes.set(d, { workedMinutes: 1260 });
    }
    const hkSecondHalf = allocateBiWeeklyHousekeepingPayroll({
      locationId,
      payrollRunId: "pr_hk_nov_h2",
      payPeriodStart: "2026-11-16",
      payPeriodEnd: "2026-11-30",
      totalBurdenedPayrollMillicents: parseDollarsToMillicents("14400.00"),
      dailyMinutesByDate: secondHalfMinutes
    });
    accruals.push(...hkSecondHalf.accrualEntries);

    // Recompute full 30-day CPOR & Net RevPAR
    const recomputed = recomputeHotelDailySnapshotsWithCosts({
      locationId,
      nightAudits: audits,
      dailyAccruals: accruals
    });

    expect(recomputed.dailySnapshots.length).toBe(30);
    // CapEx/PIP ($34,000.00) strictly tracked separately and NEVER leaked into CPOR!
    expect(recomputed.totalAccruedCapexPipMillicents).toBe(parseDollarsToMillicents("34000.00"));
    // Total 30-day CPOR costs = HK $28,800 + Linens $4,200 + Breakfast $5,400 + Utilities $6,000 = $44,400
    expect(recomputed.totalAccruedOpexCporMillicents).toBe(parseDollarsToMillicents("44400.00"));

    // Every single day (including Nov 30 when the $4,500 electric bill arrived!) MUST have
    // IDENTICAL CPOR ($1,480 / 60 = $24.66667 -> 2,466,667 mc) and Net RevPAR ($75.25 exact)!
    const cpors = recomputed.dailySnapshots.map((s) => s.cporMillicents!);
    const maxCpor = cpors.reduce((m, v) => (v > m ? v : m), cpors[0]!);
    const minCpor = cpors.reduce((m, v) => (v < m ? v : m), cpors[0]!);
    expect(maxCpor - minCpor).toBe(0n); // ZERO single-day electric bill spike!

    for (const snap of recomputed.dailySnapshots) {
      expect(snap.dayState).toBe("SYNCED");
      expect(snap.missingInputs).toEqual([]);
      expect(snap.cporMillicents).toBe(2_466_667n); // $24.67
      expect(snap.netRevparOperatingMillicents).toBe(parseDollarsToMillicents("75.25"));
    }

    // Monthly roll-up reconciles exact
    expect(recomputed.rollup.isPartial).toBe(false);
    expect(recomputed.rollup.cporMillicents).toBe(2_466_667n);
    expect(recomputed.rollup.netRevparOperatingMillicents).toBe(parseDollarsToMillicents("75.25"));
  });

  it("handles indivisible monthly utility bills ($4,500.10 / 30 days) with <= $0.01 spread and zero drift", () => {
    const inv = verifyAndProcessHotelInvoice(
      makeInvoice({
        invoiceNumber: "ELEC-INDIV-01",
        vendorName: "Metro Electric",
        invoiceDate: "2026-11-30",
        servicePeriodStart: "2026-11-01",
        servicePeriodEnd: "2026-11-30",
        totalMillicents: parseDollarsToMillicents("4500.10"),
        lines: [
          {
            lineNumber: 1,
            rawDescription: "Electric Utility Usage kWh",
            quantityMicro: ONE_UNIT,
            unitPriceMillicents: parseDollarsToMillicents("4500.10"),
            extendedMillicents: parseDollarsToMillicents("4500.10"),
            lineConfidenceBps: 9900
          }
        ]
      })
    );
    const slices = buildDailyAccrualsForVerifiedHotelInvoice("loc_htl_oak", inv);
    expect(slices.length).toBe(30);
    expect(sumBigInts(slices.map((s) => s.accruedMillicents))).toBe(parseDollarsToMillicents("4500.10"));
    const maxDay = slices.reduce((m, s) => (s.accruedMillicents > m ? s.accruedMillicents : m), 0n);
    const minDay = slices.reduce((m, s) => (s.accruedMillicents < m ? s.accruedMillicents : m), maxDay);
    expect(maxDay - minDay).toBeLessThanOrEqual(MILLICENTS_PER_CENT);
  });

  it("minutes-per-room alert flags fire AT the threshold (35.0 min) and NOT below it (34.9 min), and never on 0 rooms", () => {
    // 20 checkouts * 30 min target = 600 expected min; alertThreshold = 35 min/checkout-eq (350 tenths)
    // Below threshold: 698 min / 20 checkouts = 34.9 min/checkout-eq -> MUST NOT FIRE
    const below = evaluateHousekeepingDayMetric({
      locationId: "loc_htl_oak",
      businessDate: "2026-11-10",
      workedMinutes: 698,
      burdenedLaborMillicents: parseDollarsToMillicents("500.00"),
      checkoutsCount: 20,
      stayoversCount: 0,
      targetMinutesPerCheckout: 30,
      alertThresholdMinutesPerCheckout: 35
    });
    expect(below.minutesPerCheckoutEquivalentTenths).toBe(349);
    expect(below.flagTriggered).toBe(false);

    // Exactly AT threshold: 700 min / 20 checkouts = 35.0 min/checkout-eq -> MUST FIRE!
    const atThreshold = evaluateHousekeepingDayMetric({
      locationId: "loc_htl_oak",
      businessDate: "2026-11-11",
      workedMinutes: 700,
      burdenedLaborMillicents: parseDollarsToMillicents("505.00"),
      checkoutsCount: 20,
      stayoversCount: 0,
      targetMinutesPerCheckout: 30,
      alertThresholdMinutesPerCheckout: 35
    });
    expect(atThreshold.minutesPerCheckoutEquivalentTenths).toBe(350);
    expect(atThreshold.flagTriggered).toBe(true);

    // Above threshold with mixed checkouts & stayovers: 20 checkouts (600m) + 10 stayovers (150m) = 750 expected (= 25 checkout-eq)
    // 875 worked min -> 875 / 25 = 35.0 min/checkout-eq -> FIRES; 872 min -> 34.9 -> SILENT
    const mixedBelow = evaluateHousekeepingDayMetric({
      locationId: "loc_htl_oak",
      businessDate: "2026-11-12",
      workedMinutes: 872,
      burdenedLaborMillicents: parseDollarsToMillicents("620.00"),
      checkoutsCount: 20,
      stayoversCount: 10,
      targetMinutesPerCheckout: 30,
      targetMinutesPerStayover: 15,
      alertThresholdMinutesPerCheckout: 35
    });
    expect(mixedBelow.minutesPerCheckoutEquivalentTenths).toBe(349);
    expect(mixedBelow.flagTriggered).toBe(false);

    const mixedAt = evaluateHousekeepingDayMetric({
      locationId: "loc_htl_oak",
      businessDate: "2026-11-13",
      workedMinutes: 875,
      burdenedLaborMillicents: parseDollarsToMillicents("625.00"),
      checkoutsCount: 20,
      stayoversCount: 10,
      targetMinutesPerCheckout: 30,
      targetMinutesPerStayover: 15,
      alertThresholdMinutesPerCheckout: 35
    });
    expect(mixedAt.minutesPerCheckoutEquivalentTenths).toBe(350);
    expect(mixedAt.flagTriggered).toBe(true);

    // Zero rooms cleaned -> MUST NOT FIRE and returns null ratios
    const zeroRooms = evaluateHousekeepingDayMetric({
      locationId: "loc_htl_oak",
      businessDate: "2026-11-14",
      workedMinutes: 240,
      burdenedLaborMillicents: parseDollarsToMillicents("180.00"),
      checkoutsCount: 0,
      stayoversCount: 0
    });
    expect(zeroRooms.actualMinutesPerRoomTenths).toBeNull();
    expect(zeroRooms.minutesPerCheckoutEquivalentTenths).toBeNull();
    expect(zeroRooms.flagTriggered).toBe(false);
  });

  it("classifies hotel OpEx, CapEx/PIP, and surcharge keywords deterministically", () => {
    expect(classifyHotelInvoiceLine("Fuel Surcharge").glBucket).toBe("SURCHARGE_FEE");
    expect(classifyHotelInvoiceLine("GE Zoneline PTAC Unit").expenseClassification).toBe("CAPEX_PIP");
    expect(classifyHotelInvoiceLine("Lobby Renovation FF&E Sofa").glBucket).toBe("CAPEX_PIP_FFE");
    expect(classifyHotelInvoiceLine("Exterior Monument Sign").glBucket).toBe("CAPEX_PIP_SIGNAGE");
    expect(classifyHotelInvoiceLine("Serta Hospitality Mattress").glBucket).toBe("CAPEX_PIP_BEDDING");
    expect(classifyHotelInvoiceLine("Commercial Laundry Towels").glBucket).toBe("HOTEL_LINENS_AMENITIES");
    expect(classifyHotelInvoiceLine("Breakfast Waffle Mix").glBucket).toBe("HOTEL_BREAKFAST_FNB");
    expect(classifyHotelInvoiceLine("Municipal Water & Sewer").glBucket).toBe("HOTEL_UTILITIES_WATER_SEWER");
    expect(classifyHotelInvoiceLine("Electric kWh Usage").glBucket).toBe("HOTEL_UTILITIES_ELECTRIC_GAS");
  });
});
