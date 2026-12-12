/**
 * CashCall v2.0 — Phase 2 Unified PMS Night-Audit Connector Types,
 * Strict Zod Schemas, Integer Parsers, Shape-Only Error Summarizer & Reconciliation Gate.
 *
 * Engineering Rules:
 *   - Integer minor units (BigInt millicents) end-to-end; ZERO floats.
 *   - On unrecognized shape, log field names & types ONLY — NEVER raw values.
 *   - A connector reconciles to the provider's own stated total or fails & writes nothing.
 *   - All PMS strings are sanitized plain data (never HTML, never executable instructions).
 */

import crypto from "node:crypto";
import { z } from "zod";
import {
  MILLICENTS_PER_CENT,
  parseDollarsToMillicents
} from "@cashcall/domain-money";
import {
  computeHotelDailyKpis,
  type HotelDailyKpiResult,
  type HotelRoomAccountingPolicy
} from "@cashcall/domain-accounting";

export const PMS_PROVIDERS = [
  "CLOUDBEDS",
  "OPERA",
  "MEWS",
  "MAESTRO",
  "CUSTOM_CSV"
] as const;

export type PmsProvider = (typeof PMS_PROVIDERS)[number];

export const PMS_SOURCE_FORMATS = ["CSV", "PDF", "API"] as const;
export type PmsSourceFormat = (typeof PMS_SOURCE_FORMATS)[number];

export const PMS_REPORT_KINDS = ["NIGHT_AUDIT_SUMMARY", "FOLIO_JOURNAL"] as const;
export type PmsReportKind = (typeof PMS_REPORT_KINDS)[number];

/**
 * Configurable field mapping from canonical CashCall Night Audit fields to a PMS's
 * CSV column headers or PDF row labels.
 */
export const PmsNightAuditFieldMappingSchema = z.object({
  businessDate: z.string().min(1),
  totalPhysicalRooms: z.string().min(1),
  outOfOrderRooms: z.string().min(1),
  outOfServiceRooms: z.string().optional(),
  availableRooms: z.string().optional(),
  paidOccupiedRooms: z.string().min(1),
  compRooms: z.string().optional(),
  houseUseRooms: z.string().optional(),
  checkoutsCount: z.string().optional(),
  stayoversCount: z.string().optional(),
  arrivalsCount: z.string().optional(),
  noShowsCount: z.string().optional(),
  roomRevenue: z.string().min(1),
  resortFees: z.string().optional(),
  occupancyTax: z.string().optional(),
  nonRoomRevenue: z.string().optional(),
  reportedTotalRevenue: z.string().min(1),
  reportedAdr: z.string().optional(),
  reportedRevpar: z.string().optional(),
  reportedOccupancyPct: z.string().optional()
});

export type PmsNightAuditFieldMapping = z.infer<typeof PmsNightAuditFieldMappingSchema>;

export const PmsFolioFieldMappingSchema = z.object({
  businessDate: z.string().min(1),
  folioNumber: z.string().min(1),
  reservationId: z.string().min(1),
  externalOtaConfirmation: z.string().optional(),
  bookingChannel: z.string().min(1),
  guestName: z.string().optional(),
  checkInDate: z.string().optional(),
  checkOutDate: z.string().optional(),
  folioStatus: z.string().optional(),
  paymentMethod: z.string().optional(),
  roomCharges: z.string().min(1),
  taxCharges: z.string().optional(),
  feeCharges: z.string().optional(),
  otherCharges: z.string().optional(),
  paymentsCollected: z.string().min(1),
  balance: z.string().min(1)
});

export type PmsFolioFieldMapping = z.infer<typeof PmsFolioFieldMappingSchema>;

