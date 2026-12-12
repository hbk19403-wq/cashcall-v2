/**
 * CashCall v2 — Multimodal + Deterministic Invoice OCR, EDI/CSV Parser,
 * Surcharge Isolation, Canonical SKU/UOM Mapper, HITL Queue,
 * Short-Pay State Machine & Monthly OCR Circuit Breaker
 * Resolves: AUD-046, AUD-057, AUD-061–AUD-067, AUD-071, AUD-097
 */

import crypto from "node:crypto";
import {
  divideExtendedByQty,
  multiplyQtyByPrice,
  parseDollarsToMillicents,
  parsePackSpec,
  sumBigInts
} from "@cashcall/domain-money";

export type GlBucket =
  | "FOOD_COGS"
  | "BEVERAGE_COGS"
  | "PAPER_PACKAGING"
  | "SURCHARGE_FEE"
  | "SUPPLIES";

export type InvoiceStatus =
  | "EXTRACTING"
  | "PENDING_HITL_REVIEW"
  | "VERIFIED"
  | "DISPUTED_HOLD"
  | "APPROVED_FOR_PAY"
  | "SYNCED_TO_GL"
  | "PAID"
  | "VOIDED";

export interface ExtractedInvoiceLine {
  readonly lineNumber: number;
  readonly vendorSku?: string;
  readonly rawDescription: string;
  readonly packSpecRaw: string;
  readonly quantityMicro: bigint;
  readonly catchWeightMicro?: bigint;
  readonly unitPriceMillicents: bigint;
  readonly extendedMillicents: bigint;
  readonly lineTaxFlag: boolean;
  readonly lineConfidenceBps: number;
  readonly handwrittenShortedQtyMicro?: bigint;
}

export interface ExtractedInvoicePayload {
  readonly tenantId: string;
  readonly locationId: string;
  readonly vendorId: string;
  readonly invoiceNumber: string;
  readonly invoiceDate: string;
  readonly ingestionChannel: "MOBILE_PWA" | "WEB_UPLOAD" | "EMAIL_DKIM" | "EDI_CSV" | "XLSX_MIGRATION";
  readonly rawFileBytes: Buffer;
  readonly headerConfidenceBps: number;
  readonly taxMillicents: bigint;
  readonly headerSurchargesMillicents: bigint;
  readonly discountsMillicents: bigint;
  readonly totalMillicents: bigint;
  readonly ocrTokenCostMillicents: bigint;
  readonly lines: readonly ExtractedInvoiceLine[];
}

export interface ProcessedInvoiceResult {
  readonly accepted: boolean;
  readonly duplicateReason?: "SHA256_DUPLICATE" | "COMPOSITE_KEY_DUPLICATE";
  readonly circuitBreakerBlocked?: boolean;
  readonly invoiceId?: string;
  readonly status?: InvoiceStatus;
  readonly mathVerified?: boolean;
  readonly failureReasons: readonly string[];
  readonly foodSubtotalMillicents: bigint;
  readonly beverageSubtotalMillicents: bigint;
  readonly paperSubtotalMillicents: bigint;
  readonly suppliesSubtotalMillicents: bigint;
  readonly surchargesMillicents: bigint;
  readonly normalizedLines: ReadonlyArray<{
    readonly lineNumber: number;
    readonly glBucket: GlBucket;
    readonly canonicalSkuId: string;
    readonly packBaseUom: string;
    readonly normalizedUnitCostMillicents?: bigint;
    readonly lineMathOk: boolean;
  }>;
  readonly routedToHitl: boolean;
}

const SURCHARGE_KEYWORDS = [
  "FUEL SURCHARGE",
  "DROP FEE",
  "SPLIT CASE",
  "DELIVERY FEE",
  "FREIGHT CHARGE",
  "ENVIRONMENTAL FEE",
  "MINIMUM ORDER FEE"
];

