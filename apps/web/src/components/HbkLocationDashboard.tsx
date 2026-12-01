"use client";

import React, { useState } from "react";

interface StoreSnapshot {
  readonly id: string;
  readonly name: string;
  readonly state: string;
  readonly netSales: string;
  readonly flashFoodPct: number;
  readonly invFoodPct: number;
  readonly laborPct: number;
  readonly safeCashVariance: string;
}

const HBK_STORES: readonly StoreSnapshot[] = [
  { id: "ALL", name: "All 6 HBK Locations (Group Roll-Up)", state: "5 States", netSales: "$862,050.00", flashFoodPct: 28.1, invFoodPct: 27.6, laborPct: 28.9, safeCashVariance: "$0.00" },
  { id: "loc_hbk_atl", name: "HBK Atlanta", state: "GA", netSales: "$162,450.00", flashFoodPct: 27.8, invFoodPct: 27.3, laborPct: 28.6, safeCashVariance: "$0.00" },
  { id: "loc_hbk_frs", name: "HBK Frisco", state: "TX", netSales: "$155,900.00", flashFoodPct: 28.4, invFoodPct: 27.9, laborPct: 29.4, safeCashVariance: "$0.00" },
  { id: "loc_hbk_isl", name: "HBK Iselin", state: "NJ", netSales: "$148,200.00", flashFoodPct: 27.4, invFoodPct: 27.0, laborPct: 28.5, safeCashVariance: "$0.00" },
  { id: "loc_hbk_law", name: "HBK Lawrenceville", state: "GA", netSales: "$139,100.00", flashFoodPct: 28.9, invFoodPct: 28.3, laborPct: 29.2, safeCashVariance: "$0.00" },
  { id: "loc_hbk_roy", name: "HBK Royersford", state: "PA", netSales: "$121,600.00", flashFoodPct: 28.2, invFoodPct: 27.7, laborPct: 29.0, safeCashVariance: "$0.00" },
  { id: "loc_hbk_tpa", name: "HBK Tampa", state: "FL", netSales: "$134,800.00", flashFoodPct: 28.0, invFoodPct: 27.5, laborPct: 28.8, safeCashVariance: "$0.00" }
];

export function HbkLocationDashboard() {
  const [selectedId, setSelectedId] = useState("ALL");
  const [cogsMode, setCogsMode] = useState<"FLASH" | "INVENTORY">("INVENTORY");
  const [previewRole, setPreviewRole] = useState<"OWNER" | "GM" | "CHEF" | "CPA_ADVISOR">("OWNER");
  const [rbacSnapshot, setRbacSnapshot] = useState<string>("");

  const active = HBK_STORES.find((s) => s.id === selectedId) ?? HBK_STORES[0]!;
  const foodPct = cogsMode === "FLASH" ? active.flashFoodPct : active.invFoodPct;
  const primePct = Number((foodPct + active.laborPct).toFixed(1));
  const onTarget = primePct <= 58.0;

  async function inspectRoleView(role: "OWNER" | "GM" | "CHEF" | "CPA_ADVISOR") {
    setPreviewRole(role);
    const qs =
      role === "GM" || role === "CHEF"
        ? `?role=${role}&allowedLocations=loc_hbk_atl`
        : `?role=${role}`;
    const res = await fetch(`/api/dashboard/summary${qs}`);
    if (res.ok) {
      const data = await res.json();
      setRbacSnapshot(JSON.stringify(data, null, 2));
    }
  }

  return (
    <div>
      <div className="cc-card" style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "end" }}>
        <label style={{ flex: "1 1 260px" }}>
          <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 4 }}>Location Scope (Isolated Silo: hbk.app.cashcall.io)</div>
          <select className="cc-select" value={selectedId} onChange={(e) => setSelectedId(e.target.value)}>
            {HBK_STORES.map((s) => (
              <option key={s.id} value={s.id}>{s.name} ({s.state})</option>
            ))}
          </select>
        </label>
        <div style={{ display: "flex", gap: 8 }}>
          <button
            type="button"
            className={cogsMode === "FLASH" ? "cc-btn-primary" : "cc-btn-print"}
            onClick={() => setCogsMode("FLASH")}
          >
            Mode A: 7-Day Smoothed Flash
          </button>
          <button
            type="button"
            className={cogsMode === "INVENTORY" ? "cc-btn-primary" : "cc-btn-print"}
            onClick={() => setCogsMode("INVENTORY")}
          >
            Mode B: Key-Item Inventory CoGS
          </button>
        </div>
      </div>

      <div className="cc-grid">
        <div className="cc-card">
          <div style={{ color: "#94a3b8", fontSize: 13 }}>MTD True Net Sales (3PD Net)</div>
          <div style={{ fontSize: 26, fontWeight: 700 }}>{active.netSales}</div>
        </div>
        <div className="cc-card">
          <div style={{ color: "#94a3b8", fontSize: 13 }}>Food Cost % ({cogsMode === "FLASH" ? "7d Flash" : "Inventory-Adjusted"})</div>
          <div style={{ fontSize: 26, fontWeight: 700 }}>{foodPct.toFixed(1)}%</div>
        </div>
        <div className="cc-card">
          <div style={{ color: "#94a3b8", fontSize: 13 }}>Fully Burdened Labor % (Excl. Tips)</div>
          <div style={{ fontSize: 26, fontWeight: 700 }}>{active.laborPct.toFixed(1)}%</div>
        </div>
        <div className="cc-card">
          <div style={{ color: "#94a3b8", fontSize: 13 }}>
            Prime Cost % (Target ≤ 58.0%){" "}
            <span className={`cc-badge ${onTarget ? "cc-badge-ok" : "cc-badge-warn"}`}>
              {onTarget ? "ON TARGET" : "OVER TARGET"}
            </span>
          </div>
          <div style={{ fontSize: 26, fontWeight: 700, color: onTarget ? "#34d399" : "#fbbf24" }}>
            {primePct.toFixed(1)}%
          </div>
          <div className="cc-bar-track">
            <div className="cc-bar-fill" style={{ width: `${Math.min(100, primePct)}%` }} />
          </div>
        </div>
      </div>

      <section className="cc-card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <div>
            <strong>Live RBAC &amp; Location RLS Preview</strong>{" "}
            <span style={{ fontSize: 13, color: "#94a3b8" }}>(Active role: {previewRole})</span>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {(["OWNER", "CPA_ADVISOR", "GM", "CHEF"] as const).map((r) => (
              <button
                key={r}
                type="button"
                className={previewRole === r ? "cc-btn-primary" : "cc-btn-print"}
                onClick={() => inspectRoleView(r)}
              >
                Preview {r}
              </button>
            ))}
          </div>
        </div>
        {rbacSnapshot && (
          <pre style={{ marginTop: 12, padding: 10, background: "#0f172a", borderRadius: 8, overflowX: "auto", fontSize: 12 }}>
            {rbacSnapshot}
          </pre>
        )}
      </section>
    </div>
  );
}
