import React from "react";
import type { Metadata } from "next";
import { PlgAuditCalculator } from "../../components/PlgAuditCalculator";

export const metadata: Metadata = {
  title: "Free Restaurant Vendor Overcharge Audit | CashCall",
  description:
    "Upload up to 10 recent Sysco, US Foods, PFG, Restaurant Depot, or specialty purveyor invoices for an instant quantified report of silent price creep, avoidable surcharges, and Day-1 GPO rebates."
};

export default function FreeAuditPage() {
  return (
    <div style={{ maxWidth: 960, margin: "0 auto" }}>
      <div style={{ marginBottom: 18 }}>
        <span className="cc-badge cc-badge-ok">
          FREE OVERCHARGE AUDIT · ZERO VENDOR DATA RESALE · AUTO-PURGED IN 7 DAYS
        </span>
        <h1 style={{ margin: "10px 0 8px 0", fontSize: 30, lineHeight: 1.2 }}>
          Find Hidden Broadliner &amp; Purveyor Overcharges in 30 Seconds
        </h1>
        <p style={{ color: "#cbd5e1", margin: 0, lineHeight: 1.6, maxWidth: 780 }}>
          Drop up to <strong>10 recent Sysco, US Foods, PFG, Restaurant Depot, or specialty purveyor</strong>{" "}
          PDFs, CSVs, or photos below. CashCall quantifies unit-cost price creep, avoidable fuel/drop
          surcharges, and Day-1 Dining Alliance GPO rebates — and drafts a ready-to-send vendor credit
          dispute email instantly.
        </p>
      </div>
      <PlgAuditCalculator />
    </div>
  );
}
