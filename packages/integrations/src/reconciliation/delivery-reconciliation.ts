/**
 * CashCall v2.0 — Phase 4 Restaurant 3PD Delivery & Marketplace Sales-Tax Reconciliation Engine.
 *
 * File-first CSV connector behind `DeliveryPayoutConnector` covering:
 *   - DoorDash
 *   - Uber Eats
 *   - Grubhub
 *
 * Matches aggregated daily delivery payouts against POS `delivery_channel_daily_sales`
 * to detect:
 *   - COMMISSION_CREEP (above contracted commission bps, round half-even)
 *   - WITHHELD_REFUND (customer error charges / withheld refund clawbacks)
 *   - TAX_DISCREPANCY (marketplace sales-tax discrepancy vs store tax rate / POS tax)
 *   - GROSS_SALES_MISMATCH (delivery statement gross vs POS channel gross)
 *   - UNMATCHED_PAYOUT_LINE & UNMATCHED_POS_CHANNEL_DAY (NEVER silently dropped)
 *   - CLEAN_MATCH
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
  parseStrictNonNegativeInt,
  parseStrictPmsMoneyMillicents,
  sanitizePmsText,
  summarizePayloadShape
} from "../pms/types.js";
import type {
  DeliveryChannel,
  DeliveryPayoutConnector,
  DeliveryStatementParseOutcome,
  NormalizedDeliveryPayoutLine,
  PayoutMismatchItem,
  PosDeliveryChannelDay
} from "./types.js";

export const DEFAULT_DELIVERY_CONTRACTED_COMMISSION_BPS: Readonly<Record<DeliveryChannel, number>> = {
  DOORDASH: 2500, // 25.00%
  UBER_EATS: 2500, // 25.00%
  GRUBHUB: 2500 // 25.00%
};

const DEFAULT_GROSS_TOLERANCE_MC = 5n * MILLICENTS_PER_CENT; // ±$0.05
const DEFAULT_TAX_TOLERANCE_MC = 5n * MILLICENTS_PER_CENT; // ±$0.05

export function normalizeDeliveryChannelLabel(
  raw: string,
  fallback: DeliveryChannel
): DeliveryChannel {
  const s = raw.trim().toUpperCase().replace(/[\s-]+/g, "_");
  if (s.includes("DOORDASH") || s === "DD") return "DOORDASH";
  if (s.includes("UBER")) return "UBER_EATS";
  if (s.includes("GRUBHUB") || s.includes("SEAMLESS") || s === "GH") return "GRUBHUB";
  return fallback;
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

function isTotalRow(row: Record<string, string>, dateCol: string, batchCol: string | null): boolean {
  const d = (row[dateCol] ?? "").trim().toUpperCase();
  const b = batchCol ? (row[batchCol] ?? "").trim().toUpperCase() : "";
  return d === "TOTAL" || d === "STATEMENT TOTAL" || b === "TOTAL" || b === "STATEMENT TOTAL";
}

function absBigInt(v: bigint): bigint {
  return v < 0n ? -v : v;
}

function applyBpsHalfEven(amountMillicents: bigint, bps: number): bigint {
  return divRoundHalfEven(amountMillicents * BigInt(bps), 10_000n) ?? 0n;
}

/**
 * File-first CSV Connector for DoorDash, Uber Eats, and Grubhub payout statements.
 * Enforces exact per-line arithmetic AND exact statement-level reconciliation (`0n` diff).
 */
