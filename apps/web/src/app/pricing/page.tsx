import React from "react";
import { PLANS } from "@cashcall/pricing-config";

export default function PricingPage() {
  const displayPlans = [PLANS.CORE_149_ANNUAL, PLANS.PRO_219_ANNUAL, PLANS.CPA_119_ANNUAL];
  return (
    <div>
      <h1>Transparent Per-Rooftop Pricing (POS &amp; Payroll Sync Always Included)</h1>
      <div className="cc-grid">
        {displayPlans.map((p) => (
          <div key={p.code} className="cc-card">
            <h2 style={{ marginTop: 0 }}>{p.displayName}</h2>
            <div style={{ fontSize: 30, fontWeight: 800, color: "#34d399" }}>
              ${p.monthlyPriceUsd}
              <span style={{ fontSize: 14, color: "#94a3b8" }}>/location/mo</span>
            </div>
            <p style={{ color: "#cbd5e1", fontSize: 14 }}>
              POS &amp; Payroll Sync Included: <strong>Yes</strong>
              <br />
              Onboarding Fee ($199/loc): <strong>{p.onboardingFeeWaived ? "Waived" : "$199"}</strong>
              <br />
              Monthly OCR Allowance: <strong>{p.ocrMonthlyCapPerLocation} invoices/loc</strong>
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}
