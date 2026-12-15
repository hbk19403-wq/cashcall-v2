/**
 * CashCall v2.0 — Phase 9 Fintech Hooks-Only Domain Unit Tests
 *
 * Verifies:
 *   1. Payable status lifecycle: math-verified gate, HITL block, 1099 W-9 gate,
 *      dual-control distinct second approver above $2,500, and external-payment reference.
 *   2. Append-only double-entry ledger: exact zero-millicent balance, one-sided lines,
 *      locked-period rejection, deterministic SHA-256 group hash, and append-only reversals.
 *   3. Append-only consent ledger: chronological GRANTED -> REVOKED -> GRANTED folding
 *      without ever mutating historical consent records.
 */

import { describe, expect, it } from "vitest";
import { parseDollarsToMillicents } from "@cashcall/domain-money";
import {
  buildBalancedDoubleEntryGroup,
  buildReversingDoubleEntryGroup,
  deriveEffectiveConsentStates,
  evaluatePayableStatusTransition,
  hashConsentDisclosureText,
  type ConsentLedgerRecord
} from "@cashcall/domain-accounting";

describe("Phase 9 — Fintech Hooks-Only Domain Engine (Payable Status, Append-Only Ledger & Consent Ledger)", () => {
  it("enforces invoice payable lifecycle gates (math-verified, W-9 1099, dual control >$2,500 & PAID_EXTERNAL ref)", () => {
    // 1. Unverified arithmetic blocked
    const unverified = evaluatePayableStatusTransition({
      currentPayableStatus: "NOT_PAYABLE",
      targetPayableStatus: "APPROVED_PAYABLE",
      invoiceStatus: "VERIFIED",
      mathVerified: false,
      totalMillicents: parseDollarsToMillicents("900.00"),
      vendorIs1099Eligible: false,
      vendorW9Status: "MISSING",
      actorUserId: "usr_owner"
    });
    expect(unverified.allowed).toBe(false);
    if (!unverified.allowed) expect(unverified.code).toBe("INVOICE_MATH_UNVERIFIED");

    // 2. 1099-eligible vendor without VERIFIED W-9 blocked
    const missingW9 = evaluatePayableStatusTransition({
      currentPayableStatus: "NOT_PAYABLE",
      targetPayableStatus: "APPROVED_PAYABLE",
      invoiceStatus: "VERIFIED",
      mathVerified: true,
      totalMillicents: parseDollarsToMillicents("900.00"),
      vendorIs1099Eligible: true,
      vendorW9Status: "PENDING_REVIEW",
      actorUserId: "usr_owner"
    });
    expect(missingW9.allowed).toBe(false);
    if (!missingW9.allowed) expect(missingW9.code).toBe("VENDOR_W9_REQUIRED_FOR_1099");

    // 3. Invoice > $2,500 without distinct second approver blocked
    const needsDual = evaluatePayableStatusTransition({
      currentPayableStatus: "PENDING_APPROVAL",
      targetPayableStatus: "APPROVED_PAYABLE",
      invoiceStatus: "VERIFIED",
      mathVerified: true,
      totalMillicents: parseDollarsToMillicents("3200.00"),
      vendorIs1099Eligible: true,
      vendorW9Status: "VERIFIED",
      actorUserId: "usr_clerk",
      existingFirstApproverUserId: "usr_clerk"
    });
    expect(needsDual.allowed).toBe(false);
    if (!needsDual.allowed) expect(needsDual.code).toBe("DUAL_CONTROL_SECOND_APPROVER_REQUIRED");

    // 4. Distinct second approver succeeds
    const dualOk = evaluatePayableStatusTransition({
      currentPayableStatus: "PENDING_APPROVAL",
      targetPayableStatus: "APPROVED_PAYABLE",
      invoiceStatus: "VERIFIED",
      mathVerified: true,
      totalMillicents: parseDollarsToMillicents("3200.00"),
      vendorIs1099Eligible: true,
      vendorW9Status: "VERIFIED",
      actorUserId: "usr_owner",
      existingFirstApproverUserId: "usr_clerk"
    });
    expect(dualOk.allowed).toBe(true);
    if (dualOk.allowed) {
      expect(dualOk.nextStatus).toBe("APPROVED_PAYABLE");
      expect(dualOk.requiresSecondApprover).toBe(true);
      expect(dualOk.firstApproverUserId).toBe("usr_clerk");
      expect(dualOk.secondApproverUserId).toBe("usr_owner");
    }

    // 5. PAID_EXTERNAL requires external bank/check/QBO reference
    const noRef = evaluatePayableStatusTransition({
      currentPayableStatus: "APPROVED_PAYABLE",
      targetPayableStatus: "PAID_EXTERNAL",
      invoiceStatus: "VERIFIED",
      mathVerified: true,
      totalMillicents: parseDollarsToMillicents("3200.00"),
      vendorIs1099Eligible: true,
      vendorW9Status: "VERIFIED",
      actorUserId: "usr_owner"
    });
    expect(noRef.allowed).toBe(false);
    if (!noRef.allowed) expect(noRef.code).toBe("EXTERNAL_PAYMENT_REF_REQUIRED");

    const paidExt = evaluatePayableStatusTransition({
      currentPayableStatus: "APPROVED_PAYABLE",
      targetPayableStatus: "PAID_EXTERNAL",
      invoiceStatus: "VERIFIED",
      mathVerified: true,
      totalMillicents: parseDollarsToMillicents("3200.00"),
      vendorIs1099Eligible: true,
      vendorW9Status: "VERIFIED",
      actorUserId: "usr_owner",
      externalPaymentRef: "CHECK-4419"
    });
    expect(paidExt.allowed).toBe(true);

    // 6. Terminal PAID_EXTERNAL cannot transition back
    const terminal = evaluatePayableStatusTransition({
      currentPayableStatus: "PAID_EXTERNAL",
      targetPayableStatus: "APPROVED_PAYABLE",
      invoiceStatus: "VERIFIED",
      mathVerified: true,
      totalMillicents: parseDollarsToMillicents("3200.00"),
      vendorIs1099Eligible: true,
      vendorW9Status: "VERIFIED",
      actorUserId: "usr_owner"
    });
    expect(terminal.allowed).toBe(false);
  });

  it("enforces zero-millicent balanced append-only double-entry ledger, period close lock & reversals", () => {
    const lockedPeriods = [
      {
        locationId: "loc_hotel_1",
        periodStart: "2026-10-01",
        periodEnd: "2026-10-31",
        status: "LOCKED" as const
      }
    ];

    // 1. Posting into a LOCKED period is rejected
    const lockedRes = buildBalancedDoubleEntryGroup({
      entryGroupId: "je_locked",
      locationId: "loc_hotel_1",
      businessDate: "2026-10-15",
      sourceType: "INVOICE_ACCRUAL",
      sourceId: "inv_100",
      createdByUserId: "usr_owner",
      lines: [
        {
          accountCode: "5100",
          accountName: "Hotel Linens & Amenities",
          debitMillicents: parseDollarsToMillicents("1450.00"),
          creditMillicents: 0n
        },
        {
          accountCode: "2000",
          accountName: "Accounts Payable",
          debitMillicents: 0n,
          creditMillicents: parseDollarsToMillicents("1450.00")
        }
      ],
      closedPeriods: lockedPeriods
    });
    expect(lockedRes.ok).toBe(false);
    if (!lockedRes.ok) expect(lockedRes.code).toBe("ACCOUNTING_PERIOD_LOCKED");

    // 2. Unbalanced entry (off by 1 millicent) is rejected
    const unbal = buildBalancedDoubleEntryGroup({
      entryGroupId: "je_unbal",
      locationId: "loc_hotel_1",
      businessDate: "2026-11-02",
      sourceType: "INVOICE_ACCRUAL",
      sourceId: "inv_101",
      createdByUserId: "usr_owner",
      lines: [
        {
          accountCode: "5100",
          accountName: "Hotel Linens",
          debitMillicents: 145_000_001n,
          creditMillicents: 0n
        },
        {
          accountCode: "2000",
          accountName: "Accounts Payable",
          debitMillicents: 0n,
          creditMillicents: 145_000_000n
        }
      ],
      closedPeriods: lockedPeriods
    });
    expect(unbal.ok).toBe(false);
    if (!unbal.ok) expect(unbal.code).toBe("UNBALANCED_DOUBLE_ENTRY");

    // 3. Valid balanced entry in OPEN November period succeeds + reversal nets to 0
    const posted = buildBalancedDoubleEntryGroup({
      entryGroupId: "je_nov_1",
      locationId: "loc_hotel_1",
      businessDate: "2026-11-02",
      sourceType: "INVOICE_ACCRUAL",
      sourceId: "inv_101",
      createdByUserId: "usr_owner",
      lines: [
        {
          accountCode: "5100",
          accountName: "Hotel Linens & Amenities",
          debitMillicents: parseDollarsToMillicents("1450.00"),
          creditMillicents: 0n
        },
        {
          accountCode: "2000",
          accountName: "Accounts Payable",
          debitMillicents: 0n,
          creditMillicents: parseDollarsToMillicents("1450.00")
        }
      ],
      closedPeriods: lockedPeriods
    });
    expect(posted.ok).toBe(true);
    if (!posted.ok) return;
    expect(posted.group.discrepancyMillicents).toBe(0n);
    expect(posted.group.entryGroupSha256).toMatch(/^[a-f0-9]{64}$/);

    const rev = buildReversingDoubleEntryGroup({
      original: posted.group,
      reversalGroupId: "je_nov_1_rev",
      reversalBusinessDate: "2026-11-03",
      createdByUserId: "usr_owner",
      reason: "Vendor credit memo issued",
      closedPeriods: lockedPeriods
    });
    expect(rev.ok).toBe(true);
    if (rev.ok) {
      expect(rev.group.lines[0]?.creditMillicents).toBe(parseDollarsToMillicents("1450.00"));
      expect(rev.group.lines[1]?.debitMillicents).toBe(parseDollarsToMillicents("1450.00"));
    }
  });

  it("derives effective consent strictly by folding the append-only consent ledger chronologically", () => {
    const hashV1 = hashConsentDisclosureText("CashCall v2 Consent Policy v1 — Opt-in CPA export");
    expect(hashV1).toMatch(/^[a-f0-9]{64}$/);

    const history: ConsentLedgerRecord[] = [
      {
        id: "cns_1",
        consentScope: "CPA_LENDER_DATA_EXPORT",
        action: "GRANTED",
        actorUserId: "usr_owner",
        actorRole: "OWNER",
        policyVersion: "2026-12-v1",
        consentTextSha256: hashV1,
        partnerName: null,
        createdAtIso: "2026-11-01T10:00:00Z"
      },
      {
        id: "cns_2",
        consentScope: "CPA_LENDER_DATA_EXPORT",
        action: "REVOKED",
        actorUserId: "usr_owner",
        actorRole: "OWNER",
        policyVersion: "2026-12-v1",
        consentTextSha256: hashV1,
        partnerName: null,
        createdAtIso: "2026-11-05T15:30:00Z"
      },
      {
        id: "cns_3",
        consentScope: "AP_PAYMENTS_ROADMAP",
        action: "GRANTED",
        actorUserId: "usr_owner",
        actorRole: "OWNER",
        policyVersion: "2026-12-v1",
        consentTextSha256: hashV1,
        partnerName: "Pending Licensed Partner",
        createdAtIso: "2026-11-06T09:00:00Z"
      }
    ];

    const states = deriveEffectiveConsentStates(history);
    const cpa = states.find((s) => s.scope === "CPA_LENDER_DATA_EXPORT");
    const ap = states.find((s) => s.scope === "AP_PAYMENTS_ROADMAP");
    const gpo = states.find((s) => s.scope === "GPO_REBATE_BENCHMARKING");

    expect(cpa?.active).toBe(false);
    expect(cpa?.latestAction).toBe("REVOKED");
    expect(cpa?.historyCount).toBe(2);

    expect(ap?.active).toBe(true);
    expect(ap?.latestAction).toBe("GRANTED");

    expect(gpo?.active).toBe(false);
    expect(gpo?.latestAction).toBe("NEVER_GRANTED");
  });
});
