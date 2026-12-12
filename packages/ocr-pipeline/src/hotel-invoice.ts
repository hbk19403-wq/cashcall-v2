/**
 * CashCall v2.0 — Phase 3 Hotel Vendor & Utility Invoice Classifier & Arithmetic Gate
 *
 * Reuses the deterministic ±$0.02 line & header arithmetic gate and surcharge isolation
 * from `@cashcall/ocr-pipeline` while adding hotel USALI categories and OpEx vs. CapEx/PIP
 * separation so lender/franchisor P&Ls and daily CPOR remain audit-clean.
 *
 * Engineering Rules enforced:
 *   - Integer minor units (BigInt millicents) end-to-end; zero floating point.
 *   - No invoice reaches CPOR, P&L, or accounting exports until every line's
 *     qty/catch-weight * price equals its extension and parts sum to printed total.
 *   - Fuel, delivery, freight, split-case surcharges & tax are isolated separately
 *     and NEVER counted in supply, breakfast, or utility CPOR costs.
 *   - CapEx / PIP (FF&E, PTAC units, brand signage, PIP bedding packages) is strictly
 *     separated from OpEx and NEVER leaks into daily CPOR.
 *   - Monthly utility bills MUST carry service_period_start & service_period_end;
 *     utility bills missing a service period route to HITL review instead of posting as a lump.
 */

import crypto from "node:crypto";
import {
  multiplyQtyByPrice,
  sumBigInts
} from "@cashcall/domain-money";
import {
  DETERMINISTIC_MATH_TOLERANCE_MILLICENTS,
  type InvoiceStatus
} from "./index.js";

export type HotelGlBucket =
  | "HOTEL_LINENS_AMENITIES"
  | "HOTEL_BREAKFAST_FNB"
  | "HOTEL_UTILITIES_WATER_SEWER"
  | "HOTEL_UTILITIES_ELECTRIC_GAS"
  | "HOTEL_MAINTENANCE"
  | "CAPEX_PIP_FFE"
  | "CAPEX_PIP_PTAC"
  | "CAPEX_PIP_SIGNAGE"
  | "CAPEX_PIP_BEDDING"
  | "SURCHARGE_FEE";

export type ExpenseClassification = "OPEX" | "CAPEX_PIP";
export type InvoiceExpenseClassification = "OPEX" | "CAPEX_PIP" | "MIXED";

export type HotelCporBucket =
  | "HOUSEKEEPING_LABOR"
  | "LINENS_AMENITIES"
  | "BREAKFAST_FNB"
  | "ROOM_UTILITIES"
  | "MAINTENANCE_OPEX"
  | "CAPEX_PIP";

export interface HotelInvoiceLineInput {
  readonly lineNumber: number;
  readonly vendorSku?: string;
  readonly rawDescription: string;
  readonly quantityMicro: bigint;
  readonly catchWeightMicro?: bigint;
  readonly unitPriceMillicents: bigint;
  readonly extendedMillicents: bigint;
  readonly lineTaxFlag?: boolean;
  readonly lineConfidenceBps: number;
  /** Optional explicit human/vendor GL override */
  readonly explicitGlBucket?: HotelGlBucket;
}

export interface HotelInvoiceInput {
  readonly tenantId: string;
  readonly locationId: string;
  readonly vendorId: string;
  readonly vendorName: string;
  readonly invoiceNumber: string;
  readonly invoiceDate: string; // YYYY-MM-DD
  readonly servicePeriodStart?: string; // Required for utility bills; optional for supplies/CapEx
  readonly servicePeriodEnd?: string;
  readonly ingestionChannel: "MOBILE_PWA" | "WEB_UPLOAD" | "EMAIL_DKIM" | "EDI_CSV";
  readonly rawFileBytes: Buffer;
  readonly headerConfidenceBps: number;
  readonly taxMillicents: bigint;
  readonly headerSurchargesMillicents: bigint;
  readonly discountsMillicents: bigint;
  readonly totalMillicents: bigint;
  readonly lines: readonly HotelInvoiceLineInput[];
}

