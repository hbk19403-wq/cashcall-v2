/**
 * CashCall v2 — Broadliner PackSpec & UOM Normalization Engine (AUD-063)
 *
 * Parses real Sysco / US Foods / Restaurant Depot / PFG / SVM pack strings such as:
 *   "4/5 LB", "4/10 LB", "1/40 LB AVG", "6/#10 CAN", "24/12 OZ",
 *   "4/1 GAL", "2/2.5 KG", "12/1 QT", "6/750 ML", "12 EA", "100 CT"
 *
 * All quantities are stored in exact BigInt micro-units (1 base unit = 1,000,000 micro-units).
 * Ambiguous count-to-weight conversions return an explicit `UNPARSEABLE_PACK_SPEC` error.
 */

import { MICRO_UNITS_PER_UNIT } from "./money.js";

export type BaseUom = "LB" | "OZ" | "GAL" | "FL_OZ" | "EA";
export type UomDimension = "WEIGHT" | "VOLUME" | "COUNT";

export interface ParsedPackSpec {
  readonly ok: true;
  readonly raw: string;
  readonly packCount: number;
  readonly unitSizeMicro: bigint;
  readonly baseUom: BaseUom;
  readonly dimension: UomDimension;
  readonly totalBaseQtyMicro: bigint;
  readonly isCatchWeight: boolean;
}

export interface UnparseablePackSpec {
  readonly ok: false;
  readonly code: "UNPARSEABLE_PACK_SPEC";
  readonly raw: string;
  readonly reason: string;
}

export type PackSpecResult = ParsedPackSpec | UnparseablePackSpec;

// Exact micro-unit conversion factors to canonical BaseUom
// Weight canonical base: LB (1 LB = 16 OZ = 453.59237 G = 0.45359237 KG)
// Volume canonical base: GAL (1 GAL = 4 QT = 8 PT = 128 FL_OZ = 3785.411784 ML = 3.785411784 L)
const OZ_PER_LB = 16n;
const FL_OZ_PER_GAL = 128n;
const QT_PER_GAL = 4n;
const PT_PER_GAL = 8n;

// Exact foodservice standard can net fluid/weight ounces
const CAN_SIZE_TO_OZ: Record<string, bigint> = {
  "10": 102n,
  "5": 46n,
  "2.5": 28n,
  "303": 16n,
  "300": 15n,
  "2": 20n,
  "1": 10n
};

const DECIMAL_RE = /^(\d+)(?:\.(\d+))?$/;

/**
 * Parse a decimal quantity string strictly into micro-units (scale 10^6) with BigInt math.
 */
export function parseDecimalToMicroUnits(numStr: string): bigint {
  const m = DECIMAL_RE.exec(numStr.trim());
  if (!m) {
    throw new RangeError(`INVALID_QUANTITY_STRING: "${numStr}"`);
  }
  const whole = BigInt(m[1]!);
  const fracRaw = m[2] ?? "";
  if (fracRaw.length > 6) {
    const truncated = fracRaw.slice(0, 6);
    const seventh = Number(fracRaw[6]);
    const base = whole * MICRO_UNITS_PER_UNIT + BigInt(truncated);
    return seventh >= 5 ? base + 1n : base;
  }
  const frac = BigInt(fracRaw.padEnd(6, "0"));
  return whole * MICRO_UNITS_PER_UNIT + frac;
}

function divRoundHalfUp(num: bigint, den: bigint): bigint {
  return (num + den / 2n) / den;
}

// Patterns matched after uppercasing and collapsing whitespace:
// 1. Foodservice cans: "6/#10 CAN", "6/#10", "12/#2.5 CAN"
const CAN_RE = /^(?:(\d+)\s*[/X×]\s*)?#(\d+(?:\.\d+)?)\s*(?:CAN|CANS|TIN|TINS)?$/;

