import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  MILLICENTS_PER_CENT,
  MILLICENTS_PER_USD,
  MICRO_UNITS_PER_UNIT,
  allocateLargestRemainder,
  applyBps,
  centsToMillicents,
  computeRatioBps,
  divideExtendedByQty,
  formatBpsPercent,
  formatMillicentsToUsd,
  millicentsToCents,
  multiplyQtyByPrice,
  parseDecimalToMicroUnits,
  parseDollarsToMillicents,
  parsePackSpec,
  parsePackSpecForDimension,
  sumBigInts
} from "@cashcall/domain-money";
import {
  PLANS,
  SINGLE_TRUTH_METRICS,
  calculateOnboardingFeeMillicents,
  canConnectPos
} from "@cashcall/pricing-config";

describe("Stage 0: Deterministic Money Primitives (1 USD = 100,000 millicents)", () => {
  it("enforces canonical 1 USD = 100,000 millicents scale (AUD-093)", () => {
    expect(MILLICENTS_PER_USD).toBe(100_000n);
    expect(MILLICENTS_PER_CENT).toBe(1_000n);
    expect(parseDollarsToMillicents("$1.00")).toBe(100_000n);
    expect(parseDollarsToMillicents("43.95")).toBe(4_395_000n);
    expect(parseDollarsToMillicents("-1,234.56789")).toBe(-123_456_789n);
    expect(parseDollarsToMillicents("+0.04375")).toBe(4_375n);
    // 6th decimal rounding half-up and half-down
    expect(parseDollarsToMillicents("1.000005")).toBe(100_001n);
    expect(parseDollarsToMillicents("1.000004")).toBe(100_000n);
    expect(parseDollarsToMillicents("-1.000005")).toBe(-100_001n);
    expect(parseDollarsToMillicents("0")).toBe(0n);
    expect(() => parseDollarsToMillicents("not-a-number")).toThrow(RangeError);
    expect(() => parseDollarsToMillicents("12.34.56")).toThrow(RangeError);
  });

  it("converts cents <-> millicents and formats USD without double-dollar typos (AUD-024)", () => {
    expect(centsToMillicents(389000)).toBe(389_000_000n);
    expect(centsToMillicents(-125n)).toBe(-125_000n);
    expect(() => centsToMillicents(12.34)).toThrow(RangeError);

    expect(millicentsToCents(100_500n)).toBe(101n);
    expect(millicentsToCents(100_499n)).toBe(100n);
    expect(millicentsToCents(-100_500n)).toBe(-101n);

    expect(formatMillicentsToUsd(389_000_000n)).toBe("$3,890.00");
    expect(formatMillicentsToUsd(218_000_000n, { showPlusSign: true })).toBe("+$2,180.00");
    expect(formatMillicentsToUsd(0n, { showPlusSign: true })).toBe("$0.00");
    expect(formatMillicentsToUsd(-32_000_000n)).toBe("-$320.00");
    expect(formatMillicentsToUsd(4_375n, { decimals: 4 })).toBe("$0.0438");
    expect(formatMillicentsToUsd(123_456_789n, { decimals: 4 })).toBe("$1,234.5679");
  });

  it("performs exact BigInt qty/price, bps, and ratio calculations (AUD-022)", () => {
    // 2.5 units @ $43.95 = $109.875
    expect(multiplyQtyByPrice(2_500_000n, 4_395_000n)).toBe(10_987_500n);
    expect(multiplyQtyByPrice(-2_500_000n, 4_395_000n)).toBe(-10_987_500n);

    // $43.95 / 25 lbs = $1.758/lb = 175,800 millicents
    expect(divideExtendedByQty(4_395_000n, 25_000_000n)).toBe(175_800n);
    expect(divideExtendedByQty(-4_395_000n, 25_000_000n)).toBe(-175_800n);
    expect(() => divideExtendedByQty(100_000n, 0n)).toThrow(RangeError);

    // 12.50% burden on $1,000.00 = $125.00
    expect(applyBps(100_000_000n, 1250)).toBe(12_500_000n);
    expect(applyBps(-100_000_000n, 1250)).toBe(-12_500_000n);
    expect(() => applyBps(100_000n, 12.5)).toThrow(RangeError);

    // Ratios & bps formatting (fixes 28.1% + 32.1% = 60.2%)
    expect(computeRatioBps(0n, 0n)).toBe(0);
    expect(computeRatioBps(281n, 1000n)).toBe(2810);
    expect(computeRatioBps(-320n, 10000n)).toBe(-320);
    expect(computeRatioBps(320n, -10000n)).toBe(-320);
    expect(computeRatioBps(-320n, -10000n)).toBe(320);
    expect(formatBpsPercent(2810 + 3210)).toBe("60.2%");
    expect(formatBpsPercent(-320)).toBe("-3.2%");
    expect(formatBpsPercent(-2)).toBe("0.0%");
  });

  it("proves largest-remainder penny allocation across 10,000 fast-check runs (AUD-060)", () => {
    expect(allocateLargestRemainder(100_000n, [])).toEqual([]);
    expect(allocateLargestRemainder(10_000n, [0n, 0n, 0n])).toEqual([4_000n, 3_000n, 3_000n]);
    expect(allocateLargestRemainder(-10_000n, [1n, 1n, 1n])).toEqual([-4_000n, -3_000n, -3_000n]);
    expect(() => allocateLargestRemainder(10_000n, [1n], 0n)).toThrow(RangeError);
    expect(() => allocateLargestRemainder(10_500n, [1n], 1_000n)).toThrow(RangeError);
    expect(() => allocateLargestRemainder(10_000n, [-1n], 1_000n)).toThrow(RangeError);

    fc.assert(
      fc.property(
        fc.bigInt({ min: -10_000_000n, max: 10_000_000n }),
        fc.array(fc.bigInt({ min: 0n, max: 5_000_000n }), { minLength: 1, maxLength: 30 }),
        (totalCents, weights) => {
          const totalMillicents = totalCents * MILLICENTS_PER_CENT;
          const allocated = allocateLargestRemainder(totalMillicents, weights, MILLICENTS_PER_CENT);
          expect(allocated.length).toBe(weights.length);
          expect(sumBigInts(allocated)).toBe(totalMillicents);
          for (const share of allocated) {
            expect(share % MILLICENTS_PER_CENT).toBe(0n);
            if (totalMillicents >= 0n) {
              expect(share >= 0n).toBe(true);
            } else {
              expect(share <= 0n).toBe(true);
            }
          }
        }
      ),
      { numRuns: 10_000 }
    );
  });
});