export interface ClassifiedHotelInvoiceLine {
  readonly lineNumber: number;
  readonly rawDescription: string;
  readonly glBucket: HotelGlBucket;
  readonly expenseClassification: ExpenseClassification;
  readonly cporBucket: HotelCporBucket | null; // null for SURCHARGE_FEE (never counted in CPOR)
  readonly extendedMillicents: bigint;
  readonly lineMathOk: boolean;
}

export interface ProcessedHotelInvoiceResult {
  readonly invoiceId: string;
  readonly fileSha256: string;
  readonly status: InvoiceStatus;
  readonly mathVerified: boolean;
  readonly routedToHitl: boolean;
  /** Strictly true ONLY when mathVerified && !routedToHitl. Never post false invoices to CPOR/P&L. */
  readonly eligibleForPnlAndCpor: boolean;
  readonly failureReasons: readonly string[];
  readonly expenseClassification: InvoiceExpenseClassification;
  readonly servicePeriodStart: string;
  readonly servicePeriodEnd: string;
  readonly opexLinensAmenitiesMillicents: bigint;
  readonly opexBreakfastFnbMillicents: bigint;
  readonly opexUtilitiesMillicents: bigint;
  readonly opexMaintenanceMillicents: bigint;
  readonly opexSubtotalMillicents: bigint;
  readonly capexPipSubtotalMillicents: bigint;
  readonly surchargesMillicents: bigint;
  readonly taxMillicents: bigint;
  readonly discountsMillicents: bigint;
  readonly totalMillicents: bigint;
  readonly linesSumMillicents: bigint;
  readonly headerMathVarianceMillicents: bigint;
  readonly lines: readonly ClassifiedHotelInvoiceLine[];
}

const HOTEL_SURCHARGE_KEYWORDS = [
  "FUEL SURCHARGE",
  "DROP FEE",
  "SPLIT CASE",
  "DELIVERY FEE",
  "FREIGHT",
  "SHIPPING CHARGE",
  "ENVIRONMENTAL FEE",
  "LATE FEE",
  "MINIMUM ORDER FEE"
];

const CAPEX_PTAC_KEYWORDS = ["PTAC", "PACKAGED TERMINAL", "ZONELINE", "THROUGH-THE-WALL HVAC"];
const CAPEX_SIGNAGE_KEYWORDS = [
  "PYLON SIGN",
  "MONUMENT SIGN",
  "EXTERIOR SIGN",
  "BRAND SIGNAGE",
  "CHANNEL LETTER SIGN",
  "FRANCHISE SIGN"
];
const CAPEX_BEDDING_KEYWORDS = [
  "MATTRESS",
  "BOX SPRING",
  "PIP BEDDING",
  "SERTA HOSPITALITY",
  "SEALY POSTUREPEDIC"
];
const CAPEX_FFE_KEYWORDS = [
  "FF&E",
  "CASEGOOD",
  "HEADBOARD",
  "CREDENCE",
  "NIGHTSTAND",
  "LOBBY RENOVATION",
  "CORRIDOR CARPET",
  "GUESTROOM DESK",
  "RENOVATION PIP",
  "PIP PACKAGE",
  "HOSPITALITY TV"
];

const UTILITY_WATER_SEWER_KEYWORDS = [
  "WATER SERVICE",
  "WATER & SEWER",
  "WATER/SEWER",
  "MUNICIPAL WATER",
  "SEWER CHARGE",
  "STORMWATER",
  "WASTEWATER",
  "CCF WATER"
];
const UTILITY_ELECTRIC_GAS_KEYWORDS = [
  "ELECTRIC",
  "KWH",
  "KILOWATT",
  "POWER UTILITY",
  "DEMAND CHARGE",
  "NATURAL GAS",
  "THERM",
  "GAS UTILITY"
];

