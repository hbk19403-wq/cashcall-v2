/**
 * CashCall v2 — Deterministic Integer Monetary Math (packages/domain-money)
 *
 * Canonical Invariant (AUD-041, AUD-060, AUD-093):
 *   1 USD  = 100,000 millicents (scale 10^-5 USD)
 *   1 Cent = 1,000 millicents
 *   1 Base Unit (LB / OZ / GAL / FL_OZ / EA) = 1,000,000 micro-units
 *   100 Basis Points (bps) = 1.00% (10,000 bps = 100.00%)
 *
 * Zero IEEE-754 floating-point arithmetic is permitted for money or quantities.
 */

export const MILLICENTS_PER_CENT = 1_000n;
export const MILLICENTS_PER_USD = 100_000n;
export const MICRO_UNITS_PER_UNIT = 1_000_000n;
export const BPS_SCALE = 10_000n;

const DOLLAR_STRING_RE = /^\s*([+-])?\$?(\d+(?:,\d{3})*|\d+)(?:\.(\d+))?\s*$/;

/**
 * Parse a decimal USD string (e.g. "$43.95", "-1,234.56789", "0.04375") strictly into BigInt millicents.
 * Uses pure integer string parsing — never invokes Number() / parseFloat().
 */
export function parseDollarsToMillicents(input: string): bigint {
  const match = DOLLAR_STRING_RE.exec(input);
  if (!match) {
    throw new RangeError(`INVALID_MONEY_STRING: "${input}"`);
  }
  const sign = match[1] === "-" ? -1n : 1n;
  const wholePart = match[2]!.replace(/,/g, "");
  const fracRaw = match[3] ?? "";

  if (fracRaw.length > 5) {
    // Round half-up at the 6th decimal place
    const truncated = fracRaw.slice(0, 5);
    const sixthDigit = Number(fracRaw[5]);
    const base = BigInt(wholePart) * MILLICENTS_PER_USD + BigInt(truncated);
    const rounded = sixthDigit >= 5 ? base + 1n : base;
    return sign * rounded;
  }

  const fracPadded = fracRaw.padEnd(5, "0");
  const total = BigInt(wholePart) * MILLICENTS_PER_USD + BigInt(fracPadded);
  return sign * total;
}

/**
 * Convert integer cents directly to millicents.
 */
export function centsToMillicents(cents: bigint | number): bigint {
  if (typeof cents === "number" && !Number.isInteger(cents)) {
    throw new RangeError(`NON_INTEGER_CENTS: ${cents}`);
  }
  return BigInt(cents) * MILLICENTS_PER_CENT;
}

/**
 * Round millicents half-up (away from zero for ties) to integer cents.
 */
export function millicentsToCents(millicents: bigint): bigint {
  const half = MILLICENTS_PER_CENT / 2n;
  if (millicents >= 0n) {
    return (millicents + half) / MILLICENTS_PER_CENT;
  }
  return -((-millicents + half) / MILLICENTS_PER_CENT);
}

/**
 * Format millicents to a clean single-dollar USD string (e.g. "$3,890.00", "-$320.00").
 * Eliminates legacy double-dollar typos like "$$3,890" (AUD-024).
 */
export function formatMillicentsToUsd(
  millicents: bigint,
  options?: { showPlusSign?: boolean; decimals?: 2 | 4 }
): string {
  const decimals = options?.decimals ?? 2;
  const isNegative = millicents < 0n;
  const absVal = isNegative ? -millicents : millicents;

  let prefix = "";
  if (isNegative) {
    prefix = "-";
  } else if (options?.showPlusSign && absVal > 0n) {
    prefix = "+";
  }

  if (decimals === 4) {
    // Round half-up to 10 millicents (4 decimal places of USD)
    const scaled = (absVal + 5n) / 10n;
    const whole = scaled / 10_000n;
    const frac = (scaled % 10_000n).toString().padStart(4, "0");
    return `${prefix}$${addThousandsCommas(whole.toString())}.${frac}`;
  }

  const absCents = (absVal + 500n) / MILLICENTS_PER_CENT;
  const whole = absCents / 100n;
  const frac = (absCents % 100n).toString().padStart(2, "0");
  return `${prefix}$${addThousandsCommas(whole.toString())}.${frac}`;
}

