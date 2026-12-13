/**
 * CashCall v2.0 — Phase 4 Hotel OTA & Merchant Payout Connector + Reconciliation Engine.
 *
 * File-first CSV connector behind `OtaPayoutConnector` covering:
 *   - Expedia Partner Central (VCC & Remittance)
 *   - Booking.com (VCC & Bank Payout Statements)
 *   - Airbnb & Vrbo Payout Statements
 *   - Card Processor Settlement Batches
 *
 * Matches reservations and virtual credit cards against `hotel_folios` to surface:
 *   - UNCHARGED_VCC / PARTIAL_VCC_CHARGE
 *   - COMMISSION_CREEP (above contracted rate in bps, computed with round half-even)
 *   - NOSHOW_DISPUTE / CANCELLATION_DISPUTE
 *   - UNMATCHED_PAYOUT_LINE & UNMATCHED_FOLIO (NEVER silently dropped)
 *   - CLEAN_MATCH
 *
 * Also outputs `otaCommissionsByDate` so daily snapshots can compute Post-OTA Net RevPAR.
 */

import {
  computeRatioBpsOrNull,
  divRoundHalfEven,
  formatBpsPercentOrNoData,
  formatMillicentsToUsdOrNoData,
  MILLICENTS_PER_CENT
} from "@cashcall/domain-money";
import { parseStrictCsv } from "../pms/csv-parser.js";
import {
  computeContentSha256,
  parsePmsBusinessDate,
  parseStrictPmsMoneyMillicents,
  sanitizePmsText,
  summarizePayloadShape
} from "../pms/types.js";
import type {
  HotelFolioForReconciliation,
  NormalizedOtaPayoutLine,
  OtaBookingStatus,
  OtaPaymentRail,
  OtaPayoutConnector,
  OtaProvider,
  OtaStatementParseOutcome,
  PayoutMismatchItem
} from "./types.js";

/** Default contracted commission caps per OTA / processor (in integer basis points). */
export const DEFAULT_OTA_CONTRACTED_COMMISSION_BPS: Readonly<Record<OtaProvider, number>> = {
  EXPEDIA: 1800, // 18.00%
  BOOKING_COM: 1500, // 15.00%
  AIRBNB: 1500, // 15.00%
  VRBO: 1500, // 15.00%
  CARD_PROCESSOR: 290 // 2.90%
};

const PENNY_TOLERANCE_MC = 2n * MILLICENTS_PER_CENT; // ±$0.02 rounding tolerance

function applyBpsHalfEven(amountMillicents: bigint, bps: number): bigint {
  return divRoundHalfEven(amountMillicents * BigInt(bps), 10_000n) ?? 0n;
}

export function normalizeOtaProviderLabel(raw: string, fallback: OtaProvider): OtaProvider {
  const s = raw.trim().toUpperCase();
  if (s.includes("EXPEDIA") || s.includes("HOTELS.COM") || s.includes("ORBITZ") || s.includes("TRAVELOCITY")) {
    return "EXPEDIA";
  }
  if (s.includes("BOOKING")) return "BOOKING_COM";
  if (s.includes("AIRBNB")) return "AIRBNB";
  if (s.includes("VRBO") || s.includes("HOMEAWAY")) return "VRBO";
  if (s.includes("PROCESSOR") || s.includes("MERCHANT") || s.includes("STRIPE") || s.includes("ELAVON") || s.includes("CARD")) {
    return "CARD_PROCESSOR";
  }
  return fallback;
}

export function mapFolioChannelToOtaProvider(channel: string): OtaProvider | null {
  const s = channel.trim().toUpperCase();
  if (s.includes("EXPEDIA") || s.includes("HOTELS.COM") || s.includes("ORBITZ")) return "EXPEDIA";
  if (s.includes("BOOKING")) return "BOOKING_COM";
  if (s.includes("AIRBNB")) return "AIRBNB";
  if (s.includes("VRBO")) return "VRBO";
  return null;
}

function normalizeBookingStatus(raw: string): OtaBookingStatus | null {
  const s = raw.trim().toUpperCase().replace(/[\s-]+/g, "_");
  if (!s || s === "STAYED" || s === "CHECKED_OUT" || s === "COMPLETED" || s === "OK" || s === "IN_HOUSE") {
    return "STAYED";
  }
  if (s === "NO_SHOW" || s === "NOSHOW") return "NO_SHOW";
  if (s === "CANCELLED" || s === "CANCELED" || s === "LATE_CANCEL") return "CANCELLED";
  if (s === "ADJUSTMENT" || s === "CHARGEBACK" || s === "DISPUTE") return "ADJUSTMENT";
  return null;
}

function normalizePaymentRail(raw: string): OtaPaymentRail {
  const s = raw.trim().toUpperCase();
  if (s.includes("VCC") || s.includes("VIRTUAL")) return "OTA_VIRTUAL_CARD";
  if (s.includes("BANK") || s.includes("ACH") || s.includes("WIRE") || s.includes("EFT") || s.includes("PAYOUT")) {
    return "BANK_PAYOUT";
  }
  if (s.includes("CARD") || s.includes("SETTLEMENT") || s.includes("PROCESSOR")) {
    return "CARD_SETTLEMENT";
  }
  return "OTA_VIRTUAL_CARD";
}

