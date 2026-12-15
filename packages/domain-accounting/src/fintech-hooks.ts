/**
 * CashCall v2.0 — Phase 9 Fintech Hooks-Only Domain Engine
 *
 * Strictly implements the 4 sanctioned Fintech hooks with ZERO live money movement,
 * ZERO credit extension, and ZERO third-party data sharing:
 *   1. Vendor entity compliance validation (W-9 / 1099 / masked last-4 TIN only)
 *   2. Invoice payable status lifecycle & dual-control gate
 *   3. Append-only double-entry ledger builder, trial-balance check, period-close
 *      enforcement & reversing entry generator (integer millicents, zero floats)
 *   4. Append-only consent ledger builder & chronological effective-state fold
 */

import crypto from "node:crypto";

export type VendorW9Status = "MISSING" | "PENDING_REVIEW" | "VERIFIED" | "EXPIRED";

export type VendorTaxClassification =
  | "INDIVIDUAL"
  | "SOLE_PROP"
  | "LLC"
  | "C_CORP"
  | "S_CORP"
  | "PARTNERSHIP"
  | "EXEMPT";

export type InvoicePayableStatus =
  | "NOT_PAYABLE"
  | "PENDING_APPROVAL"
  | "APPROVED_PAYABLE"
  | "HOLD_DISPUTED"
  | "PAID_EXTERNAL"
  | "VOID";

export type LedgerSourceType =
  | "INVOICE_ACCRUAL"
  | "PAYABLE_APPROVAL"
  | "EXTERNAL_SETTLEMENT_RECORD"
  | "REVERSAL"
  | "PERIOD_ADJUSTMENT";

export type ConsentScope =
  | "AP_PAYMENTS_ROADMAP"
  | "GPO_REBATE_BENCHMARKING"
  | "WORKING_CAPITAL_UNDERWRITING"
  | "PIP_FINANCING_UNDERWRITING"
  | "CPA_LENDER_DATA_EXPORT";

export type ConsentAction = "GRANTED" | "REVOKED";

export const DEFAULT_DUAL_CONTROL_THRESHOLD_MILLICENTS = 250_000_000n; // $2,500.00

// ── 1. Invoice Payable Status Lifecycle Hook ──────────────────────────────────

const ALLOWED_PAYABLE_TRANSITIONS: Record<InvoicePayableStatus, readonly InvoicePayableStatus[]> = {
  NOT_PAYABLE: ["PENDING_APPROVAL", "APPROVED_PAYABLE", "HOLD_DISPUTED", "VOID"],
  PENDING_APPROVAL: ["APPROVED_PAYABLE", "HOLD_DISPUTED", "VOID"],
  APPROVED_PAYABLE: ["PAID_EXTERNAL", "HOLD_DISPUTED", "VOID"],
  HOLD_DISPUTED: ["PENDING_APPROVAL", "APPROVED_PAYABLE", "VOID"],
  PAID_EXTERNAL: [], // Terminal — record a reversing ledger entry instead
  VOID: [] // Terminal
};

export interface PayableTransitionInput {
  readonly currentPayableStatus: InvoicePayableStatus;
  readonly targetPayableStatus: InvoicePayableStatus;
  readonly invoiceStatus: string;
  readonly mathVerified: boolean;
  readonly totalMillicents: bigint;
  readonly vendorIs1099Eligible: boolean;
  readonly vendorW9Status: VendorW9Status;
  readonly actorUserId: string;
  readonly existingFirstApproverUserId?: string | null;
  readonly secondApproverUserId?: string | null;
  readonly dualControlThresholdMillicents?: bigint;
  readonly externalPaymentRef?: string | null;
}

export type PayableTransitionDecision =
  | {
      readonly allowed: true;
      readonly nextStatus: InvoicePayableStatus;
      readonly requiresSecondApprover: boolean;
      readonly firstApproverUserId: string | null;
      readonly secondApproverUserId: string | null;
    }
  | {
      readonly allowed: false;
      readonly code:
        | "INVALID_STATUS_TRANSITION"
        | "INVOICE_MATH_UNVERIFIED"
        | "INVOICE_IN_HITL_REVIEW"
        | "VENDOR_W9_REQUIRED_FOR_1099"
        | "DUAL_CONTROL_SECOND_APPROVER_REQUIRED"
        | "EXTERNAL_PAYMENT_REF_REQUIRED";
      readonly reason: string;
    };

