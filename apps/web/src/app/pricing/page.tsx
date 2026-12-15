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
            "Daily 6:00 AM local-time SMS / WhatsApp / Email P&L digest",
            "POS & Payroll sync included (zero connector fees)",
            "Math-verified vendor invoice OCR + pack-size shrink & price-creep alerts",
            "2-way QuickBooks Online & Xero accounting sync"
          ]}
        />
        <PlanCard
          annual={PLANS.PRO_219_ANNUAL}
          monthly={PLANS.PRO_249_M2M}
          highlights={[
            "Everything in Restaurant Core",
            "DoorDash, Uber Eats & Grubhub payout & sales-tax reconciliation",
            "Key-item inventory CoGS, short-pay recovery & seasonal forecasts",
            "Multi-unit roll-ups, read-only CPA / lender portal & SHA-256 period close"
          ]}
        />
        <PlanCard
          annual={PLANS.CPA_119_ANNUAL}
          monthly={PLANS.CPA_139_M2M}
          highlights={[
            "Full Pro feature set for hospitality CPA & advisory firms",
            "Read-only CPA/Lender roles, monthly P&L & sales-tax CSV exports",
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
            "Daily Occupancy, ADR & RevPAR from PMS night-audit CSV & PDF imports",
            "Daily 6:00 AM local-time owner digest (SMS / WhatsApp / Email)",
            "Vendor & utility invoice OCR separating routine OpEx from CapEx / PIP",
            "Price-creep & pack-size shrink alerts on linens, breakfast F&B & supplies"
          ]}
        />
        <PlanCard
          annual={PLANS.HOTEL_PRO_299_ANNUAL}
          monthly={PLANS.HOTEL_PRO_339_M2M}
          highlights={[
            "Everything in Hotel & Motel Core",
            "Full CPOR & Net RevPAR (operating & post-OTA) with service-period utility accruals",
            "Expedia, Booking.com, Airbnb & Vrbo virtual card & commission reconciliation",
            "Housekeeping minutes-per-room tracking, utility leak alerts & read-only lender portal"
          ]}
        />
        <PlanCard
          annual={PLANS.HOTEL_CPA_149_ANNUAL}
          monthly={PLANS.HOTEL_CPA_169_M2M}
          highlights={[
            "Full Hotel Pro stack for hotel CPA firms, lenders & management groups",
            "USALI lender-ready P&L separating OpEx from CapEx / PIP + occupancy tax CSV",
            "Onboarding fee waived on both Annual & M2M billing"
          ]}
        />
      </div>

      <div className="cc-card" style={{ marginTop: 28, borderColor: "rgba(148,163,184,0.35)" }}>
        <strong>FinTech Roadmap Notice:</strong> Embedded B2B Bill Pay (ACH / virtual card), GPO rebates, and
        working-capital / PIP financing are <em>Roadmap items</em> pending licensed banking and lending partners.
        CashCall v2.0 currently provisions vendor W-9 metadata, invoice payable status, append-only double-entry
        accounting ledgers, and an append-only consent ledger only — executing zero live money movement, credit
        underwriting, or third-party data sharing.
      </div>
    </div>
  );
}
