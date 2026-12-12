/**
 * CashCall v2.0 — Oracle OPERA PMS / OPERA Cloud Manager's Report (`STA5.FMX`)
 * PDF & Key-Value CSV Connector
 *
 * Follows Oracle OPERA Definable Manager's Report layout:
 *   - Header lines containing Property & Business Date (`15-OCT-26`, `10/15/2026`, or `2026-10-15`)
 *   - Tabular metric rows: `<Metric Label>   <Day>   <MTD>   <YTD>`
 *   - Extracts strictly the Day column (frozen night-audit figure), validates every
 *     required metric, and enforces strict revenue & KPI reconciliation.
 */

import { parseStrictCsv } from "./csv-parser.js";
import { extractTextLinesFromPdf } from "./pdf-text-extractor.js";
import {
  PmsNightAuditFieldMappingSchema,
  computeContentSha256,
  parsePmsBusinessDate,
  parseStrictNonNegativeInt,
  parseStrictPercentToBps,
  parseStrictPmsMoneyMillicents,
  sanitizePmsText,
  summarizePayloadShape,
  verifyNightAuditRecordReconciliation,
  type NormalizedHotelNightAuditRecord,
  type PmsNightAuditConnector,
  type PmsNightAuditFieldMapping,
  type PmsParseOutcome,
  type PmsReportKind,
  type PmsSourceFormat
} from "./types.js";
import type { HotelRoomAccountingPolicy } from "@cashcall/domain-accounting";

export const OPERA_DEFAULT_SUMMARY_MAPPING: PmsNightAuditFieldMapping = {
  businessDate: "Business Date",
  totalPhysicalRooms: "Total Rooms in Hotel",
  outOfOrderRooms: "Rooms Out of Order",
  outOfServiceRooms: "Rooms Out of Service",
  availableRooms: "Rooms Available",
  paidOccupiedRooms: "Rooms Occupied",
  compRooms: "Complimentary Rooms",
  houseUseRooms: "House Use Rooms",
  checkoutsCount: "Departures",
  stayoversCount: "Stayovers",
  arrivalsCount: "Arrivals",
  noShowsCount: "No Shows",
  roomRevenue: "Room Revenue",
  resortFees: "Resort Fee Revenue",
  occupancyTax: "Occupancy Tax",
  nonRoomRevenue: "Other Revenue",
  reportedTotalRevenue: "Total Revenue",
  reportedAdr: "ADR",
  reportedRevpar: "RevPAR",
  reportedOccupancyPct: "Occupancy %"
};

interface ExtractedOperaTable {
  readonly businessDateRaw: string | null;
  readonly metrics: Record<string, string>; // normalized lowercase label -> Day column raw token
  readonly detectedLabels: readonly string[];
}

/**
 * Parses lines from an Oracle OPERA Manager's Report PDF into `<label> -> <Day value>`.
 * Each metric row has the form:
 *   `Room Revenue                    7,500.00      112,500.00      940,200.00`
 * or with currency signs / parentheses / percentages:
 *   `Occupancy %                       75.00%          72.40%          70.10%`
 */
function parseOperaReportLines(
  lines: readonly string[],
  dateLabel: string
): ExtractedOperaTable {
  let businessDateRaw: string | null = null;
  const metrics: Record<string, string> = {};
  const detectedLabels: string[] = [];

  const escapedDateLabel = dateLabel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const dateRe = new RegExp(`${escapedDateLabel}\\s*[:\\-]?\\s*([0-9A-Za-z/-]+)`, "i");

  // Matches a label followed by 1 to 3 whitespace-separated numeric/currency/percent columns
  // Captures the label and the FIRST numeric token (Day / Yesterday column).
  const metricLineRe =
    /^([A-Za-z][A-Za-z0-9 &/().%-]{1,56}?)\s+((?:\(?\$?-?\d[\d,]*(?:\.\d+)?\)?%?))(?:\s+(?:\(?\$?-?\d[\d,]*(?:\.\d+)?\)?%?)){0,3}$/;

  for (const rawLine of lines) {
    const line = sanitizePmsText(rawLine, 240);
    if (!line) continue;

    if (!businessDateRaw) {
      const dm = dateRe.exec(line);
      if (dm?.[1]) {
        businessDateRaw = dm[1].trim();
        continue;
      }
    }

    const mm = metricLineRe.exec(line);
    if (mm) {
      const label = mm[1]!.replace(/:$/, "").trim();
      const dayVal = mm[2]!.trim();
      const key = label.toLowerCase();
      if (!(key in metrics)) {
        metrics[key] = dayVal;
        detectedLabels.push(label);
      }
    }
  }

  return { businessDateRaw, metrics, detectedLabels };
}

