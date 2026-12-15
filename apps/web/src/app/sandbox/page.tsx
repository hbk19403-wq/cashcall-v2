import React from "react";
import { buildDeterministicSandboxState } from "@cashcall/domain-accounting";
import { formatBpsPercent, formatMillicentsToUsd } from "@cashcall/domain-money";
import { PrintReportButton } from "../../components/PrintReportButton";
import { SandboxInteractiveDemo } from "../../components/SandboxInteractiveDemo";

/**
 * Deterministic Public /sandbox (Resolves AUD-020 through AUD-025).
 * Every KPI, daily row, SPMH, percentage, and Price Tracker total is computed live
 * from @cashcall/domain-accounting with zero hardcoded contradictions or double-dollar typos.
 */
export default function SandboxPage() {
  const sb = buildDeterministicSandboxState();

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 14 }}>
        <div>
          <span className="cc-badge cc-badge-ok">STATIC SAMPLE FIXTURE · ZERO DB OR OUTBOUND MESSAGES</span>
          <h1 style={{ margin: "8px 0 0 0", fontSize: "clamp(20px, 3vw, 28px)" }}>
            Interactive Hospitality Sandbox (Restaurants + Hotels &amp; Motels)
          </h1>
        </div>
        <PrintReportButton label="Print Sandbox P&L" />
      </div>

      <SandboxInteractiveDemo />

      <div className="cc-grid">
        <div className="cc-card">
          <div style={{ color: "#94a3b8", fontSize: 13 }}>7-Day True Net Sales</div>
          <div style={{ fontSize: 26, fontWeight: 700 }}>{sb.weeklyTotals.trueNetSalesFormatted}</div>
        </div>
        <div className="cc-card">
          <div style={{ color: "#94a3b8", fontSize: 13 }}>7-Day Prime Cost %</div>
          <div style={{ fontSize: 26, fontWeight: 700 }}>{sb.weeklyTotals.primeCostPctFormatted}</div>
        </div>
        <div className="cc-card">
          <div style={{ color: "#94a3b8", fontSize: 13 }}>Sun Oct 13 Profit (Overview &amp; P&amp;L Exact Match)</div>
          <div style={{ fontSize: 26, fontWeight: 700, color: "#34d399" }}>
            {formatMillicentsToUsd(sb.sundaySummary.operatingProfitMillicents, { showPlusSign: true })}{" "}
            ({formatBpsPercent(sb.sundaySummary.operatingMarginBps)})
          </div>
        </div>
        <div className="cc-card">
          <div style={{ color: "#94a3b8", fontSize: 13 }}>Price Tracker Total Impact</div>
          <div style={{ fontSize: 26, fontWeight: 700, color: "#fbbf24" }}>
            {sb.priceTrackerHeaderTotalFormatted}/wk
          </div>
        </div>
      </div>

      <section className="cc-card">
        <h2 style={{ marginTop: 0 }}>Daily Flash P&amp;L (Zero Rounding Drift)</h2>
        <table className="cc-table cc-responsive-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>True Net Sales</th>
              <th>Food %</th>
              <th>Burdened Labor %</th>
              <th>Prime Cost %</th>
              <th>SPMH</th>
              <th>Operating Profit</th>
            </tr>
          </thead>
          <tbody>
            {sb.days.map((d) => (
              <tr key={d.businessDate}>
                <td data-label="Date"><strong>{d.businessDate}</strong></td>
                <td data-label="True Net Sales">{formatMillicentsToUsd(d.trueNetSalesMillicents)}</td>
                <td data-label="Food %">{formatBpsPercent(d.foodCostBps)}</td>
                <td data-label="Burdened Labor %">{formatBpsPercent(d.laborCostBps)}</td>
                <td data-label="Prime Cost %"><strong>{formatBpsPercent(d.primeCostBps)}</strong></td>
                <td data-label="SPMH">{formatMillicentsToUsd(d.spmhMillicents)}/hr</td>
                <td data-label="Operating Profit"><strong>{formatMillicentsToUsd(d.operatingProfitMillicents, { showPlusSign: true })}</strong></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="cc-card">
        <h2 style={{ marginTop: 0 }}>
          Price Tracker Alerts (Exact Sum: {sb.priceTrackerHeaderTotalFormatted}/wk)
        </h2>
        <table className="cc-table cc-responsive-table">
          <thead>
            <tr>
              <th>Vendor</th>
              <th>Item</th>
              <th>Weekly Impact</th>
            </tr>
          </thead>
          <tbody>
            {sb.priceAlerts.map((a) => (
              <tr key={a.id}>
                <td data-label="Vendor"><strong>{a.vendor}</strong></td>
                <td data-label="Item">{a.item}</td>
                <td data-label="Weekly Impact" style={{ color: "#fbbf24", fontWeight: 700 }}>{a.weeklyImpactFormatted}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