const BEVERAGE_KEYWORDS = ["COLA", "SODA", "JUICE", "TEA", "COFFEE", "BEER", "WINE", "LIQUOR", "MANGO LASSI"];
const PAPER_KEYWORDS = ["TOGO", "TO-GO", "NAPKIN", "FOIL", "CONTAINER", "CUP ", "LID ", "PAPER BAG", "GLOVE"];
const SUPPLIES_KEYWORDS = ["SANITIZER", "DETERGENT", "BLEACH", "SOAP", "DEGREASER", "MOP", "BROOM"];

export function classifyLineGlBucket(description: string): GlBucket {
  const upper = description.toUpperCase();
  if (SURCHARGE_KEYWORDS.some((kw) => upper.includes(kw))) return "SURCHARGE_FEE";
  if (PAPER_KEYWORDS.some((kw) => upper.includes(kw))) return "PAPER_PACKAGING";
  if (SUPPLIES_KEYWORDS.some((kw) => upper.includes(kw))) return "SUPPLIES";
  if (BEVERAGE_KEYWORDS.some((kw) => upper.includes(kw))) return "BEVERAGE_COGS";
  return "FOOD_COGS";
}

export function deriveCanonicalSkuId(description: string, bucket: GlBucket): string {
  if (bucket === "SURCHARGE_FEE") return "sku_vendor_surcharge";
  const slug = description
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 36);
  return `sku_${slug}`;
}

/** ±$0.02 deterministic math rounding tolerance = 2,000 millicents */
export const DETERMINISTIC_MATH_TOLERANCE_MILLICENTS = 2_000n;

export class InvoiceOcrPipeline {
  private readonly seenSha256 = new Set<string>();
  private readonly seenComposite = new Set<string>();
  private readonly monthlyUsage = new Map<string, number>();

  /**
   * Check & increment per-tenant monthly OCR circuit breaker (AUD-046: default 500/location/mo).
   */
  private consumeQuota(tenantId: string, monthKey: string, cap: number): boolean {
    const key = `${tenantId}:${monthKey}`;
    const used = this.monthlyUsage.get(key) ?? 0;
    if (used >= cap) {
      return false;
    }
    this.monthlyUsage.set(key, used + 1);
    return true;
  }

