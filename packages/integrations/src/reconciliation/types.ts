/**
 * CashCall v2.0 — Phase 4 OTA & Delivery Payout Reconciliation Types & Interfaces.
 *
 * Engineering Rules enforced:
 *   - Integer minor units (BigInt millicents) end-to-end; ZERO floats.
 *   - Ratios stored as integer basis points (`null` on zero denominator).
 *   - File-first CSV/PDF ingestion behind unified connector interfaces so live
 *     provider API clients can drop in without altering reconciliation logic.
 *   - Every provider payload is validated against a strict schema; unrecognized
 *     shapes fail closed and log field names & types ONLY (never raw values).
 *   - Unmatched items (both payout lines and PMS folios / POS channel days) are
 *     explicitly emitted and NEVER silently dropped.
 */

export const OTA_PROVIDERS = [
  "EXPEDIA",
  "BOOKING_COM",
  "AIRBNB",
  "VRBO",
  "CARD_PROCESSOR"
] as const;

export type OtaProvider = (typeof OTA_PROVIDERS)[number];

export const DELIVERY_CHANNELS = [
  "DOORDASH",
  "UBER_EATS",
  "GRUBHUB"
] as const;

export type DeliveryChannel = (typeof DELIVERY_CHANNELS)[number];

export const PAYOUT_SOURCE_FORMATS = ["CSV", "PDF", "API"] as const;
export type PayoutSourceFormat = (typeof PAYOUT_SOURCE_FORMATS)[number];

export const RECONCILIATION_CLASSIFICATIONS = [
  "CLEAN_MATCH",
  "UNCHARGED_VCC",
  "PARTIAL_VCC_CHARGE",
  "COMMISSION_CREEP",
  "NOSHOW_DISPUTE",
  "CANCELLATION_DISPUTE",
  "WITHHELD_REFUND",
  "TAX_DISCREPANCY",
  "GROSS_SALES_MISMATCH",
  "UNMATCHED_PAYOUT_LINE",
  "UNMATCHED_FOLIO",
  "UNMATCHED_POS_CHANNEL_DAY"
] as const;

export type ReconciliationClassification =
  (typeof RECONCILIATION_CLASSIFICATIONS)[number];

export type ReconciliationSeverity = "INFO" | "WARN" | "CRITICAL";

export type PayoutRejectionCode =
  | "EMPTY_FILE"
  | "MALFORMED_FILE"
  | "UNSUPPORTED_FORMAT"
  | "MISSING_REQUIRED_COLUMNS"
  | "INVALID_ROW_DATA"
  | "LINE_ARITHMETIC_MISMATCH"
  | "TOTAL_RECONCILIATION_MISMATCH";

export type EvidencePrimitive = string | number | boolean | null;

export interface PayoutMismatchItem {
  readonly vertical: "HOTEL" | "RESTAURANT";
  readonly provider: string;
  readonly businessDate: string;
  readonly referenceId: string;
  readonly classification: ReconciliationClassification;
  readonly severity: ReconciliationSeverity;
  readonly expectedMillicents: bigint;
  readonly actualMillicents: bigint;
  /** Positive = leakage / overcharge / shortfall owed to operator (or signed tax/gross delta). */
  readonly varianceMillicents: bigint;
  readonly contractedRateBps: number | null;
  readonly actualRateBps: number | null;
  readonly summaryText: string;
  readonly evidence: Readonly<Record<string, EvidencePrimitive>>;
}

export type OtaBookingStatus = "STAYED" | "NO_SHOW" | "CANCELLED" | "ADJUSTMENT";
export type OtaPaymentRail = "OTA_VIRTUAL_CARD" | "BANK_PAYOUT" | "CARD_SETTLEMENT";

export interface NormalizedOtaPayoutLine {
  readonly provider: OtaProvider;
  readonly businessDate: string; // YYYY-MM-DD (checkout / stay business date)
  readonly externalConfirmationId: string;
  readonly reservationId: string | null;
  readonly guestName: string | null;
  readonly bookingStatus: OtaBookingStatus;
  readonly paymentRail: OtaPaymentRail;
  readonly vccLast4: string | null;
  readonly grossBookingMillicents: bigint;
  readonly commissionMillicents: bigint;
  readonly commissionRateBps: number | null;
  readonly taxRemittedByOtaMillicents: bigint;
  readonly adjustmentsMillicents: bigint;
  readonly netPayoutMillicents: bigint;
  readonly vccChargedMillicents: bigint;
}