function findHeader(headers: readonly string[], aliases: readonly string[]): string | null {
  const lowered = new Map<string, string>();
  for (const h of headers) {
    lowered.set(h.trim().toLowerCase(), h);
  }
  for (const alias of aliases) {
    const found = lowered.get(alias.toLowerCase());
    if (found) return found;
  }
  return null;
}

function isTotalFooterRow(row: Record<string, string>, confCol: string, dateCol: string): boolean {
  const c = (row[confCol] ?? "").trim().toUpperCase();
  const d = (row[dateCol] ?? "").trim().toUpperCase();
  return (
    c === "TOTAL" ||
    c === "STATEMENT TOTAL" ||
    c === "GRAND TOTAL" ||
    d === "TOTAL" ||
    d === "STATEMENT TOTAL"
  );
}

/**
 * File-first CSV Connector for OTA (Expedia, Booking.com, Airbnb, Vrbo) & Card Processor statements.
 * Enforces exact line arithmetic AND exact statement-total reconciliation (`0n` drift) before accepting.
 */
export const csvOtaPayoutConnector: OtaPayoutConnector = {
  supportedProviders: ["EXPEDIA", "BOOKING_COM", "AIRBNB", "VRBO", "CARD_PROCESSOR"],
  supportedFormats: ["CSV"],

  parseStatement(params): OtaStatementParseOutcome {
    const fileSha256 = computeContentSha256(params.content);

    if (params.format !== "CSV") {
      return {
        ok: false,
        provider: params.defaultProvider,
        sourceFormat: params.format,
        fileSha256,
        rejectionCode: "UNSUPPORTED_FORMAT",
        rejectionReason: `Format ${params.format} is not supported by the CSV OTA statement connector.`,
        providerReportedTotalMillicents: null,
        computedTotalMillicents: null,
        payloadShape: { _format: params.format }
      };
    }

    const csv = parseStrictCsv(params.content);
    if (!csv.ok) {
      return {
        ok: false,
        provider: params.defaultProvider,
        sourceFormat: params.format,
        fileSha256,
        rejectionCode: csv.reason.includes("empty") ? "EMPTY_FILE" : "MALFORMED_FILE",
        rejectionReason: csv.reason,
        providerReportedTotalMillicents: null,
        computedTotalMillicents: null,
        payloadShape: { _csv: "malformed" }
      };
    }

    const { headers, rows } = csv.table;
    const sampleShape = summarizePayloadShape(rows[0] ?? {});

    const dateCol = findHeader(headers, [
      "Business Date",
      "Check-Out Date",
      "Checkout Date",
      "Stay Date",
      "Payout Date",
      "Date"
    ]);
    const confCol = findHeader(headers, [
      "OTA Confirmation",
      "Confirmation ID",
      "Confirmation Number",
      "Reservation Number",
      "Booking Reference",
      "Reference ID"
    ]);
    const grossCol = findHeader(headers, [
      "Gross Booking",
      "Gross Amount",
      "Gross Revenue",
      "Room Gross",
      "Gross"
    ]);
    const commCol = findHeader(headers, [
      "Commission",
      "OTA Commission",
      "Commission Amount",
      "Fee",
      "Processing Fee"
    ]);
    const netCol = findHeader(headers, [
      "Net Payout",
      "Net Amount",
      "VCC Authorized",
      "Payout Amount",
      "Net"
    ]);

    const missing: string[] = [];
    if (!dateCol) missing.push("Business Date / Check-Out Date");
    if (!confCol) missing.push("OTA Confirmation / Confirmation ID");
    if (!grossCol) missing.push("Gross Booking / Gross Amount");
    if (!commCol) missing.push("Commission");
    if (!netCol) missing.push("Net Payout / Net Amount");

    if (missing.length > 0) {
      return {
        ok: false,
        provider: params.defaultProvider,
        sourceFormat: params.format,
        fileSha256,
        rejectionCode: "MISSING_REQUIRED_COLUMNS",
        rejectionReason: `OTA payout statement is missing required column(s): ${missing.join(", ")}.`,
        providerReportedTotalMillicents: null,
        computedTotalMillicents: null,
        payloadShape: sampleShape
      };
    }

    const providerCol = findHeader(headers, ["Provider", "OTA", "Channel", "Source"]);
    const resIdCol = findHeader(headers, ["Reservation ID", "PMS Reservation ID", "Property Res ID"]);
    const guestCol = findHeader(headers, ["Guest Name", "Guest"]);
    const statusCol = findHeader(headers, ["Booking Status", "Reservation Status", "Status"]);
    const railCol = findHeader(headers, ["Payment Rail", "Payment Method", "Payout Method"]);
    const vccLast4Col = findHeader(headers, ["VCC Last4", "Card Last4", "Virtual Card Last4"]);
    const taxCol = findHeader(headers, ["Tax Remitted", "OTA Tax", "Tax Collected By OTA", "Taxes"]);
    const adjCol = findHeader(headers, ["Adjustments", "Adjustment", "Other Adjustments"]);
    const vccChargedCol = findHeader(headers, ["VCC Charged", "Card Charged", "Captured Amount"]);

    const lines: NormalizedOtaPayoutLine[] = [];
    let footerGross: bigint | null = null;
    let footerCommission: bigint | null = null;
    let footerNet: bigint | null = null;

    let computedGross = 0n;
    let computedCommission = 0n;
    let computedNet = 0n;

    for (let idx = 0; idx < rows.length; idx++) {
      const row = rows[idx]!;
      const rowNum = idx + 2;

      if (isTotalFooterRow(row, confCol!, dateCol!)) {
        const g = parseStrictPmsMoneyMillicents(row[grossCol!] ?? "");
        const c = parseStrictPmsMoneyMillicents(row[commCol!] ?? "");
        const n = parseStrictPmsMoneyMillicents(row[netCol!] ?? "");
        if (g === null || c === null || n === null) {
          return {
            ok: false,
            provider: params.defaultProvider,
            sourceFormat: params.format,
            fileSha256,
            rejectionCode: "INVALID_ROW_DATA",
            rejectionReason: `Statement TOTAL row (line ${rowNum}) contains unparseable monetary totals.`,
            providerReportedTotalMillicents: null,
            computedTotalMillicents: null,
            payloadShape: summarizePayloadShape(row)
          };
        }
        footerGross = g;
        footerCommission = c;
        footerNet = n;
        continue;
      }

      const businessDate = parsePmsBusinessDate(row[dateCol!] ?? "");
      const confId = sanitizePmsText(row[confCol!] ?? "", 80);
      const grossMc = parseStrictPmsMoneyMillicents(row[grossCol!] ?? "");
      const commMc = parseStrictPmsMoneyMillicents(row[commCol!] ?? "");
      const netMc = parseStrictPmsMoneyMillicents(row[netCol!] ?? "");

      if (!businessDate || !confId || grossMc === null || commMc === null || netMc === null) {
        return {
          ok: false,
          provider: params.defaultProvider,
          sourceFormat: params.format,
          fileSha256,
          rejectionCode: "INVALID_ROW_DATA",
          rejectionReason: `Row ${rowNum} has missing or invalid date, confirmation ID, gross, commission, or net payout.`,
          providerReportedTotalMillicents: null,
          computedTotalMillicents: null,
          payloadShape: summarizePayloadShape(row)
        };
      }

      const taxMc =
        taxCol && (row[taxCol] ?? "").trim() !== ""
          ? parseStrictPmsMoneyMillicents(row[taxCol] ?? "")
          : 0n;
      const adjMc =
        adjCol && (row[adjCol] ?? "").trim() !== ""
          ? parseStrictPmsMoneyMillicents(row[adjCol] ?? "")
          : 0n;
      const vccChargedMc =
        vccChargedCol && (row[vccChargedCol] ?? "").trim() !== ""
          ? parseStrictPmsMoneyMillicents(row[vccChargedCol] ?? "")
          : 0n;

      if (taxMc === null || adjMc === null || vccChargedMc === null) {
        return {
          ok: false,
          provider: params.defaultProvider,
          sourceFormat: params.format,
          fileSha256,
          rejectionCode: "INVALID_ROW_DATA",
          rejectionReason: `Row ${rowNum} contains an invalid tax, adjustment, or VCC charged amount.`,
          providerReportedTotalMillicents: null,
          computedTotalMillicents: null,
          payloadShape: summarizePayloadShape(row)
        };
      }

      const bookingStatus = statusCol
        ? normalizeBookingStatus(row[statusCol] ?? "")
        : "STAYED";
      if (!bookingStatus) {
        return {
          ok: false,
          provider: params.defaultProvider,
          sourceFormat: params.format,
          fileSha256,
          rejectionCode: "INVALID_ROW_DATA",
          rejectionReason: `Row ${rowNum} contains an unrecognized booking status.`,
          providerReportedTotalMillicents: null,
          computedTotalMillicents: null,
          payloadShape: summarizePayloadShape(row)
        };
      }

      // Per-line exact arithmetic gate: Net Payout === Gross - Commission - TaxRemittedByOta + Adjustments
      const expectedLineNet = grossMc - commMc - taxMc + adjMc;
      if (expectedLineNet !== netMc) {
        return {
          ok: false,
          provider: params.defaultProvider,
          sourceFormat: params.format,
          fileSha256,
          rejectionCode: "LINE_ARITHMETIC_MISMATCH",
          rejectionReason: `Row ${rowNum} (${confId}) fails line arithmetic: gross - commission - tax + adjustments (${formatMillicentsToUsdOrNoData(expectedLineNet)}) !== stated net payout (${formatMillicentsToUsdOrNoData(netMc)}).`,
          providerReportedTotalMillicents: netMc,
          computedTotalMillicents: expectedLineNet,
          payloadShape: summarizePayloadShape(row)
        };
      }

      const lineProvider = providerCol
        ? normalizeOtaProviderLabel(row[providerCol] ?? "", params.defaultProvider)
        : params.defaultProvider;

      const commissionRateBps =
        grossMc > 0n ? computeRatioBpsOrNull(commMc, grossMc) : null;

      lines.push({
        provider: lineProvider,
        businessDate,
        externalConfirmationId: confId,
        reservationId:
          resIdCol && (row[resIdCol] ?? "").trim()
            ? sanitizePmsText(row[resIdCol]!, 80)
            : null,
        guestName:
          guestCol && (row[guestCol] ?? "").trim()
            ? sanitizePmsText(row[guestCol]!, 120)
            : null,
        bookingStatus,
        paymentRail: railCol
          ? normalizePaymentRail(row[railCol] ?? "")
          : lineProvider === "CARD_PROCESSOR"
            ? "CARD_SETTLEMENT"
            : "OTA_VIRTUAL_CARD",
        vccLast4:
          vccLast4Col && (row[vccLast4Col] ?? "").trim()
            ? sanitizePmsText(row[vccLast4Col]!, 8)
            : null,
        grossBookingMillicents: grossMc,
        commissionMillicents: commMc,
        commissionRateBps,
        taxRemittedByOtaMillicents: taxMc,
        adjustmentsMillicents: adjMc,
        netPayoutMillicents: netMc,
        vccChargedMillicents: vccChargedMc
      });

      computedGross += grossMc;
      computedCommission += commMc;
      computedNet += netMc;
    }

    if (lines.length === 0) {
      return {
        ok: false,
        provider: params.defaultProvider,
        sourceFormat: params.format,
        fileSha256,
        rejectionCode: "EMPTY_FILE",
        rejectionReason: "OTA payout statement contains zero reservation/payout lines.",
        providerReportedTotalMillicents: footerNet ?? params.statedTotalNetMillicents ?? null,
        computedTotalMillicents: 0n,
        payloadShape: sampleShape
      };
    }

    // Statement-level Reconciliation Gate against TOTAL footer row or caller-stated totals
    const reportedGross = params.statedTotalGrossMillicents ?? footerGross ?? computedGross;
    const reportedCommission = footerCommission ?? computedCommission;
    const reportedNet = params.statedTotalNetMillicents ?? footerNet ?? computedNet;

    const grossDiff = computedGross - reportedGross;
    const commDiff = computedCommission - reportedCommission;
    const netDiff = computedNet - reportedNet;

    if (grossDiff !== 0n || commDiff !== 0n || netDiff !== 0n) {
      return {
        ok: false,
        provider: params.defaultProvider,
        sourceFormat: params.format,
        fileSha256,
        rejectionCode: "TOTAL_RECONCILIATION_MISMATCH",
        rejectionReason: `OTA statement totals do not reconcile to provider totals: computed net ${formatMillicentsToUsdOrNoData(computedNet)} vs stated ${formatMillicentsToUsdOrNoData(reportedNet)} (gross diff ${grossDiff.toString()}, comm diff ${commDiff.toString()}, net diff ${netDiff.toString()}).`,
        providerReportedTotalMillicents: reportedNet,
        computedTotalMillicents: computedNet,
        payloadShape: sampleShape
      };
    }

    const dates = lines.map((l) => l.businessDate).sort();
    return {
      ok: true,
      provider: params.defaultProvider,
      sourceFormat: params.format,
      fileSha256,
      statementPeriodStart: dates[0]!,
      statementPeriodEnd: dates[dates.length - 1]!,
      lines,
      providerReportedGrossMillicents: reportedGross,
      providerReportedCommissionMillicents: reportedCommission,
      providerReportedNetMillicents: reportedNet,
      computedGrossMillicents: computedGross,
      computedCommissionMillicents: computedCommission,
      computedNetMillicents: computedNet,
      reconciliationDiffMillicents: 0n,
      payloadShape: sampleShape
    };
  }
};

