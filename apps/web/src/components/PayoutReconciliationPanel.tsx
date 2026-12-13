"use client";

import React, { useCallback, useEffect, useState } from "react";

interface MismatchRow {
  readonly id: string;
  readonly locationId: string;
  readonly vertical: string;
  readonly provider: string;
  readonly businessDate: string;
  readonly referenceId: string;
  readonly classification: string;
  readonly severity: string;
  readonly expectedFormatted: string;
  readonly actualFormatted: string;
  readonly varianceFormatted: string;
  readonly contractedRateFormatted: string;
  readonly actualRateFormatted: string;
  readonly summaryText: string;
  readonly evidence: Record<string, unknown>;
  readonly status: string;
}

interface StatementRow {
  readonly id: string;
  readonly vertical: "HOTEL" | "RESTAURANT";
  readonly provider: string;
  readonly sourceFilename: string;
  readonly periodLabel: string;
  readonly netFormatted: string;
  readonly mismatchesFound: number;
  readonly fileSha256: string;
  readonly createdAt: string;
}

interface LocationOption {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly vertical: string;
}

interface ReconWorkspaceData {
  readonly locations: readonly LocationOption[];
  readonly openMismatchCount: number;
  readonly cleanMatchCount: number;
  readonly totalOpenLeakageFormatted: string;
  readonly mismatches: readonly MismatchRow[];
  readonly recentStatements: readonly StatementRow[];
}

function bufToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

const CLASSIFICATION_LABELS: Record<string, string> = {
  CLEAN_MATCH: "Clean Match",
  UNCHARGED_VCC: "Uncharged Virtual Card",
  PARTIAL_VCC_CHARGE: "Partial VCC Charge",
  COMMISSION_CREEP: "Commission Creep",
  NOSHOW_DISPUTE: "No-Show Dispute",
  CANCELLATION_DISPUTE: "Cancellation Dispute",
  WITHHELD_REFUND: "Withheld Refund",
  TAX_DISCREPANCY: "Sales-Tax Discrepancy",
  GROSS_SALES_MISMATCH: "Gross Sales Mismatch",
  UNMATCHED_PAYOUT_LINE: "Unmatched Payout Line",
  UNMATCHED_FOLIO: "Unmatched PMS Folio",
  UNMATCHED_POS_CHANNEL_DAY: "Unmatched POS Day"
};

