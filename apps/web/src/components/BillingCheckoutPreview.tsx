"use client";

import React, { useState } from "react";

export function BillingCheckoutPreview() {
  const [planCode, setPlanCode] = useState("PRO_219_ANNUAL");
  const [locations, setLocations] = useState("6");
  const [summary, setSummary] = useState<string>("");

  async function preview(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/billing/checkout-preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ planCode, locationCount: Number(locations) })
    });
    const data = await res.json();
    setSummary(JSON.stringify(data, null, 2));
  }

  return (
    <form onSubmit={preview} className="cc-card">
      <h2 style={{ marginTop: 0 }}>Subscription &amp; Onboarding Calculator</h2>
      <div className="cc-grid">
        <label>
          <div style={{ fontSize: 12, color: "#94a3b8" }}>Plan Tier (POS &amp; Payroll Always Included)</div>
          <select className="cc-select" value={planCode} onChange={(e) => setPlanCode(e.target.value)}>
            <option value="CORE_149_ANNUAL">Core — $149/mo (Annual, Onboarding Waived)</option>
            <option value="CORE_169_M2M">Core — $169/mo (M2M)</option>
            <option value="PRO_219_ANNUAL">Pro — $219/mo (Annual, Onboarding Waived)</option>
            <option value="PRO_249_M2M">Pro — $249/mo (M2M)</option>
            <option value="CPA_119_ANNUAL">CPA Wholesale — $119/mo (Annual)</option>
            <option value="CPA_139_M2M">CPA Wholesale — $139/mo (M2M)</option>
          </select>
        </label>
        <label>
          <div style={{ fontSize: 12, color: "#94a3b8" }}>Rooftops (Locations)</div>
          <input className="cc-input" type="number" min={1} max={200} value={locations} onChange={(e) => setLocations(e.target.value)} />
        </label>
      </div>
      <button type="submit" className="cc-btn-primary">Preview Stripe Checkout Total</button>
      {summary && (
        <pre style={{ marginTop: 12, padding: 10, background: "#0f172a", borderRadius: 8, overflowX: "auto", fontSize: 12 }}>
          {summary}
        </pre>
      )}
    </form>
  );
}
