"use client";

import React, { useState } from "react";

export function KeyItemInventoryCounter() {
  const [chickenLb, setChickenLb] = useState("145");
  const [lambLb, setLambLb] = useState("82.5");
  const [paneerLb, setPaneerLb] = useState("96");
  const [creamGal, setCreamGal] = useState("18");
  const [output, setOutput] = useState<{
    endingInventoryFormatted: string;
    actualFoodCogsFormatted: string;
    actualFoodCostPct: string;
  } | null>(null);

  async function submitCount(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/inventory/count", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        locationId: "loc_hbk_atl",
        beginningInventoryUsd: "1850.00",
        verifiedFoodPurchasesUsd: "14500.00",
        vendorCreditsUsd: "500.00",
        periodTrueNetSalesUsd: "50000.00",
        countedLines: [
          { sku: "sku_chicken_breast", qtyUnits: Number(chickenLb), unitCostUsd: "3.42" },
          { sku: "sku_lamb_leg", qtyUnits: Number(lambLb), unitCostUsd: "6.85" },
          { sku: "sku_paneer", qtyUnits: Number(paneerLb), unitCostUsd: "4.15" },
          { sku: "sku_heavy_cream", qtyUnits: Number(creamGal), unitCostUsd: "14.20" }
        ]
      })
    });
    if (res.ok) {
      setOutput(await res.json());
    }
  }

  return (
    <form onSubmit={submitCount} className="cc-card">
      <h2 style={{ marginTop: 0 }}>Submit Live Sunday Key-Item Count (Mode B CoGS)</h2>
      <div className="cc-grid">
        <label>
          <div style={{ fontSize: 12, color: "#94a3b8" }}>Chicken Breast (LB @ $3.42)</div>
          <input value={chickenLb} onChange={(e) => setChickenLb(e.target.value)} style={{ width: "100%", padding: 8 }} />
        </label>
        <label>
          <div style={{ fontSize: 12, color: "#94a3b8" }}>Lamb Leg (LB @ $6.85)</div>
          <input value={lambLb} onChange={(e) => setLambLb(e.target.value)} style={{ width: "100%", padding: 8 }} />
        </label>
        <label>
          <div style={{ fontSize: 12, color: "#94a3b8" }}>Paneer Block (LB @ $4.15)</div>
          <input value={paneerLb} onChange={(e) => setPaneerLb(e.target.value)} style={{ width: "100%", padding: 8 }} />
        </label>
        <label>
          <div style={{ fontSize: 12, color: "#94a3b8" }}>Heavy Cream (GAL @ $14.20)</div>
          <input value={creamGal} onChange={(e) => setCreamGal(e.target.value)} style={{ width: "100%", padding: 8 }} />
        </label>
      </div>
      <button type="submit" className="cc-btn-primary">Finalize Count &amp; Compute Actual CoGS</button>
      {output && (
        <div style={{ marginTop: 14, padding: 12, background: "#0f172a", borderRadius: 8 }}>
          <strong>Actual Food CoGS: {output.actualFoodCogsFormatted} ({output.actualFoodCostPct})</strong>
          <div style={{ fontSize: 13, color: "#94a3b8" }}>
            Ending Key-Item Valuation: {output.endingInventoryFormatted}
          </div>
        </div>
      )}
    </form>
  );
}
