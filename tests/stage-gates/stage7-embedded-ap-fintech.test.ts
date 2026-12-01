import { describe, expect, it } from "vitest";
import { parseDollarsToMillicents } from "@cashcall/domain-money";
import {
  EmbeddedApPaymentEngine,
  requestNetTermsExtension,
  type PaymentRail
} from "@cashcall/integrations";

describe("Stage 7: Embedded AP Bill-Pay, Dual-Control, Plaid NSF, Net-Terms & 1,000-Settlement Double-Entry Proof (AUD-078, AUD-081, AUD-082)", () => {
  it("enforces W-9 verification, Dual-Control >$2,500 approval, Plaid NSF check, Free ACH & explicit Net-Terms consent", () => {
    const engine = new EmbeddedApPaymentEngine();

    // 1. Missing W-9 blocked
    expect(
      engine.processPayment({
        paymentId: "pay_w9",
        invoiceId: "inv_1",
        vendorId: "vnd_1",
        vendorW9Verified: false,
        rail: "ACH_FREE",
        grossInvoiceMillicents: parseDollarsToMillicents("500.00"),
        creditAppliedMillicents: 0n,
        operatingBalanceMillicents: parseDollarsToMillicents("50000.00"),
        initiatedByUserId: "usr_clerk"
      }).status
    ).toBe("W9_REQUIRED");

    // 2. Invoice > $2,500 without distinct second approver held in PENDING_APPROVAL
    expect(
      engine.processPayment({
        paymentId: "pay_dual",
        invoiceId: "inv_2",
        vendorId: "vnd_1",
        vendorW9Verified: true,
        rail: "ACH_FREE",
        grossInvoiceMillicents: parseDollarsToMillicents("3200.00"),
        creditAppliedMillicents: 0n,
        operatingBalanceMillicents: parseDollarsToMillicents("50000.00"),
        initiatedByUserId: "usr_clerk"
      }).status
    ).toBe("PENDING_APPROVAL");

    // 3. Plaid insufficient operating balance blocks payment before bounce
    expect(
      engine.processPayment({
        paymentId: "pay_nsf",
        invoiceId: "inv_3",
        vendorId: "vnd_1",
        vendorW9Verified: true,
        rail: "ACH_FREE",
        grossInvoiceMillicents: parseDollarsToMillicents("1500.00"),
        creditAppliedMillicents: 0n,
        operatingBalanceMillicents: parseDollarsToMillicents("900.00"),
        initiatedByUserId: "usr_owner"
      }).status
    ).toBe("NSF_BLOCKED");

    // 4. Net-Terms Invoice Financing requires explicit tenant opt-in consent
    expect(() =>
      requestNetTermsExtension({
        invoiceId: "inv_4",
        principalMillicents: parseDollarsToMillicents("5000.00"),
        extensionDays: 30,
        partnerProvider: "KANMON"
      })
    ).toThrow(/EXPLICIT_CONSENT_REQUIRED/);

    const offer = requestNetTermsExtension({
      invoiceId: "inv_4",
      principalMillicents: parseDollarsToMillicents("5000.00"),
      extensionDays: 30,
      partnerProvider: "KANMON",
      tenantDataConsentAt: new Date("2026-10-15T10:00:00Z")
    });
    expect(offer.flatFeeBps).toBe(185);
    expect(offer.feeMillicents).toBe(parseDollarsToMillicents("92.50"));
  });

  it("achieves 0-cent double-entry ledger discrepancy across 1,000 simulated ACH/vCard/Check/Net-Terms/Credit/NSF settlements", () => {
    const engine = new EmbeddedApPaymentEngine();
    const rails: PaymentRail[] = [
      "ACH_FREE",
      "VIRTUAL_CARD",
      "PHYSICAL_CHECK",
      "RTP_FEDNOW",
      "NET_TERMS_PARTNER"
    ];

    let settledCount = 0;
    let nsfReversals = 0;

    for (let i = 1; i <= 1000; i++) {
      const rail = rails[i % rails.length]!;
      const gross = BigInt(500 + (i % 40) * 125) * 100_000n; // $500 to $5,375
      const credit = i % 7 === 0 ? parseDollarsToMillicents("42.75") : 0n;

      const outcome = engine.processPayment({
        paymentId: `pay_sim_${i}`,
        invoiceId: `inv_sim_${i}`,
        vendorId: `vnd_${i % 12}`,
        vendorW9Verified: true,
        rail,
        grossInvoiceMillicents: gross,
        creditAppliedMillicents: credit,
        operatingBalanceMillicents: parseDollarsToMillicents("500000.00"),
        initiatedByUserId: "usr_ap_clerk",
        secondApproverUserId: "usr_owner_mfa"
      });

      expect(outcome.status).toBe("SETTLED");
      if (rail === "ACH_FREE") expect(outcome.operatorFeeMillicents).toBe(0n);
      if (rail === "PHYSICAL_CHECK") expect(outcome.operatorFeeMillicents).toBe(150_000n);
      settledCount++;

      // Simulate 5% ACH NSF returns cleanly reversed in double-entry ledger
      if (rail === "ACH_FREE" && i % 20 === 0) {
        engine.recordNsfReturn(`pay_sim_${i}`, gross - credit);
        nsfReversals++;
      }
    }

    expect(settledCount).toBe(1000);
    expect(nsfReversals).toBe(50);

    const check = engine.verifyZeroCentDiscrepancy();
    expect(check.discrepancy).toBe(0n);
    expect(check.totalDebits).toBe(check.totalCredits);
    expect(check.totalDebits > 0n).toBe(true);
  });
});
