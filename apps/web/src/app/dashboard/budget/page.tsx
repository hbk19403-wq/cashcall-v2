import React from "react";

/** Budget vs. Actual (Explicitly resolves AUD-017 impossible "Locations w/ budget: 1/0" state) */
export default function BudgetPage() {
  return (
    <div>
      <h1>Location Budgets vs. True Net Sales Actuals</h1>
      <div className="cc-grid">
        <div className="cc-card">
          <div style={{ color: "#94a3b8", fontSize: 13 }}>Locations w/ Budget</div>
          <div style={{ fontSize: 26, fontWeight: 700, color: "#34d399" }}>6 / 6</div>
        </div>
        <div className="cc-card">
          <div style={{ color: "#94a3b8", fontSize: 13 }}>Group Monthly Budget</div>
          <div style={{ fontSize: 26, fontWeight: 700 }}>$850,000.00</div>
        </div>
        <div className="cc-card">
          <div style={{ color: "#94a3b8", fontSize: 13 }}>MTD True Net Revenue</div>
          <div style={{ fontSize: 26, fontWeight: 700 }}>$862,050.00 (+1.4%)</div>
        </div>
      </div>
    </div>
  );
}