export interface OtaReconciliationResult {
  readonly items: readonly PayoutMismatchItem[];
  readonly mismatchesOnly: readonly PayoutMismatchItem[];
  readonly cleanMatchesCount: number;
  readonly unmatchedPayoutCount: number;
  readonly unmatchedFolioCount: number;
  readonly totalLeakageMillicents: bigint;
  /** Daily accrued OTA commissions (from statement lines) for Post-OTA Net RevPAR. */
  readonly otaCommissionsByDate: ReadonlyMap<string, bigint>;
  /** Map from `externalConfirmationId` -> matched PMS `hotel_folios.id`. */
  readonly matchedFolioIdByConfirmation: ReadonlyMap<string, string>;
}

function normKey(s: string | null | undefined): string {
  return (s ?? "").trim().toUpperCase();
}

/**
 * Pure, deterministic Hotel OTA & Virtual Credit Card Reconciliation Engine.
 *
 * Cross-checks every OTA statement line against `hotel_folios` and emits:
 *   - `UNCHARGED_VCC` / `PARTIAL_VCC_CHARGE`
 *   - `COMMISSION_CREEP` (strict integer bps vs contracted rate, round half-even overcharge)
 *   - `NOSHOW_DISPUTE` / `CANCELLATION_DISPUTE`
 *   - `UNMATCHED_PAYOUT_LINE` & `UNMATCHED_FOLIO` (zero silent drops!)
 *   - `CLEAN_MATCH`
 */