/**
 * Pure, deterministic gate enforcing invoice payable-status transitions.
 * Never initiates any ACH, card, or check disbursement.
 */
export function evaluatePayableStatusTransition(
  input: PayableTransitionInput
): PayableTransitionDecision {
  const allowedTargets = ALLOWED_PAYABLE_TRANSITIONS[input.currentPayableStatus];
  if (!allowedTargets.includes(input.targetPayableStatus)) {
    return {
      allowed: false,
      code: "INVALID_STATUS_TRANSITION",
      reason: `Cannot transition invoice payable status from ${input.currentPayableStatus} to ${input.targetPayableStatus}.`
    };
  }

  if (
    input.targetPayableStatus === "PENDING_APPROVAL" ||
    input.targetPayableStatus === "APPROVED_PAYABLE"
  ) {
    if (!input.mathVerified) {
      return {
        allowed: false,
        code: "INVOICE_MATH_UNVERIFIED",
        reason: "Invoice arithmetic has not been verified; cannot mark payable."
      };
    }
    if (input.invoiceStatus === "PENDING_HITL_REVIEW") {
      return {
        allowed: false,
        code: "INVOICE_IN_HITL_REVIEW",
        reason: "Invoice is still pending human OCR review; resolve review before payable approval."
      };
    }
  }

  if (input.targetPayableStatus === "APPROVED_PAYABLE") {
    if (input.vendorIs1099Eligible && input.vendorW9Status !== "VERIFIED") {
      return {
        allowed: false,
        code: "VENDOR_W9_REQUIRED_FOR_1099",
        reason: `1099-eligible vendor has W-9 status '${input.vendorW9Status}'; verified W-9 is required before marking payable.`
      };
    }

    const threshold =
      input.dualControlThresholdMillicents ?? DEFAULT_DUAL_CONTROL_THRESHOLD_MILLICENTS;
    const needsDual = input.totalMillicents > threshold;

    const firstApprover = input.existingFirstApproverUserId ?? input.actorUserId;
    const secondApprover =
      input.secondApproverUserId ??
      (input.existingFirstApproverUserId && input.existingFirstApproverUserId !== input.actorUserId
        ? input.actorUserId
        : null);

    if (needsDual && (!secondApprover || secondApprover === firstApprover)) {
      return {
        allowed: false,
        code: "DUAL_CONTROL_SECOND_APPROVER_REQUIRED",
        reason:
          "Invoice exceeds dual-control threshold and requires a distinct second approver before APPROVED_PAYABLE."
      };
    }

    return {
      allowed: true,
      nextStatus: "APPROVED_PAYABLE",
      requiresSecondApprover: needsDual,
      firstApproverUserId: firstApprover,
      secondApproverUserId: needsDual ? secondApprover : null
    };
  }

  if (input.targetPayableStatus === "PAID_EXTERNAL") {
    if (!input.externalPaymentRef || input.externalPaymentRef.trim().length < 2) {
      return {
        allowed: false,
        code: "EXTERNAL_PAYMENT_REF_REQUIRED",
        reason:
          "Marking an invoice PAID_EXTERNAL requires an external bank/check/QBO reference number (CashCall does not disburse funds)."
      };
    }
  }

  return {
    allowed: true,
    nextStatus: input.targetPayableStatus,
    requiresSecondApprover: false,
    firstApproverUserId:
      input.targetPayableStatus === "PENDING_APPROVAL"
        ? input.actorUserId
        : (input.existingFirstApproverUserId ?? null),
    secondApproverUserId: input.secondApproverUserId ?? null
  };
}

// ── 2. Append-Only Double-Entry Ledger Hook (With Period Close) ───────────────

export interface DoubleEntryLineInput {
  readonly accountCode: string;
  readonly accountName: string;
  readonly debitMillicents: bigint;
  readonly creditMillicents: bigint;
  readonly memo?: string;
}

