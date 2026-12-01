import React from "react";
import { NetTermsPanel } from "../../../components/NetTermsPanel";

/** Replaces v1 404 /dashboard/financing route cleanly (AUD-026, AUD-081) */
export default function FinancingPage() {
  return (
    <div>
      <h1>Pay-Later Net-30 / Net-45 Invoice Financing (Partner Embedded)</h1>
      <NetTermsPanel />
      <section className="cc-card">
        <p style={{ color: "#cbd5e1", marginTop: 0 }}>
          Extend eligible Net-7 broadliner bills to Net-30 or Net-45 for a transparent 1.5%–2.5%
          flat 30-day fee via licensed partner underwriting (Kanmon / Slope / Stripe Capital) using
          explicit opt-in POS &amp; AP cash-flow telemetry — zero balance-sheet MCA holdbacks.
        </p>
      </section>
    </div>
  );
}