function addThousandsCommas(digits: string): string {
  let out = "";
  let count = 0;
  for (let i = digits.length - 1; i >= 0; i--) {
    if (count > 0 && count % 3 === 0) {
      out = "," + out;
    }
    out = digits[i]! + out;
    count++;
  }
  return out;
}

/**
 * Exact BigInt multiplication: (qtyMicro * unitPriceMillicents) / 1,000,000 rounded half-up.
 */
export function multiplyQtyByPrice(
  qtyMicro: bigint,
  unitPriceMillicents: bigint
): bigint {
  const product = qtyMicro * unitPriceMillicents;
  const half = MICRO_UNITS_PER_UNIT / 2n;
  if (product >= 0n) {
    return (product + half) / MICRO_UNITS_PER_UNIT;
  }
  return -((-product + half) / MICRO_UNITS_PER_UNIT);
}

/**
 * Compute exact unit cost in millicents per 1 base unit:
 * (extendedMillicents * 1,000,000) / totalBaseQtyMicro rounded half-up.
 */
export function divideExtendedByQty(
  extendedMillicents: bigint,
  totalBaseQtyMicro: bigint
): bigint {
  if (totalBaseQtyMicro <= 0n) {
    throw new RangeError("QUANTITY_MUST_BE_POSITIVE");
  }
  const scaled = extendedMillicents * MICRO_UNITS_PER_UNIT;
  const half = totalBaseQtyMicro / 2n;
  if (scaled >= 0n) {
    return (scaled + half) / totalBaseQtyMicro;
  }
  return -((-scaled + half) / totalBaseQtyMicro);
}

/**
 * Apply basis points (e.g. 1250 bps = 12.50%) to a millicent amount, rounded half-up.
 */
export function applyBps(amountMillicents: bigint, bps: number): bigint {
  if (!Number.isInteger(bps)) {
    throw new RangeError(`NON_INTEGER_BPS: ${bps}`);
  }
  const product = amountMillicents * BigInt(bps);
  const half = BPS_SCALE / 2n;
  if (product >= 0n) {
    return (product + half) / BPS_SCALE;
  }
  return -((-product + half) / BPS_SCALE);
}

/**
 * Compute ratio in integer basis points (100 bps = 1.00%), rounded half-up.
 * Safely returns 0 when denominator is 0.
 */
export function computeRatioBps(numerator: bigint, denominator: bigint): number {
  if (denominator === 0n) {
    return 0;
  }
  const neg = (numerator < 0n) !== (denominator < 0n);
  const absNum = numerator < 0n ? -numerator : numerator;
  const absDen = denominator < 0n ? -denominator : denominator;
  const scaled = absNum * BPS_SCALE;
  const rounded = (scaled + absDen / 2n) / absDen;
  const result = Number(rounded);
  return neg ? -result : result;
}

/**
 * Format basis points as 1-decimal percentage (e.g., 6020 -> "60.2%", -320 -> "-3.2%").
 */
export function formatBpsPercent(bps: number): string {
  const isNeg = bps < 0;
  const absBps = Math.abs(bps);
  // Round half-up from bps (0.01%) to tenths of percent (0.1%)
  const tenths = Math.floor((absBps + 5) / 10);
  const whole = Math.floor(tenths / 10);
  const frac = tenths % 10;
  return `${isNeg && tenths > 0 ? "-" : ""}${whole}.${frac}%`;
}

/**
 * Largest-Remainder Exact Allocation (Hamilton Method) in integer cents or millicents (AUD-060).
 * Guarantees SUM(allocations) === totalAmount with ZERO penny drift across any N lines.
 *
 * @param totalAmount Total integer amount (millicents or cents) to distribute.
 * @param weights Non-negative BigInt weights for each line (e.g. line extended amounts).
 * @param quantum Rounding step (default 1,000n = exact 1-cent quantum; pass 1n for exact millicent).
 */