  processInvoice(
    payload: ExtractedInvoicePayload,
    options?: {
      minConfidenceBps?: number; // Default 9700 (97.0% — AUD-097)
      monthlyOcrCap?: number;    // Default 500 (AUD-046)
    }
  ): ProcessedInvoiceResult {
    const minConfidence = options?.minConfidenceBps ?? 9700;
    const monthlyCap = options?.monthlyOcrCap ?? 500;
    const monthKey = payload.invoiceDate.slice(0, 7);

    // 1. Per-Tenant OCR Circuit Breaker (EDI/CSV is $0 OCR cost so doesn't consume LLM quota)
    if (
      payload.ingestionChannel !== "EDI_CSV" &&
      !this.consumeQuota(payload.tenantId, monthKey, monthlyCap)
    ) {
      return {
        accepted: false,
        circuitBreakerBlocked: true,
        failureReasons: ["OCR_MONTHLY_QUOTA_EXCEEDED"],
        foodSubtotalMillicents: 0n,
        beverageSubtotalMillicents: 0n,
        paperSubtotalMillicents: 0n,
        suppliesSubtotalMillicents: 0n,
        surchargesMillicents: 0n,
        normalizedLines: [],
        routedToHitl: false
      };
    }

    // 2. Duplicate Detection Gate (AUD-062): SHA-256 + Composite (vendor, inv#, date, total)
    const fileSha = crypto.createHash("sha256").update(payload.rawFileBytes).digest("hex");
    const compositeKey = `${payload.tenantId}|${payload.vendorId}|${payload.invoiceNumber}|${payload.invoiceDate}|${payload.totalMillicents}`;
    if (this.seenSha256.has(fileSha)) {
      return {
        accepted: false,
        duplicateReason: "SHA256_DUPLICATE",
        failureReasons: ["DUPLICATE_FILE_SHA256"],
        foodSubtotalMillicents: 0n,
        beverageSubtotalMillicents: 0n,
        paperSubtotalMillicents: 0n,
        suppliesSubtotalMillicents: 0n,
        surchargesMillicents: 0n,
        normalizedLines: [],
        routedToHitl: false
      };
    }
    if (this.seenComposite.has(compositeKey)) {
      return {
        accepted: false,
        duplicateReason: "COMPOSITE_KEY_DUPLICATE",
        failureReasons: ["DUPLICATE_INVOICE_COMPOSITE_KEY"],
        foodSubtotalMillicents: 0n,
        beverageSubtotalMillicents: 0n,
        paperSubtotalMillicents: 0n,
        suppliesSubtotalMillicents: 0n,
        surchargesMillicents: 0n,
        normalizedLines: [],
        routedToHitl: false
      };
    }

    const failureReasons: string[] = [];
    let foodSubtotal = 0n;
    let beverageSubtotal = 0n;
    let paperSubtotal = 0n;
    let suppliesSubtotal = 0n;
    let lineSurcharges = 0n;
    let hasHandwrittenShort = false;
    let minLineConfidence = 10000;

    const normalizedLines = payload.lines.map((line) => {
      const glBucket = classifyLineGlBucket(line.rawDescription);
      const canonicalSkuId = deriveCanonicalSkuId(line.rawDescription, glBucket);
      if (line.lineConfidenceBps < minLineConfidence) {
        minLineConfidence = line.lineConfidenceBps;
      }
      if ((line.handwrittenShortedQtyMicro ?? 0n) > 0n) {
        hasHandwrittenShort = true;
      }

      // Deterministic line math check: catch_weight * price_per_lb OR qty * unit_price
      const effectiveQty =
        line.catchWeightMicro !== undefined && line.catchWeightMicro > 0n
          ? line.catchWeightMicro
          : line.quantityMicro;
      const expectedExtended = multiplyQtyByPrice(effectiveQty, line.unitPriceMillicents);
      const lineDelta =
        expectedExtended >= line.extendedMillicents
          ? expectedExtended - line.extendedMillicents
          : line.extendedMillicents - expectedExtended;
      const lineMathOk = lineDelta <= DETERMINISTIC_MATH_TOLERANCE_MILLICENTS;
      if (!lineMathOk) {
        failureReasons.push(`LINE_MATH_MISMATCH_L${line.lineNumber}`);
      }

      // Bucket allocation (isolates Fuel Surcharge / Drop Fee from Food CoGS — AUD-057!)
      switch (glBucket) {
        case "FOOD_COGS":
          foodSubtotal += line.extendedMillicents;
          break;
        case "BEVERAGE_COGS":
          beverageSubtotal += line.extendedMillicents;
          break;
        case "PAPER_PACKAGING":
          paperSubtotal += line.extendedMillicents;
          break;
        case "SUPPLIES":
          suppliesSubtotal += line.extendedMillicents;
          break;
        case "SURCHARGE_FEE":
          lineSurcharges += line.extendedMillicents;
          break;
      }

      const parsedPack = parsePackSpec(line.packSpecRaw);
      let normalizedUnitCostMillicents: bigint | undefined;
      let packBaseUom = "EA";
      if (parsedPack.ok) {
        packBaseUom = parsedPack.baseUom;
        const totalBaseQty =
          line.catchWeightMicro !== undefined && line.catchWeightMicro > 0n
            ? line.catchWeightMicro
            : (line.quantityMicro * parsedPack.totalBaseQtyMicro) / 1_000_000n;
        if (totalBaseQty > 0n) {
          normalizedUnitCostMillicents = divideExtendedByQty(line.extendedMillicents, totalBaseQty);
        }
      } else if (glBucket !== "SURCHARGE_FEE") {
        failureReasons.push(`UNPARSEABLE_PACK_SPEC_L${line.lineNumber}`);
      }

      return {
        lineNumber: line.lineNumber,
        glBucket,
        canonicalSkuId,
        packBaseUom,
        ...(normalizedUnitCostMillicents !== undefined ? { normalizedUnitCostMillicents } : {}),
        lineMathOk
      };
    });

    // Invoice Header Total Deterministic Math Gate (AUD-061)
    const linesSum = sumBigInts(payload.lines.map((l) => l.extendedMillicents));
    const expectedTotal =
      linesSum + payload.taxMillicents + payload.headerSurchargesMillicents - payload.discountsMillicents;
    const totalDelta =
      expectedTotal >= payload.totalMillicents
        ? expectedTotal - payload.totalMillicents
        : payload.totalMillicents - expectedTotal;
    const headerMathOk = totalDelta <= DETERMINISTIC_MATH_TOLERANCE_MILLICENTS;
    if (!headerMathOk) {
      failureReasons.push("INVOICE_TOTAL_MATH_MISMATCH");
    }

    const overallConfidence = Math.min(payload.headerConfidenceBps, minLineConfidence);
    if (overallConfidence < minConfidence) {
      failureReasons.push("LOW_OCR_CONFIDENCE");
    }

    const mathVerified = headerMathOk && normalizedLines.every((l) => l.lineMathOk);
    const routedToHitl = !mathVerified || overallConfidence < minConfidence || failureReasons.length > 0;

    let status: InvoiceStatus = "VERIFIED";
    if (routedToHitl) {
      status = "PENDING_HITL_REVIEW";
    } else if (hasHandwrittenShort) {
      status = "DISPUTED_HOLD";
    }

    this.seenSha256.add(fileSha);
    this.seenComposite.add(compositeKey);

    return {
      accepted: true,
      invoiceId: `inv_${crypto.randomBytes(8).toString("hex")}`,
      status,
      mathVerified,
      failureReasons,
      foodSubtotalMillicents: foodSubtotal,
      beverageSubtotalMillicents: beverageSubtotal,
      paperSubtotalMillicents: paperSubtotal,
      suppliesSubtotalMillicents: suppliesSubtotal,
      surchargesMillicents: lineSurcharges + payload.headerSurchargesMillicents,
      normalizedLines,
      routedToHitl
    };
  }
}