export interface NormalizedHotelNightAuditRecord {
  readonly businessDate: string; // YYYY-MM-DD (PMS night-audit date, never UTC)
  readonly totalPhysicalRooms: number;
  readonly outOfOrderRooms: number;
  readonly outOfServiceRooms: number;
  readonly availableRooms: number;
  readonly paidOccupiedRooms: number;
  readonly compRooms: number;
  readonly houseUseRooms: number;
  readonly checkoutsCount: number;
  readonly stayoversCount: number;
  readonly arrivalsCount: number;
  readonly noShowsCount: number;
  readonly roomRevenueMillicents: bigint;
  readonly resortFeesMillicents: bigint;
  readonly occupancyTaxMillicents: bigint;
  readonly nonRoomRevenueMillicents: bigint;
  readonly computedTotalRevenueMillicents: bigint;
  readonly providerReportedTotalMillicents: bigint;
  readonly providerReportedAdrMillicents: bigint | null;
  readonly providerReportedRevparMillicents: bigint | null;
  readonly providerReportedOccupancyBps: number | null;
}

export type FolioStatus =
  | "IN_HOUSE"
  | "CHECKED_OUT"
  | "NO_SHOW"
  | "CANCELLED"
  | "CITY_LEDGER";

export type FolioPaymentMethod =
  | "CARD"
  | "OTA_VIRTUAL_CARD"
  | "CASH"
  | "DIRECT_BILL"
  | "OTHER";

export interface NormalizedHotelFolioRecord {
  readonly businessDate: string;
  readonly folioNumber: string;
  readonly reservationId: string;
  readonly externalOtaConfirmation: string | null;
  readonly bookingChannel: string;
  readonly guestName: string | null;
  readonly checkInDate: string | null;
  readonly checkOutDate: string | null;
  readonly folioStatus: FolioStatus;
  readonly paymentMethod: FolioPaymentMethod;
  readonly roomChargesMillicents: bigint;
  readonly taxChargesMillicents: bigint;
  readonly feeChargesMillicents: bigint;
  readonly otherChargesMillicents: bigint;
  readonly paymentsCollectedMillicents: bigint;
  readonly balanceMillicents: bigint;
}

export type PmsRejectionCode =
  | "EMPTY_FILE"
  | "MALFORMED_FILE"
  | "UNSUPPORTED_FORMAT"
  | "MISSING_REQUIRED_COLUMNS"
  | "PARTIAL_OR_INVALID_ROW"
  | "IMPOSSIBLE_ROOM_COUNTS"
  | "TOTAL_RECONCILIATION_MISMATCH"
  | "KPI_CROSSCHECK_MISMATCH"
  | "FOLIO_BALANCE_MISMATCH";

export interface PmsParseSuccess {
  readonly ok: true;
  readonly provider: PmsProvider;
  readonly sourceFormat: PmsSourceFormat;
  readonly reportKind: PmsReportKind;
  readonly fileSha256: string;
  readonly detectedHeaders: readonly string[];
  readonly appliedMapping: PmsNightAuditFieldMapping | PmsFolioFieldMapping;
  readonly nightAudits: readonly NormalizedHotelNightAuditRecord[];
  readonly folios: readonly NormalizedHotelFolioRecord[];
  readonly providerReportedTotalMillicents: bigint;
  readonly computedTotalMillicents: bigint;
  readonly reconciliationDiffMillicents: bigint;
  readonly payloadShape: Record<string, string>;
}

export interface PmsParseFailure {
  readonly ok: false;
  readonly provider: PmsProvider;
  readonly sourceFormat: PmsSourceFormat;
  readonly fileSha256: string;
  readonly detectedHeaders: readonly string[];
  readonly rejectionCode: PmsRejectionCode;
  readonly rejectionReason: string;
  readonly providerReportedTotalMillicents: bigint | null;
  readonly computedTotalMillicents: bigint | null;
  /** Strictly field names and runtime types ONLY — NEVER raw values. */
  readonly payloadShape: Record<string, string>;
}

export type PmsParseOutcome = PmsParseSuccess | PmsParseFailure;

