"use client";

import React, { useState } from "react";
import Link from "next/link";

type VerticalMode = "restaurant" | "hotel";
type DayMode = "good" | "bad";
type ScanState = "idle" | "scanning" | "verified";
type PayState = "idle" | "scheduled";

const HOTEL_SCENARIOS = {
  good: {
    label: "Oakridge Inn · 80 Keys · Peak Saturday (Sample)",
    syncLabel: "Cloudbeds Night Audit CSV",
    headline: "$97.23 RevPAR",
    badgeText: "82.1% OCC · +$61.85 NET REVPAR",
    badgeClass: "cc-badge cc-badge-ok",
    subline: "64 / 78 Available Rooms (2 OOO) · ADR $118.50 · Room Rev $7,584.00",
    kpi1Label: "ACCRUED CPOR",
    kpi1Val: "$29.40",
    kpi1Sub: "≤ $32.00 ✓",
    kpi1Tone: "#34d399",
    kpi2Label: "HK MIN / ROOM",
    kpi2Val: "28.5m",
    kpi2Sub: "Target 25–35m ✓",
    kpi2Tone: "#34d399",
    kpi3Label: "POST-OTA NET",
    kpi3Val: "$61.85",
    kpi3Sub: "Op Net $73.11/avail",
    cardBg: "linear-gradient(135deg, #064e3b 0%, #0b2c24 100%)",
    cardBorder: "#10b981",
    insight:
      "Healthy weekend RevPAR ($97.23) with monthly electric & water accrued cleanly ($7.80/occ room). Zero uncharged OTA virtual credit cards."
  },
  bad: {
    label: "Oakridge Inn · 80 Keys · Leak & OTA Drift (Sample)",
    syncLabel: "Oracle OPERA Night Audit PDF",
    headline: "$64.10 RevPAR",
    badgeText: "61.5% OCC · OTA & UTILITY ALERT",
    badgeClass: "cc-badge cc-badge-err",
    subline: "48 / 78 Available Rooms (2 OOO) · ADR $104.17 · Room Rev $5,000.00",
    kpi1Label: "ACCRUED CPOR",
    kpi1Val: "$39.85",
    kpi1Sub: "+24.5% WATER SPIKE",
    kpi1Tone: "#f87171",
    kpi2Label: "HK MIN / ROOM",
    kpi2Val: "41.2m",
    kpi2Sub: "+6.2m OVER TARGET",
    kpi2Tone: "#f87171",
    kpi3Label: "UNCHARGED VCC",
    kpi3Val: "$418.00",
    kpi3Sub: "2 Expedia VCCs open",
    cardBg: "linear-gradient(135deg, #450a0a 0%, #2a0b12 100%)",
    cardBorder: "#ef4444",
    insight:
      "6:00 AM alert: water/sewer per occupied room spiked +24.5%, housekeeping hit 41.2 min/checkout, and 2 Expedia virtual cards ($418.00) remain uncharged."
  }
} as const;

const SCENARIOS = {
  good: {
    label: "HBK Atlanta · Peak Friday (Nov 20)",
    syncLabel: "Toast synced 2:04 AM",
    checks: 386,
    netSales: "$10,038.00",
    excluded3pd: "$782.00",
    netProfit: "+$1,847.00",
    margin: "+18.4% MARGIN",
    foodPct: "27.4%",
    foodTarget: "≤ 28.0% ✓",
    foodDollars: "$2,750.41",
    foodTone: "#34d399",
    laborPct: "29.1%",
    laborTarget: "≤ 29.0% ⚠",
    laborDollars: "$2,923.87",
    laborNote: "3.2 OT hrs (Fri dinner)",
    laborTone: "#fbbf24",
    primePct: "56.5%",
    overhead: "$2,516.72",
    cardBg: "linear-gradient(135deg, #064e3b 0%, #0b2c24 100%)",
    cardBorder: "#10b981",
    badgeClass: "cc-badge cc-badge-ok",
    insight:
      "Healthy Friday prime cost (56.5% vs 57.0% target). Only watch item: 2 BOH line cooks hit 3.2 dinner OT hours (+$29.18 pure OT premium)."
  },
  bad: {
    label: "HBK Atlanta · Rainy Tuesday (Demo)",
    syncLabel: "Toast synced 2:03 AM",
    checks: 254,
    netSales: "$7,120.00",
    excluded3pd: "$614.00",
    netProfit: "-$323.76",
    margin: "-4.5% LOSS",
    foodPct: "33.8%",
    foodTarget: "+5.8 pts OVER",
    foodDollars: "$2,406.56",
    foodTone: "#f87171",
    laborPct: "35.4%",
    laborTarget: "+6.4 pts OVER",
    laborDollars: "$2,520.48",
    laborNote: "6.4 OT hrs + slow lunch",
    laborTone: "#f87171",
    primePct: "69.2%",
    overhead: "$2,516.72",
    cardBg: "linear-gradient(135deg, #450a0a 0%, #2a0b12 100%)",
    cardBorder: "#ef4444",
    badgeClass: "cc-badge cc-badge-err",
    insight:
      "Immediate 6:00 AM action alert: unflagged Sysco protein hike (+5.8 pts Food) plus overstaffed rainy lunch (+6.4 OT hrs) drove a -$323.76 loss."
  }
} as const;