export function PayoutReconciliationPanel({
  fixedVertical,
  fixedLocationId,
  onReconciled
}: {
  readonly fixedVertical?: "HOTEL" | "RESTAURANT";
  readonly fixedLocationId?: string;
  readonly onReconciled?: () => Promise<void>;
}) {
  const [vertical, setVertical] = useState<"HOTEL" | "RESTAURANT">(fixedVertical ?? "HOTEL");
  const [locationId, setLocationId] = useState(fixedLocationId ?? "");
  const [data, setData] = useState<ReconWorkspaceData | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "warn" | "err"; text: string } | null>(null);

  // Upload state (pure string inputs, zero browser money math)
  const [provider, setProvider] = useState<string>(fixedVertical === "RESTAURANT" ? "DOORDASH" : "EXPEDIA");
  const [contractedBps, setContractedBps] = useState<string>(
    fixedVertical === "RESTAURANT" ? "2500" : "1800"
  );
  const [fileName, setFileName] = useState("");
  const [csvBase64, setCsvBase64] = useState("");

  useEffect(() => {
    if (fixedLocationId) setLocationId(fixedLocationId);
  }, [fixedLocationId]);

  useEffect(() => {
    if (vertical === "HOTEL") {
      setProvider("EXPEDIA");
      setContractedBps("1800");
    } else {
      setProvider("DOORDASH");
      setContractedBps("2500");
    }
  }, [vertical]);

  const loadState = useCallback(async () => {
    const qsParts = [`vertical=${encodeURIComponent(vertical)}`];
    if (locationId) qsParts.push(`locationId=${encodeURIComponent(locationId)}`);
    const res = await fetch(`/api/reconciliation/mismatches?${qsParts.join("&")}`, {
      cache: "no-store"
    });
    if (!res.ok) return;
    const json = (await res.json()) as ReconWorkspaceData;
    setData(json);
    if (!fixedLocationId && !locationId && json.locations.length > 0) {
      setLocationId(json.locations[0]!.id);
    }
  }, [vertical, locationId, fixedLocationId]);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  async function onUploadStatement(e: React.FormEvent) {
    e.preventDefault();
    const targetLoc = fixedLocationId || locationId;
    if (!targetLoc || !csvBase64) return;
    setBusy(true);
    setNotice(null);
    try {
      const endpoint =
        vertical === "HOTEL" ? "/api/reconciliation/ota" : "/api/reconciliation/delivery";
      const payload =
        vertical === "HOTEL"
          ? {
              locationId: targetLoc,
              provider,
              filename: fileName || "ota-payout.csv",
              csvBase64,
              contractedCommissionBps: Number(contractedBps)
            }
          : {
              locationId: targetLoc,
              channel: provider,
              filename: fileName || "delivery-payout.csv",
              csvBase64,
              contractedCommissionBps: Number(contractedBps)
            };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const json = (await res.json()) as {
        ok?: boolean;
        status?: string;
        statementId?: string;
        mismatchesFound?: number;
        cleanMatchesCount?: number;
        totalLeakageFormatted?: string;
        rejectionCode?: string;
        rejectionReason?: string;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        setNotice({
          kind: "err",
          text: `Statement rejected — zero rows written (${json.rejectionCode ?? json.error}): ${json.rejectionReason ?? "Validation failed."}`
        });
      } else if (json.status === "DUPLICATE_NOOP") {
        setNotice({
          kind: "warn",
          text: `Duplicate statement detected (SHA-256 match on ${json.statementId}); zero rows modified.`
        });
      } else {
        setNotice({
          kind: "ok",
          text: `Reconciled statement ${json.statementId}: ${json.mismatchesFound ?? 0} mismatch(es) totaling ${json.totalLeakageFormatted ?? "$0.00"} · ${json.cleanMatchesCount ?? 0} clean match(es).`
        });
        await loadState();
        if (onReconciled) await onReconciled();
      }
    } finally {
      setBusy(false);
    }
  }

  const activeLocationId = fixedLocationId || locationId;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {!fixedVertical && (
        <section className="cc-card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
            <div>
              <div style={{ fontSize: 12, color: "#94a3b8" }}>Phase 4 · Two-Vertical Payout Audit</div>
              <h2 style={{ margin: "4px 0 0 0" }}>OTA, Virtual Card &amp; 3PD Delivery Reconciliation</h2>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                className={vertical === "HOTEL" ? "cc-btn-primary" : "cc-btn-print"}
                onClick={() => {
                  setVertical("HOTEL");
                  setLocationId("");
                  setNotice(null);
                }}
              >
                Hotels: OTA &amp; Virtual Cards
              </button>
              <button
                type="button"
                className={vertical === "RESTAURANT" ? "cc-btn-primary" : "cc-btn-print"}
                onClick={() => {
                  setVertical("RESTAURANT");
                  setLocationId("");
                  setNotice(null);
                }}
              >
                Restaurants: DoorDash / Uber Eats / Grubhub
              </button>
            </div>
          </div>

          {data && data.locations.length > 0 && (
            <div style={{ marginTop: 12 }}>
              <label style={{ display: "block", maxWidth: 420 }}>
                <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 4 }}>Active Location</div>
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
              </label>
            </div>
          )}
        </section>
      )}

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

      {/* Server-Computed Summary Cards */}
      <section className="cc-grid">
        <div className="cc-card">
          <div style={{ fontSize: 12, color: "#94a3b8" }}>Open Payout Leakage / Disputes</div>
          <div style={{ fontSize: 26, fontWeight: 800, color: "#f87171" }}>
            {data ? data.totalOpenLeakageFormatted : "No data"}
          </div>
          <div style={{ fontSize: 12, color: "#94a3b8" }}>
            {data ? `${data.openMismatchCount} open mismatch(es) requiring action` : ""}
          </div>
        </div>
        <div className="cc-card">
          <div style={{ fontSize: 12, color: "#94a3b8" }}>Verified Clean Matches</div>
          <div style={{ fontSize: 26, fontWeight: 800, color: "#34d399" }}>
            {data ? `${data.cleanMatchCount}` : "—"}
          </div>
          <div style={{ fontSize: 12, color: "#94a3b8" }}>
            Zero silent drops — unmatched folios &amp; POS days always surfaced
          </div>
        </div>
      </section>

      {/* Statement CSV Import Form */}
      <section className="cc-card">
        <h3 style={{ marginTop: 0 }}>
          {vertical === "HOTEL"
            ? "Import Hotel OTA / Virtual Card / Processor Payout Statement (CSV)"
            : "Import Restaurant 3PD Delivery Payout Statement (CSV)"}
        </h3>
        <form
          onSubmit={onUploadStatement}
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
            gap: 10
          }}
        >
          <label>
            <div style={{ fontSize: 11.5, color: "#94a3b8" }}>
              {vertical === "HOTEL" ? "OTA / Processor Provider" : "Delivery Channel"}
            </div>
            <select
              className="cc-select"
              value={provider}
              onChange={(e) => {
                setProvider(e.target.value);
                if (e.target.value === "BOOKING_COM" || e.target.value === "AIRBNB" || e.target.value === "VRBO") {
                  setContractedBps("1500");
                } else if (e.target.value === "EXPEDIA") {
                  setContractedBps("1800");
                } else if (e.target.value === "CARD_PROCESSOR") {
                  setContractedBps("290");
                } else {
                  setContractedBps("2500");
                }
              }}
            >
              {vertical === "HOTEL" ? (
                <>
                  <option value="EXPEDIA">Expedia Partner Central (VCC / Remit)</option>
                  <option value="BOOKING_COM">Booking.com (VCC / Bank Payout)</option>
                  <option value="AIRBNB">Airbnb Payout CSV</option>
                  <option value="VRBO">Vrbo Payout CSV</option>
                  <option value="CARD_PROCESSOR">Card Processor Settlement Batch</option>
                </>
              ) : (
                <>
                  <option value="DOORDASH">DoorDash Payout CSV</option>
                  <option value="UBER_EATS">Uber Eats Payout CSV</option>
                  <option value="GRUBHUB">Grubhub Payout CSV</option>
                </>
              )}
            </select>
          </label>
          <label>
            <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Contracted Commission Cap (bps, e.g. 1800 = 18%)</div>
            <input
              className="cc-input"
              type="number"
              min={0}
              max={5000}
              required
              value={contractedBps}
              onChange={(e) => setContractedBps(e.target.value)}
            />
          </label>
          <label>
            <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Statement CSV (Max 5 MB)</div>
            <input
              type="file"
              accept=".csv,text/csv"
              style={{ color: "#e2e8f0", fontSize: 13 }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                setFileName(file.name);
                void file.arrayBuffer().then((b) => setCsvBase64(bufToBase64(b)));
              }}
            />
          </label>
          <div style={{ display: "flex", alignItems: "end" }}>
            <button
              type="submit"
              className="cc-btn-primary"
              disabled={busy || !activeLocationId || !csvBase64}
            >
              {busy ? "Reconciling..." : "Verify Totals & Reconcile"}
            </button>
          </div>
        </form>
      </section>

      {/* Mismatches & Evidence Table */}
      <section className="cc-card" style={{ overflowX: "auto" }}>
        <h3 style={{ marginTop: 0 }}>Reconciliation Results &amp; Dispute Evidence</h3>
        {!data || data.mismatches.length === 0 ? (
          <p style={{ color: "#94a3b8", fontSize: 13 }}>
            No payout statements reconciled yet for this scope.
          </p>
        ) : (
          <table className="cc-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Provider</th>
                <th>Reference</th>
                <th>Classification</th>
                <th>Expected / Actual</th>
                <th>Variance</th>
                <th>Rate (Contract / Actual)</th>
                <th>Evidence &amp; Summary</th>
              </tr>
            </thead>
            <tbody>
              {data.mismatches.map((m) => (
                <tr key={m.id}>
                  <td>{m.businessDate}</td>
                  <td>{m.provider}</td>
                  <td><code>{m.referenceId}</code></td>
                  <td>
                    <span
                      className={`cc-badge ${
                        m.classification === "CLEAN_MATCH"
                          ? "cc-badge-ok"
                          : "cc-badge-warn"
                      }`}
                    >
                      {CLASSIFICATION_LABELS[m.classification] ?? m.classification}
                    </span>
                  </td>
                  <td>
                    {m.expectedFormatted} / {m.actualFormatted}
                  </td>
                  <td style={{ fontWeight: 700, color: m.classification === "CLEAN_MATCH" ? "#34d399" : "#fca5a5" }}>
                    {m.varianceFormatted}
                  </td>
                  <td>
                    {m.contractedRateFormatted} / {m.actualRateFormatted}
                  </td>
                  <td style={{ maxWidth: 360 }}>
                    <div style={{ fontSize: 12.5 }}>{m.summaryText}</div>
                    <details style={{ fontSize: 11.5, color: "#94a3b8", marginTop: 4 }}>
                      <summary>Evidence payload</summary>
                      <pre style={{ margin: "4px 0 0 0", whiteSpace: "pre-wrap" }}>
                        {JSON.stringify(m.evidence, null, 2)}
                      </pre>
                    </details>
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
