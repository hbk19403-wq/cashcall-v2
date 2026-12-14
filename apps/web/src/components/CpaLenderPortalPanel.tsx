"use client";

import React, { useCallback, useEffect, useState } from "react";
import { PrintReportButton } from "./PrintReportButton";

interface LocationItem {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly vertical: string;
  readonly stateCode: string;
}

interface ClosedPeriodItem {
  readonly id: string;
  readonly locationId: string;
  readonly vertical: string;
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly status: string;
  readonly revenueFormatted: string;
  readonly opexFormatted: string;
  readonly capexPipFormatted: string;
  readonly taxFormatted: string;
  readonly ledgerSha256Checksum: string | null;
  readonly lockedAt: string | null;
}

interface CpaOverviewResponse {
  readonly role: string;
  readonly readOnly: boolean;
  readonly locations: readonly LocationItem[];
  readonly closedPeriods: readonly ClosedPeriodItem[];
}

interface PnlLineItem {
  readonly code: string;
  readonly label: string;
  readonly amountFormatted: string;
  readonly pctOfRevenueFormatted: string;
}

interface PnlJsonResponse {
  readonly vertical: "HOTEL" | "RESTAURANT";
  readonly locationId: string;
  readonly locationName: string;
  readonly stateCode: string;
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly daysWithData: number;
  readonly periodLockStatus: "OPEN" | "SOFT_CLOSED" | "LOCKED";
  readonly computedControlHash: string;
  readonly storedControlHash: string | null;
  readonly lockedAt: string | null;
  readonly revenueLines: readonly PnlLineItem[];
  readonly totalOperatingRevenueFormatted: string;
  readonly opexLines: readonly PnlLineItem[];
  readonly totalOpexFormatted: string;
  readonly opexRatioFormatted: string;
  readonly noiFormatted: string;
  readonly noiMarginFormatted: string;
  readonly capexPipLines: readonly PnlLineItem[];
  readonly totalCapexPipFormatted: string;
  readonly netCashFlowAfterCapexFormatted: string;
  readonly passThroughTaxFormatted: string;
  readonly hotelKpis: {
    readonly availableRoomNights: number;
    readonly occupiedRoomNights: number;
    readonly occupancyFormatted: string;
    readonly adrFormatted: string;
    readonly revparFormatted: string;
    readonly cporFormatted: string;
    readonly netRevparOperatingFormatted: string;
    readonly netRevparPostOtaFormatted: string;
  } | null;
  readonly restaurantKpis: {
    readonly primeCostFormatted: string;
    readonly primeCostPctFormatted: string;
    readonly foodCostPctFormatted: string;
    readonly laborCostPctFormatted: string;
  } | null;
  readonly taxSummary: {
    readonly taxKind: "SALES_TAX" | "OCCUPANCY_TAX";
    readonly configuredTaxRateFormatted: string;
    readonly taxableBaseFormatted: string;
    readonly collectedTaxFormatted: string;
    readonly platformRemittedTaxFormatted: string;
    readonly netDirectRemittanceDueFormatted: string;
    readonly effectiveRateFormatted: string;
  };
}

interface TaxExportJsonResponse {
  readonly vertical: "HOTEL" | "RESTAURANT";
  readonly taxKind: "SALES_TAX" | "OCCUPANCY_TAX";
  readonly locationName: string;
  readonly stateCode: string;
  readonly configuredTaxRateFormatted: string;
  readonly totals: {
    readonly taxableBaseFormatted: string;
    readonly nonTaxableOrOtherFormatted: string;
    readonly collectedTaxFormatted: string;
    readonly expectedTaxFormatted: string;
    readonly platformRemittedTaxFormatted: string;
    readonly netDirectRemittanceDueFormatted: string;
    readonly effectiveTaxRateFormatted: string;
  };
  readonly rows: readonly {
    readonly businessDate: string;
    readonly taxableBaseFormatted: string;
    readonly collectedTaxFormatted: string;
    readonly platformRemittedTaxFormatted: string;
    readonly netDirectRemittanceDueFormatted: string;
    readonly effectiveTaxRateFormatted: string;
  }[];
}

function defaultMonthRange(): { start: string; end: string } {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  return { start: `${y}-${m}-01`, end: `${y}-${m}-${d}` };
}