export const csvDeliveryPayoutConnector: DeliveryPayoutConnector = {
  supportedChannels: ["DOORDASH", "UBER_EATS", "GRUBHUB"],
  supportedFormats: ["CSV"],

  parseStatement(params): DeliveryStatementParseOutcome {
    const fileSha256 = computeContentSha256(params.content);

    if (params.format !== "CSV") {
      return {
        ok: false,
        provider: params.defaultChannel,
        sourceFormat: params.format,
        fileSha256,
        rejectionCode: "UNSUPPORTED_FORMAT",
        rejectionReason: `Format ${params.format} is not supported by the CSV delivery payout connector.`,
        providerReportedTotalMillicents: null,
        computedTotalMillicents: null,
        payloadShape: { _format: params.format }
      };
    }

    const csv = parseStrictCsv(params.content);
    if (!csv.ok) {
      return {
        ok: false,
        provider: params.defaultChannel,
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

    const dateCol = findHeader(headers, ["Business Date", "Order Date", "Payout Date", "Date"]);
    const grossCol = findHeader(headers, ["Gross Sales", "Subtotal", "Food Sales", "Gross"]);
    const commCol = findHeader(headers, ["Commission", "Marketplace Commission", "Platform Fee"]);
    const netCol = findHeader(headers, ["Net Payout", "Net Total", "Payout Amount", "Net"]);

    const missing: string[] = [];
    if (!dateCol) missing.push("Business Date");
    if (!grossCol) missing.push("Gross Sales");
    if (!commCol) missing.push("Commission");
    if (!netCol) missing.push("Net Payout");

    if (missing.length > 0) {
      return {
        ok: false,
        provider: params.defaultChannel,
        sourceFormat: params.format,
        fileSha256,
        rejectionCode: "MISSING_REQUIRED_COLUMNS",
        rejectionReason: `Delivery payout CSV is missing required column(s): ${missing.join(", ")}.`,
        providerReportedTotalMillicents: null,
        computedTotalMillicents: null,
        payloadShape: sampleShape
      };
    }

    const channelCol = findHeader(headers, ["Channel", "Platform", "Provider"]);
    const batchCol = findHeader(headers, ["Payout Batch ID", "Batch ID", "Statement ID", "Payout ID"]);
    const ordersCol = findHeader(headers, ["Order Count", "Orders"]);
    const taxCol = findHeader(headers, ["Marketplace Tax", "Sales Tax", "Tax Collected", "Tax"]);
    const taxRemittedCol = findHeader(headers, [
      "Tax Remitted By Platform",
      "Marketplace Facilitator Tax",
      "Platform Remits Tax"
    ]);
    const promoCol = findHeader(headers, ["Promo Discount", "Marketing", "Promotions", "Promo"]);
    const refundCol = findHeader(headers, [
      "Withheld Refunds",
      "Error Charges",
      "Customer Refunds",
      "Refund Deductions",
      "Refunds"
    ]);
    const adjCol = findHeader(headers, ["Adjustments", "Adjustment", "Other Adjustments"]);

    const lines: NormalizedDeliveryPayoutLine[] = [];
    let footerGross: bigint | null = null;
    let footerCommission: bigint | null = null;
    let footerTax: bigint | null = null;
    let footerRefunds: bigint | null = null;
    let footerNet: bigint | null = null;

    let computedGross = 0n;
    let computedCommission = 0n;
    let computedTax = 0n;
    let computedRefunds = 0n;
    let computedNet = 0n;

    for (let idx = 0; idx < rows.length; idx++) {
      const row = rows[idx]!;
      const rowNum = idx + 2;

      if (isTotalRow(row, dateCol!, batchCol)) {
        const g = parseStrictPmsMoneyMillicents(row[grossCol!] ?? "");
        const c = parseStrictPmsMoneyMillicents(row[commCol!] ?? "");
        const n = parseStrictPmsMoneyMillicents(row[netCol!] ?? "");
        const t = taxCol && (row[taxCol] ?? "").trim() !== ""
          ? parseStrictPmsMoneyMillicents(row[taxCol] ?? "")
          : 0n;
        const rf = refundCol && (row[refundCol] ?? "").trim() !== ""
          ? parseStrictPmsMoneyMillicents(row[refundCol] ?? "")
          : 0n;
        if (g === null || c === null || n === null || t === null || rf === null) {
          return {
            ok: false,
            provider: params.defaultChannel,
            sourceFormat: params.format,
            fileSha256,
            rejectionCode: "INVALID_ROW_DATA",
            rejectionReason: `Delivery statement TOTAL row (line ${rowNum}) has invalid monetary totals.`,
            providerReportedTotalMillicents: null,
            computedTotalMillicents: null,
            payloadShape: summarizePayloadShape(row)
          };
        }
        footerGross = g;
        footerCommission = c;
        footerTax = t;
        footerRefunds = rf;
        footerNet = n;
        continue;
      }

      const businessDate = parsePmsBusinessDate(row[dateCol!] ?? "");
      const grossMc = parseStrictPmsMoneyMillicents(row[grossCol!] ?? "");
      const commMc = parseStrictPmsMoneyMillicents(row[commCol!] ?? "");
      const netMc = parseStrictPmsMoneyMillicents(row[netCol!] ?? "");

      if (!businessDate || grossMc === null || commMc === null || netMc === null) {
        return {
          ok: false,
          provider: params.defaultChannel,
          sourceFormat: params.format,
          fileSha256,
          rejectionCode: "INVALID_ROW_DATA",
          rejectionReason: `Row ${rowNum} has invalid date, gross sales, commission, or net payout.`,
          providerReportedTotalMillicents: null,
          computedTotalMillicents: null,
          payloadShape: summarizePayloadShape(row)
        };
      }

      const taxMc =
        taxCol && (row[taxCol] ?? "").trim() !== ""
          ? parseStrictPmsMoneyMillicents(row[taxCol] ?? "")
          : 0n;
      const promoMc =
        promoCol && (row[promoCol] ?? "").trim() !== ""
          ? parseStrictPmsMoneyMillicents(row[promoCol] ?? "")
          : 0n;
      const refundMc =
        refundCol && (row[refundCol] ?? "").trim() !== ""
          ? parseStrictPmsMoneyMillicents(row[refundCol] ?? "")
          : 0n;
      const adjMc =
        adjCol && (row[adjCol] ?? "").trim() !== ""
          ? parseStrictPmsMoneyMillicents(row[adjCol] ?? "")
          : 0n;
      const orders =
        ordersCol && (row[ordersCol] ?? "").trim() !== ""
          ? parseStrictNonNegativeInt(row[ordersCol] ?? "")
          : 0;

      if (taxMc === null || promoMc === null || refundMc === null || adjMc === null || orders === null) {
        return {
          ok: false,
          provider: params.defaultChannel,
          sourceFormat: params.format,
          fileSha256,
          rejectionCode: "INVALID_ROW_DATA",
          rejectionReason: `Row ${rowNum} contains invalid tax, promo, refund, adjustment, or order count.`,
          providerReportedTotalMillicents: null,
          computedTotalMillicents: null,
          payloadShape: summarizePayloadShape(row)
        };
      }

      // Marketplace-facilitator model: default YES (platform remits tax directly, so tax is NOT added to net payout).
      // If NO (merchant remits tax), net payout includes tax collected.
      const remitsRaw = taxRemittedCol ? (row[taxRemittedCol] ?? "").trim().toUpperCase() : "YES";
      const platformRemitsTax = !(remitsRaw === "NO" || remitsRaw === "FALSE" || remitsRaw === "0");

      const expectedNet =
        grossMc +
        (platformRemitsTax ? 0n : taxMc) -
        commMc -
        promoMc -
        refundMc +
        adjMc;

      if (expectedNet !== netMc) {
        return {
          ok: false,
          provider: params.defaultChannel,
          sourceFormat: params.format,
          fileSha256,
          rejectionCode: "LINE_ARITHMETIC_MISMATCH",
          rejectionReason: `Row ${rowNum} (${businessDate}) fails delivery line arithmetic: expected net ${formatMillicentsToUsdOrNoData(expectedNet)} !== stated net ${formatMillicentsToUsdOrNoData(netMc)}.`,
          providerReportedTotalMillicents: netMc,
          computedTotalMillicents: expectedNet,
          payloadShape: summarizePayloadShape(row)
        };
      }

      const lineChannel = channelCol
        ? normalizeDeliveryChannelLabel(row[channelCol] ?? "", params.defaultChannel)
        : params.defaultChannel;

      const batchId =
        batchCol && (row[batchCol] ?? "").trim()
          ? sanitizePmsText(row[batchCol]!, 80)
          : `${lineChannel}-${businessDate}`;

      lines.push({
        channel: lineChannel,
        businessDate,
        payoutBatchId: batchId,
        orderCount: orders,
        grossSalesMillicents: grossMc,
        marketplaceTaxMillicents: taxMc,
        commissionMillicents: commMc,
        commissionRateBps: grossMc > 0n ? computeRatioBpsOrNull(commMc, grossMc) : null,
        promoDiscountMillicents: promoMc,
        withheldRefundsMillicents: refundMc,
        adjustmentsMillicents: adjMc,
        netPayoutMillicents: netMc
      });

      computedGross += grossMc;
      computedCommission += commMc;
      computedTax += taxMc;
      computedRefunds += refundMc;
      computedNet += netMc;
    }

    if (lines.length === 0) {
      return {
        ok: false,
        provider: params.defaultChannel,
        sourceFormat: params.format,
        fileSha256,
        rejectionCode: "EMPTY_FILE",
        rejectionReason: "Delivery payout statement contains zero payout rows.",
        providerReportedTotalMillicents: footerNet ?? params.statedTotalNetMillicents ?? null,
        computedTotalMillicents: 0n,
        payloadShape: sampleShape
      };
    }

    const reportedGross = params.statedTotalGrossMillicents ?? footerGross ?? computedGross;
    const reportedCommission = footerCommission ?? computedCommission;
    const reportedTax = footerTax ?? computedTax;
    const reportedRefunds = footerRefunds ?? computedRefunds;
    const reportedNet = params.statedTotalNetMillicents ?? footerNet ?? computedNet;

    if (
      computedGross !== reportedGross ||
      computedCommission !== reportedCommission ||
      computedNet !== reportedNet
    ) {
      return {
        ok: false,
        provider: params.defaultChannel,
        sourceFormat: params.format,
        fileSha256,
        rejectionCode: "TOTAL_RECONCILIATION_MISMATCH",
        rejectionReason: `Delivery statement totals do not reconcile: computed net ${formatMillicentsToUsdOrNoData(computedNet)} vs stated ${formatMillicentsToUsdOrNoData(reportedNet)}.`,
        providerReportedTotalMillicents: reportedNet,
        computedTotalMillicents: computedNet,
        payloadShape: sampleShape
      };
    }

    const dates = lines.map((l) => l.businessDate).sort();
    return {
      ok: true,
      channel: params.defaultChannel,
      sourceFormat: params.format,
      fileSha256,
      statementPeriodStart: dates[0]!,
      statementPeriodEnd: dates[dates.length - 1]!,
      lines,
      providerReportedGrossMillicents: reportedGross,
      providerReportedCommissionMillicents: reportedCommission,
      providerReportedTaxMillicents: reportedTax,
      providerReportedRefundsMillicents: reportedRefunds,
      providerReportedNetMillicents: reportedNet,
      computedGrossMillicents: computedGross,
      computedNetMillicents: computedNet,
      reconciliationDiffMillicents: 0n,
      payloadShape: sampleShape
    };
  }
};

export interface DeliveryReconciliationResult {
  readonly items: readonly PayoutMismatchItem[];
  readonly mismatchesOnly: readonly PayoutMismatchItem[];
  readonly cleanMatchesCount: number;
  readonly unmatchedPayoutCount: number;
  readonly unmatchedPosCount: number;
  readonly totalLeakageMillicents: bigint;
}

/**
 * Pure, deterministic Restaurant 3PD Delivery & Marketplace Sales-Tax Reconciliation Engine.
 *
 * Aggregates delivery payout lines by `(businessDate, channel)` and cross-checks against
 * POS `delivery_channel_daily_sales` + store `salesTaxBps` to detect:
 *   - `GROSS_SALES_MISMATCH`
 *   - `COMMISSION_CREEP`
 *   - `WITHHELD_REFUND`
 *   - `TAX_DISCREPANCY`
 *   - `UNMATCHED_PAYOUT_LINE` & `UNMATCHED_POS_CHANNEL_DAY` (NEVER silently dropped)
 *   - `CLEAN_MATCH`
 */
export function reconcileDeliveryPayoutAgainstPos(params: {
  readonly statementPeriodStart: string;
  readonly statementPeriodEnd: string;
  readonly lines: readonly NormalizedDeliveryPayoutLine[];
  readonly posChannelDays: readonly PosDeliveryChannelDay[];
  readonly locationSalesTaxBps: number;
  readonly contractedCommissionBpsByChannel?: Partial<Record<DeliveryChannel, number>>;
  readonly commissionToleranceBps?: number;
  readonly grossToleranceMillicents?: bigint;
  readonly taxToleranceMillicents?: bigint;
}): DeliveryReconciliationResult {
  const commTolBps = params.commissionToleranceBps ?? 5;
  const grossTol = params.grossToleranceMillicents ?? DEFAULT_GROSS_TOLERANCE_MC;
  const taxTol = params.taxToleranceMillicents ?? DEFAULT_TAX_TOLERANCE_MC;

  // 1. Aggregate payout lines by (businessDate, channel) — sum underlying amounts, never average percentages!
  interface AggregatedDay {
    businessDate: string;
    channel: DeliveryChannel;
    batchIds: string[];
    orderCount: number;
    grossMc: bigint;
    taxMc: bigint;
    commMc: bigint;
    promoMc: bigint;
    refundMc: bigint;
    adjMc: bigint;
    netMc: bigint;
  }

  const payoutByKey = new Map<string, AggregatedDay>();
  const channelsInStatement = new Set<DeliveryChannel>();

  for (const line of params.lines) {
    channelsInStatement.add(line.channel);
    const key = `${line.businessDate}|${line.channel}`;
    const cur = payoutByKey.get(key) ?? {
      businessDate: line.businessDate,
      channel: line.channel,
      batchIds: [],
      orderCount: 0,
      grossMc: 0n,
      taxMc: 0n,
      commMc: 0n,
      promoMc: 0n,
      refundMc: 0n,
      adjMc: 0n,
      netMc: 0n
    };
    cur.batchIds.push(line.payoutBatchId);
    cur.orderCount += line.orderCount;
    cur.grossMc += line.grossSalesMillicents;
    cur.taxMc += line.marketplaceTaxMillicents;
    cur.commMc += line.commissionMillicents;
    cur.promoMc += line.promoDiscountMillicents;
    cur.refundMc += line.withheldRefundsMillicents;
    cur.adjMc += line.adjustmentsMillicents;
    cur.netMc += line.netPayoutMillicents;
    payoutByKey.set(key, cur);
  }

  const posByKey = new Map<string, PosDeliveryChannelDay>();
  for (const pos of params.posChannelDays) {
    posByKey.set(`${pos.businessDate}|${pos.channel}`, pos);
  }

  const items: PayoutMismatchItem[] = [];
  const matchedPosKeys = new Set<string>();

  for (const [key, day] of [...payoutByKey.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const pos = posByKey.get(key);
    const contractedBps =
      params.contractedCommissionBpsByChannel?.[day.channel] ??
      DEFAULT_DELIVERY_CONTRACTED_COMMISSION_BPS[day.channel];
    const actualCommBps = day.grossMc > 0n ? computeRatioBpsOrNull(day.commMc, day.grossMc) : null;
    const referenceId = `${day.channel}-${day.businessDate}`;
    const batchesJoined = day.batchIds.join(",");

    let issuesOnDay = 0;

    if (!pos) {
      items.push({
        vertical: "RESTAURANT",
        provider: day.channel,
        businessDate: day.businessDate,
        referenceId,
        classification: "UNMATCHED_PAYOUT_LINE",
        severity: "WARN",
        expectedMillicents: 0n,
        actualMillicents: day.grossMc,
        varianceMillicents: day.grossMc,
        contractedRateBps: contractedBps,
        actualRateBps: actualCommBps,
        summaryText: `${day.channel} payout on ${day.businessDate} (${formatMillicentsToUsdOrNoData(day.grossMc)} gross, ${formatMillicentsToUsdOrNoData(day.netMc)} net) has no matching POS channel sales record.`,
        evidence: {
          channel: day.channel,
          businessDate: day.businessDate,
          payoutBatchIds: batchesJoined,
          payoutGrossUsd: formatMillicentsToUsdOrNoData(day.grossMc),
          payoutNetUsd: formatMillicentsToUsdOrNoData(day.netMc),
          orderCount: day.orderCount
        }
      });
      issuesOnDay++;
    } else {
      matchedPosKeys.add(key);
      // 1. Gross sales comparison against POS channel sales
      const grossDiff = pos.posGrossSalesMillicents - day.grossMc;
      if (absBigInt(grossDiff) > grossTol) {
        items.push({
          vertical: "RESTAURANT",
          provider: day.channel,
          businessDate: day.businessDate,
          referenceId,
          classification: "GROSS_SALES_MISMATCH",
          severity: absBigInt(grossDiff) >= 2_500_000n ? "CRITICAL" : "WARN",
          expectedMillicents: pos.posGrossSalesMillicents,
          actualMillicents: day.grossMc,
          varianceMillicents: grossDiff,
          contractedRateBps: contractedBps,
          actualRateBps: actualCommBps,
          summaryText: `${day.channel} gross sales mismatch on ${day.businessDate}: POS recorded ${formatMillicentsToUsdOrNoData(pos.posGrossSalesMillicents)}, payout statement reported ${formatMillicentsToUsdOrNoData(day.grossMc)} (diff ${formatMillicentsToUsdOrNoData(grossDiff)}).`,
          evidence: {
            channel: day.channel,
            businessDate: day.businessDate,
            payoutBatchIds: batchesJoined,
            posGrossUsd: formatMillicentsToUsdOrNoData(pos.posGrossSalesMillicents),
            statementGrossUsd: formatMillicentsToUsdOrNoData(day.grossMc),
            varianceUsd: formatMillicentsToUsdOrNoData(grossDiff)
          }
        });
        issuesOnDay++;
      }
    }

    // 2. Commission Creep above contracted delivery rate
    if (
      day.grossMc > 0n &&
      actualCommBps !== null &&
      actualCommBps > contractedBps + commTolBps
    ) {
      const expectedComm = applyBpsHalfEven(day.grossMc, contractedBps);
      const overcharge = day.commMc - expectedComm;
      if (overcharge > 0n) {
        items.push({
          vertical: "RESTAURANT",
          provider: day.channel,
          businessDate: day.businessDate,
          referenceId,
          classification: "COMMISSION_CREEP",
          severity:
            overcharge >= 1_000_000n || actualCommBps - contractedBps >= 100
              ? "CRITICAL"
              : "WARN",
          expectedMillicents: expectedComm,
          actualMillicents: day.commMc,
          varianceMillicents: overcharge,
          contractedRateBps: contractedBps,
          actualRateBps: actualCommBps,
          summaryText: `${day.channel} commission overcharge on ${day.businessDate}: charged ${formatBpsPercentOrNoData(actualCommBps, { decimals: 2 })} vs ${formatBpsPercentOrNoData(contractedBps, { decimals: 2 })} contracted (+${formatMillicentsToUsdOrNoData(overcharge)}).`,
          evidence: {
            channel: day.channel,
            businessDate: day.businessDate,
            payoutBatchIds: batchesJoined,
            contractedRatePct: formatBpsPercentOrNoData(contractedBps, { decimals: 2 }),
            actualRatePct: formatBpsPercentOrNoData(actualCommBps, { decimals: 2 }),
            grossSalesUsd: formatMillicentsToUsdOrNoData(day.grossMc),
            expectedCommissionUsd: formatMillicentsToUsdOrNoData(expectedComm),
            actualCommissionUsd: formatMillicentsToUsdOrNoData(day.commMc),
            overchargeUsd: formatMillicentsToUsdOrNoData(overcharge)
          }
        });
        issuesOnDay++;
      }
    }

    // 3. Withheld Customer Refunds / Error Chargebacks
    if (day.refundMc > 0n) {
      items.push({
        vertical: "RESTAURANT",
        provider: day.channel,
        businessDate: day.businessDate,
        referenceId,
        classification: "WITHHELD_REFUND",
        severity: day.refundMc >= 2_000_000n ? "CRITICAL" : "WARN",
        expectedMillicents: 0n,
        actualMillicents: day.refundMc,
        varianceMillicents: day.refundMc,
        contractedRateBps: contractedBps,
        actualRateBps: actualCommBps,
        summaryText: `${day.channel} withheld ${formatMillicentsToUsdOrNoData(day.refundMc)} in error charges / customer refunds on ${day.businessDate} (batch ${batchesJoined}).`,
        evidence: {
          channel: day.channel,
          businessDate: day.businessDate,
          payoutBatchIds: batchesJoined,
          withheldRefundsUsd: formatMillicentsToUsdOrNoData(day.refundMc),
          grossSalesUsd: formatMillicentsToUsdOrNoData(day.grossMc),
          netPayoutUsd: formatMillicentsToUsdOrNoData(day.netMc)
        }
      });
      issuesOnDay++;
    }

    // 4. Marketplace Sales-Tax Discrepancy Check
    if (day.grossMc > 0n && params.locationSalesTaxBps > 0) {
      const expectedTax =
        pos && pos.posSalesTaxMillicents !== null
          ? pos.posSalesTaxMillicents
          : applyBpsHalfEven(day.grossMc, params.locationSalesTaxBps);
      const taxDiff = expectedTax - day.taxMc;
      if (absBigInt(taxDiff) > taxTol) {
        const actualTaxBps = computeRatioBpsOrNull(day.taxMc, day.grossMc);
        items.push({
          vertical: "RESTAURANT",
          provider: day.channel,
          businessDate: day.businessDate,
          referenceId,
          classification: "TAX_DISCREPANCY",
          severity: absBigInt(taxDiff) >= 1_000_000n ? "CRITICAL" : "WARN",
          expectedMillicents: expectedTax,
          actualMillicents: day.taxMc,
          varianceMillicents: taxDiff,
          contractedRateBps: params.locationSalesTaxBps,
          actualRateBps: actualTaxBps,
          summaryText: `${day.channel} marketplace sales-tax discrepancy on ${day.businessDate}: expected ${formatMillicentsToUsdOrNoData(expectedTax)} (${formatBpsPercentOrNoData(params.locationSalesTaxBps, { decimals: 2 })}), statement shows ${formatMillicentsToUsdOrNoData(day.taxMc)} (diff ${formatMillicentsToUsdOrNoData(taxDiff)}).`,
          evidence: {
            channel: day.channel,
            businessDate: day.businessDate,
            payoutBatchIds: batchesJoined,
            expectedTaxRatePct: formatBpsPercentOrNoData(params.locationSalesTaxBps, { decimals: 2 }),
            actualTaxRatePct: formatBpsPercentOrNoData(actualTaxBps, { decimals: 2 }),
            expectedTaxUsd: formatMillicentsToUsdOrNoData(expectedTax),
            actualMarketplaceTaxUsd: formatMillicentsToUsdOrNoData(day.taxMc),
            taxVarianceUsd: formatMillicentsToUsdOrNoData(taxDiff)
          }
        });
        issuesOnDay++;
      }
    }

    // 5. Clean Match when matched to POS with zero discrepancies
    if (pos && issuesOnDay === 0) {
      items.push({
        vertical: "RESTAURANT",
        provider: day.channel,
        businessDate: day.businessDate,
        referenceId,
        classification: "CLEAN_MATCH",
        severity: "INFO",
        expectedMillicents: day.netMc,
        actualMillicents: day.netMc,
        varianceMillicents: 0n,
        contractedRateBps: contractedBps,
        actualRateBps: actualCommBps,
        summaryText: `Clean match for ${day.channel} on ${day.businessDate}: ${formatMillicentsToUsdOrNoData(day.grossMc)} gross, ${formatBpsPercentOrNoData(actualCommBps, { decimals: 2 })} commission, ${formatMillicentsToUsdOrNoData(day.netMc)} net payout.`,
        evidence: {
          channel: day.channel,
          businessDate: day.businessDate,
          payoutBatchIds: batchesJoined,
          grossSalesUsd: formatMillicentsToUsdOrNoData(day.grossMc),
          commissionUsd: formatMillicentsToUsdOrNoData(day.commMc),
          marketplaceTaxUsd: formatMillicentsToUsdOrNoData(day.taxMc),
          netPayoutUsd: formatMillicentsToUsdOrNoData(day.netMc)
        }
      });
    }
  }

  // 6. Unmatched POS Delivery Days in statement window (NEVER silently dropped!)
  for (const pos of params.posChannelDays) {
    const key = `${pos.businessDate}|${pos.channel}`;
    if (matchedPosKeys.has(key)) continue;
    if (
      pos.businessDate < params.statementPeriodStart ||
      pos.businessDate > params.statementPeriodEnd
    ) {
      continue;
    }
    if (!channelsInStatement.has(pos.channel)) continue;
    if (pos.posGrossSalesMillicents === 0n) continue;

    items.push({
      vertical: "RESTAURANT",
      provider: pos.channel,
      businessDate: pos.businessDate,
      referenceId: `${pos.channel}-${pos.businessDate}`,
      classification: "UNMATCHED_POS_CHANNEL_DAY",
      severity: "CRITICAL",
      expectedMillicents: pos.posGrossSalesMillicents,
      actualMillicents: 0n,
      varianceMillicents: pos.posGrossSalesMillicents,
      contractedRateBps:
        params.contractedCommissionBpsByChannel?.[pos.channel] ??
        DEFAULT_DELIVERY_CONTRACTED_COMMISSION_BPS[pos.channel],
      actualRateBps: null,
      summaryText: `Missing ${pos.channel} payout for ${pos.businessDate}: POS recorded ${formatMillicentsToUsdOrNoData(pos.posGrossSalesMillicents)} in sales, but date is absent from imported payout statement.`,
      evidence: {
        channel: pos.channel,
        businessDate: pos.businessDate,
        posGrossUsd: formatMillicentsToUsdOrNoData(pos.posGrossSalesMillicents)
      }
    });
  }

  const mismatchesOnly = items.filter((i) => i.classification !== "CLEAN_MATCH");
  const totalLeakageMillicents = mismatchesOnly.reduce(
    (acc, item) => acc + absBigInt(item.varianceMillicents),
    0n
  );

  return {
    items,
    mismatchesOnly,
    cleanMatchesCount: items.filter((i) => i.classification === "CLEAN_MATCH").length,
    unmatchedPayoutCount: items.filter((i) => i.classification === "UNMATCHED_PAYOUT_LINE").length,
    unmatchedPosCount: items.filter((i) => i.classification === "UNMATCHED_POS_CHANNEL_DAY").length,
    totalLeakageMillicents
  };
}