/**
 * Zero-LLM-Cost Broadliner EDI / CSV Parser (Sysco / US Foods / PFG / GFS — AUD-064).
 */
export function parseBroadlinerEdiCsv(
  csvText: string,
  meta: { tenantId: string; locationId: string; vendorId: string }
): ExtractedInvoicePayload {
  const rows = csvText
    .trim()
    .split(/\r?\n/)
    .slice(1) // skip header
    .filter((r) => r.trim().length > 0);
  if (rows.length === 0) {
    throw new Error("EMPTY_EDI_CSV");
  }

  let invoiceNumber = "";
  let invoiceDate = "";
  let taxMillicents = 0n;
  const lines: ExtractedInvoiceLine[] = [];

  rows.forEach((row, idx) => {
    // Columns: invoice_no,invoice_date,sku,description,pack_spec,qty,unit_price,extended,tax
    const cols = row.split(",").map((c) => c.trim());
    invoiceNumber = cols[0]!;
    invoiceDate = cols[1]!;
    const qtyNum = Number(cols[5]!);
    const unitPrice = parseDollarsToMillicents(cols[6]!);
    const extended = parseDollarsToMillicents(cols[7]!);
    const lineTax = parseDollarsToMillicents(cols[8] ?? "0");
    taxMillicents += lineTax;

    lines.push({
      lineNumber: idx + 1,
      vendorSku: cols[2]!,
      rawDescription: cols[3]!,
      packSpecRaw: cols[4]!,
      quantityMicro: BigInt(Math.round(qtyNum * 1_000_000)),
      unitPriceMillicents: unitPrice,
      extendedMillicents: extended,
      lineTaxFlag: lineTax > 0n,
      lineConfidenceBps: 10000 // EDI is 100% deterministic
    });
  });

  const totalMillicents = sumBigInts(lines.map((l) => l.extendedMillicents)) + taxMillicents;
  return {
    tenantId: meta.tenantId,
    locationId: meta.locationId,
    vendorId: meta.vendorId,
    invoiceNumber,
    invoiceDate,
    ingestionChannel: "EDI_CSV",
    rawFileBytes: Buffer.from(csvText, "utf8"),
    headerConfidenceBps: 10000,
    taxMillicents,
    headerSurchargesMillicents: 0n,
    discountsMillicents: 0n,
    totalMillicents,
    ocrTokenCostMillicents: 0n, // $0 OCR cost for EDI!
    lines
  };
}

