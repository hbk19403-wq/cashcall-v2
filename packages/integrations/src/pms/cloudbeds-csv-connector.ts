/**
 * CashCall v2.0 — Cloudbeds & Configurable-Mapping CSV PMS Night-Audit Connector
 *
 * Follows official Cloudbeds Insights Daily Financial / Room Production CSV and
 * Transaction / Folio Journal CSV layouts (USALI 12th Ed.), behind the unified
 * PmsNightAuditConnector interface so an API client can replace file import later.
 *
 * Any motel/hotel CSV export (Cloudbeds, Mews, Maestro, roomMaster, ChoiceADVANTAGE,
 * or legacy motel PMS) can supply a custom PmsNightAuditFieldMapping to map its headers.
 */

import { sumBigInts } from "@cashcall/domain-money";
import { parseStrictCsv } from "./csv-parser.js";
import {
  PmsFolioFieldMappingSchema,
  PmsNightAuditFieldMappingSchema,
  computeContentSha256,
  parsePmsBusinessDate,
  parseStrictNonNegativeInt,
  parseStrictPercentToBps,
  parseStrictPmsMoneyMillicents,
  sanitizePmsText,
  summarizePayloadShape,
  verifyNightAuditRecordReconciliation,
  type FolioPaymentMethod,
  type FolioStatus,
  type NormalizedHotelFolioRecord,
  type NormalizedHotelNightAuditRecord,
  type PmsFolioFieldMapping,
  type PmsNightAuditConnector,
  type PmsNightAuditFieldMapping,
  type PmsParseOutcome,
  type PmsProvider,
  type PmsReportKind,
  type PmsSourceFormat
} from "./types.js";
import type { HotelRoomAccountingPolicy } from "@cashcall/domain-accounting";

export const CLOUDBEDS_DEFAULT_SUMMARY_MAPPING: PmsNightAuditFieldMapping = {
  businessDate: "Business Date",
  totalPhysicalRooms: "Total Rooms",
  outOfOrderRooms: "Out of Order",
  outOfServiceRooms: "Out of Service",
  availableRooms: "Available Rooms",
  paidOccupiedRooms: "Rooms Occupied",
  compRooms: "Comp Rooms",
  houseUseRooms: "House Use",
  checkoutsCount: "Check-Outs",
  stayoversCount: "Stayovers",
  arrivalsCount: "Arrivals",
  noShowsCount: "No-Shows",
  roomRevenue: "Room Revenue",
  resortFees: "Resort Fees",
  occupancyTax: "Occupancy Taxes",
  nonRoomRevenue: "Other Revenue",
  reportedTotalRevenue: "Total Revenue",
  reportedAdr: "ADR",
  reportedRevpar: "RevPAR",
  reportedOccupancyPct: "Occupancy %"
};

export const CLOUDBEDS_DEFAULT_FOLIO_MAPPING: PmsFolioFieldMapping = {
  businessDate: "Business Date",
  folioNumber: "Folio ID",
  reservationId: "Reservation ID",
  externalOtaConfirmation: "OTA Confirmation",
  bookingChannel: "Source",
  guestName: "Guest Name",
  checkInDate: "Check-In",
  checkOutDate: "Check-Out",
  folioStatus: "Status",
  paymentMethod: "Payment Method",
  roomCharges: "Room Charges",
  taxCharges: "Taxes",
  feeCharges: "Fees",
  otherCharges: "Other Charges",
  paymentsCollected: "Payments",
  balance: "Balance"
};

function findHeaderCaseInsensitive(headers: readonly string[], target?: string): string | null {
  if (!target) return null;
  const exact = headers.find((h) => h === target);
  if (exact) return exact;
  const lower = target.trim().toLowerCase();
  return headers.find((h) => h.trim().toLowerCase() === lower) ?? null;
}

function normalizeFolioStatus(raw: string | undefined): FolioStatus {
  const norm = (raw ?? "").trim().toUpperCase().replace(/[\s-]+/g, "_");
  if (norm === "CHECKED_OUT" || norm === "DEPARTED" || norm === "CHECKOUT") return "CHECKED_OUT";
  if (norm === "NO_SHOW" || norm === "NOSHOW") return "NO_SHOW";
  if (norm === "CANCELLED" || norm === "CANCELED") return "CANCELLED";
  if (norm === "CITY_LEDGER" || norm === "DIRECT_BILL") return "CITY_LEDGER";
  return "IN_HOUSE";
}