describe("Stage 0: Broadliner PackSpec & 200-String UOM Corpus (AUD-063)", () => {
  it("handles parseDecimalToMicroUnits edge cases", () => {
    expect(parseDecimalToMicroUnits("2.5")).toBe(2_500_000n);
    expect(parseDecimalToMicroUnits("1.0000005")).toBe(1_000_001n);
    expect(parseDecimalToMicroUnits("1.0000004")).toBe(1_000_000n);
    expect(() => parseDecimalToMicroUnits("abc")).toThrow(RangeError);
  });

  it("parses canonical broadliner shorthand & flags ambiguous count-to-weight conversions", () => {
    const p1 = parsePackSpec("4/5 LB");
    expect(p1.ok && p1.totalBaseQtyMicro).toBe(20n * MICRO_UNITS_PER_UNIT);

    const p2 = parsePackSpec("1/40 LB AVG");
    expect(p2.ok && p2.isCatchWeight && p2.totalBaseQtyMicro).toBe(40n * MICRO_UNITS_PER_UNIT);

    const p3 = parsePackSpec("6/#10 CAN");
    expect(p3.ok && p3.baseUom === "LB" && p3.totalBaseQtyMicro).toBe(38_250_000n);

    const p4 = parsePackSpec("24/12 OZ");
    expect(p4.ok && p4.baseUom === "LB" && p4.totalBaseQtyMicro).toBe(18n * MICRO_UNITS_PER_UNIT);

    const p5 = parsePackSpec("2/2.5 KG");
    expect(p5.ok && p5.baseUom).toBe("LB");

    const p6 = parsePackSpec("4/1 GAL");
    expect(p6.ok && p6.baseUom === "GAL" && p6.totalBaseQtyMicro).toBe(4n * MICRO_UNITS_PER_UNIT);

    const p7 = parsePackSpec("6/750 ML");
    expect(p7.ok && p7.baseUom).toBe("GAL");

    const p8 = parsePackSpec("12/1 L");
    expect(p8.ok && p8.baseUom).toBe("GAL");

    const p9 = parsePackSpec("12/1 QT");
    expect(p9.ok && p9.baseUom === "GAL" && p9.totalBaseQtyMicro).toBe(3n * MICRO_UNITS_PER_UNIT);

    const p10 = parsePackSpec("8/1 PT");
    expect(p10.ok && p10.baseUom === "GAL" && p10.totalBaseQtyMicro).toBe(1n * MICRO_UNITS_PER_UNIT);

    const p11 = parsePackSpec("4/32 FL OZ");
    expect(p11.ok && p11.baseUom === "GAL" && p11.totalBaseQtyMicro).toBe(1n * MICRO_UNITS_PER_UNIT);

    const p12 = parsePackSpec("1/453.59237 G");
    expect(p12.ok && p12.baseUom === "LB" && p12.totalBaseQtyMicro).toBe(1_000_000n);

    const p13 = parsePackSpec("2 DOZ");
    expect(p13.ok && p13.baseUom === "EA" && p13.totalBaseQtyMicro).toBe(24n * MICRO_UNITS_PER_UNIT);

    const p14 = parsePackSpec("#10 CAN");
    expect(p14.ok && p14.packCount).toBe(1);

    // Explicit UNPARSEABLE_PACK_SPEC errors
    expect(parsePackSpec("")).toMatchObject({ ok: false, code: "UNPARSEABLE_PACK_SPEC" });
    expect(parsePackSpec("6/#99 CAN")).toMatchObject({ ok: false, code: "UNPARSEABLE_PACK_SPEC" });
    expect(parsePackSpec("0/10 LB")).toMatchObject({ ok: false, code: "UNPARSEABLE_PACK_SPEC" });
    expect(parsePackSpec("MISC BULK LOT")).toMatchObject({ ok: false, code: "UNPARSEABLE_PACK_SPEC" });

    // Ambiguous count-to-weight conversion ("12 EA" -> WEIGHT)
    const ambig = parsePackSpecForDimension("12 EA", "WEIGHT");
    expect(ambig).toMatchObject({ ok: false, code: "UNPARSEABLE_PACK_SPEC" });
    expect(parsePackSpecForDimension("BAD", "WEIGHT")).toMatchObject({
      ok: false,
      code: "UNPARSEABLE_PACK_SPEC"
    });
    expect(parsePackSpecForDimension("4/10 LB", "WEIGHT")).toMatchObject({
      ok: true,
      baseUom: "LB"
    });
  });

  it("normalizes a 200-string real-world Sysco / US Foods / Restaurant Depot UOM corpus", () => {
    const corpus: Array<{ raw: string; expectedUom: "LB" | "GAL" | "EA" }> = [];
    const weightPacks = [
      "4/5 LB", "4/10 LB", "1/40 LB AVG", "2/15 LB", "6/5 LB", "10/2 LB", "2/20 LB AVG",
      "1/50 LB", "4/8 LB", "8/5 LB", "1/25 LB", "2/10 LB", "5/5 LB", "1/30 LB", "2/5#",
      "4X10 LB", "6/32 OZ", "24/12 OZ", "12/16 OZ", "6/64 OZ", "48/4 OZ", "12/8 OZ",
      "1/16 OZ", "100/2 OZ", "24/6 OZ", "12/14 OZ", "6/24 OZ", "4/80 OZ", "2/5 LB.",
      "6/#10 CAN", "12/#2.5 CAN", "24/#303 CAN", "6/#5 CAN", "2/2.5 KG", "4/1 KG",
      "10/500 G", "1/1000 G", "6/250 G", "1/20 LB CW", "3/10 LB AVG"
    ];
    const volumePacks = [
      "4/1 GAL", "6/1 GAL", "2/1 GAL", "1/5 GAL", "12/1 QT", "6/1 QT", "4/1 QT",
      "6/64 FL OZ", "12/32 FL OZ", "24/12 FL OZ", "4/128 FL OZ", "8/1 PT", "12/1 PT",
      "6/750 ML", "12/750 ML", "12/1 L", "6/1.5 L", "24/500 ML", "1/35 LB", "4/1 GALLON"
    ];
    const countPacks = [
      "12 EA", "100 CT", "24 PK", "500 CT", "1000 CT", "1 CS", "150 EA", "2 DOZ",
      "15 DOZ", "6/100 CT", "4/250 CT", "20/50 CT", "10/100 PC", "12/24 PK", "36 EA",
      "48 PCS", "200 COUNT", "5/100 EA", "24/1 EA", "1 CASE"
    ];

    // Build 200 distinct variants (base + formatting/spacing/suffix variants)
    for (const s of weightPacks) corpus.push({ raw: s, expectedUom: "LB" });
    for (const s of weightPacks) corpus.push({ raw: s.toLowerCase(), expectedUom: "LB" });
    for (const s of weightPacks.slice(0, 20)) corpus.push({ raw: `  ${s}  `, expectedUom: "LB" });
    for (const s of volumePacks) {
      corpus.push({ raw: s, expectedUom: s.includes("LB") ? "LB" : "GAL" });
    }
    for (const s of volumePacks) {
      corpus.push({ raw: s.toLowerCase(), expectedUom: s.includes("LB") ? "LB" : "GAL" });
    }
    for (const s of countPacks) corpus.push({ raw: s, expectedUom: "EA" });
    for (const s of countPacks) corpus.push({ raw: s.toLowerCase(), expectedUom: "EA" });
    for (const s of countPacks) corpus.push({ raw: s.replace("/", " X "), expectedUom: "EA" });

    expect(corpus.length).toBe(200);
    for (const entry of corpus) {
      const parsed = parsePackSpec(entry.raw);
      expect(parsed.ok, `Failed on "${entry.raw}"`).toBe(true);
      if (parsed.ok) {
        expect(parsed.baseUom).toBe(entry.expectedUom);
        expect(parsed.totalBaseQtyMicro > 0n).toBe(true);
      }
    }
  });
});

