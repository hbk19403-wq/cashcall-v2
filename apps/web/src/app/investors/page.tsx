import React from "react";
import type { Metadata } from "next";
import { InvestorDataRoom } from "../../components/InvestorDataRoom";

export const metadata: Metadata = {
  title: "Ecosystem Valuation & Comparative UVP",
  description:
    "CashCall restaurant financial & embedded FinTech ecosystem valuation model, comparative UVP vs. legacy ERPs, live anonymized scale metrics, and gated SRS/SAD v1.0-PROD architecture brief."
};

/**
 * Single-Truth Live Investor Data Room (Reconciles AUD-083, AUD-087–090, AUD-092, AUD-098).
 */
export default function InvestorsPage() {
  return <InvestorDataRoom />;
}