function normalizePaymentMethod(raw: string | undefined): FolioPaymentMethod {
  const norm = (raw ?? "").trim().toUpperCase();
  if (
    norm.includes("VIRTUAL") ||
    norm.includes("VCC") ||
    norm.includes("EXPEDIA COLLECT") ||
    norm.includes("BOOKING.COM CARD")
  ) {
    return "OTA_VIRTUAL_CARD";
  }
  if (norm.includes("CASH")) return "CASH";
  if (norm.includes("DIRECT") || norm.includes("CITY LEDGER") || norm.includes("INVOICE")) {
    return "DIRECT_BILL";
  }
  if (
    norm.includes("CARD") ||
    norm.includes("VISA") ||
    norm.includes("MASTERCARD") ||
    norm.includes("AMEX") ||
    norm.includes("DISCOVER")
  ) {
    return "CARD";
  }
  return "OTHER";
}

export function createMappedCsvPmsConnector(config: {
  readonly provider: PmsProvider;
  readonly displayName: string;
  readonly defaultSummaryMapping?: PmsNightAuditFieldMapping;
  readonly defaultFolioMapping?: PmsFolioFieldMapping;
}): PmsNightAuditConnector {
  const defaultSummary = config.defaultSummaryMapping ?? CLOUDBEDS_DEFAULT_SUMMARY_MAPPING;
  const defaultFolio = config.defaultFolioMapping ?? CLOUDBEDS_DEFAULT_FOLIO_MAPPING;

  return {
    provider: config.provider,
    displayName: config.displayName,
    supportedFormats: ["CSV"],
    defaultSummaryMapping: defaultSummary,
    defaultFolioMapping: defaultFolio,

    inspectHeaders(content: Buffer | string, format: PmsSourceFormat): string[] {
      if (format !== "CSV") return [];
      const parsed = parseStrictCsv(content);
      return parsed.ok ? [...parsed.table.headers] : [];
    },

    parseNightAudit(params: {
      readonly filename: string;
      readonly content: Buffer | string;
      readonly format: PmsSourceFormat;
      readonly reportKind?: PmsReportKind;
      readonly mapping?: Partial<PmsNightAuditFieldMapping> | Partial<PmsFolioFieldMapping>;
      readonly policy?: Partial<HotelRoomAccountingPolicy>;
    }): PmsParseOutcome {
      const fileSha256 = computeContentSha256(params.content);
      if (params.format !== "CSV") {
        return {
          ok: false,
          provider: config.provider,
          sourceFormat: params.format,
          fileSha256,
          detectedHeaders: [],
          rejectionCode: "UNSUPPORTED_FORMAT",
          rejectionReason: `${config.displayName} expects CSV format (received ${params.format}).`,
          providerReportedTotalMillicents: null,
          computedTotalMillicents: null,
          payloadShape: { format: typeof params.format }
        };
      }

      const csvRes = parseStrictCsv(params.content);
      if (!csvRes.ok) {
        return {
          ok: false,
          provider: config.provider,
          sourceFormat: "CSV",
          fileSha256,
          detectedHeaders: [],
          rejectionCode: csvRes.reason.includes("empty") ? "EMPTY_FILE" : "MALFORMED_FILE",
          rejectionReason: csvRes.reason,
          providerReportedTotalMillicents: null,
          computedTotalMillicents: null,
          payloadShape: { _csv: "malformed" }
        };
      }

      const { headers, rows } = csvRes.table;
      const reportKind: PmsReportKind = params.reportKind ?? "NIGHT_AUDIT_SUMMARY";

      if (reportKind === "FOLIO_JOURNAL") {
        return parseFolioJournalRows({
          provider: config.provider,
          fileSha256,
          headers,
          rows,
          mapping: {
            ...defaultFolio,
            ...(params.mapping as Partial<PmsFolioFieldMapping> | undefined)
          }
        });
      }

      const mergedMappingRaw = {
        ...defaultSummary,
        ...(params.mapping as Partial<PmsNightAuditFieldMapping> | undefined)
      };
      const mappingCheck = PmsNightAuditFieldMappingSchema.safeParse(mergedMappingRaw);
      if (!mappingCheck.success) {
        return {
          ok: false,
          provider: config.provider,
          sourceFormat: "CSV",
          fileSha256,
          detectedHeaders: headers,
          rejectionCode: "MISSING_REQUIRED_COLUMNS",
          rejectionReason: "PMS field mapping is incomplete: required column names must be non-empty.",
          providerReportedTotalMillicents: null,
          computedTotalMillicents: null,
          payloadShape: summarizePayloadShape(rows[0] ?? {})
        };
      }
      const mapping = mappingCheck.data;

      // Resolve required headers
      const requiredKeys: Array<keyof PmsNightAuditFieldMapping> = [
        "businessDate",
        "totalPhysicalRooms",
        "outOfOrderRooms",
        "paidOccupiedRooms",
        "roomRevenue",
        "reportedTotalRevenue"
      ];
      const missingCols: string[] = [];
      const resolvedCol: Partial<Record<keyof PmsNightAuditFieldMapping, string>> = {};

      for (const key of Object.keys(mapping) as Array<keyof PmsNightAuditFieldMapping>) {
        const mappedHeader = mapping[key];
        if (!mappedHeader) continue;
        const found = findHeaderCaseInsensitive(headers, mappedHeader);
        if (found) {
          resolvedCol[key] = found;
        } else if (requiredKeys.includes(key)) {
          missingCols.push(`${key} (expected column "${mappedHeader}")`);
        }
      }

      if (missingCols.length > 0) {
        return {
          ok: false,
          provider: config.provider,
          sourceFormat: "CSV",
          fileSha256,
          detectedHeaders: headers,
          rejectionCode: "MISSING_REQUIRED_COLUMNS",
          rejectionReason: `Missing required PMS CSV columns: ${missingCols.join(", ")}.`,
          providerReportedTotalMillicents: null,
          computedTotalMillicents: null,
          payloadShape: summarizePayloadShape(rows[0] ?? {})
        };
      }

      const records: NormalizedHotelNightAuditRecord[] = [];
      const seenDates = new Set<string>();

      for (let idx = 0; idx < rows.length; idx++) {
        const row = rows[idx]!;
        const rowNum = idx + 2; // 1-indexed including header row
        const get = (k: keyof PmsNightAuditFieldMapping): string => {
          const col = resolvedCol[k];
          return col ? (row[col] ?? "").trim() : "";
        };

        const businessDate = parsePmsBusinessDate(get("businessDate"));
        const totalPhysicalRooms = parseStrictNonNegativeInt(get("totalPhysicalRooms"));
        const outOfOrderRooms = parseStrictNonNegativeInt(get("outOfOrderRooms"));
        const paidOccupiedRooms = parseStrictNonNegativeInt(get("paidOccupiedRooms"));
        const roomRevenueMillicents = parseStrictPmsMoneyMillicents(get("roomRevenue"));
        const providerReportedTotalMillicents = parseStrictPmsMoneyMillicents(
          get("reportedTotalRevenue")
        );

        const missingOrBad: string[] = [];
        if (businessDate === null) missingOrBad.push("businessDate");
        if (totalPhysicalRooms === null) missingOrBad.push("totalPhysicalRooms");
        if (outOfOrderRooms === null) missingOrBad.push("outOfOrderRooms");
        if (paidOccupiedRooms === null) missingOrBad.push("paidOccupiedRooms");
        if (roomRevenueMillicents === null) missingOrBad.push("roomRevenue");
        if (providerReportedTotalMillicents === null) missingOrBad.push("reportedTotalRevenue");

        if (missingOrBad.length > 0) {
          return {
            ok: false,
            provider: config.provider,
            sourceFormat: "CSV",
            fileSha256,
            detectedHeaders: headers,
            rejectionCode: "PARTIAL_OR_INVALID_ROW",
            rejectionReason: `Row ${rowNum} has missing or unparseable required fields: ${missingOrBad.join(", ")}.`,
            providerReportedTotalMillicents: null,
            computedTotalMillicents: null,
            payloadShape: summarizePayloadShape(row)
          };
        }

        if (seenDates.has(businessDate!)) {
          return {
            ok: false,
            provider: config.provider,
            sourceFormat: "CSV",
            fileSha256,
            detectedHeaders: headers,
            rejectionCode: "MALFORMED_FILE",
            rejectionReason: `Duplicate business date ${businessDate} found on row ${rowNum}. Each night-audit date must appear once per file.`,
            providerReportedTotalMillicents: null,
            computedTotalMillicents: null,
            payloadShape: summarizePayloadShape(row)
          };
        }
        seenDates.add(businessDate!);

        const parseOptionalInt = (k: keyof PmsNightAuditFieldMapping): number | "INVALID" => {
          const raw = get(k);
          if (raw === "") return 0;
          const v = parseStrictNonNegativeInt(raw);
          return v === null ? "INVALID" : v;
        };
        const parseOptionalMoney = (k: keyof PmsNightAuditFieldMapping): bigint | "INVALID" => {
          const raw = get(k);
          if (raw === "") return 0n;
          const v = parseStrictPmsMoneyMillicents(raw);
          return v === null ? "INVALID" : v;
        };

        const outOfServiceRooms = parseOptionalInt("outOfServiceRooms");
        const compRooms = parseOptionalInt("compRooms");
        const houseUseRooms = parseOptionalInt("houseUseRooms");
        const checkoutsCount = parseOptionalInt("checkoutsCount");
        const stayoversCount = parseOptionalInt("stayoversCount");
        const arrivalsCount = parseOptionalInt("arrivalsCount");
        const noShowsCount = parseOptionalInt("noShowsCount");
        const resortFeesMillicents = parseOptionalMoney("resortFees");
        const occupancyTaxMillicents = parseOptionalMoney("occupancyTax");
        const nonRoomRevenueMillicents = parseOptionalMoney("nonRoomRevenue");

        if (
          outOfServiceRooms === "INVALID" ||
          compRooms === "INVALID" ||
          houseUseRooms === "INVALID" ||
          checkoutsCount === "INVALID" ||
          stayoversCount === "INVALID" ||
          arrivalsCount === "INVALID" ||
          noShowsCount === "INVALID" ||
          resortFeesMillicents === "INVALID" ||
          occupancyTaxMillicents === "INVALID" ||
          nonRoomRevenueMillicents === "INVALID"
        ) {
          return {
            ok: false,
            provider: config.provider,
            sourceFormat: "CSV",
            fileSha256,
            detectedHeaders: headers,
            rejectionCode: "PARTIAL_OR_INVALID_ROW",
            rejectionReason: `Row ${rowNum} contains invalid numeric/currency formatting in one or more optional columns.`,
            providerReportedTotalMillicents: null,
            computedTotalMillicents: null,
            payloadShape: summarizePayloadShape(row)
          };
        }

        const rawAvail = get("availableRooms");
        const availableRooms =
          rawAvail !== ""
            ? parseStrictNonNegativeInt(rawAvail)
            : totalPhysicalRooms! -
              outOfOrderRooms! -
              (params.policy?.houseUseReducesAvailable ? houseUseRooms : 0);

        if (availableRooms === null) {
          return {
            ok: false,
            provider: config.provider,
            sourceFormat: "CSV",
            fileSha256,
            detectedHeaders: headers,
            rejectionCode: "PARTIAL_OR_INVALID_ROW",
            rejectionReason: `Row ${rowNum} has an invalid Available Rooms count.`,
            providerReportedTotalMillicents: null,
            computedTotalMillicents: null,
            payloadShape: summarizePayloadShape(row)
          };
        }

        const rawAdr = get("reportedAdr");
        const rawRevpar = get("reportedRevpar");
        const rawOcc = get("reportedOccupancyPct");

        const providerReportedAdrMillicents =
          rawAdr !== "" ? parseStrictPmsMoneyMillicents(rawAdr) : null;
        const providerReportedRevparMillicents =
          rawRevpar !== "" ? parseStrictPmsMoneyMillicents(rawRevpar) : null;
        const providerReportedOccupancyBps =
          rawOcc !== "" ? parseStrictPercentToBps(rawOcc) : null;

        const computedTotalRevenueMillicents =
          roomRevenueMillicents! +
          resortFeesMillicents +
          occupancyTaxMillicents +
          nonRoomRevenueMillicents;

        const record: NormalizedHotelNightAuditRecord = {
          businessDate: businessDate!,
          totalPhysicalRooms: totalPhysicalRooms!,
          outOfOrderRooms: outOfOrderRooms!,
          outOfServiceRooms,
          availableRooms,
          paidOccupiedRooms: paidOccupiedRooms!,
          compRooms,
          houseUseRooms,
          checkoutsCount,
          stayoversCount,
          arrivalsCount,
          noShowsCount,
          roomRevenueMillicents: roomRevenueMillicents!,
          resortFeesMillicents,
          occupancyTaxMillicents,
          nonRoomRevenueMillicents,
          computedTotalRevenueMillicents,
          providerReportedTotalMillicents: providerReportedTotalMillicents!,
          providerReportedAdrMillicents,
          providerReportedRevparMillicents,
          providerReportedOccupancyBps
        };

        const recon = verifyNightAuditRecordReconciliation(record, params.policy);
        if (!recon.ok) {
          return {
            ok: false,
            provider: config.provider,
            sourceFormat: "CSV",
            fileSha256,
            detectedHeaders: headers,
            rejectionCode: recon.code,
            rejectionReason: recon.reason,
            providerReportedTotalMillicents: record.providerReportedTotalMillicents,
            computedTotalMillicents: record.computedTotalRevenueMillicents,
            payloadShape: summarizePayloadShape(row)
          };
        }

        records.push(record);
      }

      const totalReported = sumBigInts(records.map((r) => r.providerReportedTotalMillicents));
      const totalComputed = sumBigInts(records.map((r) => r.computedTotalRevenueMillicents));

      return {
        ok: true,
        provider: config.provider,
        sourceFormat: "CSV",
        reportKind: "NIGHT_AUDIT_SUMMARY",
        fileSha256,
        detectedHeaders: headers,
        appliedMapping: mapping,
        nightAudits: records,
        folios: [],
        providerReportedTotalMillicents: totalReported,
        computedTotalMillicents: totalComputed,
        reconciliationDiffMillicents: totalComputed - totalReported,
        payloadShape: summarizePayloadShape(rows[0] ?? {})
      };
    }
  };
}