function buildPeriodQuery(
  locationId: string,
  periodStart: string,
  periodEnd: string,
  format?: "csv"
): string {
  const parts = [
    `locationId=${encodeURIComponent(locationId)}`,
    `periodStart=${encodeURIComponent(periodStart)}`,
    `periodEnd=${encodeURIComponent(periodEnd)}`
  ];
  if (format) parts.push(`format=${encodeURIComponent(format)}`);
  return parts.join("&");
}

export function CpaLenderPortalPanel({
  initialSection = "pnl"
}: {
  readonly initialSection?: "pnl" | "tax";
}) {
  const initialRange = defaultMonthRange();
  const [overview, setOverview] = useState<CpaOverviewResponse | null>(null);
  const [locationId, setLocationId] = useState("");
  const [periodStart, setPeriodStart] = useState(initialRange.start);
  const [periodEnd, setPeriodEnd] = useState(initialRange.end);
  const [activeTab, setActiveTab] = useState<"pnl" | "tax">(initialSection);
  const [pnl, setPnl] = useState<PnlJsonResponse | null>(null);
  const [taxExport, setTaxExport] = useState<TaxExportJsonResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "warn" | "err"; text: string } | null>(null);

  const loadOverview = useCallback(async () => {
    const res = await fetch("/api/cpa/pnl", { cache: "no-store" });
    if (!res.ok) {
      setNotice({
        kind: "err",
        text: `Unable to load CPA / Lender portal (HTTP ${res.status}). Ensure your role has CPA or Lender export access.`
      });
      return;
    }
    const json = (await res.json()) as CpaOverviewResponse;
    setOverview(json);
    if (!locationId && json.locations.length > 0) {
      setLocationId(json.locations[0]!.id);
    }
  }, [locationId]);

  const loadPeriodReports = useCallback(
    async (locId: string, start: string, end: string) => {
      if (!locId || !start || !end) return;
      setBusy(true);
      setNotice(null);
      try {
        const qs = buildPeriodQuery(locId, start, end);
        const [pnlRes, taxRes] = await Promise.all([
          fetch(`/api/cpa/pnl?${qs}`, { cache: "no-store" }),
          fetch(`/api/cpa/tax-export?${qs}`, { cache: "no-store" })
        ]);
        if (!pnlRes.ok) {
          const err = (await pnlRes.json().catch(() => ({}))) as { error?: string };
          setNotice({ kind: "err", text: `P&L load failed: ${err.error ?? pnlRes.status}` });
          setPnl(null);
          return;
        }
        setPnl((await pnlRes.json()) as PnlJsonResponse);
        if (taxRes.ok) {
          setTaxExport((await taxRes.json()) as TaxExportJsonResponse);
        }
      } finally {
        setBusy(false);
      }
    },
    []
  );

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (locationId && periodStart && periodEnd) {
      void loadPeriodReports(locationId, periodStart, periodEnd);
    }
  }, [locationId, periodStart, periodEnd, loadPeriodReports]);

  async function onLockPeriod() {
    if (!locationId || !periodStart || !periodEnd || overview?.readOnly) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch("/api/accounting/lock-period", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ locationId, periodStart, periodEnd })
      });
      const json = (await res.json().catch(() => ({}))) as {
        locked?: boolean;
        ledgerSha256Checksum?: string;
        error?: string;
        message?: string;
      };
      if (!res.ok) {
        setNotice({
          kind: "err",
          text: `Period lock blocked (HTTP ${res.status}): ${json.message ?? json.error ?? "Failed"}`
        });
        return;
      }
      setNotice({
        kind: "ok",
        text: `Period locked in PostgreSQL. SHA-256 Control Hash: ${json.ledgerSha256Checksum ?? ""}`
      });
      await Promise.all([
        loadOverview(),
        loadPeriodReports(locationId, periodStart, periodEnd)
      ]);
    } finally {
      setBusy(false);
    }
  }

  const csvQuery =
    locationId && periodStart && periodEnd
      ? buildPeriodQuery(locationId, periodStart, periodEnd, "csv")
      : "";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <section className="cc-card">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 12
          }}
        >
          <div>
            <div style={{ fontSize: 12, color: "#94a3b8" }}>
              Phase 7 · CPA, Lender &amp; Tax Filing Portal (Neon Tenant RLS)
            </div>
            <h1 style={{ margin: "4px 0 0 0", fontSize: 22 }}>
              {activeTab === "tax"
                ? "Sales & Occupancy Tax Filing Exports"
                : "Lender-Ready Monthly P&L (OpEx vs. CapEx/PIP) & Period Close"}
            </h1>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            {overview && (
              <span
                className={
                  overview.readOnly ? "cc-badge cc-badge-warn" : "cc-badge cc-badge-ok"
                }
              >
                {overview.readOnly
                  ? `Read-Only Audit Role (${overview.role})`
                  : `Role: ${overview.role}`}
              </span>
            )}
            <PrintReportButton label="Print Packet" />
          </div>
        </div>

        <div
          style={{
            display: "flex",
            gap: 8,
            marginTop: 14,
            flexWrap: "wrap"
          }}
        >
          <button
            type="button"
            className={activeTab === "pnl" ? "cc-btn-primary" : "cc-btn-print"}
            onClick={() => setActiveTab("pnl")}
          >
            Lender P&amp;L (OpEx vs. CapEx/PIP)
          </button>
          <button
            type="button"
            className={activeTab === "tax" ? "cc-btn-primary" : "cc-btn-print"}
            onClick={() => setActiveTab("tax")}
          >
            Sales &amp; Occupancy Tax Export
          </button>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
            gap: 12,
            marginTop: 14
          }}
        >
          <label>
            <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 4 }}>
              Property / Restaurant Location
            </div>
            <select
              className="cc-select"
              value={locationId}
              onChange={(e) => setLocationId(e.target.value)}
            >
              {overview?.locations.length ? (
                overview.locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    [{loc.vertical}] {loc.name} ({loc.stateCode})
                  </option>
                ))
              ) : (
                <option value="">No active locations found</option>
              )}
            </select>
          </label>
          <label>
            <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 4 }}>Period Start</div>
            <input
              type="date"
              className="cc-input"
              value={periodStart}
              onChange={(e) => setPeriodStart(e.target.value)}
            />
          </label>
          <label>
            <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 4 }}>Period End</div>
            <input
              type="date"
              className="cc-input"
              value={periodEnd}
              onChange={(e) => setPeriodEnd(e.target.value)}
            />
          </label>
        </div>

        {csvQuery && (
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 14 }}>
            <a className="cc-btn-primary" href={`/api/cpa/pnl?${csvQuery}`}>
              Download Lender P&amp;L CSV
            </a>
            <a className="cc-btn-print" href={`/api/cpa/tax-export?${csvQuery}`}>
              Download Tax Filing CSV
            </a>
            {!overview?.readOnly && pnl && pnl.periodLockStatus !== "LOCKED" && (
              <button
                type="button"
                className="cc-btn-print"
                disabled={busy}
                onClick={onLockPeriod}
              >
                Close &amp; Lock Period (SHA-256)
              </button>
            )}
          </div>
        )}

        {notice && (
          <div
            style={{
              marginTop: 12,
              padding: "10px 12px",
              borderRadius: 8,
              fontSize: 13,
              background:
                notice.kind === "err"
                  ? "rgba(239,68,68,0.15)"
                  : notice.kind === "warn"
                    ? "rgba(245,158,11,0.15)"
                    : "rgba(16,185,129,0.15)",
              border: "1px solid rgba(148,163,184,0.25)"
            }}
          >
            {notice.text}
          </div>
        )}
      </section>

      {pnl && activeTab === "pnl" && (
        <>
          <section className="cc-card">
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: 8,
                marginBottom: 12
              }}
            >
              <div>
                <h2 style={{ margin: 0, fontSize: 18 }}>
                  {pnl.locationName} · {pnl.vertical} ({pnl.periodStart} to {pnl.periodEnd})
                </h2>
                <div style={{ fontSize: 12, color: "#94a3b8", marginTop: 4 }}>
                  Days with posted ledgers: {pnl.daysWithData} · All totals computed server-side in
                  exact integer millicents
                </div>
              </div>
              <span
                className={
                  pnl.periodLockStatus === "LOCKED"
                    ? "cc-badge cc-badge-ok"
                    : "cc-badge cc-badge-warn"
                }
              >
                Period Status: {pnl.periodLockStatus}
              </span>
            </div>

            {pnl.hotelKpis && (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
                  gap: 10,
                  marginBottom: 16
                }}
              >
                <div className="cc-card" style={{ margin: 0, padding: 12 }}>
                  <div style={{ fontSize: 11, color: "#94a3b8" }}>Occupancy %</div>
                  <div style={{ fontSize: 20, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
                    {pnl.hotelKpis.occupancyFormatted}
                  </div>
                  <div style={{ fontSize: 11, color: "#94a3b8" }}>
                    {pnl.hotelKpis.occupiedRoomNights} / {pnl.hotelKpis.availableRoomNights} nights
                  </div>
                </div>
                <div className="cc-card" style={{ margin: 0, padding: 12 }}>
                  <div style={{ fontSize: 11, color: "#94a3b8" }}>ADR</div>
                  <div style={{ fontSize: 20, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
                    {pnl.hotelKpis.adrFormatted}
                  </div>
                </div>
                <div className="cc-card" style={{ margin: 0, padding: 12 }}>
                  <div style={{ fontSize: 11, color: "#94a3b8" }}>RevPAR</div>
                  <div style={{ fontSize: 20, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
                    {pnl.hotelKpis.revparFormatted}
                  </div>
                </div>
                <div className="cc-card" style={{ margin: 0, padding: 12 }}>
                  <div style={{ fontSize: 11, color: "#94a3b8" }}>CPOR (OpEx)</div>
                  <div style={{ fontSize: 20, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
                    {pnl.hotelKpis.cporFormatted}
                  </div>
                </div>
                <div className="cc-card" style={{ margin: 0, padding: 12 }}>
                  <div style={{ fontSize: 11, color: "#94a3b8" }}>Operating Net RevPAR</div>
                  <div style={{ fontSize: 20, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
                    {pnl.hotelKpis.netRevparOperatingFormatted}
                  </div>
                </div>
                <div className="cc-card" style={{ margin: 0, padding: 12 }}>
                  <div style={{ fontSize: 11, color: "#94a3b8" }}>Post-OTA Net RevPAR</div>
                  <div style={{ fontSize: 20, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
                    {pnl.hotelKpis.netRevparPostOtaFormatted}
                  </div>
                </div>
              </div>
            )}

            {pnl.restaurantKpis && (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
                  gap: 10,
                  marginBottom: 16
                }}
              >
                <div className="cc-card" style={{ margin: 0, padding: 12 }}>
                  <div style={{ fontSize: 11, color: "#94a3b8" }}>Prime Cost ($)</div>
                  <div style={{ fontSize: 20, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
                    {pnl.restaurantKpis.primeCostFormatted}
                  </div>
                </div>
                <div className="cc-card" style={{ margin: 0, padding: 12 }}>
                  <div style={{ fontSize: 11, color: "#94a3b8" }}>Prime Cost %</div>
                  <div style={{ fontSize: 20, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
                    {pnl.restaurantKpis.primeCostPctFormatted}
                  </div>
                </div>
                <div className="cc-card" style={{ margin: 0, padding: 12 }}>
                  <div style={{ fontSize: 11, color: "#94a3b8" }}>Food &amp; Bev Cost %</div>
                  <div style={{ fontSize: 20, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
                    {pnl.restaurantKpis.foodCostPctFormatted}
                  </div>
                </div>
                <div className="cc-card" style={{ margin: 0, padding: 12 }}>
                  <div style={{ fontSize: 11, color: "#94a3b8" }}>Burdened Labor %</div>
                  <div style={{ fontSize: 20, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
                    {pnl.restaurantKpis.laborCostPctFormatted}
                  </div>
                </div>
              </div>
            )}

            <div style={{ overflowX: "auto" }}>
              <table className="cc-table">
                <thead>
                  <tr>
                    <th>Section / Line Item</th>
                    <th>Amount (USD)</th>
                    <th>% of Operating Revenue</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td colSpan={3} style={{ fontWeight: 700, color: "#94a3b8" }}>
                      OPERATING REVENUE
                    </td>
                  </tr>
                  {pnl.revenueLines.map((line) => (
                    <tr key={line.code}>
                      <td>{line.label}</td>
                      <td style={{ fontVariantNumeric: "tabular-nums" }}>{line.amountFormatted}</td>
                      <td style={{ fontVariantNumeric: "tabular-nums" }}>
                        {line.pctOfRevenueFormatted}
                      </td>
                    </tr>
                  ))}
                  <tr style={{ fontWeight: 700 }}>
                    <td>Total Operating Revenue</td>
                    <td style={{ fontVariantNumeric: "tabular-nums" }}>
                      {pnl.totalOperatingRevenueFormatted}
                    </td>
                    <td>100.00%</td>
                  </tr>

                  <tr>
                    <td colSpan={3} style={{ fontWeight: 700, color: "#94a3b8" }}>
                      ROUTINE OPERATING EXPENSES (OPEX — EXCLUDES CAPEX / PIP)
                    </td>
                  </tr>
                  {pnl.opexLines.map((line) => (
                    <tr key={line.code}>
                      <td>{line.label}</td>
                      <td style={{ fontVariantNumeric: "tabular-nums" }}>{line.amountFormatted}</td>
                      <td style={{ fontVariantNumeric: "tabular-nums" }}>
                        {line.pctOfRevenueFormatted}
                      </td>
                    </tr>
                  ))}
                  <tr style={{ fontWeight: 700 }}>
                    <td>Total Operating Expenses (OpEx)</td>
                    <td style={{ fontVariantNumeric: "tabular-nums" }}>
                      {pnl.totalOpexFormatted}
                    </td>
                    <td style={{ fontVariantNumeric: "tabular-nums" }}>
                      {pnl.opexRatioFormatted}
                    </td>
                  </tr>
                  <tr style={{ fontWeight: 700, background: "rgba(16,185,129,0.12)" }}>
                    <td>Net Operating Income (NOI — Lender Underwriting Basis)</td>
                    <td style={{ fontVariantNumeric: "tabular-nums" }}>{pnl.noiFormatted}</td>
                    <td style={{ fontVariantNumeric: "tabular-nums" }}>
                      {pnl.noiMarginFormatted}
                    </td>
                  </tr>

                  <tr>
                    <td colSpan={3} style={{ fontWeight: 700, color: "#f59e0b" }}>
                      BELOW-THE-LINE CAPITAL EXPENDITURE / FRANCHISE PIP (SEPARATED FROM NOI)
                    </td>
                  </tr>
                  {pnl.capexPipLines.map((line) => (
                    <tr key={line.code}>
                      <td>{line.label}</td>
                      <td style={{ fontVariantNumeric: "tabular-nums" }}>{line.amountFormatted}</td>
                      <td style={{ fontVariantNumeric: "tabular-nums" }}>
                        {line.pctOfRevenueFormatted}
                      </td>
                    </tr>
                  ))}
                  <tr style={{ fontWeight: 700 }}>
                    <td>Total CapEx / Franchise PIP</td>
                    <td style={{ fontVariantNumeric: "tabular-nums" }}>
                      {pnl.totalCapexPipFormatted}
                    </td>
                    <td>—</td>
                  </tr>
                  <tr style={{ fontWeight: 700 }}>
                    <td>Net Cash Flow After CapEx / PIP</td>
                    <td style={{ fontVariantNumeric: "tabular-nums" }}>
                      {pnl.netCashFlowAfterCapexFormatted}
                    </td>
                    <td>—</td>
                  </tr>
                  <tr>
                    <td style={{ color: "#94a3b8" }}>
                      Memo: Pass-Through {pnl.taxSummary.taxKind === "OCCUPANCY_TAX" ? "Occupancy" : "Sales"}{" "}
                      Tax Liability (Excluded from Revenue &amp; OpEx)
                    </td>
                    <td style={{ fontVariantNumeric: "tabular-nums" }}>
                      {pnl.passThroughTaxFormatted}
                    </td>
                    <td>—</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div
              style={{
                marginTop: 14,
                padding: 12,
                borderRadius: 8,
                background: "rgba(15,23,42,0.7)",
                fontSize: 12
              }}
            >
              <div style={{ color: "#94a3b8", marginBottom: 4 }}>
                Tamper-Evident Period Control Hash (SHA-256 over Daily Ledgers + Verified Invoices +
                P&amp;L Totals)
              </div>
              <code style={{ wordBreak: "break-all" }}>
                {pnl.storedControlHash ?? pnl.computedControlHash}
              </code>
            </div>
          </section>
        </>
      )}

      {taxExport && activeTab === "tax" && (
        <section className="cc-card">
          <h2 style={{ marginTop: 0, fontSize: 18 }}>
            {taxExport.taxKind === "OCCUPANCY_TAX"
              ? "Hotel Occupancy & Transient Tax Schedule"
              : "Restaurant Sales & Marketplace Facilitator Tax Schedule"}{" "}
            · {taxExport.locationName} ({taxExport.stateCode})
          </h2>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
              gap: 10,
              marginBottom: 16
            }}
          >
            <div className="cc-card" style={{ margin: 0, padding: 12 }}>
              <div style={{ fontSize: 11, color: "#94a3b8" }}>Taxable Base</div>
              <div style={{ fontSize: 18, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
                {taxExport.totals.taxableBaseFormatted}
              </div>
            </div>
            <div className="cc-card" style={{ margin: 0, padding: 12 }}>
              <div style={{ fontSize: 11, color: "#94a3b8" }}>Tax Collected</div>
              <div style={{ fontSize: 18, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
                {taxExport.totals.collectedTaxFormatted}
              </div>
            </div>
            <div className="cc-card" style={{ margin: 0, padding: 12 }}>
              <div style={{ fontSize: 11, color: "#94a3b8" }}>OTA / Marketplace Remitted</div>
              <div style={{ fontSize: 18, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
                {taxExport.totals.platformRemittedTaxFormatted}
              </div>
            </div>
            <div className="cc-card" style={{ margin: 0, padding: 12 }}>
              <div style={{ fontSize: 11, color: "#94a3b8" }}>Net Direct Remittance Due</div>
              <div style={{ fontSize: 18, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
                {taxExport.totals.netDirectRemittanceDueFormatted}
              </div>
            </div>
            <div className="cc-card" style={{ margin: 0, padding: 12 }}>
              <div style={{ fontSize: 11, color: "#94a3b8" }}>
                Effective Rate (Config {taxExport.configuredTaxRateFormatted})
              </div>
              <div style={{ fontSize: 18, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>
                {taxExport.totals.effectiveTaxRateFormatted}
              </div>
            </div>
          </div>

          <div style={{ overflowX: "auto" }}>
            <table className="cc-table">
              <thead>
                <tr>
                  <th>Business Date</th>
                  <th>Taxable Base</th>
                  <th>Collected Tax</th>
                  <th>Platform Remitted</th>
                  <th>Net Direct Due</th>
                  <th>Effective Rate</th>
                </tr>
              </thead>
              <tbody>
                {taxExport.rows.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ color: "#94a3b8" }}>
                      No posted business dates in selected range.
                    </td>
                  </tr>
                ) : (
                  taxExport.rows.map((r) => (
                    <tr key={r.businessDate}>
                      <td>{r.businessDate}</td>
                      <td style={{ fontVariantNumeric: "tabular-nums" }}>{r.taxableBaseFormatted}</td>
                      <td style={{ fontVariantNumeric: "tabular-nums" }}>{r.collectedTaxFormatted}</td>
                      <td style={{ fontVariantNumeric: "tabular-nums" }}>
                        {r.platformRemittedTaxFormatted}
                      </td>
                      <td style={{ fontVariantNumeric: "tabular-nums" }}>
                        {r.netDirectRemittanceDueFormatted}
                      </td>
                      <td style={{ fontVariantNumeric: "tabular-nums" }}>
                        {r.effectiveTaxRateFormatted}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="cc-card" style={{ overflowX: "auto" }}>
        <h2 style={{ marginTop: 0, fontSize: 18 }}>
          Closed Accounting Periods &amp; SHA-256 Control Hashes (PostgreSQL)
        </h2>
        <table className="cc-table">
          <thead>
            <tr>
              <th>Period</th>
              <th>Location</th>
              <th>Vertical</th>
              <th>Status</th>
              <th>Revenue</th>
              <th>OpEx</th>
              <th>CapEx / PIP</th>
              <th>SHA-256 Control Hash</th>
            </tr>
          </thead>
          <tbody>
            {!overview || overview.closedPeriods.length === 0 ? (
              <tr>
                <td colSpan={8} style={{ color: "#94a3b8" }}>
                  No closed periods recorded yet. Select a month above and lock it to seal the
                  ledger hash in PostgreSQL.
                </td>
              </tr>
            ) : (
              overview.closedPeriods.map((p) => (
                <tr key={p.id}>
                  <td>
                    {p.periodStart} → {p.periodEnd}
                  </td>
                  <td>{p.locationId}</td>
                  <td>{p.vertical}</td>
                  <td>
                    <span className="cc-badge cc-badge-ok">{p.status}</span>
                  </td>
                  <td style={{ fontVariantNumeric: "tabular-nums" }}>{p.revenueFormatted}</td>
                  <td style={{ fontVariantNumeric: "tabular-nums" }}>{p.opexFormatted}</td>
                  <td style={{ fontVariantNumeric: "tabular-nums" }}>{p.capexPipFormatted}</td>
                  <td>
                    <code style={{ fontSize: 11 }}>
                      {p.ledgerSha256Checksum
                        ? `${p.ledgerSha256Checksum.slice(0, 16)}…${p.ledgerSha256Checksum.slice(-8)}`
                        : "—"}
                    </code>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>
    </div>
  );
}
