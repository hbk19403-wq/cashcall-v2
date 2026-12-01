"use client";

import React, { useState } from "react";

export function PlgAuditCalculator() {
  const [email, setEmail] = useState("operator@example.com");
  const [spend, setSpend] = useState("45000.00");
  const [surcharges, setSurcharges] = useState("240.00");
  const [creep, setCreep] = useState("6400.00");
  const [report, setReport] = useState<{
    totalRecoverableAnnualFormatted: string;
    avoidableSurchargesAnnualFormatted: string;
    estimatedGpoRebateAnnualFormatted: string;
  } | null>(null);

  async function runAudit(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/plg/overcharge-audit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        invoices: [
          {
            vendorName: "Primary Broadliner",
            totalSpendUsd: spend,
            surchargesUsd: surcharges,
            estimatedAnnualCreepUsd: creep
          }
        ]
      })
    });
    if (res.ok) {
      setReport(await res.json());
    }
  }

  return (
    <form onSubmit={runAudit} className="cc-card">
      <h2 style={{ marginTop: 0 }}>Instant 90-Day Margin Leak Estimator</h2>
      <div className="cc-grid">
        <label>
          <div style={{ fontSize: 12, color: "#94a3b8" }}>Work Email</div>
          <input value={email} onChange={(e) => setEmail(e.target.value)} style={{ width: "100%", padding: 8 }} />
        </label>
        <label>
          <div style={{ fontSize: 12, color: "#94a3b8" }}>90-Day Broadliner Spend (USD)</div>
          <input value={spend} onChange={(e) => setSpend(e.target.value)} style={{ width: "100%", padding: 8 }} />
        </label>
        <label>
          <div style={{ fontSize: 12, color: "#94a3b8" }}>90-Day Fuel/Drop Surcharges (USD)</div>
          <input value={surcharges} onChange={(e) => setSurcharges(e.target.value)} style={{ width: "100%", padding: 8 }} />
        </label>
        <label>
          <div style={{ fontSize: 12, color: "#94a3b8" }}>Estimated Annualized Price Creep (USD)</div>
          <input value={creep} onChange={(e) => setCreep(e.target.value)} style={{ width: "100%", padding: 8 }} />
        </label>
      </div>
      <button type="submit" className="cc-btn-primary">
        Calculate Recoverable Cash
      </button>
      {report && (
        <div style={{ marginTop: 16, padding: 12, background: "#0f172a", borderRadius: 8 }}>
          <strong>Estimated Annual Cash Recovery: {report.totalRecoverableAnnualFormatted}</strong>
          <div style={{ fontSize: 13, color: "#94a3b8", marginTop: 4 }}>
            Avoidable Surcharges: {report.avoidableSurchargesAnnualFormatted} · Day-1 GPO Rebates:{" "}
            {report.estimatedGpoRebateAnnualFormatted}
          </div>
        </div>
      )}
    </form>
  );
}