describe("Stage 0: Single-Truth Pricing & Commercial Entitlements (AUD-084, AUD-085, AUD-098)", () => {
  it("never paywalls POS or Payroll sync on any plan and locks Doc 05 pricing", () => {
    for (const code of Object.keys(PLANS) as Array<keyof typeof PLANS>) {
      expect(canConnectPos(code)).toBe(true);
    }
    expect(PLANS.CORE_149_ANNUAL.monthlyPriceUsd).toBe(149);
    expect(PLANS.PRO_219_ANNUAL.monthlyPriceUsd).toBe(219);
    expect(PLANS.CPA_119_ANNUAL.monthlyPriceUsd).toBe(119);
    expect(calculateOnboardingFeeMillicents("CORE_149_ANNUAL", 3)).toBe(0n);
    expect(calculateOnboardingFeeMillicents("CORE_169_M2M", 3)).toBe(59_700_000n);
    expect(calculateOnboardingFeeMillicents("CPA_139_M2M", 10)).toBe(0n);
    expect(SINGLE_TRUTH_METRICS.seedOptionA.useOfFundsPct.engineeringAiIsolation +
      SINGLE_TRUTH_METRICS.seedOptionA.useOfFundsPct.gtmAndCpaChannel +
      SINGLE_TRUTH_METRICS.seedOptionA.useOfFundsPct.fintechComplianceLegalOps).toBe(100);
  });
});
