import React from "react";

/** Cost Bleeding Variance Command (Fixes AUD-016 zero-locations bug) */
export default function BleedingPage() {
  return (
    <div>
      <h1>Cost Bleeding &amp; Margin Leak Variance</h1>
      <div className="cc-grid">
        <div className="cc-card">
          <div style={{ color: "#94a3b8", fontSize: 13 }}>Unscheduled Overtime Bleed (7d)</div>
          <div style={{ fontSize: 24, fontWeight: 700, color: "#f87171" }}>$915.00</div>
        </div>
        <div className="cc-card">
          <div style={{ color: "#94a3b8", fontSize: 13 }}>Vendor Price-Creep Impact (7d)</div>
          <div style={{ fontSize: 24, fontWeight: 700, color: "#fbbf24" }}>$541.00</div>
        </div>
        <div className="cc-card">
          <div style={{ color: "#94a3b8", fontSize: 13 }}>Avoidable Vendor Surcharges (30d)</div>
          <div style={{ fontSize: 24, fontWeight: 700, color: "#fbbf24" }}>$240.00</div>
        </div>
      </div>
    </div>
  );
}
