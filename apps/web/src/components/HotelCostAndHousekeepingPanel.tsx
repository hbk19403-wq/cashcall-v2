"use client";

import React, { useCallback, useEffect, useState } from "react";

interface CostSummaryData {
  readonly opexTotalFormatted: string;
  readonly capexPipTotalFormatted: string;
  readonly surchargesTotalFormatted: string;
  readonly verifiedInvoiceCount: number;
  readonly hitlPendingCount: number;
  readonly accrualsByBucket: readonly { bucket: string; totalFormatted: string }[];
  readonly housekeepingDays: readonly {
    businessDate: string;
    workedMinutes: number;
    overtimeMinutes: number;
    checkoutsCount: number;
    stayoversCount: number;
    burdenedLaborFormatted: string;
    minutesPerCheckoutEqFormatted: string;
    alertThresholdMin: number;
    isOverThreshold: boolean;
  }[];
}

function bufToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

export function HotelCostAndHousekeepingPanel({
  locationId,
  onCostsUpdated
}: {
  readonly locationId: string;
  readonly onCostsUpdated: () => Promise<void>;
}) {
  const [summary, setSummary] = useState<CostSummaryData | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Invoice form state
  const [vendorName, setVendorName] = useState("Georgia Power Utility");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [invoiceDate, setInvoiceDate] = useState("2026-11-30");
  const [servicePeriodStart, setServicePeriodStart] = useState("2026-11-01");
  const [servicePeriodEnd, setServicePeriodEnd] = useState("2026-11-30");
  const [lineDescription, setLineDescription] = useState(
    "Commercial Electric kWh Service 11/01-11/30"
  );
  const [lineQty, setLineQty] = useState("1");
  const [lineUnitPrice, setLineUnitPrice] = useState("4500.00");
  const [lineExtendedUsd, setLineExtendedUsd] = useState("4500.00");
  const [surchargeUsd, setSurchargeUsd] = useState("0.00");
  const [taxUsd, setTaxUsd] = useState("0.00");
  const [printedTotalUsd, setPrintedTotalUsd] = useState("4500.00");
  const [explicitBucket, setExplicitBucket] = useState("");

  // Housekeeping CSV state
  const [hkCsvBase64, setHkCsvBase64] = useState("");
  const [hkPayrollTotal, setHkPayrollTotal] = useState("");
  const [hkTargetMin, setHkTargetMin] = useState("30");
  const [hkAlertThreshold, setHkAlertThreshold] = useState("35");

  const loadSummary = useCallback(async () => {
    if (!locationId) return;
    const res = await fetch(
      `/api/hotel/costs/summary?locationId=${encodeURIComponent(locationId)}`,
      { cache: "no-store" }
    );
    if (res.ok) {
      setSummary((await res.json()) as CostSummaryData);
    }
  }, [locationId]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  async function onSubmitInvoice(e: React.FormEvent) {
    e.preventDefault();
    if (!locationId) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch("/api/hotel/costs/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          locationId,
          vendorName,
          invoiceNumber: invoiceNumber || `INV-${Date.now()}`,
          invoiceDate,
          ...(servicePeriodStart ? { servicePeriodStart } : {}),
          ...(servicePeriodEnd ? { servicePeriodEnd } : {}),
          taxUsd,
          headerSurchargesUsd: surchargeUsd,
          totalUsd: printedTotalUsd,
          lines: [
            {
              rawDescription: lineDescription,
              quantity: lineQty,
              unitPriceUsd: lineUnitPrice,
              extendedUsd: lineExtendedUsd,
              ...(explicitBucket ? { explicitGlBucket: explicitBucket } : {})
            }
          ]
        })
      });
      const json = (await res.json()) as {
        status?: string;
        expenseClassification?: string;
        opexSubtotalFormatted?: string;
        capexPipSubtotalFormatted?: string;
        accrualRowsCreated?: number;
        snapshotsRecomputed?: number;
        failureReasons?: string[];
        error?: string;
      };
      if (!res.ok) {
        setNotice({
          kind: "err",
          text: `Routed to HITL / Rejected (${json.status ?? json.error}): ${(json.failureReasons ?? []).join(", ")}`
        });
      } else {
        setNotice({
          kind: "ok",
          text: `Verified (${json.expenseClassification}): OpEx ${json.opexSubtotalFormatted} · CapEx/PIP ${json.capexPipSubtotalFormatted} · ${json.accrualRowsCreated ?? 0} daily accrual slice(s) created.`
        });
        await loadSummary();
        await onCostsUpdated();
      }
    } finally {
      setBusy(false);
    }
  }

  async function onSubmitHousekeeping(e: React.FormEvent) {
    e.preventDefault();
    if (!locationId || !hkCsvBase64) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch("/api/hotel/costs/housekeeping", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          locationId,
          csvBase64: hkCsvBase64,
          ...(hkPayrollTotal.trim() ? { biWeeklyPayrollTotalUsd: hkPayrollTotal.trim() } : {}),
          targetMinutesPerCheckout: Number(hkTargetMin),
          alertThresholdMinutesPerCheckout: Number(hkAlertThreshold)
        })
      });
      const json = (await res.json()) as {
        ok?: boolean;
        daysProcessed?: number;
        flaggedDaysCount?: number;
        totalBurdenedPayrollFormatted?: string;
        rejectionReason?: string;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        setNotice({
          kind: "err",
          text: `Housekeeping import rejected: ${json.rejectionReason ?? json.error ?? "Invalid CSV"}`
        });
      } else {
        setNotice({
          kind: "ok",
          text: `Accrued ${json.totalBurdenedPayrollFormatted} across ${json.daysProcessed} day(s); ${json.flaggedDaysCount} day(s) flagged at/above ${hkAlertThreshold} min/checkout-eq.`
        });
        await loadSummary();
        await onCostsUpdated();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {notice && (
        <div
          className="cc-card"
          style={{
            borderColor: notice.kind === "ok" ? "#10b981" : "#ef4444",
            color: notice.kind === "ok" ? "#a7f3d0" : "#fecaca"
          }}
        >
          {notice.text}
        </div>
      )}

      {/* OpEx vs CapEx/PIP Lender-Ready Totals */}
      <section className="cc-grid">
        <div className="cc-card">
          <div style={{ fontSize: 12, color: "#94a3b8" }}>Verified Hotel OpEx</div>
          <div style={{ fontSize: 26, fontWeight: 800, color: "#34d399" }}>
            {summary ? summary.opexTotalFormatted : "No data"}
          </div>
          <div style={{ fontSize: 12, color: "#94a3b8" }}>
            Utilities, Linens/Amenities, Breakfast F&amp;B, Routine Maintenance
          </div>
        </div>
        <div className="cc-card">
          <div style={{ fontSize: 12, color: "#94a3b8" }}>CapEx / Franchise PIP (Isolated)</div>
          <div style={{ fontSize: 26, fontWeight: 800, color: "#38bdf8" }}>
            {summary ? summary.capexPipTotalFormatted : "No data"}
          </div>
          <div style={{ fontSize: 12, color: "#94a3b8" }}>
            FF&amp;E, PTAC, Signage, PIP Bedding — never pollutes daily CPOR
          </div>
        </div>
        <div className="cc-card">
          <div style={{ fontSize: 12, color: "#94a3b8" }}>Isolated Surcharges &amp; Freight</div>
          <div style={{ fontSize: 26, fontWeight: 800 }}>
            {summary ? summary.surchargesTotalFormatted : "No data"}
          </div>
          <div style={{ fontSize: 12, color: "#94a3b8" }}>
            Fuel / Drop / Freight fees strictly excluded from supply cost
          </div>
        </div>
        <div className="cc-card">
          <div style={{ fontSize: 12, color: "#94a3b8" }}>Invoice Math Gate Queue</div>
          <div style={{ fontSize: 26, fontWeight: 800 }}>
            {summary ? `${summary.verifiedInvoiceCount} Verified` : "—"}
          </div>
          <div style={{ fontSize: 12, color: "#fde68a" }}>
            {summary ? `${summary.hitlPendingCount} Pending HITL Review` : ""}
          </div>
        </div>
      </section>

      {/* Hotel Vendor / Utility / CapEx PIP Invoice Ingestion */}
      <section className="cc-card">
        <h3 style={{ marginTop: 0 }}>Ingest Hotel Vendor, Utility or CapEx/PIP Invoice</h3>
        <p style={{ fontSize: 13, color: "#94a3b8", marginTop: 0 }}>
          Monthly utility bills require a service period start &amp; end so costs spread evenly across service days with zero single-day CPOR spike.
        </p>
        <form
          onSubmit={onSubmitInvoice}
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
            gap: 10
          }}
        >
          <label>
            <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Vendor</div>
            <input className="cc-input" required value={vendorName} onChange={(e) => setVendorName(e.target.value)} />
          </label>
          <label>
            <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Invoice #</div>
            <input className="cc-input" placeholder="GA-PWR-2026-11" value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} />
          </label>
          <label>
            <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Invoice Date</div>
            <input className="cc-input" type="date" required value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} />
          </label>
          <label>
            <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Service Period Start</div>
            <input className="cc-input" type="date" value={servicePeriodStart} onChange={(e) => setServicePeriodStart(e.target.value)} />
          </label>
          <label>
            <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Service Period End</div>
            <input className="cc-input" type="date" value={servicePeriodEnd} onChange={(e) => setServicePeriodEnd(e.target.value)} />
          </label>
          <label style={{ gridColumn: "1 / -1" }}>
            <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Line Description</div>
            <input className="cc-input" required value={lineDescription} onChange={(e) => setLineDescription(e.target.value)} />
          </label>
          <label>
            <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Qty</div>
            <input className="cc-input" required value={lineQty} onChange={(e) => setLineQty(e.target.value)} />
          </label>
          <label>
            <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Unit Price (USD)</div>
            <input className="cc-input" required value={lineUnitPrice} onChange={(e) => setLineUnitPrice(e.target.value)} />
          </label>
          <label>
            <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Line Extended (USD)</div>
            <input className="cc-input" required value={lineExtendedUsd} onChange={(e) => setLineExtendedUsd(e.target.value)} />
          </label>
          <label>
            <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Surcharges / Freight (USD)</div>
            <input className="cc-input" value={surchargeUsd} onChange={(e) => setSurchargeUsd(e.target.value)} />
          </label>
          <label>
            <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Tax (USD)</div>
            <input className="cc-input" value={taxUsd} onChange={(e) => setTaxUsd(e.target.value)} />
          </label>
          <label>
            <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Printed Invoice Total (USD)</div>
            <input className="cc-input" required value={printedTotalUsd} onChange={(e) => setPrintedTotalUsd(e.target.value)} />
          </label>
          <label>
            <div style={{ fontSize: 11.5, color: "#94a3b8" }}>GL Category (Auto or Override)</div>
            <select className="cc-select" value={explicitBucket} onChange={(e) => setExplicitBucket(e.target.value)}>
              <option value="">Auto-Classify (OpEx vs. CapEx/PIP)</option>
              <option value="HOTEL_UTILITIES_ELECTRIC_GAS">Utilities — Electric / Gas (CPOR)</option>
              <option value="HOTEL_UTILITIES_WATER_SEWER">Utilities — Water / Sewer (CPOR)</option>
              <option value="HOTEL_LINENS_AMENITIES">Linens, Laundry &amp; Amenities (CPOR)</option>
              <option value="HOTEL_BREAKFAST_FNB">Breakfast &amp; F&amp;B (CPOR)</option>
              <option value="HOTEL_MAINTENANCE">Routine Maintenance (OpEx)</option>
              <option value="CAPEX_PIP_PTAC">CapEx / PIP — PTAC HVAC</option>
              <option value="CAPEX_PIP_FFE">CapEx / PIP — FF&amp;E / Renovation</option>
              <option value="CAPEX_PIP_BEDDING">CapEx / PIP — Bedding / Mattresses</option>
              <option value="CAPEX_PIP_SIGNAGE">CapEx / PIP — Brand Signage</option>
            </select>
          </label>
          <div style={{ display: "flex", alignItems: "end" }}>
            <button type="submit" className="cc-btn-primary" disabled={busy || !locationId}>
              {busy ? "Verifying..." : "Verify & Accrue Invoice"}
            </button>
          </div>
        </form>
      </section>

      {/* Housekeeping Timeclock & Bi-Weekly Payroll CSV Upload */}
      <section className="cc-card">
        <h3 style={{ marginTop: 0 }}>Housekeeping Timeclock / Bi-Weekly Payroll Import &amp; Minutes-per-Room</h3>
        <form
          onSubmit={onSubmitHousekeeping}
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
            gap: 10
          }}
        >
          <label>
            <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Timeclock CSV File</div>
            <input
              type="file"
              accept=".csv,text/csv"
              style={{ color: "#e2e8f0", fontSize: 13 }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                void file.arrayBuffer().then((b) => setHkCsvBase64(bufToBase64(b)));
              }}
            />
          </label>
          <label>
            <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Bi-Weekly Payroll Total (USD, Optional)</div>
            <input
              className="cc-input"
              placeholder="14400.00 (spread by worked mins)"
              value={hkPayrollTotal}
              onChange={(e) => setHkPayrollTotal(e.target.value)}
            />
          </label>
          <label>
            <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Target Min / Check-Out</div>
            <input className="cc-input" type="number" min={15} max={60} value={hkTargetMin} onChange={(e) => setHkTargetMin(e.target.value)} />
          </label>
          <label>
            <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Alert Threshold Min / Check-Out Eq</div>
            <input className="cc-input" type="number" min={20} max={60} value={hkAlertThreshold} onChange={(e) => setHkAlertThreshold(e.target.value)} />
          </label>
          <div style={{ display: "flex", alignItems: "end" }}>
            <button type="submit" className="cc-btn-primary" disabled={busy || !locationId || !hkCsvBase64}>
              {busy ? "Importing..." : "Accrue Payroll & Evaluate"}
            </button>
          </div>
        </form>

        {summary && summary.housekeepingDays.length > 0 && (
          <div style={{ overflowX: "auto", marginTop: 14 }}>
            <table className="cc-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Check-Outs / Stayovers</th>
                  <th>Worked (OT)</th>
                  <th>Accrued Labor</th>
                  <th>Min / Check-Out Eq</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {summary.housekeepingDays.map((d) => (
                  <tr key={d.businessDate}>
                    <td>{d.businessDate}</td>
                    <td>
                      {d.checkoutsCount} / {d.stayoversCount}
                    </td>
                    <td>
                      {d.workedMinutes}m ({d.overtimeMinutes}m OT)
                    </td>
                    <td>{d.burdenedLaborFormatted}</td>
                    <td>{d.minutesPerCheckoutEqFormatted}</td>
                    <td>
                      <span className={`cc-badge ${d.isOverThreshold ? "cc-badge-warn" : "cc-badge-ok"}`}>
                        {d.isOverThreshold ? `FLAGGED (>= ${d.alertThresholdMin}m)` : "ON TARGET"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
