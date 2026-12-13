import { describe, expect, it } from "vitest";
import {
  parseDecimalToMicroUnits,
  parseDollarsToMillicents
} from "@cashcall/domain-money";
import {
  detectLaborOvertimeDrift,
  detectShortShipAnomaly,
  detectSubstitutionUpcharge,
  detectUtilityPerOccupiedRoomSpike,
  evaluateNormalizedPriceCreep,
  normalizeCaseToUnitCost
} from "@cashcall/integrations";

describe("Phase 6: Dual-Vertical Alerts & Anomaly Detection", () => {
  it("detects silent pack-size shrink at the exact same case price (40 LB -> 36 LB at $120/case = +11.11%/lb)", () => {
    const base = normalizeCaseToUnitCost({
      casePriceMillicents: parseDollarsToMillicents("120.00"),
      packSpecRaw: "1/40 LB"
    });
    const shrunk = normalizeCaseToUnitCost({
      casePriceMillicents: parseDollarsToMillicents("120.00"),
      packSpecRaw: "1/36 LB"
    });
    expect(base.ok).toBe(true);
    expect(shrunk.ok).toBe(true);
    if (!base.ok || !shrunk.ok) return;
    expect(base.normalizedUnitCostMillicents).toBe(parseDollarsToMillicents("3.00")); // $3.00000/lb
    expect(shrunk.normalizedUnitCostMillicents).toBe(333_333n); // $3.33333/lb (half-even)

    const result = evaluateNormalizedPriceCreep({
      vertical: "RESTAURANT",
      businessDate: "2026-11-12",
      referenceKey: "inv_sysco_442:line_1",
      vendorName: "Sysco",
      itemLabel: "Boneless Skinless Chicken Breast",
      currentCasePriceMillicents: parseDollarsToMillicents("120.00"), // EXACT same case price!
      currentPackSpecRaw: "1/36 LB", // Pack shrank by 4 LB!
      historicalObservations: [
        { casePriceMillicents: parseDollarsToMillicents("120.00"), packSpecRaw: "1/40 LB" },
        { casePriceMillicents: parseDollarsToMillicents("120.00"), packSpecRaw: "4/10 LB" },
        { casePriceMillicents: parseDollarsToMillicents("120.00"), packSpecRaw: "1/40 LB" }
      ],
      estimatedWeeklyBaseQtyMicro: parseDecimalToMicroUnits("180"), // 180 lb/wk
      thresholdBps: 300
    });

    expect(result.shouldAlert).toBe(true);
    if (!result.shouldAlert) return;
    expect(result.alert.alertCategory).toBe("PACK_SIZE_SHRINK");
    expect(result.varianceBps).toBe(1111); // +11.11%
    expect(result.alert.severity).toBe("CRITICAL");
    expect(result.alert.estimatedImpactMillicents).toBe(5_999_940n); // ~$60.00/wk
  });

  it("enforces exact threshold boundary: 2.9% and 2.99% stay silent when threshold is 3.0%, while 3.0% and 3.01% alert", () => {
    const baseline = [parseDollarsToMillicents("100.00")];

    // 2.90% (+290 bps) -> MUST NOT alert at 300 bps threshold
    const at290 = evaluateNormalizedPriceCreep({
      vertical: "RESTAURANT",
      businessDate: "2026-11-12",
      referenceKey: "inv_1:l1",
      vendorName: "US Foods",
      itemLabel: "Olive Oil 1 GAL",
      currentCasePriceMillicents: parseDollarsToMillicents("102.90"),
      currentPackSpecRaw: "1/1 GAL",
      trailingNormalizedUnitCostsMillicents: baseline,
      thresholdBps: 300
    });
    expect(at290.shouldAlert).toBe(false);
    if (!at290.shouldAlert) {
      expect(at290.silenceReason).toBe("BELOW_THRESHOLD");
      expect(at290.varianceBps).toBe(290);
    }

    // 2.99% (+299 bps) -> MUST NOT alert at 300 bps threshold
    const at299 = evaluateNormalizedPriceCreep({
      vertical: "RESTAURANT",
      businessDate: "2026-11-12",
      referenceKey: "inv_1:l2",
      vendorName: "US Foods",
      itemLabel: "Olive Oil 1 GAL",
      currentCasePriceMillicents: parseDollarsToMillicents("102.99"),
      currentPackSpecRaw: "1/1 GAL",
      trailingNormalizedUnitCostsMillicents: baseline,
      thresholdBps: 300
    });
    expect(at299.shouldAlert).toBe(false);

    // 3.01% (+301 bps) -> MUST alert at 300 bps threshold
    const at301 = evaluateNormalizedPriceCreep({
      vertical: "RESTAURANT",
      businessDate: "2026-11-12",
      referenceKey: "inv_1:l3",
      vendorName: "US Foods",
      itemLabel: "Olive Oil 1 GAL",
      currentCasePriceMillicents: parseDollarsToMillicents("103.01"),
      currentPackSpecRaw: "1/1 GAL",
      trailingNormalizedUnitCostsMillicents: baseline,
      thresholdBps: 300
    });
    expect(at301.shouldAlert).toBe(true);
    if (at301.shouldAlert) {
      expect(at301.alert.alertCategory).toBe("PRICE_CREEP");
      expect(at301.varianceBps).toBe(301);
    }
  });

  it("never alerts on a zero or missing baseline across price creep, substitution, utility $/occ-room, and labor OT detectors", () => {
    // 1. Missing baseline on price creep
    const noBasePrice = evaluateNormalizedPriceCreep({
      vertical: "HOTEL",
      businessDate: "2026-11-12",
      referenceKey: "inv_hd:l1",
      vendorName: "HD Supply",
      itemLabel: "Bath Towel 27x54",
      currentCasePriceMillicents: parseDollarsToMillicents("96.00"),
      currentPackSpecRaw: "12 EA",
      trailingNormalizedUnitCostsMillicents: [],
      thresholdBps: 300
    });
    expect(noBasePrice.shouldAlert).toBe(false);
    if (!noBasePrice.shouldAlert) expect(noBasePrice.silenceReason).toBe("NO_VALID_BASELINE");

    // 2. Zero baseline on price creep
    const zeroBasePrice = evaluateNormalizedPriceCreep({
      vertical: "HOTEL",
      businessDate: "2026-11-12",
      referenceKey: "inv_hd:l2",
      vendorName: "HD Supply",
      itemLabel: "Bath Towel 27x54",
      currentCasePriceMillicents: parseDollarsToMillicents("96.00"),
      currentPackSpecRaw: "12 EA",
      trailingNormalizedUnitCostsMillicents: [0n, 0n],
      thresholdBps: 300
    });
    expect(zeroBasePrice.shouldAlert).toBe(false);
    if (!zeroBasePrice.shouldAlert) expect(zeroBasePrice.silenceReason).toBe("NO_VALID_BASELINE");

    // 3. Zero/missing baseline on substitution
    const zeroSub = detectSubstitutionUpcharge({
      vertical: "RESTAURANT",
      businessDate: "2026-11-12",
      referenceKey: "inv_sub:0",
      vendorName: "Sysco",
      itemLabel: "Heavy Cream",
      orderedVendorSku: "SYS-100",
      billedVendorSku: "SYS-999",
      orderedNormalizedUnitCostMillicents: 0n,
      billedNormalizedUnitCostMillicents: parseDollarsToMillicents("18.00"),
      billedBaseQtyMicro: parseDecimalToMicroUnits("4"),
      baseUom: "GAL"
    });
    expect(zeroSub.shouldAlert).toBe(false);
    if (!zeroSub.shouldAlert) expect(zeroSub.silenceReason).toBe("NO_VALID_BASELINE");

    // 4. Zero occupied rooms & missing baseline on hotel utility spike
    const zeroRoomsUtil = detectUtilityPerOccupiedRoomSpike({
      businessDate: "2026-11-12",
      referenceKey: "util:zero",
      utilityLabel: "Water / Sewer",
      currentAccruedUtilityMillicents: parseDollarsToMillicents("200.00"),
      currentOccupiedRooms: 0,
      trailingObservations: [
        { businessDate: "2026-11-10", accruedUtilityMillicents: parseDollarsToMillicents("150.00"), occupiedRooms: 60 }
      ]
    });
    expect(zeroRoomsUtil.shouldAlert).toBe(false);
    if (!zeroRoomsUtil.shouldAlert) expect(zeroRoomsUtil.silenceReason).toBe("ZERO_OCCUPIED_ROOMS");

    const missingBaseUtil = detectUtilityPerOccupiedRoomSpike({
      businessDate: "2026-11-12",
      referenceKey: "util:nobase",
      utilityLabel: "Water / Sewer",
      currentAccruedUtilityMillicents: parseDollarsToMillicents("250.00"),
      currentOccupiedRooms: 70,
      trailingObservations: []
    });
    expect(missingBaseUtil.shouldAlert).toBe(false);
    if (!missingBaseUtil.shouldAlert) expect(missingBaseUtil.silenceReason).toBe("NO_VALID_BASELINE");

    // 5. Missing & zero OT baseline on labor overtime drift
    const zeroOtBase = detectLaborOvertimeDrift({
      vertical: "HOTEL",
      businessDate: "2026-11-12",
      referenceKey: "ot:nobase",
      departmentLabel: "Housekeeping",
      currentTotalWorkedMinutes: 1200,
      currentOvertimeMinutes: 120,
      currentOvertimeCostMillicents: parseDollarsToMillicents("54.00"),
      trailingObservations: [
        { businessDate: "2026-11-10", totalWorkedMinutes: 1200, overtimeMinutes: 0, overtimeCostMillicents: 0n }
      ]
    });
    expect(zeroOtBase.shouldAlert).toBe(false);
    if (!zeroOtBase.shouldAlert) expect(zeroOtBase.silenceReason).toBe("NO_VALID_BASELINE");
  });

  it("detects vendor substitution upcharges, short-shipped deliveries, hotel utility $/occ-room leaks, and labor overtime drift", () => {
    // 1. Substitution Upcharge (+14.0% on 40 LB -> +$16.80)
    const sub = detectSubstitutionUpcharge({
      vertical: "RESTAURANT",
      businessDate: "2026-11-12",
      referenceKey: "inv_55:l2",
      vendorName: "Sysco",
      itemLabel: "Chicken Breast",
      orderedVendorSku: "SYS-1001",
      billedVendorSku: "SYS-9999",
      orderedNormalizedUnitCostMillicents: parseDollarsToMillicents("3.00"),
      billedNormalizedUnitCostMillicents: parseDollarsToMillicents("3.42"),
      billedBaseQtyMicro: parseDecimalToMicroUnits("40"),
      baseUom: "LB",
      thresholdBps: 300
    });
    expect(sub.shouldAlert).toBe(true);
    if (sub.shouldAlert) {
      expect(sub.alert.alertCategory).toBe("SUBSTITUTION_UPCHARGE");
      expect(sub.varianceBps).toBe(1400);
      expect(sub.alert.estimatedImpactMillicents).toBe(parseDollarsToMillicents("16.80"));
    }

    // 2. Short-Ship (10 cases billed, 7 received at $42.50 -> $127.50 credit due)
    const shortShip = detectShortShipAnomaly({
      vertical: "HOTEL",
      businessDate: "2026-11-12",
      referenceKey: "inv_gs_12:l4",
      vendorName: "Guest Supply",
      itemLabel: "Amenity Shampoo Case",
      billedQtyMicro: parseDecimalToMicroUnits("10"),
      receivedQtyMicro: parseDecimalToMicroUnits("7"),
      unitPriceMillicents: parseDollarsToMillicents("42.50")
    });
    expect(shortShip.shouldAlert).toBe(true);
    if (shortShip.shouldAlert) {
      expect(shortShip.alert.alertCategory).toBe("SHORT_SHIP");
      expect(shortShip.alert.estimatedImpactMillicents).toBe(parseDollarsToMillicents("127.50"));
      expect(shortShip.varianceBps).toBe(3000); // 30.00% shorted
    }

    // 3. Hotel Utility $/Occupied Room Spike ($3.40 vs $2.50 median = +36.00% across 70 rooms -> +$63.00 excess)
    const util = detectUtilityPerOccupiedRoomSpike({
      businessDate: "2026-11-12",
      referenceKey: "util:water:2026-11-12",
      utilityLabel: "Water / Sewer",
      currentAccruedUtilityMillicents: parseDollarsToMillicents("238.00"), // $3.40/room
      currentOccupiedRooms: 70,
      trailingObservations: [
        { businessDate: "2026-11-08", accruedUtilityMillicents: parseDollarsToMillicents("150.00"), occupiedRooms: 60 }, // $2.50
        { businessDate: "2026-11-09", accruedUtilityMillicents: parseDollarsToMillicents("175.00"), occupiedRooms: 70 }, // $2.50
        { businessDate: "2026-11-10", accruedUtilityMillicents: parseDollarsToMillicents("200.00"), occupiedRooms: 80 }  // $2.50
      ],
      thresholdBps: 1500
    });
    expect(util.shouldAlert).toBe(true);
    if (util.shouldAlert) {
      expect(util.alert.alertCategory).toBe("UTILITY_PER_OCC_ROOM_SPIKE");
      expect(util.varianceBps).toBe(3600); // +36.00%
      expect(util.alert.estimatedImpactMillicents).toBe(parseDollarsToMillicents("63.00"));
      expect(util.alert.severity).toBe("CRITICAL");
    }

    // 4. Labor Overtime Drift (4.00% baseline OT share -> 6.00% today = +50.00% relative drift)
    const ot = detectLaborOvertimeDrift({
      vertical: "HOTEL",
      businessDate: "2026-11-12",
      referenceKey: "hk:ot:2026-11-12",
      departmentLabel: "Housekeeping",
      currentTotalWorkedMinutes: 1500,
      currentOvertimeMinutes: 90, // 6.00% (600 bps)
      currentOvertimeCostMillicents: parseDollarsToMillicents("45.00"),
      trailingObservations: [
        { businessDate: "2026-11-09", totalWorkedMinutes: 1500, overtimeMinutes: 60, overtimeCostMillicents: parseDollarsToMillicents("30.00") }, // 4.00%
        { businessDate: "2026-11-10", totalWorkedMinutes: 1500, overtimeMinutes: 60, overtimeCostMillicents: parseDollarsToMillicents("30.00") }  // 4.00%
      ],
      thresholdBps: 1500
    });
    expect(ot.shouldAlert).toBe(true);
    if (ot.shouldAlert) {
      expect(ot.alert.alertCategory).toBe("LABOR_OVERTIME_DRIFT");
      expect(ot.varianceBps).toBe(5000); // +50.00% relative increase
      expect(ot.alert.estimatedImpactMillicents).toBe(parseDollarsToMillicents("15.00"));
    }
  });
});