export function allocateLargestRemainder(
  totalAmount: bigint,
  weights: readonly bigint[],
  quantum: bigint = MILLICENTS_PER_CENT
): bigint[] {
  if (weights.length === 0) {
    return [];
  }
  if (quantum <= 0n) {
    throw new RangeError("QUANTUM_MUST_BE_POSITIVE");
  }
  if (totalAmount % quantum !== 0n) {
    throw new RangeError("TOTAL_MUST_BE_MULTIPLE_OF_QUANTUM");
  }

  let totalWeight = 0n;
  for (const w of weights) {
    if (w < 0n) {
      throw new RangeError("NEGATIVE_ALLOCATION_WEIGHT");
    }
    totalWeight += w;
  }

  // Fallback to equal weights when all weights are zero
  const effectiveWeights: readonly bigint[] =
    totalWeight === 0n ? weights.map(() => 1n) : weights;
  const effectiveTotalWeight =
    totalWeight === 0n ? BigInt(weights.length) : totalWeight;

  const isNegative = totalAmount < 0n;
  const absUnits = (isNegative ? -totalAmount : totalAmount) / quantum;

  const shares: bigint[] = [];
  const remainders: Array<{ index: number; remainder: bigint }> = [];
  let allocatedUnits = 0n;

  for (let i = 0; i < effectiveWeights.length; i++) {
    const numerator = absUnits * effectiveWeights[i]!;
    const floorShare = numerator / effectiveTotalWeight;
    const remainder = numerator % effectiveTotalWeight;
    shares.push(floorShare);
    remainders.push({ index: i, remainder });
    allocatedUnits += floorShare;
  }

  let leftover = absUnits - allocatedUnits;
  // Deterministic tie-breaker: largest remainder first, then lowest index
  remainders.sort((a, b) => {
    if (b.remainder > a.remainder) return 1;
    if (b.remainder < a.remainder) return -1;
    return a.index - b.index;
  });

  for (let i = 0; i < remainders.length && leftover > 0n; i++) {
    const idx = remainders[i]!.index;
    shares[idx] = shares[idx]! + 1n;
    leftover -= 1n;
  }

  return shares.map((u) => (isNegative ? -(u * quantum) : u * quantum));
}

export function sumBigInts(values: readonly bigint[]): bigint {
  let acc = 0n;
  for (const v of values) {
    acc += v;
  }
  return acc;
}

/**
 * CashCall v2.0 — Round Half-Even (Banker's Rounding) & Null-Safe Ratio Primitives.
 *
 * Engineering Rules:
 *   - Integer minor units end-to-end; zero IEEE-754 floating point.
 *   - Round half-even, and only at the final step.
 *   - Any ratio or quotient with a zero denominator is undefined: returns `null` (never `0`).
 */

/**
 * Exact BigInt division rounded half-even (ties to nearest even integer).
 * Returns `null` when `denominator === 0n`.
 */
export function divRoundHalfEven(
  numerator: bigint,
  denominator: bigint
): bigint | null {
  if (denominator === 0n) {
    return null;
  }
  const negative = (numerator < 0n) !== (denominator < 0n);
  const absNum = numerator < 0n ? -numerator : numerator;
  const absDen = denominator < 0n ? -denominator : denominator;

  const quotient = absNum / absDen;
  const remainder = absNum % absDen;
  const twiceRemainder = remainder * 2n;

  let rounded: bigint;
  if (twiceRemainder > absDen) {
    rounded = quotient + 1n;
  } else if (twiceRemainder < absDen) {
    rounded = quotient;
  } else {
    // Exact half-tie: round to nearest even integer
    rounded = quotient % 2n === 0n ? quotient : quotient + 1n;
  }

  return negative && rounded !== 0n ? -rounded : rounded;
}

/**
 * Compute ratio in integer basis points (100 bps = 1.00%), rounded half-even.
 * Returns `null` when `denominator === 0n` (never `0`).
 */
