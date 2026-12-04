import React from "react";
import type { Metadata } from "next";
import { InvestorDataRoom } from "../../components/InvestorDataRoom";

export const metadata: Metadata = {
  title: "Investor Data Room & Seed Metrics",
  description:
    "Single-truth Seed Data Room for CashCall: live Control Plane telemetry, interactive rooftop-to-ARR & NRR modeler, competitive moat, and per-tenant security architecture."
};

/**
 * Single-Truth Live Investor Data Room (Reconciles AUD-083, AUD-087–090, AUD-092, AUD-098).
 */
export default function InvestorsPage() {
  return <InvestorDataRoom />;
}