/**
 * Driver Short-Pay & Credit Memo State Machine (AUD-066):
 *   SHORT_REPORTED -> CREDIT_REQUESTED -> CREDIT_MEMO_MATCHED -> CLOSED
 * Auto-schedules a 7-day rep nudge when transitioning to CREDIT_REQUESTED.
 */
export type ShortPayStatus =
  | "SHORT_REPORTED"
  | "CREDIT_REQUESTED"
  | "CREDIT_MEMO_MATCHED"
  | "CLOSED"
  | "WRITTEN_OFF";

export interface ShortPayClaimState {
  readonly id: string;
  readonly invoiceId: string;
  readonly claimedAmountMillicents: bigint;
  status: ShortPayStatus;
  creditMemoInvoiceId?: string;
  creditAmountMillicents: bigint;
  nudgeCount: number;
  nextNudgeAtMs?: number;
}

const VALID_SHORT_PAY_TRANSITIONS: Record<ShortPayStatus, readonly ShortPayStatus[]> = {
  SHORT_REPORTED: ["CREDIT_REQUESTED", "WRITTEN_OFF"],
  CREDIT_REQUESTED: ["CREDIT_MEMO_MATCHED", "WRITTEN_OFF"],
  CREDIT_MEMO_MATCHED: ["CLOSED"],
  CLOSED: [],
  WRITTEN_OFF: []
};

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export function transitionShortPayClaim(
  claim: ShortPayClaimState,
  nextStatus: ShortPayStatus,
  params?: { creditMemoInvoiceId?: string; creditAmountMillicents?: bigint; nowMs?: number }
): ShortPayClaimState {
  const allowed = VALID_SHORT_PAY_TRANSITIONS[claim.status];
  if (!allowed.includes(nextStatus)) {
    throw new Error(`INVALID_SHORT_PAY_TRANSITION: ${claim.status} -> ${nextStatus}`);
  }
  const now = params?.nowMs ?? Date.now();
  claim.status = nextStatus;
  if (nextStatus === "CREDIT_REQUESTED") {
    claim.nextNudgeAtMs = now + SEVEN_DAYS_MS;
  } else if (nextStatus === "CREDIT_MEMO_MATCHED") {
    if (params?.creditMemoInvoiceId !== undefined) {
      claim.creditMemoInvoiceId = params.creditMemoInvoiceId;
    }
    claim.creditAmountMillicents = params?.creditAmountMillicents ?? claim.claimedAmountMillicents;
    delete claim.nextNudgeAtMs;
  } else if (nextStatus === "CLOSED") {
    delete claim.nextNudgeAtMs;
  }
  return claim;
}

export function shouldAutoNudgeShortPay(claim: ShortPayClaimState, nowMs: number): boolean {
  return (
    claim.status === "CREDIT_REQUESTED" &&
    claim.nextNudgeAtMs !== undefined &&
    nowMs >= claim.nextNudgeAtMs
  );
}

export * from "./hotel-invoice.js";
