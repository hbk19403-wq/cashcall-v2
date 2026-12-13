"use client";

import React, { useCallback, useEffect, useState } from "react";

interface AnomalyRow {
  readonly id: string;
  readonly locationId: string;
  readonly vertical: string;
  readonly businessDate: string;
  readonly alertCategory: string;
  readonly severity: string;
  readonly vendorName: string | null;
  readonly itemLabel: string;
  readonly currentMetricFormatted: string;
  readonly baselineMetricFormatted: string;
  readonly varianceFormatted: string;
  readonly estimatedImpactFormatted: string;
  readonly thresholdFormatted: string;
  readonly summaryText: string;
  readonly evidence: Record<string, unknown>;
  readonly status: string;
}

interface LocationOption {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly vertical: string;
}

interface AnomaliesData {
  readonly locations: readonly LocationOption[];
  readonly openCount: number;
  readonly criticalCount: number;
  readonly totalOpenImpactFormatted: string;
  readonly alerts: readonly AnomalyRow[];
}

const CATEGORY_LABELS: Record<string, string> = {
  PRICE_CREEP: "Price Creep",
  PACK_SIZE_SHRINK: "Pack-Size Shrink",
  SUBSTITUTION_UPCHARGE: "Substitution Upcharge",
  SHORT_SHIP: "Short-Ship",
  UTILITY_PER_OCC_ROOM_SPIKE: "Utility $/Occ Room Spike",
  LABOR_OVERTIME_DRIFT: "Labor Overtime Drift"
};