const BREAKFAST_FNB_KEYWORDS = [
  "BREAKFAST",
  "WAFFLE",
  "LIQUID EGG",
  "SCRAMBLED EGG",
  "BACON",
  "SAUSAGE",
  "YOGURT",
  "CEREAL",
  "MUFFIN",
  "BAGEL",
  "PASTRY",
  "ORANGE JUICE",
  "APPLE JUICE",
  "WHOLE MILK",
  "COFFEE BEAN",
  "COFFEE ROAST",
  "PANCAKE MIX",
  "OATMEAL"
];

const MAINTENANCE_KEYWORDS = [
  "PLUMBING",
  "HVAC FILTER",
  "HVAC SERVICE",
  "AIR FILTER",
  "POOL CHEMICAL",
  "POOL SERVICE",
  "PEST CONTROL",
  "LOCK BATTERY",
  "KEYCARD",
  "RFID KEY",
  "ELEVATOR SERVICE",
  "PREVENTIVE MAINTENANCE",
  "LIGHT BULB",
  "LED LAMP",
  "REPAIR LABOR",
  "CAULK",
  "PAINT TOUCH"
];

const LINENS_AMENITIES_KEYWORDS = [
  "TOWEL",
  "BATH MAT",
  "WASHCLOTH",
  "FITTED SHEET",
  "FLAT SHEET",
  "PILLOWCASE",
  "DUVET COVER",
  "LINEN",
  "COMMERCIAL LAUNDRY",
  "LAUNDRY SERVICE",
  "SHAMPOO",
  "CONDITIONER",
  "BODY WASH",
  "BAR SOAP",
  "AMENITY",
  "TOILET TISSUE",
  "FACIAL TISSUE",
  "IN-ROOM COFFEE",
  "HOUSEKEEPING",
  "DISINFECTANT",
  "GLASS CLEANER",
  "DETERGENT"
];

export function isCapexBucket(bucket: HotelGlBucket): boolean {
  return (
    bucket === "CAPEX_PIP_FFE" ||
    bucket === "CAPEX_PIP_PTAC" ||
    bucket === "CAPEX_PIP_SIGNAGE" ||
    bucket === "CAPEX_PIP_BEDDING"
  );
}

export function isUtilityBucket(bucket: HotelGlBucket): boolean {
  return (
    bucket === "HOTEL_UTILITIES_ELECTRIC_GAS" ||
    bucket === "HOTEL_UTILITIES_WATER_SEWER"
  );
}

export function mapHotelGlBucketToCporBucket(bucket: HotelGlBucket): HotelCporBucket | null {
  switch (bucket) {
    case "HOTEL_LINENS_AMENITIES":
      return "LINENS_AMENITIES";
    case "HOTEL_BREAKFAST_FNB":
      return "BREAKFAST_FNB";
    case "HOTEL_UTILITIES_WATER_SEWER":
    case "HOTEL_UTILITIES_ELECTRIC_GAS":
      return "ROOM_UTILITIES";
    case "HOTEL_MAINTENANCE":
      return "MAINTENANCE_OPEX";
    case "CAPEX_PIP_FFE":
    case "CAPEX_PIP_PTAC":
    case "CAPEX_PIP_SIGNAGE":
    case "CAPEX_PIP_BEDDING":
      return "CAPEX_PIP";
    case "SURCHARGE_FEE":
      return null;
  }
}

/**
 * Classifies a hotel vendor/utility invoice line into a canonical Hotel GL bucket
 * and OpEx vs. CapEx/PIP classification. Isolates surcharges & CapEx out of CPOR.
 */
