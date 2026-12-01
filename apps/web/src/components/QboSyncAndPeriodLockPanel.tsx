"use client";

import React, { useState } from "react";

export function QboSyncAndPeriodLockPanel() {
  const [businessDate, setBusinessDate] = useState("2026-10-15");
  const [syncOutput, setSyncOutput] = useState<string>("");
  const [lockOutput, setLockOutput] = useState<string>("");

  async function syncDailyJournal() {
    setSyncOutput("Syncing balanced double-entry JE to QuickBooks Online...");
    const res = await fetch("/api/accounting/sync-qbo", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        locationId: "loc_hbk_atl",
        businessDate,
        cashTenderUsd: "900.00",
        cardTenderUsd: "5220.00",
        deliveryNetPayoutUsd: "1500.00",
        deliveryCommissionsUsd: "500.00",
        posNetSalesUsd: "5000.00",
        deliveryGrossSalesUsd: "2000.00",
        salesTaxLiabilityUsd: "420.00",
        tipsLiabilityUsd: "500.00",
        giftCardLoadsLiabilityUsd: "200.00"
      })
    });
    const data = await res.json();
    setSyncOutput(`HTTP ${res.status}: ${JSON.stringify(data, null, 2)}`);
  }

  async function lockOctoberPeriod() {
    setLockOutput("Computing SHA-256 period checksum & locking...");
    const res = await fetch("/api/accounting/lock-period", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        locationId: "loc_hbk_atl",
        periodStart: "2026-10-01",
        periodEnd: "2026-10-31"
      })
    });
    const data = await res.json();
    setLockOutput(`HTTP ${res.status}: ${JSON.stringify(data, null, 2)}`);
  }

  return (
    <div className="cc-grid">
      <section className="cc-card">
        <h2 style={{ marginTop: 0 }}>1. Push Balanced Daily Sales JE to QuickBooks Online</h2>
        <label style={{ display: "block", marginBottom: 12 }}>
          <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 4 }}>Business Date (YYYY-MM-DD)</div>
          <input className="cc-input" value={businessDate} onChange={(e) => setBusinessDate(e.target.value)} />
        </label>
        <button type="button" className="cc-btn-primary" onClick={syncDailyJournal}>
          Push Idempotent JE &amp; Verify Trial Balance
        </button>
        {syncOutput && (
          <pre style={{ marginTop: 12, padding: 10, background: "#0f172a", borderRadius: 8, overflowX: "auto", fontSize: 12 }}>
            {syncOutput}
          </pre>
        )}
      </section>

      <section className="cc-card">
        <h2 style={{ marginTop: 0 }}>2. Close &amp; Lock Accounting Period (Oct 2026)</h2>
        <p style={{ color: "#94a3b8", fontSize: 13 }}>
          Locks <code>2026-10-01..2026-10-31</code> with a tamper-evident SHA-256 checksum. Any subsequent sync attempt inside October is rejected with <code>HTTP 409 ACCOUNTING_PERIOD_LOCKED</code>.
        </p>
        <button type="button" className="cc-btn-print" onClick={lockOctoberPeriod}>
          Lock Oct 2026 Period
        </button>
        {lockOutput && (
          <pre style={{ marginTop: 12, padding: 10, background: "#0f172a", borderRadius: 8, overflowX: "auto", fontSize: 12 }}>
            {lockOutput}
          </pre>
        )}
      </section>
    </div>
  );
}
