"use client";

import React, { useState } from "react";

export function SmartOrderBuilder() {
  const [parCases, setParCases] = useState("10");
  const [onHandCases, setOnHandCases] = useState("3");
  const [quote, setQuote] = useState<string>("");

  async function calculate(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/ordering/draft", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        locationId: "loc_hbk_atl",
        parCases: Number(parCases),
        onHandCases: Number(onHandCases)
      })
    });
    const data = await res.json();
    setQuote(JSON.stringify(data, null, 2));
  }

  return (
    <form onSubmit={calculate} className="cc-card">
      <h2 style={{ marginTop: 0 }}>Par-Based Order Calculator (Sysco vs. PFG vs. US Foods)</h2>
      <div className="cc-grid">
        <label>
          <div style={{ fontSize: 12, color: "#94a3b8" }}>Par Level (Cases)</div>
          <input className="cc-input" value={parCases} onChange={(e) => setParCases(e.target.value)} />
        </label>
        <label>
          <div style={{ fontSize: 12, color: "#94a3b8" }}>Current On-Hand (Cases)</div>
          <input className="cc-input" value={onHandCases} onChange={(e) => setOnHandCases(e.target.value)} />
        </label>
      </div>
      <button type="submit" className="cc-btn-primary">Find Cheapest Vendor &amp; Savings</button>
      {quote && (
        <pre style={{ marginTop: 12, padding: 10, background: "#0f172a", borderRadius: 8, overflowX: "auto", fontSize: 12 }}>
          {quote}
        </pre>
      )}
    </form>
  );
}
