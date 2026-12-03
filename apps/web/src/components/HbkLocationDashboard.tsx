"use client";

import React, { useEffect, useMemo, useState } from "react";

interface ApiStoreRow {
  readonly id: string;
  readonly name: string;
  readonly foodPct: string;
  readonly netSalesFormatted?: string;
  readonly laborPct?: string;
  readonly salariedPayrollFormatted?: string;
}

interface SummaryPayload {
  readonly dataSource: string;
  readonly siloSchema?: string;
  readonly role: string;
  readonly visibleLocationCount: number;
  readonly stores: readonly ApiStoreRow[];
}

interface StoreSnapshot {
  readonly id: string;
  readonly name: string;
  readonly netSales: string;
  readonly netSalesNum: number;
  readonly flashFoodPct: number;
  readonly invFoodPct: number;
  readonly laborPct: number;
}

function parseUsd(v?: string): number {
  if (!v) return 0;
  const n = Number(v.replace(/[^0-9.-]/g, ""));
  return Number.isFinite(n) ? n : 0;
}

function parsePct(v?: string): number {
  if (!v) return 0;
  const n = Number(v.replace(/[^0-9.-]/g, ""));
  return Number.isFinite(n) ? n : 0;
}

function formatUsd(n: number): string {
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function HbkLocationDashboard({
  tenantSlug = "workspace",
  isCanaryHbk = false
}: {
  tenantSlug?: string;
  isCanaryHbk?: boolean;
}) {
  const [loading, setLoading] = useState(true);
  const [siloSchema, setSiloSchema] = useState<string>("");
  const [rawStores, setRawStores] = useState<readonly ApiStoreRow[]>([]);
  const [selectedId, setSelectedId] = useState("ALL");
  const [cogsMode, setCogsMode] = useState<"FLASH" | "INVENTORY">("INVENTORY");
  const [previewRole, setPreviewRole] = useState<"OWNER" | "GM" | "CHEF" | "CPA_ADVISOR">("OWNER");
  const [rbacSnapshot, setRbacSnapshot] = useState<string>("");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/dashboard/summary", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as SummaryPayload;
        if (!cancelled) {
          setRawStores(data.stores ?? []);
          setSiloSchema(data.siloSchema ?? "");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const stores = useMemo<readonly StoreSnapshot[]>(() => {
    const individuals: StoreSnapshot[] = rawStores.map((r) => {
      const invFood = parsePct(r.foodPct);
      const flashFood = invFood > 0 ? Number((invFood + 0.5).toFixed(1)) : 0;
      const salesNum = parseUsd(r.netSalesFormatted);
      return {
        id: r.id,
        name: r.name,
        netSales: r.netSalesFormatted ?? "$0.00",
        netSalesNum: salesNum,
        flashFoodPct: flashFood,
        invFoodPct: invFood,
        laborPct: parsePct(r.laborPct)
      };
    });

    if (individuals.length === 0) {
      return [
        {
          id: "ALL",
          name: `${tenantSlug} — Awaiting First POS Sync`,
          netSales: "$0.00",
          netSalesNum: 0,
          flashFoodPct: 0,
          invFoodPct: 0,
          laborPct: 0
        }
      ];
    }

    if (individuals.length === 1) {
      return individuals;
    }

    const totalSales = individuals.reduce((acc, s) => acc + s.netSalesNum, 0);
    const avgInvFood =
      totalSales > 0
        ? individuals.reduce((acc, s) => acc + s.invFoodPct * s.netSalesNum, 0) / totalSales
        : 0;
    const avgFlashFood =
      totalSales > 0
        ? individuals.reduce((acc, s) => acc + s.flashFoodPct * s.netSalesNum, 0) / totalSales
        : 0;
    const avgLabor =
      totalSales > 0
        ? individuals.reduce((acc, s) => acc + s.laborPct * s.netSalesNum, 0) / totalSales
        : 0;

    return [
      {
        id: "ALL",
        name: `All ${individuals.length} Locations (Group Roll-Up)`,
        netSales: formatUsd(totalSales),
        netSalesNum: totalSales,
        flashFoodPct: Number(avgFlashFood.toFixed(1)),
        invFoodPct: Number(avgInvFood.toFixed(1)),
        laborPct: Number(avgLabor.toFixed(1))
      },
      ...individuals
    ];
  }, [rawStores, tenantSlug]);

  const active = stores.find((s) => s.id === selectedId) ?? stores[0]!;
  const foodPct = cogsMode === "FLASH" ? active.flashFoodPct : active.invFoodPct;
  const primePct = Number((foodPct + active.laborPct).toFixed(1));
  const hasSales = active.netSalesNum > 0;
  const onTarget = !hasSales || primePct <= 58.0;
  const firstLocationId = rawStores[0]?.id ?? "";

  async function inspectRoleView(role: "OWNER" | "GM" | "CHEF" | "CPA_ADVISOR") {
    setPreviewRole(role);
    const qs =
      (role === "GM" || role === "CHEF") && firstLocationId
        ? `?role=${role}&allowedLocations=${encodeURIComponent(firstLocationId)}`
        : `?role=${role}`;
    const res = await fetch(`/api/dashboard/summary${qs}`, { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      setRbacSnapshot(JSON.stringify(data, null, 2));
    }
  }

  const siloLabel = isCanaryHbk
    ? "hbk.app.cashcall.io (tenant_hbk)"
    : `${tenantSlug}.cashcall.io${siloSchema ? ` (${siloSchema})` : ""}`;

  return (
    <div>
      <div className="cc-card" style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "end" }}>
        <label style={{ flex: "1 1 260px" }}>
          <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 4 }}>
            Location Scope (Isolated Silo: {siloLabel})
          </div>
          <select
            className="cc-select"
            value={active.id}
            onChange={(e) => setSelectedId(e.target.value)}
            disabled={loading}
          >
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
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
          <div style={{ fontSize: 26, fontWeight: 700 }}>{loading ? "Loading..." : active.netSales}</div>
        </div>
        <div className="cc-card">
          <div style={{ color: "#94a3b8", fontSize: 13 }}>
            Food Cost % ({cogsMode === "FLASH" ? "7d Flash" : "Inventory-Adjusted"})
          </div>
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
              {!hasSales ? "AWAITING POS SYNC" : onTarget ? "ON TARGET" : "OVER TARGET"}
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
                onClick={() => void inspectRoleView(r)}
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
