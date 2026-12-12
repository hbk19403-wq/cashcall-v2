"use client";

import React, { useEffect, useMemo, useState } from "react";

interface ApiStoreRow {
  readonly id: string;
  readonly name: string;
  readonly vertical?: "RESTAURANT" | "HOTEL";
  readonly dayState?: string;
  readonly missingInputs?: readonly string[];
  readonly foodPct: string;
  readonly netSalesFormatted?: string;
  readonly laborPct?: string;
  readonly primePct?: string;
  readonly primeCostBps?: number | null;
  readonly salariedPayrollFormatted?: string;
}

interface SummaryPayload {
  readonly dataSource: string;
  readonly siloSchema?: string;
  readonly role: string;
  readonly visibleLocationCount: number;
  readonly groupRollup?: ApiStoreRow | null;
  readonly stores: readonly ApiStoreRow[];
}

export function HbkLocationDashboard({
  tenantSlug = "workspace"
}: {
  tenantSlug?: string;
  isCanaryHbk?: boolean;
}) {
  const [loading, setLoading] = useState(true);
  const [siloSchema, setSiloSchema] = useState<string>("");
  const [rawStores, setRawStores] = useState<readonly ApiStoreRow[]>([]);
  const [groupRollup, setGroupRollup] = useState<ApiStoreRow | null>(null);
  const [selectedId, setSelectedId] = useState("ALL");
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
          setGroupRollup(data.groupRollup ?? null);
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

  // Pure display list — every figure is server-computed via @cashcall/domain-accounting (zero browser math)
  const stores = useMemo<readonly ApiStoreRow[]>(() => {
    if (rawStores.length === 0) {
      return [
        {
          id: "ALL",
          name: `${tenantSlug} — Awaiting First POS / PMS Sync`,
          dayState: "UNSYNCED",
          missingInputs: ["pos_sales", "food_cogs", "payroll_labor"],
          netSalesFormatted: "No data",
          foodPct: "No data",
          laborPct: "No data",
          primePct: "No data",
          primeCostBps: null
        }
      ];
    }
    if (rawStores.length > 1 && groupRollup) {
      return [groupRollup, ...rawStores];
    }
    return rawStores;
  }, [rawStores, groupRollup, tenantSlug]);

  const active = stores.find((s) => s.id === selectedId) ?? stores[0]!;
  const primeBps = active.primeCostBps ?? null;
  const onTarget = primeBps === null || primeBps <= 5800;
  const barWidthPct = primeBps !== null ? Math.min(100, Math.max(0, Math.round(primeBps / 100))) : 0;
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

  const siloLabel = `${tenantSlug}.cashcall.io${siloSchema ? ` (${siloSchema})` : ""}`;
  const statusBadgeText =
    active.dayState === "UNSYNCED"
      ? "UNSYNCED"
      : active.dayState === "PARTIAL"
        ? "PARTIAL DATA"
        : primeBps === null
          ? "NO DATA"
          : onTarget
            ? "ON TARGET"
            : "OVER TARGET";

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
        {active.missingInputs && active.missingInputs.length > 0 && (
          <div style={{ fontSize: 12.5, color: "#fde68a" }}>
            Missing feeds: <strong>{active.missingInputs.join(", ")}</strong>
          </div>
        )}
      </div>

      <div className="cc-grid">
        <div className="cc-card">
          <div style={{ color: "#94a3b8", fontSize: 13 }}>True Net Sales (Server-Computed)</div>
          <div style={{ fontSize: 26, fontWeight: 700 }}>
            {loading ? "Loading..." : active.netSalesFormatted ?? "No data"}
          </div>
        </div>
        <div className="cc-card">
          <div style={{ color: "#94a3b8", fontSize: 13 }}>Food Cost % (Verified Invoices)</div>
          <div style={{ fontSize: 26, fontWeight: 700 }}>
            {loading ? "Loading..." : active.foodPct}
          </div>
        </div>
        <div className="cc-card">
          <div style={{ color: "#94a3b8", fontSize: 13 }}>Fully Burdened Labor % (Excl. Tips)</div>
          <div style={{ fontSize: 26, fontWeight: 700 }}>
            {loading ? "Loading..." : active.laborPct ?? "No data"}
          </div>
        </div>
        <div className="cc-card">
          <div style={{ color: "#94a3b8", fontSize: 13 }}>
            Prime Cost % (Target ≤ 58.0%){" "}
            <span className={`cc-badge ${onTarget && primeBps !== null ? "cc-badge-ok" : "cc-badge-warn"}`}>
              {statusBadgeText}
            </span>
          </div>
          <div style={{ fontSize: 26, fontWeight: 700, color: onTarget ? "#34d399" : "#fbbf24" }}>
            {loading ? "Loading..." : active.primePct ?? "No data"}
          </div>
          <div className="cc-bar-track">
            <div className="cc-bar-fill" style={{ width: `${barWidthPct}%` }} />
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
