import React from "react";
import { SINGLE_TRUTH_METRICS } from "@cashcall/pricing-config";

/**
 * Single-Truth Investor Overview Page (Reconciles AUD-083, AUD-087–090, AUD-092, AUD-098).
 */
export default function InvestorsPage() {
  const m = SINGLE_TRUTH_METRICS;
  return (
    <div>
      <h1>CashCall — Investor Overview (Single-Truth Seed Narrative)</h1>
      <div className="cc-grid">
        <div className="cc-card">
          <div style={{ color: "#94a3b8", fontSize: 13 }}>Target Seed Round (Option A)</div>
          <div style={{ fontSize: 24, fontWeight: 700 }}>
            ${(m.seedOptionA.raiseUsd / 1_000_000).toFixed(2)}M @ $
            {(m.seedOptionA.preMoneyUsd / 1_000_000).toFixed(1)}M Pre-Money
          </div>
        </div>
        <div className="cc-card">
          <div style={{ color: "#94a3b8", fontSize: 13 }}>US Hospitality SAM (350K Rooftops)</div>
          <div style={{ fontSize: 24, fontWeight: 700 }}>${m.usSamBillionsUsd}B ARR</div>
        </div>
        <div className="cc-card">
          <div style={{ color: "#94a3b8", fontSize: 13 }}>Month-18 Series A Gate</div>
          <div style={{ fontSize: 24, fontWeight: 700 }}>
            {m.month18Rooftops} Rooftops · ${(m.month18ArrUsd / 1_000_000).toFixed(2)}M ARR
          </div>
        </div>
      </div>
      <section className="cc-card">
        <h2 style={{ marginTop: 0 }}>Use of Funds</h2>
        <p style={{ color: "#cbd5e1" }}>
          {m.seedOptionA.useOfFundsPct.engineeringAiIsolation}% Engineering, AI Accuracy &amp;
          Micro-SaaS Isolation · {m.seedOptionA.useOfFundsPct.gtmAndCpaChannel}% Go-To-Market &amp;
          CPA Partner Channel · {m.seedOptionA.useOfFundsPct.fintechComplianceLegalOps}% FinTech
          Compliance, Legal &amp; Ops.
        </p>
      </section>
    </div>
  );
}