export interface ClosedPeriodRange {
  readonly locationId: string;
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly status: "OPEN" | "SOFT_CLOSED" | "LOCKED";
}

export interface BalancedDoubleEntryGroup {
  readonly entryGroupId: string;
  readonly locationId: string;
  readonly businessDate: string;
  readonly sourceType: LedgerSourceType;
  readonly sourceId: string;
  readonly createdByUserId: string;
  readonly lines: readonly DoubleEntryLineInput[];
  readonly totalDebitsMillicents: bigint;
  readonly totalCreditsMillicents: bigint;
  readonly discrepancyMillicents: 0n;
  readonly entryGroupSha256: string;
}

export type DoubleEntryValidationResult =
  | { readonly ok: true; readonly group: BalancedDoubleEntryGroup }
  | {
      readonly ok: false;
      readonly code:
        | "INSUFFICIENT_LINES"
        | "INVALID_LINE_SIDEDNESS"
        | "UNBALANCED_DOUBLE_ENTRY"
        | "ACCOUNTING_PERIOD_LOCKED";
      readonly reason: string;
    };

/**
 * Validates and seals an append-only balanced double-entry journal group.
 * Enforces:
 *   - >= 2 lines, each strictly one-sided (positive debit XOR positive credit)
 *   - Exact zero-millicent balance (`sum(debits) === sum(credits)`)
 *   - Rejects posting into any LOCKED accounting period for that location & business date
 */
export function buildBalancedDoubleEntryGroup(params: {
  readonly entryGroupId: string;
  readonly locationId: string;
  readonly businessDate: string;
  readonly sourceType: LedgerSourceType;
  readonly sourceId: string;
  readonly createdByUserId: string;
  readonly lines: readonly DoubleEntryLineInput[];
  readonly closedPeriods?: readonly ClosedPeriodRange[];
}): DoubleEntryValidationResult {
  if (params.lines.length < 2) {
    return {
      ok: false,
      code: "INSUFFICIENT_LINES",
      reason: "A double-entry journal group requires at least 2 lines."
    };
  }

  for (const p of params.closedPeriods ?? []) {
    if (
      p.status === "LOCKED" &&
      p.locationId === params.locationId &&
      params.businessDate >= p.periodStart &&
      params.businessDate <= p.periodEnd
    ) {
      return {
        ok: false,
        code: "ACCOUNTING_PERIOD_LOCKED",
        reason: `Business date ${params.businessDate} falls inside LOCKED period ${p.periodStart}..${p.periodEnd}.`
      };
    }
  }

  let totalDebits = 0n;
  let totalCredits = 0n;

  for (const line of params.lines) {
    const validDebitOnly = line.debitMillicents > 0n && line.creditMillicents === 0n;
    const validCreditOnly = line.creditMillicents > 0n && line.debitMillicents === 0n;
    if (!validDebitOnly && !validCreditOnly) {
      return {
        ok: false,
        code: "INVALID_LINE_SIDEDNESS",
        reason: `Account ${line.accountCode} must carry strictly a positive debit OR positive credit (never both or zero).`
      };
    }
    totalDebits += line.debitMillicents;
    totalCredits += line.creditMillicents;
  }

  if (totalDebits !== totalCredits || totalDebits === 0n) {
    return {
      ok: false,
      code: "UNBALANCED_DOUBLE_ENTRY",
      reason: `Unbalanced double-entry group: debits=${totalDebits.toString()} vs credits=${totalCredits.toString()} millicents.`
    };
  }

  const canonical = JSON.stringify({
    entryGroupId: params.entryGroupId,
    locationId: params.locationId,
    businessDate: params.businessDate,
    sourceType: params.sourceType,
    sourceId: params.sourceId,
    lines: params.lines.map((l) => ({
      accountCode: l.accountCode,
      debit: l.debitMillicents.toString(),
      credit: l.creditMillicents.toString()
    }))
  });
  const entryGroupSha256 = crypto.createHash("sha256").update(canonical, "utf8").digest("hex");

  return {
    ok: true,
    group: {
      entryGroupId: params.entryGroupId,
      locationId: params.locationId,
      businessDate: params.businessDate,
      sourceType: params.sourceType,
      sourceId: params.sourceId,
      createdByUserId: params.createdByUserId,
      lines: params.lines,
      totalDebitsMillicents: totalDebits,
      totalCreditsMillicents: totalCredits,
      discrepancyMillicents: 0n,
      entryGroupSha256
    }
  };
}