export function reconcileOtaPayoutAgainstFolios(params: {
  readonly statementPeriodStart: string;
  readonly statementPeriodEnd: string;
  readonly lines: readonly NormalizedOtaPayoutLine[];
  readonly folios: readonly HotelFolioForReconciliation[];
  readonly contractedCommissionBpsByProvider?: Partial<Record<OtaProvider, number>>;
  readonly commissionToleranceBps?: number;
}): OtaReconciliationResult {
  const toleranceBps = params.commissionToleranceBps ?? 5; // 0.05% tolerance for 1-cent rounding
  const items: PayoutMismatchItem[] = [];
  const otaCommissionsByDate = new Map<string, bigint>();
  const matchedFolioIdByConfirmation = new Map<string, string>();
  const matchedFolioIds = new Set<string>();

  // Index folios by external OTA confirmation (primary) and reservation ID (secondary)
  const folioByConf = new Map<string, HotelFolioForReconciliation>();
  const folioByResId = new Map<string, HotelFolioForReconciliation>();
  for (const f of params.folios) {
    const ck = normKey(f.externalOtaConfirmation);
    if (ck) folioByConf.set(ck, f);
    const rk = normKey(f.reservationId);
    if (rk) folioByResId.set(rk, f);
  }

  const providersInStatement = new Set<OtaProvider>();

  for (const line of params.lines) {
    providersInStatement.add(line.provider);

    // Accrue OTA commissions by businessDate for Post-OTA Net RevPAR
    if (line.commissionMillicents > 0n) {
      otaCommissionsByDate.set(
        line.businessDate,
        (otaCommissionsByDate.get(line.businessDate) ?? 0n) + line.commissionMillicents
      );
    }

    const contractedBps =
      params.contractedCommissionBpsByProvider?.[line.provider] ??
      DEFAULT_OTA_CONTRACTED_COMMISSION_BPS[line.provider];

    const folio =
      folioByConf.get(normKey(line.externalConfirmationId)) ??
      (line.reservationId ? folioByResId.get(normKey(line.reservationId)) : undefined);

    if (!folio) {
      items.push({
        vertical: "HOTEL",
        provider: line.provider,
        businessDate: line.businessDate,
        referenceId: line.externalConfirmationId,
        classification: "UNMATCHED_PAYOUT_LINE",
        severity: line.netPayoutMillicents > 0n ? "CRITICAL" : "WARN",
        expectedMillicents: 0n,
        actualMillicents: line.netPayoutMillicents,
        varianceMillicents: line.netPayoutMillicents,
        contractedRateBps: contractedBps,
        actualRateBps: line.commissionRateBps,
        summaryText: `${line.provider} confirmation ${line.externalConfirmationId} (${formatMillicentsToUsdOrNoData(line.netPayoutMillicents)} net) has no matching PMS folio.`,
        evidence: {
          confirmationId: line.externalConfirmationId,
          reservationId: line.reservationId,
          guestName: line.guestName,
          bookingStatus: line.bookingStatus,
          paymentRail: line.paymentRail,
          vccLast4: line.vccLast4,
          grossBookingUsd: formatMillicentsToUsdOrNoData(line.grossBookingMillicents),
          commissionUsd: formatMillicentsToUsdOrNoData(line.commissionMillicents),
          netPayoutUsd: formatMillicentsToUsdOrNoData(line.netPayoutMillicents)
        }
      });

      // Even on unmatched lines, flag commission creep if rate exceeds contracted cap
      if (
        line.grossBookingMillicents > 0n &&
        line.commissionRateBps !== null &&
        line.commissionRateBps > contractedBps + toleranceBps
      ) {
        const expectedComm = applyBpsHalfEven(
          line.grossBookingMillicents,
          contractedBps
        );
        const overcharge = line.commissionMillicents - expectedComm;
        if (overcharge > 0n) {
          items.push({
            vertical: "HOTEL",
            provider: line.provider,
            businessDate: line.businessDate,
            referenceId: line.externalConfirmationId,
            classification: "COMMISSION_CREEP",
            severity:
              overcharge >= 500_000n || line.commissionRateBps - contractedBps >= 100
                ? "CRITICAL"
                : "WARN",
            expectedMillicents: expectedComm,
            actualMillicents: line.commissionMillicents,
            varianceMillicents: overcharge,
            contractedRateBps: contractedBps,
            actualRateBps: line.commissionRateBps,
            summaryText: `${line.provider} charged ${formatBpsPercentOrNoData(line.commissionRateBps, { decimals: 2 })} commission vs ${formatBpsPercentOrNoData(contractedBps, { decimals: 2 })} contracted on ${line.externalConfirmationId} (+${formatMillicentsToUsdOrNoData(overcharge)} overcharge).`,
            evidence: {
              confirmationId: line.externalConfirmationId,
              contractedRatePct: formatBpsPercentOrNoData(contractedBps, { decimals: 2 }),
              actualRatePct: formatBpsPercentOrNoData(line.commissionRateBps, { decimals: 2 }),
              grossBookingUsd: formatMillicentsToUsdOrNoData(line.grossBookingMillicents),
              expectedCommissionUsd: formatMillicentsToUsdOrNoData(expectedComm),
              actualCommissionUsd: formatMillicentsToUsdOrNoData(line.commissionMillicents),
              overchargeUsd: formatMillicentsToUsdOrNoData(overcharge)
            }
          });
        }
      }
      continue;
    }

    matchedFolioIds.add(folio.id);
    matchedFolioIdByConfirmation.set(line.externalConfirmationId, folio.id);

    let lineIssueCount = 0;
    const folioTotalCharges =
      folio.roomChargesMillicents +
      folio.taxChargesMillicents +
      folio.feeChargesMillicents +
      folio.otherChargesMillicents;

    // 1. No-Show & Cancellation Disputes
    const isNoShowEvent =
      line.bookingStatus === "NO_SHOW" || folio.folioStatus === "NO_SHOW";
    const isCancelEvent =
      line.bookingStatus === "CANCELLED" || folio.folioStatus === "CANCELLED";

    if (isNoShowEvent) {
      const expectedNoShowNet =
        folio.roomChargesMillicents > 0n
          ? folio.roomChargesMillicents -
            applyBpsHalfEven(folio.roomChargesMillicents, contractedBps)
          : 0n;

      // Case A: PMS charged a no-show penalty (or guest actually checked in/out!), but OTA paid $0 or underpaid
      if (folio.roomChargesMillicents > 0n && line.netPayoutMillicents + PENNY_TOLERANCE_MC < expectedNoShowNet) {
        const shortfall = expectedNoShowNet - line.netPayoutMillicents;
        items.push({
          vertical: "HOTEL",
          provider: line.provider,
          businessDate: line.businessDate,
          referenceId: line.externalConfirmationId,
          classification: "NOSHOW_DISPUTE",
          severity: "CRITICAL",
          expectedMillicents: expectedNoShowNet,
          actualMillicents: line.netPayoutMillicents,
          varianceMillicents: shortfall,
          contractedRateBps: contractedBps,
          actualRateBps: line.commissionRateBps,
          summaryText: `No-show payout dispute on ${line.externalConfirmationId} (Folio ${folio.folioNumber}): PMS status ${folio.folioStatus} billed ${formatMillicentsToUsdOrNoData(folio.roomChargesMillicents)} room charge (expected net ${formatMillicentsToUsdOrNoData(expectedNoShowNet)}), OTA paid ${formatMillicentsToUsdOrNoData(line.netPayoutMillicents)}.`,
          evidence: {
            confirmationId: line.externalConfirmationId,
            folioNumber: folio.folioNumber,
            reservationId: folio.reservationId,
            otaBookingStatus: line.bookingStatus,
            pmsFolioStatus: folio.folioStatus,
            folioRoomChargesUsd: formatMillicentsToUsdOrNoData(folio.roomChargesMillicents),
            expectedNoShowNetUsd: formatMillicentsToUsdOrNoData(expectedNoShowNet),
            otaNetPayoutUsd: formatMillicentsToUsdOrNoData(line.netPayoutMillicents),
            disputedAmountUsd: formatMillicentsToUsdOrNoData(shortfall)
          }
        });
        lineIssueCount++;
      } else if (folio.roomChargesMillicents === 0n && line.commissionMillicents > 0n) {
        // Case B: Waived / $0 no-show on PMS folio, yet OTA still charged commission!
        items.push({
          vertical: "HOTEL",
          provider: line.provider,
          businessDate: line.businessDate,
          referenceId: line.externalConfirmationId,
          classification: "NOSHOW_DISPUTE",
          severity: "CRITICAL",
          expectedMillicents: 0n,
          actualMillicents: line.commissionMillicents,
          varianceMillicents: line.commissionMillicents,
          contractedRateBps: contractedBps,
          actualRateBps: line.commissionRateBps,
          summaryText: `No-show commission dispute on ${line.externalConfirmationId} (Folio ${folio.folioNumber}): $0.00 folio charge yet ${line.provider} charged ${formatMillicentsToUsdOrNoData(line.commissionMillicents)} commission.`,
          evidence: {
            confirmationId: line.externalConfirmationId,
            folioNumber: folio.folioNumber,
            otaBookingStatus: line.bookingStatus,
            pmsFolioStatus: folio.folioStatus,
            improperCommissionUsd: formatMillicentsToUsdOrNoData(line.commissionMillicents)
          }
        });
        lineIssueCount++;
      }
    } else if (isCancelEvent) {
      if (
        (folio.roomChargesMillicents > 0n && line.netPayoutMillicents === 0n) ||
        (folio.roomChargesMillicents === 0n && line.commissionMillicents > 0n)
      ) {
        const disputedAmt =
          folio.roomChargesMillicents > 0n
            ? folio.roomChargesMillicents -
              applyBpsHalfEven(folio.roomChargesMillicents, contractedBps)
            : line.commissionMillicents;
        items.push({
          vertical: "HOTEL",
          provider: line.provider,
          businessDate: line.businessDate,
          referenceId: line.externalConfirmationId,
          classification: "CANCELLATION_DISPUTE",
          severity: "CRITICAL",
          expectedMillicents: folio.roomChargesMillicents > 0n ? disputedAmt : 0n,
          actualMillicents:
            folio.roomChargesMillicents > 0n ? line.netPayoutMillicents : line.commissionMillicents,
          varianceMillicents: disputedAmt,
          contractedRateBps: contractedBps,
          actualRateBps: line.commissionRateBps,
          summaryText: `Cancellation payout dispute on ${line.externalConfirmationId} (Folio ${folio.folioNumber}): ${formatMillicentsToUsdOrNoData(disputedAmt)} variance between PMS status (${folio.folioStatus}) and OTA (${line.bookingStatus}).`,
          evidence: {
            confirmationId: line.externalConfirmationId,
            folioNumber: folio.folioNumber,
            otaBookingStatus: line.bookingStatus,
            pmsFolioStatus: folio.folioStatus,
            folioChargesUsd: formatMillicentsToUsdOrNoData(folioTotalCharges),
            otaNetPayoutUsd: formatMillicentsToUsdOrNoData(line.netPayoutMillicents),
            otaCommissionUsd: formatMillicentsToUsdOrNoData(line.commissionMillicents)
          }
        });
        lineIssueCount++;
      }
    }

    // 2. Virtual Credit Card (VCC) Uncharged / Partial Charge Check
    const isVccBooking =
      line.paymentRail === "OTA_VIRTUAL_CARD" || folio.paymentMethod === "OTA_VIRTUAL_CARD";
    if (isVccBooking && line.netPayoutMillicents > 0n && !isNoShowEvent && !isCancelEvent) {
      const collectedOnFolio = folio.paymentsCollectedMillicents;
      if (collectedOnFolio === 0n) {
        items.push({
          vertical: "HOTEL",
          provider: line.provider,
          businessDate: line.businessDate,
          referenceId: line.externalConfirmationId,
          classification: "UNCHARGED_VCC",
          severity: "CRITICAL",
          expectedMillicents: line.netPayoutMillicents,
          actualMillicents: 0n,
          varianceMillicents: line.netPayoutMillicents,
          contractedRateBps: contractedBps,
          actualRateBps: line.commissionRateBps,
          summaryText: `Uncharged ${line.provider} Virtual Card (${line.vccLast4 ? `••••${line.vccLast4}` : "VCC"}) on ${line.externalConfirmationId} (Folio ${folio.folioNumber}): ${formatMillicentsToUsdOrNoData(line.netPayoutMillicents)} authorized, $0.00 collected on PMS folio.`,
          evidence: {
            confirmationId: line.externalConfirmationId,
            folioNumber: folio.folioNumber,
            reservationId: folio.reservationId,
            vccLast4: line.vccLast4,
            vccAuthorizedUsd: formatMillicentsToUsdOrNoData(line.netPayoutMillicents),
            folioPaymentsCollectedUsd: formatMillicentsToUsdOrNoData(collectedOnFolio),
            folioOpenBalanceUsd: formatMillicentsToUsdOrNoData(folio.balanceMillicents)
          }
        });
        lineIssueCount++;
      } else if (collectedOnFolio + PENNY_TOLERANCE_MC < line.netPayoutMillicents) {
        const shortfall = line.netPayoutMillicents - collectedOnFolio;
        items.push({
          vertical: "HOTEL",
          provider: line.provider,
          businessDate: line.businessDate,
          referenceId: line.externalConfirmationId,
          classification: "PARTIAL_VCC_CHARGE",
          severity: "WARN",
          expectedMillicents: line.netPayoutMillicents,
          actualMillicents: collectedOnFolio,
          varianceMillicents: shortfall,
          contractedRateBps: contractedBps,
          actualRateBps: line.commissionRateBps,
          summaryText: `Partial ${line.provider} VCC charge on ${line.externalConfirmationId} (Folio ${folio.folioNumber}): collected ${formatMillicentsToUsdOrNoData(collectedOnFolio)} of ${formatMillicentsToUsdOrNoData(line.netPayoutMillicents)} authorized (${formatMillicentsToUsdOrNoData(shortfall)} remaining).`,
          evidence: {
            confirmationId: line.externalConfirmationId,
            folioNumber: folio.folioNumber,
            vccLast4: line.vccLast4,
            vccAuthorizedUsd: formatMillicentsToUsdOrNoData(line.netPayoutMillicents),
            folioPaymentsCollectedUsd: formatMillicentsToUsdOrNoData(collectedOnFolio),
            uncollectedShortfallUsd: formatMillicentsToUsdOrNoData(shortfall)
          }
        });
        lineIssueCount++;
      }
    }

    // 3. Commission Rate Creep Check (expected vs contracted bps)
    if (
      line.grossBookingMillicents > 0n &&
      line.commissionRateBps !== null &&
      line.commissionRateBps > contractedBps + toleranceBps
    ) {
      const expectedComm = applyBpsHalfEven(
        line.grossBookingMillicents,
        contractedBps
      );
      const overcharge = line.commissionMillicents - expectedComm;
      if (overcharge > 0n) {
        items.push({
          vertical: "HOTEL",
          provider: line.provider,
          businessDate: line.businessDate,
          referenceId: line.externalConfirmationId,
          classification: "COMMISSION_CREEP",
          severity:
            overcharge >= 500_000n || line.commissionRateBps - contractedBps >= 100
              ? "CRITICAL"
              : "WARN",
          expectedMillicents: expectedComm,
          actualMillicents: line.commissionMillicents,
          varianceMillicents: overcharge,
          contractedRateBps: contractedBps,
          actualRateBps: line.commissionRateBps,
          summaryText: `${line.provider} commission creep on ${line.externalConfirmationId} (Folio ${folio.folioNumber}): charged ${formatBpsPercentOrNoData(line.commissionRateBps, { decimals: 2 })} vs ${formatBpsPercentOrNoData(contractedBps, { decimals: 2 })} contracted (+${formatMillicentsToUsdOrNoData(overcharge)} overcharge).`,
          evidence: {
            confirmationId: line.externalConfirmationId,
            folioNumber: folio.folioNumber,
            reservationId: folio.reservationId,
            contractedRatePct: formatBpsPercentOrNoData(contractedBps, { decimals: 2 }),
            actualRatePct: formatBpsPercentOrNoData(line.commissionRateBps, { decimals: 2 }),
            grossBookingUsd: formatMillicentsToUsdOrNoData(line.grossBookingMillicents),
            expectedCommissionUsd: formatMillicentsToUsdOrNoData(expectedComm),
            actualCommissionUsd: formatMillicentsToUsdOrNoData(line.commissionMillicents),
            overchargeUsd: formatMillicentsToUsdOrNoData(overcharge)
          }
        });
        lineIssueCount++;
      }
    }

    // 4. Clean Match when zero discrepancies were found for this reservation
    if (lineIssueCount === 0) {
      items.push({
        vertical: "HOTEL",
        provider: line.provider,
        businessDate: line.businessDate,
        referenceId: line.externalConfirmationId,
        classification: "CLEAN_MATCH",
        severity: "INFO",
        expectedMillicents: line.netPayoutMillicents,
        actualMillicents: isVccBooking ? folio.paymentsCollectedMillicents : line.netPayoutMillicents,
        varianceMillicents: 0n,
        contractedRateBps: contractedBps,
        actualRateBps: line.commissionRateBps,
        summaryText: `Clean match on ${line.externalConfirmationId} (Folio ${folio.folioNumber}): ${formatMillicentsToUsdOrNoData(line.netPayoutMillicents)} net payout reconciled at ${formatBpsPercentOrNoData(line.commissionRateBps, { decimals: 2 })} commission.`,
        evidence: {
          confirmationId: line.externalConfirmationId,
          folioNumber: folio.folioNumber,
          reservationId: folio.reservationId,
          paymentRail: line.paymentRail,
          grossBookingUsd: formatMillicentsToUsdOrNoData(line.grossBookingMillicents),
          commissionUsd: formatMillicentsToUsdOrNoData(line.commissionMillicents),
          netPayoutUsd: formatMillicentsToUsdOrNoData(line.netPayoutMillicents),
          folioPaymentsCollectedUsd: formatMillicentsToUsdOrNoData(folio.paymentsCollectedMillicents)
        }
      });
    }
  }

  // 5. Unmatched PMS Folios in the statement date window (NEVER silently dropped!)
  for (const folio of params.folios) {
    if (matchedFolioIds.has(folio.id)) continue;
    if (
      folio.businessDate < params.statementPeriodStart ||
      folio.businessDate > params.statementPeriodEnd
    ) {
      continue;
    }
    const folioOtaProvider = mapFolioChannelToOtaProvider(folio.bookingChannel);
    const isOtaFolio =
      folioOtaProvider !== null || folio.paymentMethod === "OTA_VIRTUAL_CARD";
    if (!isOtaFolio) continue;
    if (folioOtaProvider && !providersInStatement.has(folioOtaProvider)) continue;

    const folioTotalCharges =
      folio.roomChargesMillicents +
      folio.taxChargesMillicents +
      folio.feeChargesMillicents +
      folio.otherChargesMillicents;
    const referenceId = folio.externalOtaConfirmation || folio.folioNumber;

    items.push({
      vertical: "HOTEL",
      provider: folioOtaProvider ?? "OTA_UNSPECIFIED",
      businessDate: folio.businessDate,
      referenceId,
      classification: "UNMATCHED_FOLIO",
      severity:
        folio.paymentMethod === "OTA_VIRTUAL_CARD" || folio.balanceMillicents > 0n
          ? "CRITICAL"
          : "WARN",
      expectedMillicents: folioTotalCharges,
      actualMillicents: 0n,
      varianceMillicents: folioTotalCharges,
      contractedRateBps: folioOtaProvider
        ? (params.contractedCommissionBpsByProvider?.[folioOtaProvider] ??
            DEFAULT_OTA_CONTRACTED_COMMISSION_BPS[folioOtaProvider])
        : null,
      actualRateBps: null,
      summaryText: `Unmatched PMS folio ${folio.folioNumber} (${folio.bookingChannel}, ${formatMillicentsToUsdOrNoData(folioTotalCharges)} charges) did not appear on the imported OTA statement.`,
      evidence: {
        folioId: folio.id,
        folioNumber: folio.folioNumber,
        reservationId: folio.reservationId,
        externalOtaConfirmation: folio.externalOtaConfirmation,
        bookingChannel: folio.bookingChannel,
        folioStatus: folio.folioStatus,
        paymentMethod: folio.paymentMethod,
        folioChargesUsd: formatMillicentsToUsdOrNoData(folioTotalCharges),
        folioBalanceUsd: formatMillicentsToUsdOrNoData(folio.balanceMillicents)
      }
    });
  }

  const mismatchesOnly = items.filter((i) => i.classification !== "CLEAN_MATCH");
  const totalLeakageMillicents = mismatchesOnly.reduce(
    (acc, item) => acc + (item.varianceMillicents > 0n ? item.varianceMillicents : -item.varianceMillicents),
    0n
  );

  return {
    items,
    mismatchesOnly,
    cleanMatchesCount: items.filter((i) => i.classification === "CLEAN_MATCH").length,
    unmatchedPayoutCount: items.filter((i) => i.classification === "UNMATCHED_PAYOUT_LINE").length,
    unmatchedFolioCount: items.filter((i) => i.classification === "UNMATCHED_FOLIO").length,
    totalLeakageMillicents,
    otaCommissionsByDate,
    matchedFolioIdByConfirmation
  };
}