export function computeRatioBpsOrNull(
  numerator: bigint,
  denominator: bigint
): number | null {
  const scaled = divRoundHalfEven(numerator * BPS_SCALE, denominator);
  if (scaled === null) {
    return null;
  }
  if (
    scaled > BigInt(Number.MAX_SAFE_INTEGER) ||
    scaled < BigInt(Number.MIN_SAFE_INTEGER)
  ) {
    throw new RangeError(`RATIO_BPS_OUT_OF_SAFE_INTEGER_RANGE: ${scaled.toString()}`);
  }
  return Number(scaled);
}

/**
 * Apply integer basis points (e.g. 1250 bps = 12.50%) using round half-even.
 */
export function applyBpsHalfEven(amountMillicents: bigint, bps: number): bigint {
  if (!Number.isInteger(bps)) {
    throw new RangeError(`NON_INTEGER_BPS: ${bps}`);
  }
  const result = divRoundHalfEven(amountMillicents * BigInt(bps), BPS_SCALE);
  // BPS_SCALE is 10_000n (strictly non-zero), so result is always bigint.
  return result!;
}

/**
 * Round millicents (10^-5 USD) to integer cents (10^-2 USD) using round half-even.
 */
export function millicentsToCentsHalfEven(millicents: bigint): bigint {
  return divRoundHalfEven(millicents, MILLICENTS_PER_CENT)!;
}

/**
 * Format basis points as percentage string using round half-even, or "No data" when `bps === null`.
 */
export function formatBpsPercentOrNoData(
  bps: number | null,
  options?: { decimals?: 1 | 2; noDataLabel?: string }
): string {
  if (bps === null) {
    return options?.noDataLabel ?? "No data";
  }
  if (!Number.isInteger(bps)) {
    throw new RangeError(`NON_INTEGER_BPS: ${bps}`);
  }
  const decimals = options?.decimals ?? 1;
  if (decimals === 2) {
    const isNeg = bps < 0;
    const absBps = Math.abs(bps);
    const whole = Math.floor(absBps / 100);
    const frac = String(absBps % 100).padStart(2, "0");
    return `${isNeg && absBps > 0 ? "-" : ""}${whole}.${frac}%`;
  }
  const tenths = divRoundHalfEven(BigInt(bps), 10n)!;
  const isNeg = tenths < 0n;
  const absTenths = isNeg ? -tenths : tenths;
  const whole = absTenths / 10n;
  const frac = absTenths % 10n;
  return `${isNeg && absTenths > 0n ? "-" : ""}${whole.toString()}.${frac.toString()}%`;
}

/**
 * Format millicents to USD string using round half-even at final step, or "No data" when `null`.
 */
export function formatMillicentsToUsdOrNoData(
  millicents: bigint | null,
  options?: { showPlusSign?: boolean; decimals?: 2 | 4; noDataLabel?: string }
): string {
  if (millicents === null) {
    return options?.noDataLabel ?? "No data";
  }
  const decimals = options?.decimals ?? 2;
  if (decimals === 4) {
    const scaled = divRoundHalfEven(millicents, 10n)!;
    const isNeg = scaled < 0n;
    const absScaled = isNeg ? -scaled : scaled;
    const prefix = isNeg ? "-" : options?.showPlusSign && absScaled > 0n ? "+" : "";
    const whole = absScaled / 10_000n;
    const frac = (absScaled % 10_000n).toString().padStart(4, "0");
    return `${prefix}$${addThousandsCommas(whole.toString())}.${frac}`;
  }
  const cents = millicentsToCentsHalfEven(millicents);
  const isNeg = cents < 0n;
  const absCents = isNeg ? -cents : cents;
  const prefix = isNeg ? "-" : options?.showPlusSign && absCents > 0n ? "+" : "";
  const whole = absCents / 100n;
  const frac = (absCents % 100n).toString().padStart(2, "0");
  return `${prefix}$${addThousandsCommas(whole.toString())}.${frac}`;
}