export interface HotelFolioForReconciliation {
  readonly id: string;
  readonly businessDate: string;
  readonly folioNumber: string;
  readonly reservationId: string;
  readonly externalOtaConfirmation: string | null;
  readonly bookingChannel: string;
  readonly guestName: string | null;
  readonly folioStatus: "IN_HOUSE" | "CHECKED_OUT" | "NO_SHOW" | "CANCELLED" | "CITY_LEDGER";
  readonly paymentMethod: "CARD" | "OTA_VIRTUAL_CARD" | "CASH" | "DIRECT_BILL" | "OTHER";
  readonly roomChargesMillicents: bigint;
  readonly taxChargesMillicents: bigint;
  readonly feeChargesMillicents: bigint;
  readonly otherChargesMillicents: bigint;
  readonly paymentsCollectedMillicents: bigint;
  readonly balanceMillicents: bigint;
}

export interface OtaStatementParseSuccess {
  readonly ok: true;
  readonly provider: OtaProvider;
  readonly sourceFormat: PayoutSourceFormat;
  readonly fileSha256: string;
  readonly statementPeriodStart: string;
  readonly statementPeriodEnd: string;
  readonly lines: readonly NormalizedOtaPayoutLine[];
  readonly providerReportedGrossMillicents: bigint;
  readonly providerReportedCommissionMillicents: bigint;
  readonly providerReportedNetMillicents: bigint;
  readonly computedGrossMillicents: bigint;
  readonly computedCommissionMillicents: bigint;
  readonly computedNetMillicents: bigint;
  readonly reconciliationDiffMillicents: bigint;
  readonly payloadShape: Record<string, string>;
}

export interface PayoutParseFailure {
  readonly ok: false;
  readonly provider: string;
  readonly sourceFormat: PayoutSourceFormat;
  readonly fileSha256: string;
  readonly rejectionCode: PayoutRejectionCode;
  readonly rejectionReason: string;
  readonly providerReportedTotalMillicents: bigint | null;
  readonly computedTotalMillicents: bigint | null;
  /** Strictly field names and runtime types ONLY — NEVER raw values. */
  readonly payloadShape: Record<string, string>;
}

export type OtaStatementParseOutcome = OtaStatementParseSuccess | PayoutParseFailure;

export interface OtaPayoutConnector {
  readonly supportedProviders: readonly OtaProvider[];
  readonly supportedFormats: readonly PayoutSourceFormat[];
  parseStatement(params: {
    readonly defaultProvider: OtaProvider;
    readonly format: PayoutSourceFormat;
    readonly content: Buffer | string;
    readonly statedTotalGrossMillicents?: bigint;
    readonly statedTotalNetMillicents?: bigint;
  }): OtaStatementParseOutcome;
}

export interface NormalizedDeliveryPayoutLine {
  readonly channel: DeliveryChannel;
  readonly businessDate: string;
  readonly payoutBatchId: string;
  readonly orderCount: number;
  readonly grossSalesMillicents: bigint;
  readonly marketplaceTaxMillicents: bigint;
  readonly commissionMillicents: bigint;
  readonly commissionRateBps: number | null;
  readonly promoDiscountMillicents: bigint;
  readonly withheldRefundsMillicents: bigint;
  readonly adjustmentsMillicents: bigint;
  readonly netPayoutMillicents: bigint;
}

export interface PosDeliveryChannelDay {
  readonly businessDate: string;
  readonly channel: DeliveryChannel;
  readonly posGrossSalesMillicents: bigint;
  readonly posSalesTaxMillicents: bigint | null;
  readonly posCommissionExpectedMillicents: bigint | null;
}

export interface DeliveryStatementParseSuccess {
  readonly ok: true;
  readonly channel: DeliveryChannel;
  readonly sourceFormat: PayoutSourceFormat;
  readonly fileSha256: string;
  readonly statementPeriodStart: string;
  readonly statementPeriodEnd: string;
  readonly lines: readonly NormalizedDeliveryPayoutLine[];
  readonly providerReportedGrossMillicents: bigint;
  readonly providerReportedCommissionMillicents: bigint;
  readonly providerReportedTaxMillicents: bigint;
  readonly providerReportedRefundsMillicents: bigint;
  readonly providerReportedNetMillicents: bigint;
  readonly computedGrossMillicents: bigint;
  readonly computedNetMillicents: bigint;
  readonly reconciliationDiffMillicents: bigint;
  readonly payloadShape: Record<string, string>;
}

export type DeliveryStatementParseOutcome =
  | DeliveryStatementParseSuccess
  | PayoutParseFailure;

export interface DeliveryPayoutConnector {
  readonly supportedChannels: readonly DeliveryChannel[];
  readonly supportedFormats: readonly PayoutSourceFormat[];
  parseStatement(params: {
    readonly defaultChannel: DeliveryChannel;
    readonly format: PayoutSourceFormat;
    readonly content: Buffer | string;
    readonly statedTotalGrossMillicents?: bigint;
    readonly statedTotalNetMillicents?: bigint;
  }): DeliveryStatementParseOutcome;
}
