import React from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { InvestorDataRoom } from "../../components/InvestorDataRoom";

export const metadata: Metadata = {
  title: "Ecosystem Valuation & Comparative UVP",
  description:
    "CashCall two-vertical hospitality margin command center (Restaurants + Hotels & Motels, 20–150 keys): ecosystem valuation model, comparative UVP vs. legacy ERPs, verified v2.0 architecture proof, and Mutual NDA."
};

/**
 * Single-Truth Investor Data Room (Reconciles AUD-083, AUD-087–090, AUD-092, AUD-098).
 * Passes middleware-verified auth state so public visitors never trigger 401 client fetches.
 */
export default async function InvestorsPage() {
  const hdrs = await headers();
  const isAuthenticated = Boolean(hdrs.get("x-cc-user-id"));
  return <InvestorDataRoom isAuthenticated={isAuthenticated} />;
}