function parseFolioJournalRows(params: {
  readonly provider: PmsProvider;
  readonly fileSha256: string;
  readonly headers: readonly string[];
  readonly rows: readonly Record<string, string>[];
  readonly mapping: PmsFolioFieldMapping;
}): PmsParseOutcome {
  const checked = PmsFolioFieldMappingSchema.safeParse(params.mapping);
  if (!checked.success) {
    return {
      ok: false,
      provider: params.provider,
      sourceFormat: "CSV",
      fileSha256: params.fileSha256,
      detectedHeaders: params.headers,
      rejectionCode: "MISSING_REQUIRED_COLUMNS",
      rejectionReason: "Folio field mapping is incomplete.",
      providerReportedTotalMillicents: null,
      computedTotalMillicents: null,
      payloadShape: summarizePayloadShape(params.rows[0] ?? {})
    };
  }
  const mapping = checked.data;
  const requiredKeys: Array<keyof PmsFolioFieldMapping> = [
    "businessDate",
    "folioNumber",
    "reservationId",
    "bookingChannel",
    "roomCharges",
    "paymentsCollected",
    "balance"
  ];
  const resolved: Partial<Record<keyof PmsFolioFieldMapping, string>> = {};
  const missing: string[] = [];

  for (const key of Object.keys(mapping) as Array<keyof PmsFolioFieldMapping>) {
    const target = mapping[key];
    if (!target) continue;
    const found = findHeaderCaseInsensitive(params.headers, target);
    if (found) resolved[key] = found;
    else if (requiredKeys.includes(key)) missing.push(`${key} ("${target}")`);
  }

  if (missing.length > 0) {
    return {
      ok: false,
      provider: params.provider,
      sourceFormat: "CSV",
      fileSha256: params.fileSha256,
      detectedHeaders: params.headers,
      rejectionCode: "MISSING_REQUIRED_COLUMNS",
      rejectionReason: `Missing required folio CSV columns: ${missing.join(", ")}.`,
      providerReportedTotalMillicents: null,
      computedTotalMillicents: null,
      payloadShape: summarizePayloadShape(params.rows[0] ?? {})
    };
  }

  const folios: NormalizedHotelFolioRecord[] = [];
  for (let i = 0; i < params.rows.length; i++) {
    const row = params.rows[i]!;
    const rowNum = i + 2;
    const get = (k: keyof PmsFolioFieldMapping): string => {
      const col = resolved[k];
      return col ? (row[col] ?? "").trim() : "";
    };

    const businessDate = parsePmsBusinessDate(get("businessDate"));
    const folioNumber = sanitizePmsText(get("folioNumber"), 80);
    const reservationId = sanitizePmsText(get("reservationId"), 80);
    const bookingChannel = sanitizePmsText(get("bookingChannel"), 64) || "DIRECT";
    const roomCharges = parseStrictPmsMoneyMillicents(get("roomCharges"));
    const taxCharges = get("taxCharges") ? parseStrictPmsMoneyMillicents(get("taxCharges")) : 0n;
    const feeCharges = get("feeCharges") ? parseStrictPmsMoneyMillicents(get("feeCharges")) : 0n;
    const otherCharges = get("otherCharges")
      ? parseStrictPmsMoneyMillicents(get("otherCharges"))
      : 0n;
    const paymentsCollected = parseStrictPmsMoneyMillicents(get("paymentsCollected"));
    const balance = parseStrictPmsMoneyMillicents(get("balance"));

    if (
      !businessDate ||
      !folioNumber ||
      !reservationId ||
      roomCharges === null ||
      taxCharges === null ||
      feeCharges === null ||
      otherCharges === null ||
      paymentsCollected === null ||
      balance === null
    ) {
      return {
        ok: false,
        provider: params.provider,
        sourceFormat: "CSV",
        fileSha256: params.fileSha256,
        detectedHeaders: params.headers,
        rejectionCode: "PARTIAL_OR_INVALID_ROW",
        rejectionReason: `Folio row ${rowNum} is missing or has invalid required values.`,
        providerReportedTotalMillicents: null,
        computedTotalMillicents: null,
        payloadShape: summarizePayloadShape(row)
      };
    }

    const totalCharges = roomCharges + taxCharges + feeCharges + otherCharges;
    const expectedBalance = totalCharges - paymentsCollected;
    if (expectedBalance !== balance) {
      return {
        ok: false,
        provider: params.provider,
        sourceFormat: "CSV",
        fileSha256: params.fileSha256,
        detectedHeaders: params.headers,
        rejectionCode: "FOLIO_BALANCE_MISMATCH",
        rejectionReason: `Folio ${folioNumber} (row ${rowNum}) does not reconcile: charges minus payments (${expectedBalance.toString()}) != stated balance (${balance.toString()}).`,
        providerReportedTotalMillicents: balance,
        computedTotalMillicents: expectedBalance,
        payloadShape: summarizePayloadShape(row)
      };
    }

    const checkInRaw = get("checkInDate");
    const checkOutRaw = get("checkOutDate");
    folios.push({
      businessDate,
      folioNumber,
      reservationId,
      externalOtaConfirmation: get("externalOtaConfirmation")
        ? sanitizePmsText(get("externalOtaConfirmation"), 80)
        : null,
      bookingChannel,
      guestName: get("guestName") ? sanitizePmsText(get("guestName"), 120) : null,
      checkInDate: checkInRaw ? parsePmsBusinessDate(checkInRaw) : null,
      checkOutDate: checkOutRaw ? parsePmsBusinessDate(checkOutRaw) : null,
      folioStatus: normalizeFolioStatus(get("folioStatus")),
      paymentMethod: normalizePaymentMethod(get("paymentMethod")),
      roomChargesMillicents: roomCharges,
      taxChargesMillicents: taxCharges,
      feeChargesMillicents: feeCharges,
      otherChargesMillicents: otherCharges,
      paymentsCollectedMillicents: paymentsCollected,
      balanceMillicents: balance
    });
  }

  const totalChargesSum = sumBigInts(
    folios.map(
      (f) =>
        f.roomChargesMillicents +
        f.taxChargesMillicents +
        f.feeChargesMillicents +
        f.otherChargesMillicents
    )
  );
  const totalAppliedSum = sumBigInts(
    folios.map((f) => f.paymentsCollectedMillicents + f.balanceMillicents)
  );

  return {
    ok: true,
    provider: params.provider,
    sourceFormat: "CSV",
    reportKind: "FOLIO_JOURNAL",
    fileSha256: params.fileSha256,
    detectedHeaders: params.headers,
    appliedMapping: mapping,
    nightAudits: [],
    folios,
    providerReportedTotalMillicents: totalAppliedSum,
    computedTotalMillicents: totalChargesSum,
    reconciliationDiffMillicents: totalChargesSum - totalAppliedSum,
    payloadShape: summarizePayloadShape(params.rows[0] ?? {})
  };
}

export const CloudbedsCsvPmsConnector: PmsNightAuditConnector = createMappedCsvPmsConnector({
  provider: "CLOUDBEDS",
  displayName: "Cloudbeds (Daily Financial & Folio CSV)"
});

export const MewsCsvPmsConnector: PmsNightAuditConnector = createMappedCsvPmsConnector({
  provider: "MEWS",
  displayName: "Mews PMS (Mapped CSV Export)"
});

export const MaestroCsvPmsConnector: PmsNightAuditConnector = createMappedCsvPmsConnector({
  provider: "MAESTRO",
  displayName: "Maestro PMS (Mapped CSV Export)"
});

export const CustomCsvPmsConnector: PmsNightAuditConnector = createMappedCsvPmsConnector({
  provider: "CUSTOM_CSV",
  displayName: "Custom Motel / Hotel PMS (Configurable CSV Mapping)"
});