export interface PmsNightAuditConnector {
  readonly provider: PmsProvider;
  readonly displayName: string;
  readonly supportedFormats: readonly PmsSourceFormat[];
  readonly defaultSummaryMapping: PmsNightAuditFieldMapping;
  readonly defaultFolioMapping?: PmsFolioFieldMapping;
  inspectHeaders(content: Buffer | string, format: PmsSourceFormat): string[];
  parseNightAudit(params: {
    readonly filename: string;
    readonly content: Buffer | string;
    readonly format: PmsSourceFormat;
    readonly reportKind?: PmsReportKind;
    readonly mapping?: Partial<PmsNightAuditFieldMapping> | Partial<PmsFolioFieldMapping>;
    readonly policy?: Partial<HotelRoomAccountingPolicy>;
  }): PmsParseOutcome;
}

export interface HotelNightAuditPreviewItem {
  readonly record: NormalizedHotelNightAuditRecord;
  readonly kpis: HotelDailyKpiResult;
}

/**
 * Compute deterministic SHA-256 hex digest of raw file bytes for idempotent ingestion.
 */
export function computeContentSha256(content: Buffer | string): string {
  const buf = typeof content === "string" ? Buffer.from(content, "utf8") : content;
  return crypto.createHash("sha256").update(buf).digest("hex");
}

/**
 * Strip control characters and bound length — guarantees PMS text is stored as inert data.
 */
export function sanitizePmsText(raw: string, maxLen = 180): string {
  // Strip NUL and C0/C1 control chars except regular space
  let cleaned = "";
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code >= 32 && code !== 127) {
      cleaned += raw[i];
    } else if (code === 9 || code === 10 || code === 13) {
      cleaned += " ";
    }
  }
  return cleaned.replace(/\s+/g, " ").trim().slice(0, maxLen);
}

/**
 * Engineering Rule: On an unrecognized provider payload shape, log field names and types ONLY —
 * NEVER raw values (no guest names, no dollar amounts, no confirmation IDs).
 */
export function summarizePayloadShape(payload: unknown): Record<string, string> {
  if (payload === null) return { _root: "null" };
  if (Array.isArray(payload)) {
    const first = payload[0];
    if (first && typeof first === "object" && !Array.isArray(first)) {
      const inner = summarizePayloadShape(first);
      return { _root: `array(${payload.length})`, ...inner };
    }
    return { _root: `array(${payload.length})`, _element: typeof first };
  }
  if (typeof payload !== "object") {
    return { _root: typeof payload };
  }
  const shape: Record<string, string> = {};
  for (const [key, val] of Object.entries(payload as Record<string, unknown>)) {
    const safeKey = sanitizePmsText(key, 64) || "_empty_key";
    if (val === null) {
      shape[safeKey] = "null";
    } else if (Array.isArray(val)) {
      shape[safeKey] = `array(${val.length})`;
    } else if (typeof val === "string") {
      shape[safeKey] = val.trim().length === 0 ? "empty_string" : "string";
    } else {
      shape[safeKey] = typeof val;
    }
  }
  return shape;
}

const MONTH_ABBR: Record<string, number> = {
  JAN: 1,
  FEB: 2,
  MAR: 3,
  APR: 4,
  MAY: 5,
  JUN: 6,
  JUL: 7,
  AUG: 8,
  SEP: 9,
  OCT: 10,
  NOV: 11,
  DEC: 12
};

function validateCalendarDate(y: number, m: number, d: number): string | null {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null;
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const check = new Date(Date.UTC(y, m - 1, d));
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== m - 1 ||
    check.getUTCDate() !== d
  ) {
    return null;
  }
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/**
 * Parses PMS business dates in standard formats:
 *   - ISO: 2026-10-15
 *   - US slash/dash: 10/15/2026 or 10-15-2026
 *   - Oracle OPERA: 15-OCT-26 or 15-OCT-2026
 */
export function parsePmsBusinessDate(raw: string): string | null {
  const s = raw.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (iso) {
    return validateCalendarDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  }
  const us = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/.exec(s);
  if (us) {
    const rawYear = Number(us[3]);
    const year = rawYear < 100 ? 2000 + rawYear : rawYear;
    return validateCalendarDate(year, Number(us[1]), Number(us[2]));
  }
  const opera = /^(\d{1,2})[-\s]([A-Za-z]{3})[-\s](\d{2,4})$/.exec(s);
  if (opera) {
    const month = MONTH_ABBR[opera[2]!.toUpperCase()];
    if (!month) return null;
    const rawYear = Number(opera[3]);
    const year = rawYear < 100 ? 2000 + rawYear : rawYear;
    return validateCalendarDate(year, month, Number(opera[1]));
  }
  return null;
}