export function SandboxInteractiveDemo() {
  const [vertical, setVertical] = useState<VerticalMode>("restaurant");
  const [mode, setMode] = useState<DayMode>("good");
  const [hasToggled, setHasToggled] = useState<boolean>(false);
  const [scanState, setScanState] = useState<ScanState>("idle");
  const [payState, setPayState] = useState<PayState>("idle");
  const [selectedRail, setSelectedRail] = useState<"ach" | "vcard">("vcard");

  const s = SCENARIOS[mode];
  const h = HOTEL_SCENARIOS[mode];
  const completedCount = (hasToggled ? 1 : 0) + (scanState === "verified" ? 1 : 0) + (payState === "scheduled" ? 1 : 0);

  function switchMode(next: DayMode) {
    setMode(next);
    setHasToggled(true);
  }

  function runSampleScan() {
    if (scanState === "scanning") return;
    setScanState("scanning");
    setTimeout(() => {
      setScanState("verified");
    }, 650);
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14, marginBottom: 20 }}>
      {/* 1-Tap Guest Sandbox Banner */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 10,
          background: "linear-gradient(90deg, rgba(2,132,199,0.22) 0%, rgba(5,150,105,0.22) 100%)",
          border: "1px solid #38bdf8",
          borderRadius: 12,
          padding: "10px 14px"
        }}
      >
        <div style={{ fontSize: 13, color: "#e0f2fe", lineHeight: 1.45 }}>
          <strong style={{ color: "#ffffff" }}>STATIC SAMPLE SANDBOX · NO LOGIN REQUIRED</strong>{" "}
          <span style={{ color: "#bae6fd" }}>
            — Try all 3 thumb-friendly actions in under 30 seconds ({completedCount}/3 done). Static fixture only: zero database writes, zero real money moved, zero outbound messages.
          </span>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Link
            href="/audit-free"
            className="cc-btn-print"
            style={{ textDecoration: "none", fontSize: 12, minHeight: 40, display: "inline-flex", alignItems: "center" }}
          >
            Scan Your Own Invoice →
          </Link>
          <Link
            href="/signup"
            className="cc-btn-primary"
            style={{ textDecoration: "none", fontSize: 12, minHeight: 40, display: "inline-flex", alignItems: "center" }}
          >
            Start 30-Day Trial →
          </Link>
        </div>
      </div>

      {/* Dual-Vertical Selector (Restaurant vs Hotel & Motel) */}
      <div
        role="group"
        aria-label="Choose hospitality vertical sample"
        style={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          gap: 8,
          background: "#0b1220",
          border: "1px solid #334155",
          borderRadius: 12,
          padding: 5
        }}
      >
        <button
          type="button"
          onClick={() => {
            setVertical("restaurant");
            setScanState("idle");
            setPayState("idle");
          }}
          aria-pressed={vertical === "restaurant"}
          style={{
            minHeight: 44,
            borderRadius: 9,
            border: vertical === "restaurant" ? "1px solid #38bdf8" : "1px solid transparent",
            background: vertical === "restaurant" ? "#0369a1" : "transparent",
            color: vertical === "restaurant" ? "#ffffff" : "#94a3b8",
            fontWeight: 800,
            fontSize: 13.5,
            cursor: "pointer"
          }}
        >
          Restaurant Sample (Prime Cost)
        </button>
        <button
          type="button"
          onClick={() => {
            setVertical("hotel");
            setScanState("idle");
            setPayState("idle");
          }}
          aria-pressed={vertical === "hotel"}
          style={{
            minHeight: 44,
            borderRadius: 9,
            border: vertical === "hotel" ? "1px solid #38bdf8" : "1px solid transparent",
            background: vertical === "hotel" ? "#0369a1" : "transparent",
            color: vertical === "hotel" ? "#ffffff" : "#94a3b8",
            fontWeight: 800,
            fontSize: 13.5,
            cursor: "pointer"
          }}
        >
          Hotel &amp; Motel · 80 Keys (RevPAR / CPOR)
        </button>
      </div>

      {/* Good Day / Bad Day Segmented Toggle */}
      <div
        role="group"
        aria-label="Toggle demo hospitality day scenario"
        style={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr",
          gap: 8,
          background: "#0b1220",
          border: "1px solid #334155",
          borderRadius: 12,
          padding: 5
        }}
      >
        <button
          type="button"
          onClick={() => switchMode("good")}
          aria-pressed={mode === "good"}
          style={{
            minHeight: 48,
            borderRadius: 9,
            border: mode === "good" ? "1px solid #34d399" : "1px solid transparent",
            background: mode === "good" ? "#059669" : "transparent",
            color: mode === "good" ? "#ffffff" : "#94a3b8",
            fontWeight: 800,
            fontSize: 14,
            cursor: "pointer"
          }}
        >
          {vertical === "hotel" ? "Good Day ✅ ($97.23 RevPAR)" : "Good Day ✅ (+$1,847)"}
        </button>
        <button
          type="button"
          onClick={() => switchMode("bad")}
          aria-pressed={mode === "bad"}
          style={{
            minHeight: 48,
            borderRadius: 9,
            border: mode === "bad" ? "1px solid #fca5a5" : "1px solid transparent",
            background: mode === "bad" ? "#dc2626" : "transparent",
            color: mode === "bad" ? "#ffffff" : "#94a3b8",
            fontWeight: 800,
            fontSize: 14,
            cursor: "pointer"
          }}
        >
          {vertical === "hotel" ? "Bad Day 🔴 (OTA & Leak Alert)" : "Bad Day 🔴 (-$323.76)"}
        </button>
      </div>

      {/* Hero Mobile-First Yesterday P&L Card + 3-Step Interactive Checklist */}
      <div className="cc-sandbox-hero-grid">
        {vertical === "hotel" ? (
          <section
            className="cc-card"
            style={{
              marginBottom: 0,
              background: h.cardBg,
              borderColor: h.cardBorder,
              padding: 18
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6, fontSize: 11.5, color: "#cbd5e1" }}>
              <span style={{ fontWeight: 700 }}>{h.label}</span>
              <span style={{ color: "#6ee7b7", fontWeight: 700 }}>● {h.syncLabel}</span>
            </div>

            <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap", gap: 8, margin: "10px 0 4px 0" }}>
              <div className="cc-tabular" style={{ fontSize: 32, fontWeight: 900, color: "#ffffff", letterSpacing: "-0.02em" }}>
                {h.headline}
              </div>
              <span className={h.badgeClass}>{h.badgeText}</span>
            </div>

            <div className="cc-tabular" style={{ fontSize: 12.5, color: "#e2e8f0", marginBottom: 14 }}>
              {h.subline}
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8, borderTop: "1px solid rgba(255,255,255,0.16)", paddingTop: 12 }}>
              <div style={{ background: "rgba(2,6,23,0.32)", borderRadius: 8, padding: "8px 10px" }}>
                <div style={{ fontSize: 10.5, color: "#cbd5e1", fontWeight: 700 }}>{h.kpi1Label}</div>
                <div className="cc-tabular" style={{ fontSize: 20, fontWeight: 800, color: h.kpi1Tone }}>{h.kpi1Val}</div>
                <div className="cc-tabular" style={{ fontSize: 11, color: "#cbd5e1" }}>{h.kpi1Sub}</div>
              </div>
              <div style={{ background: "rgba(2,6,23,0.32)", borderRadius: 8, padding: "8px 10px" }}>
                <div style={{ fontSize: 10.5, color: "#cbd5e1", fontWeight: 700 }}>{h.kpi2Label}</div>
                <div className="cc-tabular" style={{ fontSize: 20, fontWeight: 800, color: h.kpi2Tone }}>{h.kpi2Val}</div>
                <div className="cc-tabular" style={{ fontSize: 11, color: "#cbd5e1" }}>{h.kpi2Sub}</div>
              </div>
              <div style={{ background: "rgba(2,6,23,0.32)", borderRadius: 8, padding: "8px 10px" }}>
                <div style={{ fontSize: 10.5, color: "#cbd5e1", fontWeight: 700 }}>{h.kpi3Label}</div>
                <div className="cc-tabular" style={{ fontSize: 20, fontWeight: 800, color: "#f8fafc" }}>{h.kpi3Val}</div>
                <div style={{ fontSize: 11, color: "#cbd5e1" }}>{h.kpi3Sub}</div>
              </div>
            </div>

            <p style={{ margin: "12px 0 0 0", fontSize: 12.5, color: "#f1f5f9", lineHeight: 1.5, background: "rgba(2,6,23,0.28)", padding: "8px 10px", borderRadius: 8 }}>
              {h.insight}
            </p>
          </section>
        ) : (
        <section
          className="cc-card"
          style={{
            marginBottom: 0,
            background: s.cardBg,
            borderColor: s.cardBorder,
            padding: 18
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6, fontSize: 11.5, color: "#cbd5e1" }}>
            <span style={{ fontWeight: 700 }}>{s.label}</span>
            <span style={{ color: "#6ee7b7", fontWeight: 700 }}>● {s.syncLabel}</span>
          </div>

          <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap", gap: 8, margin: "10px 0 4px 0" }}>
            <div className="cc-tabular" style={{ fontSize: 34, fontWeight: 900, color: "#ffffff", letterSpacing: "-0.02em" }}>
              {s.netProfit}
            </div>
            <span className={s.badgeClass}>{s.margin}</span>
          </div>

          <div className="cc-tabular" style={{ fontSize: 12.5, color: "#e2e8f0", marginBottom: 14 }}>
            True Net Sales: <strong>{s.netSales}</strong> ({s.checks} checks · excl. {s.excluded3pd} 3PD comm.) · Prime Cost: <strong>{s.primePct}</strong>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8, borderTop: "1px solid rgba(255,255,255,0.16)", paddingTop: 12 }}>
            <div style={{ background: "rgba(2,6,23,0.32)", borderRadius: 8, padding: "8px 10px" }}>
              <div style={{ fontSize: 10.5, color: "#cbd5e1", fontWeight: 700 }}>FOOD (7D)</div>
              <div className="cc-tabular" style={{ fontSize: 20, fontWeight: 800, color: s.foodTone }}>{s.foodPct}</div>
              <div className="cc-tabular" style={{ fontSize: 11, color: "#cbd5e1" }}>{s.foodDollars} · {s.foodTarget}</div>
            </div>
            <div style={{ background: "rgba(2,6,23,0.32)", borderRadius: 8, padding: "8px 10px" }}>
              <div style={{ fontSize: 10.5, color: "#cbd5e1", fontWeight: 700 }}>LABOR (1.14×)</div>
              <div className="cc-tabular" style={{ fontSize: 20, fontWeight: 800, color: s.laborTone }}>{s.laborPct}</div>
              <div className="cc-tabular" style={{ fontSize: 11, color: "#cbd5e1" }}>{s.laborDollars} · {s.laborTarget}</div>
            </div>
            <div style={{ background: "rgba(2,6,23,0.32)", borderRadius: 8, padding: "8px 10px" }}>
              <div style={{ fontSize: 10.5, color: "#cbd5e1", fontWeight: 700 }}>OVERHEAD</div>
              <div className="cc-tabular" style={{ fontSize: 20, fontWeight: 800, color: "#f8fafc" }}>{s.overhead}</div>
              <div style={{ fontSize: 11, color: "#cbd5e1" }}>{s.laborNote}</div>
            </div>
          </div>

          <p style={{ margin: "12px 0 0 0", fontSize: 12.5, color: "#f1f5f9", lineHeight: 1.5, background: "rgba(2,6,23,0.28)", padding: "8px 10px", borderRadius: 8 }}>
            {s.insight}
          </p>
        </section>
        )}

        {/* Interactive 30-Second Action Checklist */}
        <section className="cc-card" style={{ marginBottom: 0, display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h2 style={{ margin: 0, fontSize: 16 }}>30-Second Interactive Walkthrough</h2>
            <span className={completedCount === 3 ? "cc-badge cc-badge-ok" : "cc-badge"}>
              {completedCount} / 3 COMPLETE
            </span>
          </div>

          {/* Step 1 */}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, background: "#0b1220", padding: "10px 12px", borderRadius: 10, border: "1px solid #1e293b" }}>
            <div style={{ fontSize: 13 }}>
              <strong>1. Compare Good vs. Bad Day</strong>
              <div style={{ fontSize: 11.5, color: "#94a3b8" }}>See how Food &amp; OT spikes erase margin overnight.</div>
            </div>
            {hasToggled ? (
              <span className="cc-badge cc-badge-ok">DONE ✓</span>
            ) : (
              <button
                type="button"
                className="cc-btn-print"
                style={{ minHeight: 44, fontSize: 12, whiteSpace: "nowrap" }}
                onClick={() => switchMode(mode === "good" ? "bad" : "good")}
              >
                Flip Day →
              </button>
            )}
          </div>

          {/* Step 2: Sample Sysco Scan */}
          <div style={{ background: "#0b1220", padding: "10px 12px", borderRadius: 10, border: "1px solid #1e293b" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <div style={{ fontSize: 13 }}>
                <strong>2. Test Sample Invoice OCR Scan</strong>
                <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Sysco #SYS-8849201 · catch-weight &amp; surcharge check</div>
              </div>
              <button
                type="button"
                className={scanState === "verified" ? "cc-btn-print" : "cc-btn-primary"}
                style={{ minHeight: 44, fontSize: 12, whiteSpace: "nowrap" }}
                onClick={runSampleScan}
              >
                {scanState === "idle" ? "Scan Sample 📷" : scanState === "scanning" ? "Scanning..." : "Verified ✓"}
              </button>
            </div>
            {scanState === "scanning" ? (
              <div className="cc-skeleton" style={{ height: 10, marginTop: 10, width: "100%" }} />
            ) : null}
            {scanState === "verified" ? (
              <div className="cc-tabular" style={{ marginTop: 9, padding: "8px 10px", borderRadius: 8, background: "rgba(153,27,27,0.28)", border: "1px solid #ef4444", fontSize: 12, color: "#fee2e2", lineHeight: 1.45 }}>
                {vertical === "hotel" ? (
                  <>
                    <strong>Math Check: $0.00 variance (PASS ≤ $0.02)</strong> · 30-day electric utility ($3,120.00) accrued at $104.00/day.<br />
                    🔴 <strong>HD Supply PTAC Filter Pack:</strong> unit price +14.2% vs 90d baseline · CapEx/PIP flagged separately from routine OpEx.
                  </>
                ) : (
                  <>
                    <strong>Math Check: +$0.02 variance (PASS ≤ $0.02)</strong> · Fuel surcharge ($18.75) isolated out of Food CoGS.<br />
                    🔴 <strong>Chicken Breast Bnls:</strong> $3.42/lb vs $2.89 baseline (<strong>+18.3% · +$307.40/wk</strong> · pack-size shrink checked).
                  </>
                )}
              </div>
            ) : null}
          </div>

          {/* Step 3: Payable Approval Hook Preview (Roadmap FinTech Preview) */}
          <div style={{ background: "#0b1220", padding: "10px 12px", borderRadius: 10, border: "1px solid #1e293b" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <div style={{ fontSize: 13 }}>
                <strong>3. Approve Payable Ledger Hook (Roadmap Preview)</strong>
                <div className="cc-tabular" style={{ fontSize: 11.5, color: "#94a3b8" }}>
                  {selectedRail === "vcard"
                    ? "LinenKing #LK-40291 ($3,840.00) · AP Status: APPROVED · Ledger Hook"
                    : "Sysco #SYS-8849201 ($2,418.70) · AP Status: APPROVED · ACH Roadmap Hook"}
                </div>
              </div>
              <div style={{ display: "flex", gap: 6 }}>
                <button
                  type="button"
                  className="cc-btn-print"
                  style={{ minHeight: 40, fontSize: 11, padding: "4px 8px" }}
                  onClick={() => {
                    setSelectedRail((r) => (r === "vcard" ? "ach" : "vcard"));
                    setPayState("idle");
                  }}
                >
                  {selectedRail === "vcard" ? "Switch to ACH Hook" : "Switch to V-Card Hook"}
                </button>
                <button
                  type="button"
                  className={payState === "scheduled" ? "cc-btn-print" : "cc-btn-primary"}
                  style={{ minHeight: 44, fontSize: 12, whiteSpace: "nowrap" }}
                  onClick={() => setPayState("scheduled")}
                >
                  {payState === "scheduled" ? "Approved ✓" : "Approve Pay"}
                </button>
              </div>
            </div>
            {payState === "scheduled" ? (
              <div style={{ marginTop: 8, fontSize: 12, color: "#a7f3d0" }}>
                ✓ Payable marked APPROVED in static sample ledger (Roadmap FinTech preview — zero real money moved).
              </div>
            ) : null}
          </div>
        </section>
      </div>
    </div>
  );
}