function parseOperaKeyValueCsv(content: Buffer | string, dateLabel: string): ExtractedOperaTable | null {
  const csv = parseStrictCsv(content);
  if (!csv.ok) return null;
  const { headers, rows } = csv.table;
  const metricCol = headers.find((h) => /metric|description|category|statistic/i.test(h));
  const dayCol = headers.find((h) => /^day$|^yesterday$|^daily$|^today$/i.test(h));
  if (!metricCol || !dayCol) return null;

  let businessDateRaw: string | null = null;
  const metrics: Record<string, string> = {};
  const detectedLabels: string[] = [];

  for (const row of rows) {
    const label = sanitizePmsText(row[metricCol] ?? "", 80);
    const val = (row[dayCol] ?? "").trim();
    if (!label) continue;
    if (label.toLowerCase() === dateLabel.trim().toLowerCase()) {
      businessDateRaw = val;
      continue;
    }
    metrics[label.toLowerCase()] = val;
    detectedLabels.push(label);
  }
  return { businessDateRaw, metrics, detectedLabels };
}

export const OperaPdfPmsConnector: PmsNightAuditConnector = {
  provider: "OPERA",
  displayName: "Oracle OPERA PMS / OPERA Cloud (Manager's Report PDF & CSV)",
  supportedFormats: ["PDF", "CSV"],
  defaultSummaryMapping: OPERA_DEFAULT_SUMMARY_MAPPING,

  inspectHeaders(content: Buffer | string, format: PmsSourceFormat): string[] {
    if (format === "PDF") {
      const pdf = extractTextLinesFromPdf(content);
      if (!pdf.ok) return [];
      return [...parseOperaReportLines(pdf.lines, OPERA_DEFAULT_SUMMARY_MAPPING.businessDate).detectedLabels];
    }
    if (format === "CSV") {
      const kv = parseOperaKeyValueCsv(content, OPERA_DEFAULT_SUMMARY_MAPPING.businessDate);
      return kv ? [...kv.detectedLabels] : [];
    }
    return [];
  },

  parseNightAudit(params: {
    readonly filename: string;
    readonly content: Buffer | string;
    readonly format: PmsSourceFormat;
    readonly reportKind?: PmsReportKind;
    readonly mapping?: Partial<PmsNightAuditFieldMapping>;
    readonly policy?: Partial<HotelRoomAccountingPolicy>;
  }): PmsParseOutcome {
    const fileSha256 = computeContentSha256(params.content);
    if (params.format !== "PDF" && params.format !== "CSV") {
      return {
        ok: false,
        provider: "OPERA",
        sourceFormat: params.format,
        fileSha256,
        detectedHeaders: [],
        rejectionCode: "UNSUPPORTED_FORMAT",
        rejectionReason: `Oracle OPERA connector supports PDF or CSV Manager's Report exports (received ${params.format}).`,
        providerReportedTotalMillicents: null,
        computedTotalMillicents: null,
        payloadShape: { format: typeof params.format }
      };
    }

    const mappingCheck = PmsNightAuditFieldMappingSchema.safeParse({
      ...OPERA_DEFAULT_SUMMARY_MAPPING,
      ...(params.mapping ?? {})
    });
    if (!mappingCheck.success) {
      return {
        ok: false,
        provider: "OPERA",
        sourceFormat: params.format,
        fileSha256,
        detectedHeaders: [],
        rejectionCode: "MISSING_REQUIRED_COLUMNS",
        rejectionReason: "OPERA field mapping is incomplete.",
        providerReportedTotalMillicents: null,
        computedTotalMillicents: null,
        payloadShape: { _mapping: "invalid" }
      };
    }
    const mapping = mappingCheck.data;

    let extracted: ExtractedOperaTable;
    if (params.format === "PDF") {
      const pdf = extractTextLinesFromPdf(params.content);
      if (!pdf.ok) {
        return {
          ok: false,
          provider: "OPERA",
          sourceFormat: "PDF",
          fileSha256,
          detectedHeaders: [],
          rejectionCode: pdf.reason.includes("empty") ? "EMPTY_FILE" : "MALFORMED_FILE",
          rejectionReason: pdf.reason,
          providerReportedTotalMillicents: null,
          computedTotalMillicents: null,
          payloadShape: { _pdf: "malformed" }
        };
      }
      extracted = parseOperaReportLines(pdf.lines, mapping.businessDate);
    } else {
      const kv = parseOperaKeyValueCsv(params.content, mapping.businessDate);
      if (!kv) {
        return {
          ok: false,
          provider: "OPERA",
          sourceFormat: "CSV",
          fileSha256,
          detectedHeaders: [],
          rejectionCode: "MALFORMED_FILE",
          rejectionReason: "OPERA CSV must contain Metric/Description and Day columns.",
          providerReportedTotalMillicents: null,
          computedTotalMillicents: null,
          payloadShape: { _csv: "unrecognized_opera_layout" }
        };
      }
      extracted = kv;
    }

    const lookup = (label?: string): string => {
      if (!label) return "";
      return extracted.metrics[label.trim().toLowerCase()] ?? "";
    };

    const payloadShape = summarizePayloadShape(extracted.metrics);
    const missingRequired: string[] = [];

    const businessDate = extracted.businessDateRaw
      ? parsePmsBusinessDate(extracted.businessDateRaw)
      : null;
    if (!businessDate) missingRequired.push(`businessDate ("${mapping.businessDate}")`);

    const totalPhysicalRooms = parseStrictNonNegativeInt(lookup(mapping.totalPhysicalRooms));
    if (totalPhysicalRooms === null) {
      missingRequired.push(`totalPhysicalRooms ("${mapping.totalPhysicalRooms}")`);
    }

    const outOfOrderRooms = parseStrictNonNegativeInt(lookup(mapping.outOfOrderRooms));
    if (outOfOrderRooms === null) {
      missingRequired.push(`outOfOrderRooms ("${mapping.outOfOrderRooms}")`);
    }

    const paidOccupiedRooms = parseStrictNonNegativeInt(lookup(mapping.paidOccupiedRooms));
    if (paidOccupiedRooms === null) {
      missingRequired.push(`paidOccupiedRooms ("${mapping.paidOccupiedRooms}")`);
    }

    const roomRevenueMillicents = parseStrictPmsMoneyMillicents(lookup(mapping.roomRevenue));
    if (roomRevenueMillicents === null) {
      missingRequired.push(`roomRevenue ("${mapping.roomRevenue}")`);
    }

    const providerReportedTotalMillicents = parseStrictPmsMoneyMillicents(
      lookup(mapping.reportedTotalRevenue)
    );
    if (providerReportedTotalMillicents === null) {
      missingRequired.push(`reportedTotalRevenue ("${mapping.reportedTotalRevenue}")`);
    }

    if (missingRequired.length > 0) {
      return {
        ok: false,
        provider: "OPERA",
        sourceFormat: params.format,
        fileSha256,
        detectedHeaders: extracted.detectedLabels,
        rejectionCode: "MISSING_REQUIRED_COLUMNS",
        rejectionReason: `OPERA Manager's Report is partial or missing required fields: ${missingRequired.join(", ")}.`,
        providerReportedTotalMillicents: null,
        computedTotalMillicents: null,
        payloadShape
      };
    }

    const optInt = (label?: string): number | "INVALID" => {
      const raw = lookup(label);
      if (raw === "") return 0;
      const v = parseStrictNonNegativeInt(raw);
      return v === null ? "INVALID" : v;
    };
    const optMoney = (label?: string): bigint | "INVALID" => {
      const raw = lookup(label);
      if (raw === "") return 0n;
      const v = parseStrictPmsMoneyMillicents(raw);
      return v === null ? "INVALID" : v;
    };

    const outOfServiceRooms = optInt(mapping.outOfServiceRooms);
    const compRooms = optInt(mapping.compRooms);
    const houseUseRooms = optInt(mapping.houseUseRooms);
    const checkoutsCount = optInt(mapping.checkoutsCount);
    const stayoversCount = optInt(mapping.stayoversCount);
    const arrivalsCount = optInt(mapping.arrivalsCount);
    const noShowsCount = optInt(mapping.noShowsCount);
    const resortFeesMillicents = optMoney(mapping.resortFees);
    const occupancyTaxMillicents = optMoney(mapping.occupancyTax);
    const nonRoomRevenueMillicents = optMoney(mapping.nonRoomRevenue);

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
        provider: "OPERA",
        sourceFormat: params.format,
        fileSha256,
        detectedHeaders: extracted.detectedLabels,
        rejectionCode: "PARTIAL_OR_INVALID_ROW",
        rejectionReason: "OPERA Manager's Report contains invalid numeric or currency values.",
        providerReportedTotalMillicents: null,
        computedTotalMillicents: null,
        payloadShape
      };
    }

    const rawAvail = lookup(mapping.availableRooms);
    const availableRooms =
      rawAvail !== ""
        ? parseStrictNonNegativeInt(rawAvail)
        : totalPhysicalRooms! -
          outOfOrderRooms! -
          (params.policy?.houseUseReducesAvailable ? houseUseRooms : 0);

    if (availableRooms === null) {
      return {
        ok: false,
        provider: "OPERA",
        sourceFormat: params.format,
        fileSha256,
        detectedHeaders: extracted.detectedLabels,
        rejectionCode: "PARTIAL_OR_INVALID_ROW",
        rejectionReason: "OPERA Manager's Report has an invalid Rooms Available value.",
        providerReportedTotalMillicents: null,
        computedTotalMillicents: null,
        payloadShape
      };
    }

    const rawAdr = lookup(mapping.reportedAdr);
    const rawRevpar = lookup(mapping.reportedRevpar);
    const rawOcc = lookup(mapping.reportedOccupancyPct);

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
      providerReportedAdrMillicents: rawAdr ? parseStrictPmsMoneyMillicents(rawAdr) : null,
      providerReportedRevparMillicents: rawRevpar ? parseStrictPmsMoneyMillicents(rawRevpar) : null,
      providerReportedOccupancyBps: rawOcc ? parseStrictPercentToBps(rawOcc) : null
    };

    const recon = verifyNightAuditRecordReconciliation(record, params.policy);
    if (!recon.ok) {
      return {
        ok: false,
        provider: "OPERA",
        sourceFormat: params.format,
        fileSha256,
        detectedHeaders: extracted.detectedLabels,
        rejectionCode: recon.code,
        rejectionReason: recon.reason,
        providerReportedTotalMillicents: record.providerReportedTotalMillicents,
        computedTotalMillicents: record.computedTotalRevenueMillicents,
        payloadShape
      };
    }

    return {
      ok: true,
      provider: "OPERA",
      sourceFormat: params.format,
      reportKind: "NIGHT_AUDIT_SUMMARY",
      fileSha256,
      detectedHeaders: extracted.detectedLabels,
      appliedMapping: mapping,
      nightAudits: [record],
      folios: [],
      providerReportedTotalMillicents: record.providerReportedTotalMillicents,
      computedTotalMillicents: record.computedTotalRevenueMillicents,
      reconciliationDiffMillicents:
        record.computedTotalRevenueMillicents - record.providerReportedTotalMillicents,
      payloadShape
    };
  }
};
