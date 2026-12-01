import React from "react";
import Link from "next/link";

/** Replaces v1 404 /billing route cleanly (AUD-026, AUD-027) */
export default function BillingRootPage() {
  return (
    <div>
      <h1>Billing &amp; Subscription Portal</h1>
      <section className="cc-card">
        <p style={{ color: "#cbd5e1", marginTop: 0 }}>
          Manage your CashCall Core ($149/mo), Pro ($219/mo), or CPA Wholesale ($119/mo) plan,
          licensed locations, and Stripe invoices.
        </p>
        <Link href="/settings/billing" className="cc-btn-primary">
          Open Billing Settings
        </Link>
      </section>
    </div>
  );
}