export function AnomalyCommandPanel() {
  const [data, setData] = useState<AnomaliesData | null>(null);
  const [verticalFilter, setVerticalFilter] = useState<"" | "RESTAURANT" | "HOTEL">("");
  const [locationId, setLocationId] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "warn" | "err"; text: string } | null>(null);

  // Interactive Pack-Size Shrink / Price Creep Audit form (pure strings, zero browser math)
  const [vendorName, setVendorName] = useState("Sysco");
  const [itemLabel, setItemLabel] = useState("Boneless Skinless Chicken Breast");
  const [currentCaseUsd, setCurrentCaseUsd] = useState("120.00");
  const [currentPackSpec, setCurrentPackSpec] = useState("1/36 LB");
  const [baselineCaseUsd, setBaselineCaseUsd] = useState("120.00");
  const [baselinePackSpec, setBaselinePackSpec] = useState("1/40 LB");
  const [thresholdBps, setThresholdBps] = useState("300");

  const loadAnomalies = useCallback(async () => {
    const qs: string[] = [];
    if (verticalFilter) qs.push(`vertical=${encodeURIComponent(verticalFilter)}`);
    if (locationId) qs.push(`locationId=${encodeURIComponent(locationId)}`);
    const suffix = qs.length > 0 ? `?${qs.join("&")}` : "";
    const res = await fetch(`/api/anomalies${suffix}`, { cache: "no-store" });
    if (!res.ok) return;
    const json = (await res.json()) as AnomaliesData;
    setData(json);
    if (!locationId && json.locations.length > 0) {
      setLocationId(json.locations[0]!.id);
    }
  }, [verticalFilter, locationId]);

  useEffect(() => {
    void loadAnomalies();
  }, [loadAnomalies]);

  async function onRunPackCheck(e: React.FormEvent) {
    e.preventDefault();
    if (!locationId) return;
    setBusy(true);
    setNotice(null);
    try {
      const loc = data?.locations.find((l) => l.id === locationId);
      const res = await fetch("/api/anomalies/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scanType: "PACK_PRICE_CREEP",
          locationId,
          vertical: loc?.vertical === "HOTEL" ? "HOTEL" : "RESTAURANT",
          businessDate: new Date().toISOString().slice(0, 10),
          referenceKey: `manual:${Date.now()}`,
          vendorName,
          itemLabel,
          currentCasePriceUsd: currentCaseUsd,
          currentPackSpecRaw: currentPackSpec,
          historicalObservations: [
            { casePriceUsd: baselineCaseUsd, packSpecRaw: baselinePackSpec }
          ],
          thresholdBps: Number(thresholdBps)
        })
      });
      const json = (await res.json()) as {
        ok?: boolean;
        shouldAlert?: boolean;
        silenceReason?: string;
        varianceFormatted?: string;
        alert?: { alertCategory: string; summaryText: string };
        error?: string;
      };
      if (!res.ok || !json.ok) {
        setNotice({ kind: "err", text: `Scan rejected: ${json.error ?? res.status}` });
      } else if (!json.shouldAlert) {
        setNotice({
          kind: "warn",
          text: `No alert triggered (${json.silenceReason}; variance ${json.varianceFormatted ?? "No data"}).`
        });
      } else {
        setNotice({
          kind: "ok",
          text: `Alert logged [${json.alert?.alertCategory}]: ${json.alert?.summaryText}`
        });
        await loadAnomalies();
      }
    } finally {
      setBusy(false);
    }
  }

  async function onUpdateStatus(
    alertId: string,
    alertLocationId: string,
    status: "ACKNOWLEDGED" | "DISPUTED" | "RESOLVED"
  ) {
    setBusy(true);
    try {
      const res = await fetch("/api/anomalies", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ alertId, locationId: alertLocationId, status })
      });
      if (res.ok) await loadAnomalies();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <section className="cc-card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
          <div>
            <div style={{ fontSize: 12, color: "#94a3b8" }}>Phase 6 · Dual-Vertical Margin Protection</div>
            <h1 style={{ margin: "4px 0 0 0", fontSize: 22 }}>
              Price Guard, Pack-Size Shrink, Utility Leaks &amp; Overtime Drift
            </h1>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <select
              className="cc-select"
              value={verticalFilter}
              onChange={(e) => {
                setVerticalFilter(e.target.value as "" | "RESTAURANT" | "HOTEL");
                setLocationId("");
              }}
            >
              <option value="">All Verticals</option>
              <option value="RESTAURANT">Restaurants</option>
              <option value="HOTEL">Hotels &amp; Motels</option>
            </select>
            {data && data.locations.length > 0 && (
              <select
                className="cc-select"
                value={locationId}
                onChange={(e) => setLocationId(e.target.value)}
              >
                {data.locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.name} ({loc.code} · {loc.vertical})
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>
      </section>

      {notice && (
        <div
          className="cc-card"
          style={{
            borderColor:
              notice.kind === "ok" ? "#10b981" : notice.kind === "warn" ? "#f59e0b" : "#ef4444",
            color:
              notice.kind === "ok" ? "#a7f3d0" : notice.kind === "warn" ? "#fde68a" : "#fecaca"
          }}
        >
          {notice.text}
        </div>
      )}

      {/* Server-Computed Summary */}
      <section className="cc-grid">
        <div className="cc-card">
          <div style={{ fontSize: 12, color: "#94a3b8" }}>Open Operational Anomalies</div>
          <div style={{ fontSize: 26, fontWeight: 800, color: "#f87171" }}>
            {data ? `${data.openCount}` : "—"}
          </div>
          <div style={{ fontSize: 12, color: "#94a3b8" }}>
            {data ? `${data.criticalCount} critical alert(s)` : ""}
          </div>
        </div>
        <div className="cc-card">
          <div style={{ fontSize: 12, color: "#94a3b8" }}>Estimated Open Dollar Impact</div>
          <div style={{ fontSize: 26, fontWeight: 800, color: "#fde68a" }}>
            {data ? data.totalOpenImpactFormatted : "No data"}
          </div>
          <div style={{ fontSize: 12, color: "#94a3b8" }}>
            Server-computed in BigInt millicents (zero silent defaults on missing baselines)
          </div>
        </div>
      </section>

      {/* Pack-Size Shrink & Normalized Unit-Cost Scanner */}
      <section className="cc-card">
        <h3 style={{ marginTop: 0 }}>Run Normalized Unit-Cost &amp; Pack-Size Shrink Check</h3>
        <p style={{ fontSize: 13, color: "#94a3b8", marginTop: 0 }}>
          Normalizes vendor pack specs (e.g. <code>1/40 LB</code> vs <code>1/36 LB</code>) into exact
          $/base-unit with round half-even. Alerts stay silent below threshold (e.g. 2.9% at 3.0% cap)
          and on zero/missing baselines.
        </p>
        <form
          onSubmit={onRunPackCheck}
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
            gap: 10
          }}
        >
          <label>
            <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Vendor</div>
            <input className="cc-input" required value={vendorName} onChange={(e) => setVendorName(e.target.value)} />
          </label>
          <label>
            <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Item</div>
            <input className="cc-input" required value={itemLabel} onChange={(e) => setItemLabel(e.target.value)} />
          </label>
          <label>
            <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Current Case Price (USD)</div>
            <input className="cc-input" required value={currentCaseUsd} onChange={(e) => setCurrentCaseUsd(e.target.value)} />
          </label>
          <label>
            <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Current Pack Spec</div>
            <input className="cc-input" required value={currentPackSpec} onChange={(e) => setCurrentPackSpec(e.target.value)} />
          </label>
          <label>
            <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Baseline Case Price (USD)</div>
            <input className="cc-input" required value={baselineCaseUsd} onChange={(e) => setBaselineCaseUsd(e.target.value)} />
          </label>
          <label>
            <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Baseline Pack Spec</div>
            <input className="cc-input" required value={baselinePackSpec} onChange={(e) => setBaselinePackSpec(e.target.value)} />
          </label>
          <label>
            <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Threshold (bps, 300 = 3.0%)</div>
            <input className="cc-input" type="number" min={50} max={5000} value={thresholdBps} onChange={(e) => setThresholdBps(e.target.value)} />
          </label>
          <div style={{ display: "flex", alignItems: "end" }}>
            <button type="submit" className="cc-btn-primary" disabled={busy || !locationId}>
              {busy ? "Scanning..." : "Scan Unit Cost"}
            </button>
          </div>
        </form>
      </section>

      {/* Persisted Tenant Anomaly Feed */}
      <section className="cc-card" style={{ overflowX: "auto" }}>
        <h3 style={{ marginTop: 0 }}>Live Tenant Anomaly Ledger</h3>
        {!data || data.alerts.length === 0 ? (
          <p style={{ color: "#94a3b8", fontSize: 13 }}>
            No operational anomalies logged for this tenant silo yet.
          </p>
        ) : (
          <table className="cc-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Category</th>
                <th>Item / Vendor</th>
                <th>Current vs. Baseline</th>
                <th>Variance</th>
                <th>Impact</th>
                <th>Status &amp; Actions</th>
              </tr>
            </thead>
            <tbody>
              {data.alerts.map((a) => (
                <tr key={a.id}>
                  <td>{a.businessDate}</td>
                  <td>
                    <span className="cc-badge cc-badge-warn">
                      {CATEGORY_LABELS[a.alertCategory] ?? a.alertCategory}
                    </span>
                  </td>
                  <td>
                    <strong>{a.itemLabel}</strong>
                    {a.vendorName ? <div style={{ fontSize: 11.5, color: "#94a3b8" }}>{a.vendorName}</div> : null}
                  </td>
                  <td>
                    {a.currentMetricFormatted} vs. {a.baselineMetricFormatted}
                  </td>
                  <td>{a.varianceFormatted}</td>
                  <td style={{ fontWeight: 700, color: "#fca5a5" }}>{a.estimatedImpactFormatted}</td>
                  <td>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                      <code>{a.status}</code>
                      {a.status === "OPEN" && (
                        <>
                          <button
                            type="button"
                            className="cc-btn-print"
                            disabled={busy}
                            onClick={() => void onUpdateStatus(a.id, a.locationId, "DISPUTED")}
                          >
                            Dispute
                          </button>
                          <button
                            type="button"
                            className="cc-btn-print"
                            disabled={busy}
                            onClick={() => void onUpdateStatus(a.id, a.locationId, "RESOLVED")}
                          >
                            Resolve
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
