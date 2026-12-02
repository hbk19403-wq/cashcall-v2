import React from "react";
import { PLANS, SINGLE_TRUTH_METRICS } from "@cashcall/pricing-config";
import { LandingPage30s, type PricingTierView } from "../components/LandingPage30s";

const PRICING_TIERS: readonly PricingTierView[] = [
  {
    code: "CORE",
    name: "Core",
    badge: "1–3 Locations",
    tagline: "Daily 6:00 AM profit briefs, invoice OCR, and 2-way QuickBooks/Xero sync.",
    annualUsd: PLANS.CORE_149_ANNUAL.monthlyPriceUsd,
    monthlyUsd: PLANS.CORE_169_M2M.monthlyPriceUsd,
    features: [
      "6:00 AM WhatsApp, SMS & email Daily Profit Brief",
      "POS & Payroll sync included (Toast, Clover, Square, ADP, Gusto)",
      "Unlimited invoice OCR (±$0.02 math verified) + $0 EDI CSV",
      "Real-time vendor price-creep & fuel-fee alerts",
      "Isolated database silo + AES-256 AWS KMS encryption",
      "Free $0 ACH Bill-Pay + Dining Alliance GPO CashBack"
    ]
  },
  {
    code: "PRO",
    name: "Pro",
    badge: "Most Popular · 3–20 Units",
    tagline: "Everything in Core + Key-Item Inventory, 1-Tap Vendor Disputes & Multi-Store Roll-Up.",
    annualUsd: PLANS.PRO_219_ANNUAL.monthlyPriceUsd,
    monthlyUsd: PLANS.PRO_249_M2M.monthlyPriceUsd,
    popular: true,
    features: [
      "Everything in Core included",
      "1-tap vendor credit dispute emails with cropped invoice proof",
      "15-minute mobile Key-Item Inventory (Mode B Actual CoGS)",
      "Short-Pay credit recovery state machine + 7-day auto-nudge",
      "Regional peer commodity benchmarks (k≥5 anonymous)",
      "Multi-store roll-up, Owner / GM / Chef roles & 8-wk forecast"
    ]
  },
  {
    code: "CPA",
    name: "CPA Partner",
    badge: "Wholesale · 5+ Client Stores",
    tagline: "Built for hospitality accounting firms closing multi-unit restaurant books.",
    annualUsd: PLANS.CPA_119_ANNUAL.monthlyPriceUsd,
    monthlyUsd: PLANS.CPA_139_M2M.monthlyPriceUsd,
    features: [
      "Multi-client tenant switcher (strict silo isolation)",
      "Bulk invoice GL coding & exception verification queue",
      "Automated month-end unbilled AP accrual journal entries",
      "Immutable period close with SHA-256 ledger checksum",
      "CPA-ready 1099-NEC / W-9 compliance document vault",
      "Zero manual data entry across every client store"
    ]
  }
];

export default function HomePage() {
  return (
    <LandingPage30s
      tiers={PRICING_TIERS}
      infraCostMonthlyUsd={SINGLE_TRUTH_METRICS.infraCostPerStoreMonthlyUsd}
    />
  );
}
