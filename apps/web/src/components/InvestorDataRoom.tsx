"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { SINGLE_TRUTH_METRICS } from "@cashcall/pricing-config";
import { MutualNdaDocument } from "./MutualNdaDocument";

interface InvestorMetricsResponse {
  readonly liveTelemetry: {
    readonly totalTenants: number;
    readonly activeLocations: number;
    readonly trialLocations: number;
    readonly totalInvoicesProcessed: number;
    readonly totalBriefsSent: number;
    readonly crmTargetAccounts: number;
    readonly crmAddressableRooftops: number;
    readonly inboundAuditLeads: number;
  };
  readonly unitEconomics: {
    readonly horizon1BlendedSaasArpuUsd: number;
    readonly horizon2BlendedArpuUsd: number;
    readonly infraCostPerStoreMonthlyUsd: number;
    readonly estimatedGrossMarginPct: number;
    readonly targetNrrPct: number;
    readonly paybackMonths: number;
  };
  readonly securityProof: {
    readonly tenantTablesPerSilo: number;
    readonly controlPlaneTables: number;
    readonly forceRlsTables: number;
    readonly automatedTestSuites: number;
    readonly automatedTests: number;
    readonly mathGateToleranceUsd: number;
  };
}

function fmtUsd(n: number): string {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${Math.round(n).toLocaleString("en-US")}`;
  return `$${n.toFixed(2)}`;
}

export function InvestorDataRoom({ isAuthenticated = false }: { readonly isAuthenticated?: boolean }) {
  const m = SINGLE_TRUTH_METRICS;
  const [data, setData] = useState<InvestorMetricsResponse | null>(null);
  const [modeledRooftops, setModeledRooftops] = useState<number>(m.month18Rooftops);
  const [hasSessionDocAccess, setHasSessionDocAccess] = useState<boolean>(isAuthenticated);
  const [gateOpen, setGateOpen] = useState<boolean>(false);
  const [fullName, setFullName] = useState<string>("");
  const [workEmail, setWorkEmail] = useState<string>("");
  const [firmName, setFirmName] = useState<string>("");
  const [investorRole, setInvestorRole] = useState<string>("Institutional VC / PE");
  const [ndaAccepted, setNdaAccepted] = useState<boolean>(false);
  const [gateBusy, setGateBusy] = useState<boolean>(false);
  const [gateError, setGateError] = useState<string | null>(null);
  const [unlockedLinks, setUnlockedLinks] = useState<{
    downloadUrl: string;
    viewUrl: string;
    expiresInSeconds: number;
  } | null>(null);

  useEffect(() => {
    if (!isAuthenticated) return;
    void (async () => {
      try {
        const res = await fetch("/api/investors/metrics", { cache: "no-store" });
        if (res.ok) setData((await res.json()) as InvestorMetricsResponse);
      } catch {
        /* non-blocking */
      }
      try {
        const head = await fetch("/api/investors/srs-pdf", { method: "HEAD", cache: "no-store" });
        if (head.ok) setHasSessionDocAccess(true);
      } catch {
        /* signed-out visitor uses confidentiality gate */
      }
    })();
  }, [isAuthenticated]);

  function triggerDownload(url: string) {
    const a = document.createElement("a");
    a.href = url;
    a.download = "CashCall_SRS_SAD_v1.0_PROD.pdf";
    a.rel = "noopener noreferrer";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function handleSrsCtaClick() {
    if (hasSessionDocAccess) {
      triggerDownload("/api/investors/srs-pdf");
      return;
    }
    if (unlockedLinks) {
      triggerDownload(unlockedLinks.downloadUrl);
      return;
    }
    setGateError(null);
    setGateOpen(true);
  }

  async function handleGateSubmit(e: React.FormEvent) {
    e.preventDefault();
    setGateError(null);
    setGateBusy(true);
    try {
      const res = await fetch("/api/investors/srs-access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName,
          workEmail,
          firmName,
          investorRole,
          ndaAccepted
        })
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
        downloadUrl?: string;
        viewUrl?: string;
        expiresInSeconds?: number;
      };
      if (!res.ok || !json.ok || !json.downloadUrl || !json.viewUrl) {
        setGateError(json.message ?? "Unable to unlock specification PDF. Please check your details.");
        return;
      }
      setUnlockedLinks({
        downloadUrl: json.downloadUrl,
        viewUrl: json.viewUrl,
        expiresInSeconds: json.expiresInSeconds ?? 900
      });
      triggerDownload(json.downloadUrl);
    } catch {
      setGateError("Network error while verifying request. Please try again.");
    } finally {
      setGateBusy(false);
    }
  }

  const saasArr = modeledRooftops * m.horizon1BlendedSaasArpuUsd * 12;
  const blendedArr = modeledRooftops * m.horizon2BlendedArpuUsd * 12;
  const fullEcosystemArr = modeledRooftops * 328 * 12; // H3: SaaS + Bill Pay + GPO + AI CFO + Credit
  const annualApGmv = modeledRooftops * 0.45 * 38_000 * 12; // 45% Bill Pay attach × $38k/mo payable spend
  const annualInfraCost = modeledRooftops * m.infraCostPerStoreMonthlyUsd * 12;
  const annualOcrEst = modeledRooftops * 8.62 * 12; // All-in scaled variable OCR + comms COGS (~$9.80 total w/ infra)
  const grossProfit = Math.max(0, blendedArr - annualInfraCost - annualOcrEst);
  const grossMarginPct = blendedArr > 0 ? ((grossProfit / blendedArr) * 100).toFixed(1) : "0.0";
  const valLow = blendedArr * 10;
  const valHigh = fullEcosystemArr * 15;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
      {/* Executive Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
        <div>
          <span className="cc-badge cc-badge-ok">ECOSYSTEM VALUATION &amp; COMPARATIVE UVP</span>
          <h1 style={{ margin: "10px 0 6px 0", fontSize: 30, lineHeight: 1.2 }}>
            CashCall — Two-Vertical Hospitality Margin OS for Independent Restaurants &amp; Hotels (20–150 Keys)
          </h1>
          <p style={{ margin: 0, color: "#cbd5e1", maxWidth: 820, lineHeight: 1.6 }}>
            Built by multi-unit hospitality operators for independent restaurants and 20–150 key
            hotels &amp; motels. CashCall unifies POS &amp; PMS night-audit intelligence, ±$0.02
            math-verified invoice OCR, OTA/3PD payout reconciliation, per-tenant isolated security
            (55/55 <code>FORCE RLS</code> tables), and CPA/Lender-ready P&amp;Ls—with Horizon 2–3
            embedded FinTech accounting &amp; consent hooks provisioned for licensed partners.
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="cc-btn-primary" onClick={handleSrsCtaClick}>
            {hasSessionDocAccess ? "Download SRS / SAD PDF ↓" : "Request / Download SRS PDF ↓"}
          </button>
          <a href="#mutual-nda" className="cc-btn-print" style={{ textDecoration: "none" }}>
            Mutual NDA ↓
          </a>
          <button type="button" className="cc-btn-print" onClick={() => window.print()}>
            Print Brief
          </button>
          <Link href="/sandbox" className="cc-btn-print" style={{ textDecoration: "none" }}>
            Live Sandbox →
          </Link>
        </div>
      </div>

      {/* Live Architecture & Control Plane Telemetry Strip */}
      <section className="cc-card" style={{ borderColor: "#10b981", marginBottom: 0 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: "#34d399", marginBottom: 10, letterSpacing: "0.04em" }}>
          {data
            ? "LIVE PRODUCTION TELEMETRY (ANONYMIZED CONTROL PLANE COUNTS)"
            : "VERIFIED PRODUCTION ARCHITECTURE & MODELED UNIT ECONOMICS"}
        </div>
        <div className="cc-grid" style={{ marginBottom: 0 }}>
          <div style={{ background: "#0b1220", padding: 12, borderRadius: 8 }}>
            <div style={{ fontSize: 11.5, color: "#94a3b8" }}>
              {data ? "Live Isolated Silos / Units" : "Live Database Isolation (v2.0)"}
            </div>
            <div style={{ fontSize: 22, fontWeight: 800, color: "#f8fafc", marginTop: 4 }}>
              {data
                ? `${data.liveTelemetry.totalTenants} Silos · ${data.liveTelemetry.activeLocations + data.liveTelemetry.trialLocations} Units`
                : "75 Tables · 55/55 RLS"}
            </div>
          </div>
          <div style={{ background: "#0b1220", padding: 12, borderRadius: 8 }}>
            <div style={{ fontSize: 11.5, color: "#94a3b8" }}>
              {data ? "Founding-Sales CRM Pipeline" : "Two-Vertical SaaS Pricing (Annual)"}
            </div>
            <div style={{ fontSize: 22, fontWeight: 800, color: "#34d399", marginTop: 4 }}>
              {data
                ? `${data.liveTelemetry.crmTargetAccounts} Targets · ${data.liveTelemetry.crmAddressableRooftops}+ Locs`
                : "Rest. $149–$219 · Hotel $179–$299"}
            </div>
          </div>
          <div style={{ background: "#0b1220", padding: 12, borderRadius: 8 }}>
            <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Cloud Infra Cost / Unit</div>
            <div style={{ fontSize: 22, fontWeight: 800, color: "#38bdf8", marginTop: 4 }}>
              ${m.infraCostPerStoreMonthlyUsd.toFixed(2)}/mo
            </div>
          </div>
          <div style={{ background: "#0b1220", padding: 12, borderRadius: 8 }}>
            <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Target NRR (H2–H3 Model)</div>
            <div style={{ fontSize: 22, fontWeight: 800, color: "#34d399", marginTop: 4 }}>
              118% Target NRR
            </div>
          </div>
        </div>
      </section>

      {/* Ecosystem Valuation & Market Sizing */}
      <div className="cc-grid" style={{ marginBottom: 0 }}>
        <div className="cc-card" style={{ marginBottom: 0, borderColor: "#059669" }}>
          <div style={{ color: "#a7f3d0", fontSize: 12.5 }}>Target Ecosystem Valuation (5,000 Locs)</div>
          <div style={{ fontSize: 26, fontWeight: 800, color: "#34d399", marginTop: 4 }}>
            $165M – $295M EV
          </div>
          <div style={{ fontSize: 12.5, color: "#94a3b8", marginTop: 4 }}>
            10×–15× ARR on $16.5M–$19.7M blended SaaS + FinTech ARR · $1.03B+ annual AP flow
          </div>
        </div>
        <div className="cc-card" style={{ marginBottom: 0 }}>
          <div style={{ color: "#94a3b8", fontSize: 12.5 }}>US Independent Hospitality SAM</div>
          <div style={{ fontSize: 26, fontWeight: 800, color: "#f8fafc", marginTop: 4 }}>
            ${m.usSamBillionsUsd}B ARR
          </div>
          <div style={{ fontSize: 12.5, color: "#94a3b8", marginTop: 4 }}>
            {m.serviceableRooftopsUs.toLocaleString("en-US")} US rooftops × ${m.annualizedArpuUsd.toLocaleString("en-US")}/yr blended ARPU
          </div>
        </div>
        <div className="cc-card" style={{ marginBottom: 0 }}>
          <div style={{ color: "#94a3b8", fontSize: 12.5 }}>Year-3 Ecosystem Valuation Band</div>
          <div style={{ fontSize: 26, fontWeight: 800, color: "#38bdf8", marginTop: 4 }}>
            $85.8M – $128.7M
          </div>
          <div style={{ fontSize: 12.5, color: "#94a3b8", marginTop: 4 }}>
            {m.year3Rooftops.toLocaleString("en-US")} rooftops · ${(m.year3ArrUsd / 1_000_000).toFixed(2)}M ARR (Mo-18: {m.month18Rooftops} locs · ${(m.month18ArrUsd / 1_000_000).toFixed(2)}M ARR)
          </div>
        </div>
      </div>

      {/* Interactive ARR, AP Flow & Ecosystem Valuation Modeler */}
      <section className="cc-card" style={{ marginBottom: 0 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 20 }}>Interactive Rooftop → Ecosystem Valuation &amp; AP Flow Modeler</h2>
            <p style={{ margin: "4px 0 0 0", fontSize: 12.5, color: "#94a3b8" }}>
              Modeled 5-Layer Roadmap Stack: <strong>${m.horizon1BlendedSaasArpuUsd}/mo H1 SaaS (Live)</strong> →{" "}
              <strong>${m.horizon2BlendedArpuUsd}/mo H2 Roadmap</strong> (+GPO &amp; AP Interchange via licensed partners) →{" "}
              <strong>$328/mo H3 Roadmap</strong> (+AI Virtual CFO &amp; PIP/Working-Capital Financing).
            </p>
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {[m.year1Rooftops, m.month18Rooftops, m.year3Rooftops, 5000].map((preset) => (
              <button
                key={preset}
                type="button"
                className={modeledRooftops === preset ? "cc-btn-primary" : "cc-btn-print"}
                style={{ fontSize: 11.5, padding: "4px 10px" }}
                onClick={() => setModeledRooftops(preset)}
              >
                {preset.toLocaleString("en-US")} Locs
              </button>
            ))}
          </div>
        </div>

        <label style={{ display: "block", marginBottom: 16 }}>
          <div style={{ fontSize: 13, color: "#e2e8f0", marginBottom: 6 }}>
            Active Paying Rooftops: <strong style={{ color: "#34d399" }}>{modeledRooftops.toLocaleString("en-US")}</strong>
          </div>
          <input
            type="range"
            min={50}
            max={5000}
            step={10}
            value={modeledRooftops}
            onChange={(e) => setModeledRooftops(Number(e.target.value))}
            style={{ width: "100%", accentColor: "#10b981" }}
          />
        </label>

        <div className="cc-grid" style={{ marginBottom: 0 }}>
          <div style={{ background: "#0b1220", padding: 14, borderRadius: 10 }}>
            <div style={{ fontSize: 12, color: "#94a3b8" }}>Pure SaaS ARR (H1)</div>
            <div style={{ fontSize: 23, fontWeight: 800, color: "#f8fafc", marginTop: 4 }}>{fmtUsd(saasArr)}</div>
            <div style={{ fontSize: 11, color: "#64748b", marginTop: 2 }}>Est. GM: {grossMarginPct}% ({fmtUsd(grossProfit)})</div>
          </div>
          <div style={{ background: "#064e3b", border: "1px solid #10b981", padding: 14, borderRadius: 10 }}>
            <div style={{ fontSize: 12, color: "#a7f3d0" }}>Modeled Blended Ecosystem ARR (H2–H3 Roadmap)</div>
            <div style={{ fontSize: 21, fontWeight: 900, color: "#ecfdf5", marginTop: 4 }}>
              {fmtUsd(blendedArr)} – {fmtUsd(fullEcosystemArr)}
            </div>
            <div style={{ fontSize: 11, color: "#a7f3d0", marginTop: 2 }}>H1 Live SaaS + H2–H3 FinTech Roadmap</div>
          </div>
          <div style={{ background: "#0b1220", padding: 14, borderRadius: 10 }}>
            <div style={{ fontSize: 12, color: "#94a3b8" }}>Annualized B2B AP Flow (GMV)</div>
            <div style={{ fontSize: 23, fontWeight: 800, color: "#34d399", marginTop: 4 }}>
              {fmtUsd(annualApGmv)}
            </div>
            <div style={{ fontSize: 11, color: "#64748b", marginTop: 2 }}>45% attach · ~$38K/mo store AP</div>
          </div>
          <div style={{ background: "#0b1220", padding: 14, borderRadius: 10 }}>
            <div style={{ fontSize: 12, color: "#94a3b8" }}>Ecosystem Valuation (10×–15×)</div>
            <div style={{ fontSize: 21, fontWeight: 800, color: "#38bdf8", marginTop: 4 }}>
              {fmtUsd(valLow)} – {fmtUsd(valHigh)}
            </div>
            <div style={{ fontSize: 11, color: "#64748b", marginTop: 2 }}>Vertical SaaS + FinTech multiple</div>
          </div>
        </div>
      </section>

      {/* CashCall Unique Value Proposition (UVP) Pillars */}
      <section className="cc-card" style={{ marginBottom: 0 }}>
        <h2 style={{ margin: "0 0 6px 0", fontSize: 20 }}>Why CashCall Wins — 4-Pillar Unique Value Proposition (UVP)</h2>
        <p style={{ margin: "0 0 12px 0", fontSize: 13, color: "#94a3b8" }}>
          Legacy vendors force a trade-off between heavyweight enterprise ERPs and single-point invoice scanners. CashCall captures the full daily profit &amp; treasury workflow in one POS-agnostic platform:
        </p>
        <div className="cc-grid" style={{ marginBottom: 0 }}>
          <div style={{ background: "#0b1220", padding: 12, borderRadius: 8, borderTop: "2px solid #10b981" }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: "#34d399" }}>1. Dual-Vertical 6:00 AM Brief (Live)</div>
            <div style={{ fontSize: 12, color: "#cbd5e1", marginTop: 4, lineHeight: 1.5 }}>
              Restaurants get True Net Sales, 7-day rolling Food Cost %, 1.14× Labor % &amp; Prime
              Cost. Hotels (20–150 keys) get Occupancy, ADR, RevPAR, accrued CPOR &amp; Net RevPAR
              at <strong>6:00 AM local time</strong>—zero invented numbers.
            </div>
          </div>
          <div style={{ background: "#0b1220", padding: 12, borderRadius: 8, borderTop: "2px solid #38bdf8" }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: "#38bdf8" }}>2. POS, PMS, OTA &amp; 3PD Audit (Live)</div>
            <div style={{ fontSize: 12, color: "#cbd5e1", marginTop: 4, lineHeight: 1.5 }}>
              POS-agnostic (Toast, Square, Clover) plus Hotel PMS night-audit imports (Cloudbeds
              CSV, Oracle OPERA PDF, custom CSV), Expedia/Booking virtual card audits, DoorDash/Uber
              Eats commission tie-outs, and math-verified OCR.
            </div>
          </div>
          <div style={{ background: "#0b1220", padding: 12, borderRadius: 8, borderTop: "2px solid #a78bfa" }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: "#c4b5fd" }}>3. Isolated Silos &amp; Lender Close (Live)</div>
            <div style={{ fontSize: 12, color: "#cbd5e1", marginTop: 4, lineHeight: 1.5 }}>
              Per-tenant schemas, <strong>55/55 <code>FORCE RLS</code> tables</strong>, per-org AWS
              KMS envelope encryption, strictly read-only CPA/Lender roles, OpEx vs. CapEx/PIP
              P&amp;Ls, and SHA-256 period close hashes.
            </div>
          </div>
          <div style={{ background: "#0b1220", padding: 12, borderRadius: 8, borderTop: "2px solid #fbbf24" }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: "#fcd34d" }}>4. FinTech Hooks Ready (H2–H3 Roadmap)</div>
            <div style={{ fontSize: 12, color: "#cbd5e1", marginTop: 4, lineHeight: 1.5 }}>
              Vendor W-9 master, payable status workflow, append-only double-entry ledger, and
              consent ledger are live today; ACH/virtual-card Bill Pay, GPO rebates &amp; PIP
              financing activate in Horizon 2–3 with licensed partners.
            </div>
          </div>
        </div>
      </section>

      {/* Expanded 5-Way Comparative UVP Matrix */}
      <section className="cc-card" style={{ overflowX: "auto", marginBottom: 0 }}>
        <h2 style={{ marginTop: 0, fontSize: 20 }}>Comparative UVP vs. Hospitality Back-Office Alternatives</h2>
        <table className="cc-table">
          <thead>
            <tr>
              <th>Capability / Dimension</th>
              <th style={{ color: "#34d399" }}>CashCall v2 (Live)</th>
              <th>Restaurant365</th>
              <th>MarginEdge</th>
              <th>xtraCHEF (Toast)</th>
              <th>Plate IQ / Ottimate</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><strong>All-In Monthly Price (Annual)</strong></td>
              <td><strong style={{ color: "#34d399" }}>Rest. $149–$219 · Hotel $179–$299 · CPA $119/$149</strong></td>
              <td>$450–$650+/store + setup</td>
              <td>$330–$400+/store</td>
              <td>~$199–$399/store</td>
              <td>$300–$500+/store</td>
            </tr>
            <tr>
              <td><strong>Hospitality Verticals</strong></td>
              <td><strong>Restaurants + Hotels &amp; Motels (20–150 keys)</strong></td>
              <td>Restaurants only</td>
              <td>Restaurants only</td>
              <td>Restaurants only (Toast)</td>
              <td>Restaurants / general AP</td>
            </tr>
            <tr>
              <td><strong>POS, PMS &amp; Payout Audits</strong></td>
              <td><strong>Toast/Square/Clover + Cloudbeds/OPERA + OTA/3PD Recon</strong></td>
              <td>Multi-POS (no Hotel PMS)</td>
              <td>Multi-POS (no OTA audit)</td>
              <td>Toast-locked only</td>
              <td>Limited POS sales focus</td>
            </tr>
            <tr>
              <td><strong>Daily Owner Retention Hook</strong></td>
              <td><strong>6:00 AM local-time SMS/WhatsApp + deep links</strong></td>
              <td>Month-end desktop P&amp;L</td>
              <td>Weekly email report</td>
              <td>Web dashboard only</td>
              <td>None (AP inbox only)</td>
            </tr>
            <tr>
              <td><strong>Payroll, Labor &amp; Housekeeping</strong></td>
              <td><strong>Kitchen 1.14× Labor + Hotel Min/Room &amp; Utility CPOR</strong></td>
              <td>Paid add-on module</td>
              <td>No payroll sync</td>
              <td>Separate Toast Payroll</td>
              <td>No labor / CPOR tracking</td>
            </tr>
            <tr>
              <td><strong>Accounting, Math Gate &amp; Close</strong></td>
              <td><strong>Integer millicents · ±$0.02 gate · OpEx/CapEx + SHA-256 close</strong></td>
              <td>Manual AP review</td>
              <td>Human OCR review</td>
              <td>Basic tolerance</td>
              <td>AP approval rules</td>
            </tr>
            <tr>
              <td><strong>Data Isolation &amp; Privacy</strong></td>
              <td><strong>Isolated Schema + 55/55 FORCE RLS + AWS KMS · Zero resale</strong></td>
              <td>Shared multi-tenant DB</td>
              <td>Shared DB</td>
              <td>Shared Toast cloud</td>
              <td>Shared multi-tenant DB</td>
            </tr>
            <tr>
              <td><strong>Embedded AP, GPO &amp; PIP Financing</strong></td>
              <td><strong>Roadmap (Vendor W-9, Ledger &amp; Consent Hooks Live)</strong></td>
              <td>Paid AP · no GPO share</td>
              <td>Paid bill-pay · no GPO</td>
              <td>No GPO rebates</td>
              <td>Bill-pay · no GPO / P&amp;L</td>
            </tr>
          </tbody>
        </table>
      </section>

      {/* Architecture, Security & Use of Funds */}
      <section
        id="srs-blueprint"
        className="cc-card"
        style={{
          borderColor: "#059669",
          background: "linear-gradient(135deg, rgba(6,78,59,0.28) 0%, rgba(15,23,42,0.92) 60%)",
          marginBottom: 0
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 14 }}>
          <div style={{ maxWidth: 680 }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 8 }}>
              <span className="cc-badge cc-badge-ok">CC-ARCH-SRS-001 · v1.0-PROD</span>
              <span style={{ fontSize: 12, color: "#94a3b8" }}>32 Pages · 3.01 MB · Vector PDF · Approved Dec 2026</span>
            </div>
            <h2 style={{ margin: "0 0 6px 0", fontSize: 21, color: "#f8fafc" }}>
              Institutional Architecture &amp; Systems Specification (SRS / SAD v1.0-PROD)
            </h2>
            <p style={{ margin: "0 0 10px 0", fontSize: 13.5, color: "#cbd5e1", lineHeight: 1.6 }}>
              Original architectural diligence blueprint covering the 5-layer cloud topology,
              PostgreSQL 16 isolation modules, AWS KMS envelope cryptography, double-entry CPA
              accounting design, Horizon 2–3 FinTech roadmap rails, and the 5,000+ hospitality unit
              scale plan (now extended in v2.0 to 75 live tables with 55/55 <code>FORCE RLS</code>{" "}
              across Restaurants and Hotels &amp; Motels).
            </p>
            <div style={{ display: "flex", gap: 14, flexWrap: "wrap", fontSize: 12, color: "#a7f3d0" }}>
              <span>✓ Authored by Syam Namballa</span>
              <span>✓ SOC 2-Aligned Controls &amp; &lt;72h Crypto-Shredding Spec</span>
              <span>✓ Gated Confidential Distribution</span>
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 230 }}>
            <button
              type="button"
              className="cc-btn-primary"
              onClick={handleSrsCtaClick}
              style={{ width: "100%", textAlign: "center", padding: "11px 16px", fontSize: 13.5 }}
            >
              {hasSessionDocAccess
                ? "Instant Download (32-Page PDF) ↓"
                : unlockedLinks
                  ? "Download Unlocked PDF ↓"
                  : "Unlock & Download PDF (NDA) →"}
            </button>
            {hasSessionDocAccess ? (
              <a
                href="/api/investors/srs-pdf?view=1"
                target="_blank"
                rel="noopener noreferrer"
                className="cc-btn-print"
                style={{ width: "100%", textAlign: "center", textDecoration: "none", fontSize: 12 }}
              >
                Open Inline in New Tab ↗
              </a>
            ) : unlockedLinks ? (
              <a
                href={unlockedLinks.viewUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="cc-btn-print"
                style={{ width: "100%", textAlign: "center", textDecoration: "none", fontSize: 12 }}
              >
                Open Inline (15-min signed link) ↗
              </a>
            ) : (
              <div style={{ fontSize: 11.5, color: "#94a3b8", textAlign: "center" }}>
                Issues a 15-minute signed download link after brief work-email &amp; NDA check.
              </div>
            )}
          </div>
        </div>
      </section>

      <div className="cc-grid" style={{ marginBottom: 0 }}>
        <section className="cc-card" style={{ marginBottom: 0 }}>
          <h2 style={{ marginTop: 0, fontSize: 18 }}>Verified Production Architecture Proof (v2.0 Live)</h2>
          <ul style={{ margin: 0, paddingLeft: 18, color: "#cbd5e1", lineHeight: 1.75, fontSize: 13.5 }}>
            <li><strong>75-Table Dual-Vertical Isolation:</strong> 20 Control Plane tables + 55 isolated tenant tables per hospitality schema with <strong>55/55 (100%) <code>FORCE ROW LEVEL SECURITY</code></strong> policies and CI cross-tenant zero-row tests.</li>
            <li><strong>Server-Side Envelope Encryption &amp; Mobile Keystore:</strong> Per-tenant AWS KMS DEKs for OAuth/provider credentials, STS-scoped S3 invoice vault, and Android Keystore / iOS Keychain + biometric unlock on mobile.</li>
            <li><strong>Shipped Phases 0–9:</strong> Two-vertical Restaurants + Hotels &amp; Motels (Night Audit, CPOR, Net RevPAR, OTA &amp; 3PD Recon, 6:00 AM DST-aware digests, CPA/Lender OpEx vs. CapEx/PIP P&amp;L + SHA-256 period close, Expo mobile API 26–35, and Phase 9 FinTech accounting/consent hooks).</li>
            <li><strong>Automated Verification:</strong> 44+ Vitest suites (170+ tests covering property-based millicent/ratio formulas, cross-tenant RLS isolation, golden OCR math gates, DST digest schedules, and read-only CPA/Lender enforcement).</li>
          </ul>
        </section>

        <section className="cc-card" style={{ marginBottom: 0 }}>
          <h2 style={{ marginTop: 0, fontSize: 18 }}>Ecosystem Investment &amp; Expansion Priorities</h2>
          <div style={{ display: "flex", flexDirection: "column", gap: 10, fontSize: 13.5, color: "#cbd5e1" }}>
            <div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span>Engineering, AI OCR Accuracy &amp; Silo Isolation</span>
                <strong style={{ color: "#34d399" }}>{m.seedOptionA.useOfFundsPct.engineeringAiIsolation}%</strong>
              </div>
              <div style={{ height: 8, background: "#1e293b", borderRadius: 99, marginTop: 4 }}>
                <div style={{ width: `${m.seedOptionA.useOfFundsPct.engineeringAiIsolation}%`, height: "100%", background: "#10b981", borderRadius: 99 }} />
              </div>
            </div>
            <div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span>CPA Wholesale Channel &amp; Multi-Unit Growth</span>
                <strong style={{ color: "#38bdf8" }}>{m.seedOptionA.useOfFundsPct.gtmAndCpaChannel}%</strong>
              </div>
              <div style={{ height: 8, background: "#1e293b", borderRadius: 99, marginTop: 4 }}>
                <div style={{ width: `${m.seedOptionA.useOfFundsPct.gtmAndCpaChannel}%`, height: "100%", background: "#38bdf8", borderRadius: 99 }} />
              </div>
            </div>
            <div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span>Embedded Treasury, SOC 2 Type II &amp; Compliance</span>
                <strong style={{ color: "#fbbf24" }}>{m.seedOptionA.useOfFundsPct.fintechComplianceLegalOps}%</strong>
              </div>
              <div style={{ height: 8, background: "#1e293b", borderRadius: 99, marginTop: 4 }}>
                <div style={{ width: `${m.seedOptionA.useOfFundsPct.fintechComplianceLegalOps}%`, height: "100%", background: "#fbbf24", borderRadius: 99 }} />
              </div>
            </div>
          </div>
          <p style={{ margin: "10px 0 0 0", fontSize: 12, color: "#94a3b8" }}>
            Strategic &amp; institutional inquiries handled privately via{" "}
            <a href="mailto:founder@cashcall.io" style={{ color: "#34d399", fontWeight: 700 }}>founder@cashcall.io</a>.
          </p>
          <div style={{ marginTop: 14, display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Link href="/partners" className="cc-btn-print" style={{ fontSize: 12, textDecoration: "none" }}>
              CPA Channel Page →
            </Link>
            <Link href="/audit-free" className="cc-btn-print" style={{ fontSize: 12, textDecoration: "none" }}>
              PLG Overcharge Audit →
            </Link>
            <Link href="/security" className="cc-btn-print" style={{ fontSize: 12, textDecoration: "none" }}>
              Security &amp; Isolation Vault →
            </Link>
            <Link href="/investors/nda" className="cc-btn-print" style={{ fontSize: 12, textDecoration: "none" }}>
              Printable Mutual NDA →
            </Link>
          </div>
        </section>
      </div>

      {/* Full Mutual Confidentiality & Non-Disclosure Agreement (Blank Counterparty Side) */}
      <MutualNdaDocument />

      {/* Confidentiality / NDA Gate Modal for SRS/SAD v1.0-PROD PDF */}
      {gateOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="srs-gate-title"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 90,
            background: "rgba(2, 6, 23, 0.78)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16
          }}
        >
          <div
            className="cc-card"
            style={{
              width: "100%",
              maxWidth: 480,
              margin: 0,
              background: "#0f172a",
              borderColor: "#10b981",
              boxShadow: "0 20px 50px rgba(0,0,0,0.6)"
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
              <div>
                <span className="cc-badge cc-badge-ok">CONFIDENTIAL DILIGENCE ACCESS</span>
                <h3 id="srs-gate-title" style={{ margin: "8px 0 4px 0", fontSize: 19, color: "#f8fafc" }}>
                  Download SRS / SAD v1.0-PROD (32 Pages)
                </h3>
                <p style={{ margin: 0, fontSize: 12.5, color: "#94a3b8" }}>
                  Document ID <code>CC-ARCH-SRS-001</code> · Enter your details to generate a 15-minute signed download link.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setGateOpen(false)}
                style={{
                  background: "transparent",
                  border: "1px solid #334155",
                  color: "#cbd5e1",
                  borderRadius: 6,
                  padding: "2px 8px",
                  cursor: "pointer",
                  fontSize: 14
                }}
              >
                ×
              </button>
            </div>

            {unlockedLinks ? (
              <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 10 }}>
                <div
                  style={{
                    background: "rgba(16,185,129,0.14)",
                    border: "1px solid #10b981",
                    borderRadius: 8,
                    padding: 12,
                    fontSize: 13,
                    color: "#d1fae5"
                  }}
                >
                  <strong>Access verified.</strong> Your download of <code>CashCall_SRS_SAD_v1.0_PROD.pdf</code> has started.
                  This signed link expires in {Math.round(unlockedLinks.expiresInSeconds / 60)} minutes.
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <a
                    href={unlockedLinks.downloadUrl}
                    download="CashCall_SRS_SAD_v1.0_PROD.pdf"
                    className="cc-btn-primary"
                    style={{ textDecoration: "none", flex: 1, textAlign: "center" }}
                  >
                    Download Again ↓
                  </a>
                  <a
                    href={unlockedLinks.viewUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="cc-btn-print"
                    style={{ textDecoration: "none", flex: 1, textAlign: "center" }}
                  >
                    View in New Tab ↗
                  </a>
                </div>
              </div>
            ) : (
              <form onSubmit={(e) => void handleGateSubmit(e)} style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 10 }}>
                <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12.5, color: "#e2e8f0" }}>
                  Full Name *
                  <input
                    required
                    minLength={2}
                    maxLength={120}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Alex Morgan"
                    style={{ padding: "8px 10px", borderRadius: 6, border: "1px solid #334155", background: "#0b1220", color: "#f8fafc" }}
                  />
                </label>
                <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12.5, color: "#e2e8f0" }}>
                  Work Email *
                  <input
                    type="email"
                    required
                    maxLength={254}
                    value={workEmail}
                    onChange={(e) => setWorkEmail(e.target.value)}
                    placeholder="alex@fund.com"
                    style={{ padding: "8px 10px", borderRadius: 6, border: "1px solid #334155", background: "#0b1220", color: "#f8fafc" }}
                  />
                </label>
                <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12.5, color: "#e2e8f0" }}>
                  Firm / Fund / Organization *
                  <input
                    required
                    minLength={2}
                    maxLength={140}
                    value={firmName}
                    onChange={(e) => setFirmName(e.target.value)}
                    placeholder="Horizon Seed Partners"
                    style={{ padding: "8px 10px", borderRadius: 6, border: "1px solid #334155", background: "#0b1220", color: "#f8fafc" }}
                  />
                </label>
                <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12.5, color: "#e2e8f0" }}>
                  Role / Review Purpose *
                  <select
                    value={investorRole}
                    onChange={(e) => setInvestorRole(e.target.value)}
                    style={{ padding: "8px 10px", borderRadius: 6, border: "1px solid #334155", background: "#0b1220", color: "#f8fafc" }}
                  >
                    <option value="Institutional VC / PE">Institutional VC / PE</option>
                    <option value="Angel / Operator Investor">Angel / Operator Investor</option>
                    <option value="CPA / Advisory Partner">CPA / Advisory Partner</option>
                    <option value="Security / SOC 2 Auditor">Security / SOC 2 Auditor</option>
                    <option value="Enterprise Operator">Enterprise Operator</option>
                  </select>
                </label>
                <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 12, color: "#cbd5e1", lineHeight: 1.45, marginTop: 2 }}>
                  <input
                    type="checkbox"
                    required
                    checked={ndaAccepted}
                    onChange={(e) => setNdaAccepted(e.target.checked)}
                    style={{ marginTop: 3, accentColor: "#10b981" }}
                  />
                  <span>
                    I acknowledge <strong>CC-ARCH-SRS-001</strong> is confidential intellectual property of Revolve Informatics LLC (d/b/a Cashcall.io)
                    and accept the{" "}
                    <Link
                      href="/investors/nda"
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ color: "#34d399", textDecoration: "underline", fontWeight: 700 }}
                    >
                      Mutual Confidentiality &amp; Non-Disclosure Agreement
                    </Link>{" "}
                    for internal diligence solely without external redistribution or reverse engineering.
                  </span>
                </label>
                {gateError ? (
                  <div style={{ fontSize: 12.5, color: "#fca5a5", background: "rgba(153,27,27,0.28)", border: "1px solid #ef4444", borderRadius: 6, padding: "7px 10px" }}>
                    {gateError}
                  </div>
                ) : null}
                <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
                  <button
                    type="submit"
                    disabled={gateBusy}
                    className="cc-btn-primary"
                    style={{ flex: 1, padding: "10px 14px", opacity: gateBusy ? 0.7 : 1 }}
                  >
                    {gateBusy ? "Signing Download Link..." : "Unlock & Download PDF ↓"}
                  </button>
                  <button type="button" className="cc-btn-print" onClick={() => setGateOpen(false)}>
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