/**
 * Strictly parses a non-negative integer count (rejects floats, blanks, negatives).
 */
export function parseStrictNonNegativeInt(raw: string): number | null {
  const cleaned = raw.trim().replace(/,/g, "");
  if (!/^\d+$/.test(cleaned)) return null;
  const val = Number(cleaned);
  if (!Number.isSafeInteger(val) || val < 0) return null;
  return val;
}

/**
 * Strictly parses currency strings (including accounting parentheses like "($120.50)")
 * directly into BigInt millicents with ZERO floating point.
 */
export function parseStrictPmsMoneyMillicents(raw: string): bigint | null {
  let s = raw.trim();
  if (s.length === 0) return null;
  let negative = false;
  if (s.startsWith("(") && s.endsWith(")")) {
    negative = true;
    s = s.slice(1, -1).trim();
  }
  try {
    const parsed = parseDollarsToMillicents(s);
    return negative ? -parsed : parsed;
  } catch {
    return null;
  }
}

/**
 * Strictly parses percentage strings like "75.00%", "75.0%", "75" into integer basis points
 * (7500 = 75.00%) using pure string/integer math — ZERO floating point.
 */
export function parseStrictPercentToBps(raw: string): number | null {
  const s = raw.trim().replace(/%$/, "").trim();
  const match = /^([+-])?(\d+)(?:\.(\d+))?$/.exec(s);
  if (!match) return null;
  const sign = match[1] === "-" ? -1 : 1;
  const whole = Number(match[2]);
  const fracRaw = match[3] ?? "";
  let fracTwo = 0;
  if (fracRaw.length >= 2) {
    fracTwo = Number(fracRaw.slice(0, 2));
    if (fracRaw.length > 2) {
      const third = Number(fracRaw[2]);
      if (third > 5 || (third === 5 && (fracTwo % 2 === 1 || /[1-9]/.test(fracRaw.slice(3))))) {
        fracTwo += 1;
      }
    }
  } else if (fracRaw.length === 1) {
    fracTwo = Number(fracRaw) * 10;
  }
  const bps = whole * 100 + fracTwo;
  if (!Number.isSafeInteger(bps)) return null;
  return sign * bps;
}

/**
 * Strict Reconciliation Gate for a single parsed night-audit day record.
 * Verifies:
 *   1. Physical room counts are consistent (`available = total - OOO`, `occupied <= total`).
 *   2. Component revenue sum (`room + resortFees + occupancyTax + nonRoom`) reconciles
 *      EXACTLY (`0n` diff) to `providerReportedTotalMillicents`.
 *   3. Any provider-reported `ADR`, `RevPAR`, or `Occupancy %` reconciles to our
 *      pure `@cashcall/domain-accounting` calculation within 1-cent / 10-bps display tolerance.
 */
