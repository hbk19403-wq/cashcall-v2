import React from "react";
import { PLANS, type PlanDefinition } from "@cashcall/pricing-config";

function PlanCard({
  annual,
  monthly,
  highlights
}: {
  readonly annual: PlanDefinition;
  readonly monthly: PlanDefinition;
  readonly highlights: readonly string[];
}) {
  const unit = annual.unitLabel === "property" ? "property" : "location";
  return (
    <div className="cc-card">
      <div style={{ fontSize: 12, fontWeight: 700, color: "#94a3b8", textTransform: "uppercase" }}>
        {annual.vertical === "HOTEL" ? "Hotels & Motels (20–150 Keys)" : "Restaurants & Multi-Unit Groups"}
      </div>
      <h3 style={{ marginTop: 6, marginBottom: 8 }}>{annual.displayName.replace(" (Annual)", "")}</h3>
      <div style={{ fontSize: 30, fontWeight: 800, color: "#34d399" }}>
        ${annual.monthlyPriceUsd}
        <span style={{ fontSize: 14, color: "#94a3b8" }}>/{unit}/mo (Annual)</span>
      </div>
      <div style={{ fontSize: 13, color: "#cbd5e1", marginTop: 4 }}>
        or <strong>${monthly.monthlyPriceUsd}/{unit}/mo</strong> month-to-month
      </div>
      <p style={{ color: "#cbd5e1", fontSize: 13, marginTop: 12 }}>
        Onboarding Fee (${annual.onboardingFeeUsd}/{unit}):{" "}
        <strong>{annual.onboardingFeeWaived ? "Waived on Annual" : `$${annual.onboardingFeeUsd}`}</strong>
        <br />
        Monthly OCR Allowance: <strong>{annual.ocrMonthlyCapPerLocation} invoices/{unit}</strong>
      </p>
      <ul style={{ paddingLeft: 18, color: "#cbd5e1", fontSize: 13, lineHeight: 1.55, marginBottom: 0 }}>
        {highlights.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  );
}

export default function PricingPage() {
  return (
    <div>
      <h1>Transparent Two-Vertical Hospitality Pricing</h1>
      <p style={{ color: "#cbd5e1", maxWidth: 840 }}>
        One single source of truth across Restaurants and Hotels &amp; Motels (20–150 keys). Core POS, PMS night-audit
        import, payroll sync, and KMS-encrypted tenant isolation are never paywalled behind hidden connector fees.
      </p>

      <h2 style={{ marginTop: 28 }}>Restaurants &amp; Multi-Unit Groups</h2>
      <div className="cc-grid">
        <PlanCard
          annual={PLANS.CORE_149_ANNUAL}
          monthly={PLANS.CORE_169_M2M}
          highlights={[
            "Daily 6:00 AM SMS / WhatsApp / Email P&L digest",
            "POS & Payroll sync included (zero connector fees)",
            "Verified vendor invoice OCR + price-creep alerts",
            "2-way QuickBooks Online & Xero accounting sync"
          ]}
        />
        <PlanCard
          annual={PLANS.PRO_219_ANNUAL}
          monthly={PLANS.PRO_249_M2M}
          highlights={[
            "Everything in Restaurant Core",
            "3PD delivery payout & sales-tax reconciliation",
            "Key-item inventory CoGS, short-pay recovery & forecasts",
            "Multi-unit roll-ups & read-only CPA / lender exports"
          ]}
        />
        <PlanCard
          annual={PLANS.CPA_119_ANNUAL}
          monthly={PLANS.CPA_139_M2M}
          highlights={[
            "Full Pro feature set for hospitality CPA & advisory firms",
            "Multi-tenant CPA console & period-close control hashes",
            "Onboarding fee waived on both Annual & M2M billing"
          ]}
        />
      </div>

      <h2 style={{ marginTop: 36 }}>Hotels &amp; Motels (20–150 Keys)</h2>
      <div className="cc-grid">
        <PlanCard
          annual={PLANS.HOTEL_CORE_179_ANNUAL}
          monthly={PLANS.HOTEL_CORE_199_M2M}
          highlights={[
            "Daily Occupancy, ADR & RevPAR from PMS night-audit imports (Roadmap Phase 2)",
            "Daily 6:00 AM local-time owner digest (SMS / WhatsApp / Email)",
            "Vendor & utility invoice OCR with OpEx vs. CapEx/PIP split",
            "Price-creep alerts on linens, breakfast F&B, and supplies"
          ]}
        />
        <PlanCard
          annual={PLANS.HOTEL_PRO_299_ANNUAL}
          monthly={PLANS.HOTEL_PRO_339_M2M}
          highlights={[
            "Everything in Hotel & Motel Core",
            "Full CPOR & Net RevPAR (ex-OTA & post-OTA) with utility accruals (Roadmap Phase 3)",
            "OTA virtual card & commission reconciliation (Roadmap Phase 4)",
            "Housekeeping minutes-per-room tracking & read-only CPA / lender portal"
          ]}
        />
        <PlanCard
          annual={PLANS.HOTEL_CPA_149_ANNUAL}
          monthly={PLANS.HOTEL_CPA_169_M2M}
          highlights={[
            "Full Hotel Pro stack for hotel CPA firms & management groups",
            "Lender-ready P&L separating OpEx from CapEx / PIP",
            "Onboarding fee waived on both Annual & M2M billing"
          ]}
        />
      </div>

      <div className="cc-card" style={{ marginTop: 28, borderColor: "rgba(148,163,184,0.35)" }}>
        <strong>Product Roadmap Notice (FinTech &amp; Hotel Ingestion):</strong> Embedded B2B Bill Pay (ACH / virtual
        card), GPO rebates, and working-capital / PIP financing are <em>Roadmap items</em> pending licensed banking
        partners; CashCall currently provisions accounting &amp; consent hooks only and executes zero money movement or
        credit underwriting. Hotel PMS night-audit, utility accrual, and OTA reconciliation modules roll out sequentially
        in v2.0 Phases 2–7.
      </div>
    </div>
  );
}
