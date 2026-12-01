import React from "react";
import { PlgAuditCalculator } from "../../components/PlgAuditCalculator";

export default function FreeAuditPage() {
  return (
    <div>
      <h1>Free 90-Day Broadliner Overcharge Audit</h1>
      <section className="cc-card">
        <p style={{ color: "#cbd5e1", marginTop: 0 }}>
          Upload up to 10 recent Sysco, US Foods, PFG, or Restaurant Depot PDF invoices to receive an
          instant quantified report of unit-cost price creep, avoidable fuel/drop surcharges, and
          Day-1 Dining Alliance GPO rebate eligibility. Uploaded files are stored in an ephemeral
          private prefix and automatically purged after 7 days.
        </p>
      </section>
      <PlgAuditCalculator />
    </div>
  );
}
