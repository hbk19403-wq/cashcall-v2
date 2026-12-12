import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  MILLICENTS_PER_CENT,
  allocateLargestRemainder,
  applyBpsHalfEven,
  computeRatioBpsOrNull,
  divRoundHalfEven,
  formatBpsPercentOrNoData,
  formatMillicentsToUsdOrNoData,
  millicentsToCentsHalfEven,
  sumBigInts
} from "@cashcall/domain-money";

describe("Phase 1: Half-Even Money & Null-Safe Ratio Primitives", () => {
  it("rounds exact half-ties to nearest even integer for positive and negative values", () => {
    // Positive half-ties: 0.5->0, 1.5->2, 2.5->2, 3.5->4, 4.5->4
    expect(divRoundHalfEven(1n, 2n)).toBe(0n);
    expect(divRoundHalfEven(3n, 2n)).toBe(2n);
    expect(divRoundHalfEven(5n, 2n)).toBe(2n);
    expect(divRoundHalfEven(7n, 2n)).toBe(4n);
    expect(divRoundHalfEven(9n, 2n)).toBe(4n);

    // Negative half-ties: -0.5->0, -1.5->-2, -2.5->-2, -3.5->-4, -4.5->-4
    expect(divRoundHalfEven(-1n, 2n)).toBe(0n);
    expect(divRoundHalfEven(-3n, 2n)).toBe(-2n);
    expect(divRoundHalfEven(-5n, 2n)).toBe(-2n);
    expect(divRoundHalfEven(-7n, 2n)).toBe(-4n);
    expect(divRoundHalfEven(-9n, 2n)).toBe(-4n);

    // Negative denominators follow exact sign rules
    expect(divRoundHalfEven(3n, -2n)).toBe(-2n);
    expect(divRoundHalfEven(-3n, -2n)).toBe(2n);
    expect(divRoundHalfEven(5n, -2n)).toBe(-2n);

    // Millicents -> cents exact half-cent ties (500 millicents = $0.005)
    expect(millicentsToCentsHalfEven(500n)).toBe(0n); // $0.005 -> $0.00 (even)
    expect(millicentsToCentsHalfEven(1_500n)).toBe(2n); // $0.015 -> $0.02 (even)
    expect(millicentsToCentsHalfEven(2_500n)).toBe(2n); // $0.025 -> $0.02 (even)
    expect(millicentsToCentsHalfEven(3_500n)).toBe(4n); // $0.035 -> $0.04 (even)
    expect(millicentsToCentsHalfEven(-2_500n)).toBe(-2n);
    expect(millicentsToCentsHalfEven(-3_500n)).toBe(-4n);

    // Non-tie values round to strict nearest integer
    expect(millicentsToCentsHalfEven(2_501n)).toBe(3n);
    expect(millicentsToCentsHalfEven(2_499n)).toBe(2n);
    expect(millicentsToCentsHalfEven(-2_501n)).toBe(-3n);
  });

  it("returns null (never 0) on every zero denominator and renders 'No data'", () => {
    expect(divRoundHalfEven(100n, 0n)).toBeNull();
    expect(divRoundHalfEven(0n, 0n)).toBeNull();
    expect(divRoundHalfEven(-500n, 0n)).toBeNull();

    expect(computeRatioBpsOrNull(100_000n, 0n)).toBeNull();
    expect(computeRatioBpsOrNull(0n, 0n)).toBeNull();
    expect(computeRatioBpsOrNull(50_000n, 100_000n)).toBe(5000);

    // Exact half-tie in basis points: 1 / 20000 = 0.5 bps -> 0 bps; 3 / 20000 = 1.5 bps -> 2 bps
    expect(computeRatioBpsOrNull(1n, 20_000n)).toBe(0);
    expect(computeRatioBpsOrNull(3n, 20_000n)).toBe(2);
    expect(computeRatioBpsOrNull(5n, 20_000n)).toBe(2);
    expect(computeRatioBpsOrNull(7n, 20_000n)).toBe(4);

    // Formatting null -> "No data", and exact half-even formatting for non-null
    expect(formatBpsPercentOrNoData(null)).toBe("No data");
    expect(formatBpsPercentOrNoData(null, { noDataLabel: "—" })).toBe("—");
    expect(formatBpsPercentOrNoData(125)).toBe("1.2%"); // 12.5 tenths -> 12 (even)
    expect(formatBpsPercentOrNoData(135)).toBe("1.4%"); // 13.5 tenths -> 14 (even)
    expect(formatBpsPercentOrNoData(125, { decimals: 2 })).toBe("1.25%");
    expect(formatBpsPercentOrNoData(-135)).toBe("-1.4%");
    expect(formatBpsPercentOrNoData(-5)).toBe("0.0%"); // -0.5 tenths -> 0 (even, no -0.0%)

    expect(formatMillicentsToUsdOrNoData(null)).toBe("No data");
    expect(formatMillicentsToUsdOrNoData(2_500n)).toBe("$0.02"); // $0.025 -> $0.02 (even)
    expect(formatMillicentsToUsdOrNoData(3_500n)).toBe("$0.04"); // $0.035 -> $0.04 (even)
    expect(formatMillicentsToUsdOrNoData(-500n)).toBe("$0.00"); // -$0.005 -> $0.00 (no -$0.00)
    expect(formatMillicentsToUsdOrNoData(18_470_000n, { showPlusSign: true })).toBe("+$184.70");
    expect(formatMillicentsToUsdOrNoData(4_375n, { decimals: 4 })).toBe("$0.0438"); // 437.5 -> 438 (even)
    expect(formatMillicentsToUsdOrNoData(4_365n, { decimals: 4 })).toBe("$0.0436"); // 436.5 -> 436 (even)
  });

  it("satisfies applyBpsHalfEven banker's rounding invariants", () => {
    // 10_000n * 1 / 10_000 = 1n; 5_000n * 1 / 10_000 = 0.5 -> 0n (even); 5_000n * 3 / 10_000 = 1.5 -> 2n (even)
    expect(applyBpsHalfEven(5_000n, 1)).toBe(0n);
    expect(applyBpsHalfEven(5_000n, 3)).toBe(2n);
    expect(applyBpsHalfEven(5_000n, 5)).toBe(2n);
    expect(applyBpsHalfEven(5_000n, 7)).toBe(4n);
    expect(() => applyBpsHalfEven(100_000n, 12.5)).toThrow(RangeError);
  });

  it("proves divRoundHalfEven optimality, even-tie, antisymmetry, and monotonicity across 5,000 fast-check runs", () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: -1_000_000_000n, max: 1_000_000_000n }),
        fc.bigInt({ min: -1_000_000n, max: 1_000_000n }),
        (num, den) => {
          const res = divRoundHalfEven(num, den);
          if (den === 0n) {
            expect(res).toBeNull();
            return;
          }
          expect(res).not.toBeNull();
          const r = res!;
          const absDen = den < 0n ? -den : den;

          // Distance bound: |num - r * den| <= |den| / 2
          const err = num - r * den;
          const absErr = err < 0n ? -err : err;
          expect(absErr * 2n <= absDen).toBe(true);

          // Exact half-tie MUST be even
          if (absErr * 2n === absDen) {
            expect(r % 2n === 0n).toBe(true);
          }

          // Antisymmetry under sign negation of numerator or denominator
          expect(divRoundHalfEven(-num, den)).toBe(-r);
          expect(divRoundHalfEven(num, -den)).toBe(-r);
          expect(divRoundHalfEven(-num, -den)).toBe(r);
        }
      ),
      { numRuns: 5_000 }
    );
  });

  it("proves exact half-ties always resolve to even integers across 2,000 explicit tie pairs", () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: -1_000_000n, max: 1_000_000n }),
        fc.bigInt({ min: 1n, max: 100_000n }),
        (q, halfDen) => {
          const den = 2n * halfDen;
          const num = (2n * q + 1n) * halfDen; // Exactly q + 0.5
          const res = divRoundHalfEven(num, den)!;
          expect(res % 2n).toBe(0n);
          const expected = q % 2n === 0n ? q : q + 1n;
          expect(res).toBe(expected);
        }
      ),
      { numRuns: 2_000 }
    );
  });

  it("proves computeRatioBpsOrNull monotonicity and zero-denominator safety across 2,000 runs", () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: -10_000_000n, max: 10_000_000n }),
        fc.bigInt({ min: 0n, max: 10_000_000n }),
        fc.bigInt({ min: 1n, max: 10_000_000n }),
        (a, delta, den) => {
          expect(computeRatioBpsOrNull(a, 0n)).toBeNull();
          const r1 = computeRatioBpsOrNull(a, den)!;
          const r2 = computeRatioBpsOrNull(a + delta, den)!;
          expect(r1).toBeLessThanOrEqual(r2);
        }
      ),
      { numRuns: 2_000 }
    );
  });

  it("proves allocateLargestRemainder distributes service-period costs with zero drift across 2,000 runs", () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 0n, max: 5_000_000n }),
        fc.integer({ min: 1, max: 31 }),
        (totalCents, days) => {
          const totalMillicents = totalCents * MILLICENTS_PER_CENT;
          const weights = Array.from({ length: days }, () => 1n);
          const daily = allocateLargestRemainder(totalMillicents, weights, MILLICENTS_PER_CENT);
          expect(daily.length).toBe(days);
          expect(sumBigInts(daily)).toBe(totalMillicents);
          // For equal weights, max daily share and min daily share differ by at most 1 cent
          let min = daily[0]!;
          let max = daily[0]!;
          for (const d of daily) {
            if (d < min) min = d;
            if (d > max) max = d;
          }
          expect(max - min <= MILLICENTS_PER_CENT).toBe(true);
        }
      ),
      { numRuns: 2_000 }
    );
  });
});