export function verifyNightAuditRecordReconciliation(
  record: NormalizedHotelNightAuditRecord,
  policy?: Partial<HotelRoomAccountingPolicy>
): { ok: true } | { ok: false; code: PmsRejectionCode; reason: string } {
  const expectedAvailable =
    record.totalPhysicalRooms -
    record.outOfOrderRooms -
    (policy?.houseUseReducesAvailable ? record.houseUseRooms : 0);

  if (expectedAvailable < 0) {
    return {
      ok: false,
      code: "IMPOSSIBLE_ROOM_COUNTS",
      reason: `Business date ${record.businessDate}: Out-of-order rooms (${record.outOfOrderRooms}) exceed total physical rooms (${record.totalPhysicalRooms}).`
    };
  }

  if (record.availableRooms !== expectedAvailable) {
    return {
      ok: false,
      code: "IMPOSSIBLE_ROOM_COUNTS",
      reason: `Business date ${record.businessDate}: Reported available rooms (${record.availableRooms}) do not reconcile to total (${record.totalPhysicalRooms}) minus OOO (${record.outOfOrderRooms}).`
    };
  }

  const totalPhysicallyOccupied =
    record.paidOccupiedRooms + record.compRooms + record.houseUseRooms;
  if (totalPhysicallyOccupied > record.totalPhysicalRooms) {
    return {
      ok: false,
      code: "IMPOSSIBLE_ROOM_COUNTS",
      reason: `Business date ${record.businessDate}: Total occupied rooms (${totalPhysicallyOccupied}) exceed total physical rooms (${record.totalPhysicalRooms}).`
    };
  }

  const diff = record.computedTotalRevenueMillicents - record.providerReportedTotalMillicents;
  if (diff !== 0n) {
    return {
      ok: false,
      code: "TOTAL_RECONCILIATION_MISMATCH",
      reason: `Business date ${record.businessDate}: Component revenues sum to ${record.computedTotalRevenueMillicents.toString()} millicents, but PMS stated total is ${record.providerReportedTotalMillicents.toString()} millicents (diff ${diff.toString()}).`
    };
  }

  // Cross-check KPIs against @cashcall/domain-accounting when provider states ADR / RevPAR / Occupancy
  const kpiCheck = computeHotelDailyKpis({
    locationId: "reconciliation_check",
    businessDate: record.businessDate,
    totalPhysicalRooms: record.totalPhysicalRooms,
    outOfOrderRooms: record.outOfOrderRooms,
    paidOccupiedRooms: record.paidOccupiedRooms,
    compRooms: record.compRooms,
    houseUseRooms: record.houseUseRooms,
    roomRevenueMillicents: record.roomRevenueMillicents,
    resortFeesMillicents: record.resortFeesMillicents,
    occupancyTaxMillicents: record.occupancyTaxMillicents,
    nonRoomRevenueMillicents: record.nonRoomRevenueMillicents,
    accruedHousekeepingLaborMillicents: null,
    accruedLinensAmenitiesMillicents: null,
    accruedBreakfastFnbMillicents: null,
    accruedRoomUtilitiesMillicents: null,
    ...(policy ? { policy } : {})
  });

  if (
    record.providerReportedOccupancyBps !== null &&
    kpiCheck.occupancyBps !== null &&
    Math.abs(record.providerReportedOccupancyBps - kpiCheck.occupancyBps) > 10
  ) {
    return {
      ok: false,
      code: "KPI_CROSSCHECK_MISMATCH",
      reason: `Business date ${record.businessDate}: PMS stated Occupancy (${record.providerReportedOccupancyBps} bps) disagrees with computed Occupancy (${kpiCheck.occupancyBps} bps).`
    };
  }

  if (
    record.providerReportedAdrMillicents !== null &&
    kpiCheck.adrMillicents !== null
  ) {
    const adrDiff =
      record.providerReportedAdrMillicents > kpiCheck.adrMillicents
        ? record.providerReportedAdrMillicents - kpiCheck.adrMillicents
        : kpiCheck.adrMillicents - record.providerReportedAdrMillicents;
    if (adrDiff > MILLICENTS_PER_CENT) {
      return {
        ok: false,
        code: "KPI_CROSSCHECK_MISMATCH",
        reason: `Business date ${record.businessDate}: PMS stated ADR disagrees with Room Revenue / Occupied Rooms by more than $0.01.`
      };
    }
  }

  if (
    record.providerReportedRevparMillicents !== null &&
    kpiCheck.revparMillicents !== null
  ) {
    const revparDiff =
      record.providerReportedRevparMillicents > kpiCheck.revparMillicents
        ? record.providerReportedRevparMillicents - kpiCheck.revparMillicents
        : kpiCheck.revparMillicents - record.providerReportedRevparMillicents;
    if (revparDiff > MILLICENTS_PER_CENT) {
      return {
        ok: false,
        code: "KPI_CROSSCHECK_MISMATCH",
        reason: `Business date ${record.businessDate}: PMS stated RevPAR disagrees with Room Revenue / Available Rooms by more than $0.01.`
      };
    }
  }

  return { ok: true };
}
