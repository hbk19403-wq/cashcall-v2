import React from "react";
import { BillingCheckoutPreview } from "../../../components/BillingCheckoutPreview";

export default function BillingSettingsPage() {
  return (
    <div>
      <h1>Billing, Stripe Payment Gateway &amp; Cancel Anytime</h1>
      <BillingCheckoutPreview />
      <section className="cc-card">
        <h3 style={{ marginTop: 0 }}>Zero-Risk 30-Day Free Trial Guarantee</h3>
        <p style={{ color: "#cbd5e1", margin: 0, lineHeight: 1.6 }}>
          All payment cards are tokenized directly by <strong>Stripe (PCI-DSS Level 1)</strong> and
          never touch CashCall servers. Starting a 30-day free trial authorizes your card with{" "}
          <strong>$0.00 charged today</strong>. Cancel in 1 click at any time before Day 30 and you
          will never be billed—your Document Vault and historical ledgers stay preserved in
          read-only mode.
        </p>
      </section>
    </div>
  );
}