export function classifyHotelInvoiceLine(
  description: string,
  explicitBucket?: HotelGlBucket
): {
  readonly glBucket: HotelGlBucket;
  readonly expenseClassification: ExpenseClassification;
  readonly cporBucket: HotelCporBucket | null;
  readonly matchedByRule: boolean;
} {
  if (explicitBucket) {
    return {
      glBucket: explicitBucket,
      expenseClassification: isCapexBucket(explicitBucket) ? "CAPEX_PIP" : "OPEX",
      cporBucket: mapHotelGlBucketToCporBucket(explicitBucket),
      matchedByRule: true
    };
  }

  const upper = description.toUpperCase();

  // 1. Surcharges / freight ALWAYS isolated first (never pollute CPOR or supply cost)
  if (HOTEL_SURCHARGE_KEYWORDS.some((kw) => upper.includes(kw))) {
    return {
      glBucket: "SURCHARGE_FEE",
      expenseClassification: "OPEX",
      cporBucket: null,
      matchedByRule: true
    };
  }

  // 2. CapEx / PIP checked BEFORE OpEx so PTAC units, mattresses, and FF&E never enter CPOR
  if (CAPEX_PTAC_KEYWORDS.some((kw) => upper.includes(kw))) {
    return {
      glBucket: "CAPEX_PIP_PTAC",
      expenseClassification: "CAPEX_PIP",
      cporBucket: "CAPEX_PIP",
      matchedByRule: true
    };
  }
  if (CAPEX_SIGNAGE_KEYWORDS.some((kw) => upper.includes(kw))) {
    return {
      glBucket: "CAPEX_PIP_SIGNAGE",
      expenseClassification: "CAPEX_PIP",
      cporBucket: "CAPEX_PIP",
      matchedByRule: true
    };
  }
  if (CAPEX_BEDDING_KEYWORDS.some((kw) => upper.includes(kw))) {
    return {
      glBucket: "CAPEX_PIP_BEDDING",
      expenseClassification: "CAPEX_PIP",
      cporBucket: "CAPEX_PIP",
      matchedByRule: true
    };
  }
  if (CAPEX_FFE_KEYWORDS.some((kw) => upper.includes(kw))) {
    return {
      glBucket: "CAPEX_PIP_FFE",
      expenseClassification: "CAPEX_PIP",
      cporBucket: "CAPEX_PIP",
      matchedByRule: true
    };
  }

  // 3. Utilities (Electric, Gas, Water, Sewer)
  if (UTILITY_WATER_SEWER_KEYWORDS.some((kw) => upper.includes(kw))) {
    return {
      glBucket: "HOTEL_UTILITIES_WATER_SEWER",
      expenseClassification: "OPEX",
      cporBucket: "ROOM_UTILITIES",
      matchedByRule: true
    };
  }
  if (UTILITY_ELECTRIC_GAS_KEYWORDS.some((kw) => upper.includes(kw))) {
    return {
      glBucket: "HOTEL_UTILITIES_ELECTRIC_GAS",
      expenseClassification: "OPEX",
      cporBucket: "ROOM_UTILITIES",
      matchedByRule: true
    };
  }

  // 4. Breakfast & F&B
  if (BREAKFAST_FNB_KEYWORDS.some((kw) => upper.includes(kw))) {
    return {
      glBucket: "HOTEL_BREAKFAST_FNB",
      expenseClassification: "OPEX",
      cporBucket: "BREAKFAST_FNB",
      matchedByRule: true
    };
  }

  // 5. Routine Maintenance OpEx
  if (MAINTENANCE_KEYWORDS.some((kw) => upper.includes(kw))) {
    return {
      glBucket: "HOTEL_MAINTENANCE",
      expenseClassification: "OPEX",
      cporBucket: "MAINTENANCE_OPEX",
      matchedByRule: true
    };
  }

  // 6. Linens, Commercial Laundry & Guest Amenities
  if (LINENS_AMENITIES_KEYWORDS.some((kw) => upper.includes(kw))) {
    return {
      glBucket: "HOTEL_LINENS_AMENITIES",
      expenseClassification: "OPEX",
      cporBucket: "LINENS_AMENITIES",
      matchedByRule: true
    };
  }

  return {
    glBucket: "HOTEL_MAINTENANCE",
    expenseClassification: "OPEX",
    cporBucket: "MAINTENANCE_OPEX",
    matchedByRule: false
  };
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Pure deterministic verification & classification of a Hotel vendor, utility, or CapEx/PIP invoice.
 * Any arithmetic mismatch, low confidence, uncategorized line, or utility bill missing
 * service_period_start/end routes to `PENDING_HITL_REVIEW` (`eligibleForPnlAndCpor = false`).
 */
export function verifyAndProcessHotelInvoice(
  payload: HotelInvoiceInput,
  options?: { readonly minConfidenceBps?: number }
): ProcessedHotelInvoiceResult {
  const minConfidence = options?.minConfidenceBps ?? 9700;
  const fileSha256 = crypto
    .createHash("sha256")
    .update(payload.rawFileBytes)
    .digest("hex");

  const failureReasons: string[] = [];
  let opexLinensAmenities = 0n;
  let opexBreakfastFnb = 0n;
  let opexUtilities = 0n;
  let opexMaintenance = 0n;
  let capexPipSubtotal = 0n;
  let lineSurcharges = 0n;
  let hasUtilityLines = false;
  let minLineConfidence = 10000;

  if (payload.lines.length === 0) {
    failureReasons.push("INVOICE_HAS_NO_LINES");
  }

  const classifiedLines: ClassifiedHotelInvoiceLine[] = payload.lines.map((line) => {
    const cls = classifyHotelInvoiceLine(line.rawDescription, line.explicitGlBucket);
    if (!cls.matchedByRule) {
      failureReasons.push(`UNCLASSIFIED_HOTEL_LINE_L${line.lineNumber}`);
    }
    if (isUtilityBucket(cls.glBucket)) {
      hasUtilityLines = true;
    }
    if (line.lineConfidenceBps < minLineConfidence) {
      minLineConfidence = line.lineConfidenceBps;
    }

    const effectiveQty =
      line.catchWeightMicro !== undefined && line.catchWeightMicro > 0n
        ? line.catchWeightMicro
        : line.quantityMicro;
    const expectedExtended = multiplyQtyByPrice(effectiveQty, line.unitPriceMillicents);
    const delta =
      expectedExtended >= line.extendedMillicents
        ? expectedExtended - line.extendedMillicents
        : line.extendedMillicents - expectedExtended;
    const lineMathOk = delta <= DETERMINISTIC_MATH_TOLERANCE_MILLICENTS;
    if (!lineMathOk) {
      failureReasons.push(`LINE_MATH_MISMATCH_L${line.lineNumber}`);
    }

    switch (cls.glBucket) {
      case "HOTEL_LINENS_AMENITIES":
        opexLinensAmenities += line.extendedMillicents;
        break;
      case "HOTEL_BREAKFAST_FNB":
        opexBreakfastFnb += line.extendedMillicents;
        break;
      case "HOTEL_UTILITIES_WATER_SEWER":
      case "HOTEL_UTILITIES_ELECTRIC_GAS":
        opexUtilities += line.extendedMillicents;
        break;
      case "HOTEL_MAINTENANCE":
        opexMaintenance += line.extendedMillicents;
        break;
      case "CAPEX_PIP_FFE":
      case "CAPEX_PIP_PTAC":
      case "CAPEX_PIP_SIGNAGE":
      case "CAPEX_PIP_BEDDING":
        capexPipSubtotal += line.extendedMillicents;
        break;
      case "SURCHARGE_FEE":
        lineSurcharges += line.extendedMillicents;
        break;
    }

    return {
      lineNumber: line.lineNumber,
      rawDescription: line.rawDescription,
      glBucket: cls.glBucket,
      expenseClassification: cls.expenseClassification,
      cporBucket: cls.cporBucket,
      extendedMillicents: line.extendedMillicents,
      lineMathOk
    };
  });

  const opexSubtotalMillicents =
    opexLinensAmenities + opexBreakfastFnb + opexUtilities + opexMaintenance;
  const surchargesMillicents = lineSurcharges + payload.headerSurchargesMillicents;
  const linesSumMillicents = sumBigInts(payload.lines.map((l) => l.extendedMillicents));

  const expectedTotal =
    linesSumMillicents +
    payload.taxMillicents +
    payload.headerSurchargesMillicents -
    payload.discountsMillicents;
  const headerMathVarianceMillicents = payload.totalMillicents - expectedTotal;
  const absHeaderVariance =
    headerMathVarianceMillicents >= 0n
      ? headerMathVarianceMillicents
      : -headerMathVarianceMillicents;
  const headerMathOk = absHeaderVariance <= DETERMINISTIC_MATH_TOLERANCE_MILLICENTS;
  if (!headerMathOk) {
    failureReasons.push("INVOICE_TOTAL_MATH_MISMATCH");
  }

  // Utility bills MUST declare a valid service period so they are accrued across service days
  // and NEVER posted as a single-day lump spike.
  const hasValidServicePeriod =
    Boolean(payload.servicePeriodStart && payload.servicePeriodEnd) &&
    ISO_DATE_RE.test(payload.servicePeriodStart ?? "") &&
    ISO_DATE_RE.test(payload.servicePeriodEnd ?? "") &&
    (payload.servicePeriodEnd ?? "") >= (payload.servicePeriodStart ?? "");

  if (hasUtilityLines && !hasValidServicePeriod) {
    failureReasons.push("MISSING_UTILITY_SERVICE_PERIOD");
  } else if (
    (payload.servicePeriodStart || payload.servicePeriodEnd) &&
    !hasValidServicePeriod
  ) {
    failureReasons.push("INVALID_SERVICE_PERIOD_RANGE");
  }

  const overallConfidence = Math.min(payload.headerConfidenceBps, minLineConfidence);
  if (overallConfidence < minConfidence) {
    failureReasons.push("LOW_OCR_CONFIDENCE");
  }

  const mathVerified =
    payload.lines.length > 0 && headerMathOk && classifiedLines.every((l) => l.lineMathOk);
  const routedToHitl = !mathVerified || failureReasons.length > 0;
  const status: InvoiceStatus = routedToHitl ? "PENDING_HITL_REVIEW" : "VERIFIED";

  let expenseClassification: InvoiceExpenseClassification = "OPEX";
  if (capexPipSubtotal > 0n && opexSubtotalMillicents > 0n) {
    expenseClassification = "MIXED";
  } else if (capexPipSubtotal > 0n && opexSubtotalMillicents === 0n) {
    expenseClassification = "CAPEX_PIP";
  }

  return {
    invoiceId: `hinv_${crypto.randomBytes(8).toString("hex")}`,
    fileSha256,
    status,
    mathVerified,
    routedToHitl,
    eligibleForPnlAndCpor: mathVerified && !routedToHitl,
    failureReasons,
    expenseClassification,
    servicePeriodStart: hasValidServicePeriod
      ? payload.servicePeriodStart!
      : payload.invoiceDate,
    servicePeriodEnd: hasValidServicePeriod ? payload.servicePeriodEnd! : payload.invoiceDate,
    opexLinensAmenitiesMillicents: opexLinensAmenities,
    opexBreakfastFnbMillicents: opexBreakfastFnb,
    opexUtilitiesMillicents: opexUtilities,
    opexMaintenanceMillicents: opexMaintenance,
    opexSubtotalMillicents,
    capexPipSubtotalMillicents: capexPipSubtotal,
    surchargesMillicents,
    taxMillicents: payload.taxMillicents,
    discountsMillicents: payload.discountsMillicents,
    totalMillicents: payload.totalMillicents,
    linesSumMillicents,
    headerMathVarianceMillicents,
    lines: classifiedLines
  };
}
