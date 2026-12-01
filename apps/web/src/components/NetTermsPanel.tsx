"use client";

import React, { useState } from "react";

export function NetTermsPanel() {
  const [principal, setPrincipal] = useState("5000.00");
  const [days, setDays] = useState<30 | 45>(30);
  const [consent, setConsent] = useState(true);
  const [result, setResult] = useState("");

  async function requestOffer(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/ap/net-terms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        invoiceId: "inv_sysco_44219",
        principalUsd: principal,
        extensionDays: days,
        partnerProvider: "KANMON",
        consentAccepted: consent
      })
    });
    const data = await res.json();
    setResult(`HTTP ${res.status}: ${JSON.stringify(data, null, 2)}`);
  }

  return (
    <form onSubmit={requestOffer} className="cc-card">
      <h2 style={{ marginTop: 0 }}>Request Pay-Later Net-30 / Net-45 Offer</h2>
      <div className="cc-grid">
        <label>
          <div style={{ fontSize: 12, color: "#94a3b8" }}>Invoice Principal (USD)</div>
          <input className="cc-input" value={principal} onChange={(e) => setPrincipal(e.target.value)} />
        </label>
        <label>
          <div style={{ fontSize: 12, color: "#94a3b8" }}>Extension Term</div>
          <select className="cc-select" value={days} onChange={(e) => setDays(Number(e.target.value) as 30 | 45)}>
            <option value={30}>Net-30 Extension (1.85% flat fee)</option>
            <option value={45}>Net-45 Extension (2.45% flat fee)</option>
          </select>
        </label>
      </div>
      <label style={{ display: "block", marginBottom: 14, fontSize: 13 }}>
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> I explicitly consent to share verified POS + AP cash-flow telemetry with Kanmon for underwriting.
      </label>
      <button type="submit" className="cc-btn-primary">Generate Net-Terms Quote</button>
      {result && (
        <pre style={{ marginTop: 12, padding: 10, background: "#0f172a", borderRadius: 8, overflowX: "auto", fontSize: 12 }}>
          {result}
        </pre>
      )}
    </form>
  );
}
