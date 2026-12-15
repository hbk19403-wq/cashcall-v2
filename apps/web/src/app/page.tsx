import React from "react";
import { PLANS, SINGLE_TRUTH_METRICS } from "@cashcall/pricing-config";
import { LandingPage30s, type PricingTierView } from "../components/LandingPage30s";

const RESTAURANT_TIERS: readonly PricingTierView[] = [
  {
    code: "CORE",
    vertical: "RESTAURANT",
    unitLabel: "location",
    name: "Restaurant Core",
    badge: "1–3 Locations",
    tagline: "Daily 6:00 AM profit briefs, math-verified invoice OCR, and 2-way QuickBooks/Xero sync.",
    annualUsd: PLANS.CORE_149_ANNUAL.monthlyPriceUsd,
    monthlyUsd: PLANS.CORE_169_M2M.monthlyPriceUsd,
    features: [
      "6:00 AM local-time WhatsApp, SMS & email Daily Profit Brief",
      "POS & Payroll sync included (Toast, Clover, Square, ADP, Gusto)",
      "Math-verified invoice OCR (±$0.02 gate) + surcharge isolation",
      "Pack-size shrinkflation & vendor price-creep alerts",
      "Isolated tenant schema + 100% FORCE RLS + AWS KMS encryption",
      "Vendor W-9, payable status & append-only double-entry ledger hooks"
    ]
  },
  {
    code: "PRO",
    vertical: "RESTAURANT",
    unitLabel: "location",
    name: "Restaurant Pro",
    badge: "Most Popular · 3–20 Units",
    tagline: "Everything in Core + 3PD Delivery Payout Audits, Key-Item CoGS & Read-Only CPA Portal.",
    annualUsd: PLANS.PRO_219_ANNUAL.monthlyPriceUsd,
    monthlyUsd: PLANS.PRO_249_M2M.monthlyPriceUsd,
    popular: true,
    features: [
      "Everything in Restaurant Core included",
      "DoorDash, Uber Eats & Grubhub payout + sales-tax reconciliation",
      "15-minute mobile Key-Item Inventory (Mode B Actual CoGS)",
      "Short-Pay credit recovery & 1-tap vendor dispute workflows",
      "Multi-store roll-up, Owner / GM / Chef roles & 8-wk forecast",
      "Read-only CPA / lender P&L & sales-tax CSV exports"
    ]
  },
  {
    code: "CPA",
    vertical: "RESTAURANT",
    unitLabel: "location",
    name: "Restaurant CPA Wholesale",
    badge: "Wholesale · Advisory Firms",
    tagline: "Built for hospitality accounting firms closing multi-unit restaurant books.",
    annualUsd: PLANS.CPA_119_ANNUAL.monthlyPriceUsd,
    monthlyUsd: PLANS.CPA_139_M2M.monthlyPriceUsd,
    features: [
      "Full Restaurant Pro feature set with waived onboarding",
      "Read-only CPA_READONLY & LENDER_VIEWER database-enforced roles",
      "Monthly lender-ready P&L separating OpEx from CapEx",
      "Immutable period close with SHA-256 ledger control hash",
      "Sales-tax filing CSV exports with formula-injection protection",
      "Append-only double-entry ledger & consent audit trail"
    ]
  }
];

const HOTEL_TIERS: readonly PricingTierView[] = [
  {
    code: "HOTEL_CORE",
    vertical: "HOTEL",
    unitLabel: "property",
    name: "Hotel & Motel Core",
    badge: "20–150 Keys",
    tagline: "Daily Occupancy, ADR & RevPAR from PMS night-audit exports + 6:00 AM owner digest.",
    annualUsd: PLANS.HOTEL_CORE_179_ANNUAL.monthlyPriceUsd,
    monthlyUsd: PLANS.HOTEL_CORE_199_M2M.monthlyPriceUsd,
    features: [
      "PMS night-audit CSV & PDF import (Cloudbeds, Oracle OPERA, Mews, Maestro)",
      "Daily 6:00 AM local-time digest (Occupancy, ADR, RevPAR & alerts)",
      "Vendor & utility invoice OCR separating OpEx from CapEx / PIP",
      "Pack-size shrink & price-creep alerts (linens, breakfast, supplies)",
      "Isolated tenant schema + 100% FORCE RLS + AWS KMS encryption",
      "Vendor W-9, payable status & append-only ledger hooks"
    ]
  },
  {
    code: "HOTEL_PRO",
    vertical: "HOTEL",
    unitLabel: "property",
    name: "Hotel & Motel Pro",
    badge: "Most Popular · 20–150 Keys",
    tagline: "Full CPOR, Operating & Post-OTA Net RevPAR, OTA Virtual Card Audits & Housekeeping Pulse.",
    annualUsd: PLANS.HOTEL_PRO_299_ANNUAL.monthlyPriceUsd,
    monthlyUsd: PLANS.HOTEL_PRO_339_M2M.monthlyPriceUsd,
    popular: true,
    features: [
      "Everything in Hotel & Motel Core included",
      "CPOR & Net RevPAR with service-period utility accruals (no bill spikes)",
      "Expedia, Booking.com, Airbnb & Vrbo virtual card & commission audit",
      "Housekeeping minutes-per-cleaned-room tracking (25–35 min target)",
      "Water, sewer, electric & HVAC per-occupied-room leak detection",
      "USALI lender-ready P&L (OpEx vs. PIP) & occupancy-tax CSV exports"
    ]
  },
  {
    code: "HOTEL_CPA",
    vertical: "HOTEL",
    unitLabel: "property",
    name: "Hotel & Motel CPA Wholesale",
    badge: "Wholesale · Hotel CPAs",
    tagline: "Built for hotel accounting firms, asset managers, and franchise lenders.",
    annualUsd: PLANS.HOTEL_CPA_149_ANNUAL.monthlyPriceUsd,
    monthlyUsd: PLANS.HOTEL_CPA_169_M2M.monthlyPriceUsd,
    features: [
      "Full Hotel Pro feature set with waived onboarding",
      "Read-only CPA_READONLY & LENDER_VIEWER Postgres RLS roles",
      "USALI 12th Ed. P&L strictly separating NOI from CapEx / Franchise PIP",
      "PostgreSQL period close with tamper-evident SHA-256 control hash",
      "Occupancy & transient tax schedule net of OTA-remitted taxes",
      "Multi-property portfolio oversight on web, iOS & Android tablets"
    ]
  }
];

export default function HomePage() {
  return (
    <LandingPage30s
      tiers={RESTAURANT_TIERS}
      hotelTiers={HOTEL_TIERS}
      infraCostMonthlyUsd={SINGLE_TRUTH_METRICS.infraCostPerStoreMonthlyUsd}
    />
  );
}
