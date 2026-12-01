"use client";

import React, { useState } from "react";

export function GpoEnrollmentPanel() {
  const [spend, setSpend] = useState("90000.00");
  const [result, setResult] = useState<string>("");

  async function enroll(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/gpo/enroll", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ locationId: "loc_hbk_atl", quarterlySpendUsd: spend })
    });
    const data = await res.json();
    setResult(JSON.stringify(data, null, 2));
  }

  return (
    <form onSubmit={enroll} className="cc-card">
      <h2 style={{ marginTop: 0 }}>Day-1 Dining Alliance GPO Enrollment</h2>
      <label style={{ display: "block", maxWidth: 320, marginBottom: 12 }}>
        <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 4 }}>Quarterly Eligible Food Spend (USD)</div>
        <input className="cc-input" value={spend} onChange={(e) => setSpend(e.target.value)} />
      </label>
      <button type="submit" className="cc-btn-primary">Enroll Location &amp; Calculate CashBack</button>
      {result && (
        <pre style={{ marginTop: 12, padding: 10, background: "#0f172a", borderRadius: 8, overflowX: "auto", fontSize: 12 }}>
          {result}
        </pre>
      )}
    </form>
  );
}