/**
 * Generates an append-only reversing journal group (swaps debits <-> credits)
 * because posted ledger entries can never be updated or deleted.
 */
export function buildReversingDoubleEntryGroup(params: {
  readonly original: BalancedDoubleEntryGroup;
  readonly reversalGroupId: string;
  readonly reversalBusinessDate: string;
  readonly createdByUserId: string;
  readonly reason: string;
  readonly closedPeriods?: readonly ClosedPeriodRange[];
}): DoubleEntryValidationResult {
  return buildBalancedDoubleEntryGroup({
    entryGroupId: params.reversalGroupId,
    locationId: params.original.locationId,
    businessDate: params.reversalBusinessDate,
    sourceType: "REVERSAL",
    sourceId: params.original.entryGroupId,
    createdByUserId: params.createdByUserId,
    lines: params.original.lines.map((l) => ({
      accountCode: l.accountCode,
      accountName: l.accountName,
      debitMillicents: l.creditMillicents,
      creditMillicents: l.debitMillicents,
      memo: `Reversal of ${params.original.entryGroupId}: ${params.reason}`
    })),
    ...(params.closedPeriods ? { closedPeriods: params.closedPeriods } : {})
  });
}

// ── 3. Append-Only Tenant Consent Ledger Hook ─────────────────────────────────

export interface ConsentLedgerRecord {
  readonly id: string;
  readonly consentScope: ConsentScope;
  readonly action: ConsentAction;
  readonly actorUserId: string;
  readonly actorRole: string;
  readonly policyVersion: string;
  readonly consentTextSha256: string;
  readonly partnerName: string | null;
  readonly createdAtIso: string;
}

export function hashConsentDisclosureText(disclosureText: string): string {
  return crypto.createHash("sha256").update(disclosureText.trim(), "utf8").digest("hex");
}

export interface EffectiveConsentSummary {
  readonly scope: ConsentScope;
  readonly active: boolean;
  readonly latestAction: ConsentAction | "NEVER_GRANTED";
  readonly latestPolicyVersion: string | null;
  readonly latestActorUserId: string | null;
  readonly latestTimestampIso: string | null;
  readonly historyCount: number;
}

export const ALL_CONSENT_SCOPES: readonly ConsentScope[] = [
  "AP_PAYMENTS_ROADMAP",
  "GPO_REBATE_BENCHMARKING",
  "WORKING_CAPITAL_UNDERWRITING",
  "PIP_FINANCING_UNDERWRITING",
  "CPA_LENDER_DATA_EXPORT"
];

/**
 * Folds an append-only consent ledger chronologically to derive current active
 * status per scope without ever mutating historical consent records.
 */
export function deriveEffectiveConsentStates(
  records: readonly ConsentLedgerRecord[]
): readonly EffectiveConsentSummary[] {
  const ordered = [...records].sort((a, b) => a.createdAtIso.localeCompare(b.createdAtIso));

  return ALL_CONSENT_SCOPES.map((scope) => {
    const forScope = ordered.filter((r) => r.consentScope === scope);
    const last = forScope[forScope.length - 1];
    if (!last) {
      return {
        scope,
        active: false,
        latestAction: "NEVER_GRANTED",
        latestPolicyVersion: null,
        latestActorUserId: null,
        latestTimestampIso: null,
        historyCount: 0
      };
    }
    return {
      scope,
      active: last.action === "GRANTED",
      latestAction: last.action,
      latestPolicyVersion: last.policyVersion,
      latestActorUserId: last.actorUserId,
      latestTimestampIso: last.createdAtIso,
      historyCount: forScope.length
    };
  });
}