// 2. Pack/size with unit: "4/5 LB", "1/40 LB AVG", "24/12 OZ", "4X1 GAL", "6/64 FL OZ", "2/2.5 KG", "40# AVG"
const PACK_UNIT_RE =
  /^(?:(\d+)\s*[/X×]\s*)?(\d+(?:\.\d+)?)\s*(LB|LBS|#|OZ|OZS|G|GM|GMS|GRAM|GRAMS|KG|KGS|GAL|GALS|GALLON|GALLONS|FL\s*OZ|FLOZ|QT|QTS|QUART|QUARTS|PT|PTS|PINT|PINTS|ML|MLS|L|LT|LTR|LITER|LITERS|EA|EACH|CT|CNT|COUNT|PK|PACK|PC|PCS|CS|CASE|DZ|DOZ|DOZEN)\s*(AVG|AV|CW|CATCH\s*WEIGHT|APPROX)?$/;

export function parsePackSpec(rawInput: string): PackSpecResult {
  const raw = rawInput.trim();
  if (raw.length === 0) {
    return {
      ok: false,
      code: "UNPARSEABLE_PACK_SPEC",
      raw: rawInput,
      reason: "Empty pack specification"
    };
  }

  const normalized = raw
    .toUpperCase()
    .replace(/\s+/g, " ")
    .replace(/\./g, (ch, offset, str: string) => {
      // Preserve decimal points between digits, strip trailing abbreviations like "LB." or "OZ."
      const prev = str[offset - 1] ?? "";
      const next = str[offset + 1] ?? "";
      return /\d/.test(prev) && /\d/.test(next) ? ch : "";
    })
    .trim();

  // Check foodservice can pattern first (e.g. "6/#10 CAN")
  const canMatch = CAN_RE.exec(normalized);
  if (canMatch) {
    const packCount = canMatch[1] ? Number(canMatch[1]) : 1;
    const canCode = canMatch[2]!;
    const ozPerCan = CAN_SIZE_TO_OZ[canCode];
    if (!ozPerCan || packCount <= 0) {
      return {
        ok: false,
        code: "UNPARSEABLE_PACK_SPEC",
        raw: rawInput,
        reason: `Unknown foodservice can size #${canCode}`
      };
    }
    // Normalize cans to LB (16 oz = 1 lb) for apples-to-apples food cost comparison
    const unitSizeLbMicro = divRoundHalfUp(ozPerCan * MICRO_UNITS_PER_UNIT, OZ_PER_LB);
    return {
      ok: true,
      raw: rawInput,
      packCount,
      unitSizeMicro: unitSizeLbMicro,
      baseUom: "LB",
      dimension: "WEIGHT",
      totalBaseQtyMicro: unitSizeLbMicro * BigInt(packCount),
      isCatchWeight: false
    };
  }

  const packMatch = PACK_UNIT_RE.exec(normalized);
  if (!packMatch) {
    return {
      ok: false,
      code: "UNPARSEABLE_PACK_SPEC",
      raw: rawInput,
      reason: `Unrecognized broadliner pack format: "${rawInput}"`
    };
  }

  const packCount = packMatch[1] ? Number(packMatch[1]) : 1;
  const qtyMicro = parseDecimalToMicroUnits(packMatch[2]!);
  const rawUnit = packMatch[3]!.replace(/\s+/g, " ");
  const isCatchWeight = Boolean(packMatch[4]);

  if (packCount <= 0 || qtyMicro <= 0n) {
    return {
      ok: false,
      code: "UNPARSEABLE_PACK_SPEC",
      raw: rawInput,
      reason: "Pack count and unit size must be positive"
    };
  }

  const converted = convertUnitToCanonical(qtyMicro, rawUnit);
  return {
    ok: true,
    raw: rawInput,
    packCount,
    unitSizeMicro: converted.unitSizeMicro,
    baseUom: converted.baseUom,
    dimension: converted.dimension,
    totalBaseQtyMicro: converted.unitSizeMicro * BigInt(packCount),
    isCatchWeight
  };
}

function convertUnitToCanonical(
  qtyMicro: bigint,
  unit: string
): { unitSizeMicro: bigint; baseUom: BaseUom; dimension: UomDimension } {
  switch (unit) {
    // WEIGHT -> LB
    case "LB":
    case "LBS":
    case "#":
      return { unitSizeMicro: qtyMicro, baseUom: "LB", dimension: "WEIGHT" };
    case "OZ":
    case "OZS":
      return {
        unitSizeMicro: divRoundHalfUp(qtyMicro, OZ_PER_LB),
        baseUom: "LB",
        dimension: "WEIGHT"
      };
    case "G":
    case "GM":
    case "GMS":
    case "GRAM":
    case "GRAMS":
      // 1 LB = 453.59237 G -> qty_lb = qty_g * 100000 / 45359237
      return {
        unitSizeMicro: divRoundHalfUp(qtyMicro * 100_000n, 45_359_237n),
        baseUom: "LB",
        dimension: "WEIGHT"
      };
    case "KG":
    case "KGS":
      // 1 KG = 2.20462262185 LB -> qty_kg * 100000000 / 45359237
      return {
        unitSizeMicro: divRoundHalfUp(qtyMicro * 100_000_000n, 45_359_237n),
        baseUom: "LB",
        dimension: "WEIGHT"
      };

    // VOLUME -> GAL
    case "GAL":
    case "GALS":
    case "GALLON":
    case "GALLONS":
      return { unitSizeMicro: qtyMicro, baseUom: "GAL", dimension: "VOLUME" };
    case "QT":
    case "QTS":
    case "QUART":
    case "QUARTS":
      return {
        unitSizeMicro: divRoundHalfUp(qtyMicro, QT_PER_GAL),
        baseUom: "GAL",
        dimension: "VOLUME"
      };
    case "PT":
    case "PTS":
    case "PINT":
    case "PINTS":
      return {
        unitSizeMicro: divRoundHalfUp(qtyMicro, PT_PER_GAL),
        baseUom: "GAL",
        dimension: "VOLUME"
      };
    case "FL OZ":
    case "FLOZ":
      return {
        unitSizeMicro: divRoundHalfUp(qtyMicro, FL_OZ_PER_GAL),
        baseUom: "GAL",
        dimension: "VOLUME"
      };
    case "ML":
    case "MLS":
      // 1 GAL = 3785.411784 ML
      return {
        unitSizeMicro: divRoundHalfUp(qtyMicro * 1_000_000n, 3_785_411_784n),
        baseUom: "GAL",
        dimension: "VOLUME"
      };
    case "L":
    case "LT":
    case "LTR":
    case "LITER":
    case "LITERS":
      // 1 GAL = 3.785411784 L
      return {
        unitSizeMicro: divRoundHalfUp(qtyMicro * 1_000_000_000n, 3_785_411_784n),
        baseUom: "GAL",
        dimension: "VOLUME"
      };

    // COUNT -> EA
    case "DZ":
    case "DOZ":
    case "DOZEN":
      return { unitSizeMicro: qtyMicro * 12n, baseUom: "EA", dimension: "COUNT" };
    default:
      // EA, EACH, CT, CNT, COUNT, PK, PACK, PC, PCS, CS, CASE
      return { unitSizeMicro: qtyMicro, baseUom: "EA", dimension: "COUNT" };
  }
}

/**
 * Require conversion into a specific target dimension (e.g., WEIGHT for protein benchmarking).
 * Explicitly rejects ambiguous count-to-weight conversions like "12 EA" -> LB with UNPARSEABLE_PACK_SPEC.
 */
export function parsePackSpecForDimension(
  rawInput: string,
  requiredDimension: UomDimension
): PackSpecResult {
  const parsed = parsePackSpec(rawInput);
  if (!parsed.ok) {
    return parsed;
  }
  if (parsed.dimension !== requiredDimension) {
    return {
      ok: false,
      code: "UNPARSEABLE_PACK_SPEC",
      raw: rawInput,
      reason: `Ambiguous conversion: "${rawInput}" is ${parsed.dimension} (${parsed.baseUom}), cannot convert to ${requiredDimension} without explicit unit weight/volume`
    };
  }
  return parsed;
}
