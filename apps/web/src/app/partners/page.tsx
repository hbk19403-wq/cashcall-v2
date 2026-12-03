"use client";

import React, { useState } from "react";
import Link from "next/link";

const PAYROLL_OPTIONS = ["ADP", "Gusto", "QuickBooks Payroll", "Paychex", "Other"] as const;
const POS_OPTIONS = ["Toast", "Clover", "Square", "Maghil", "Other"] as const;

export default function CpaPartnersPage() {
  const [clientStores, setClientStores] = useState(15);
  const [fullName, setFullName] = useState("");
  const [workEmail, setWorkEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [firmName, setFirmName] = useState("");
  const [primaryPos, setPrimaryPos] = useState<(typeof POS_OPTIONS)[number]>("Toast");
  const [primaryPayroll, setPrimaryPayroll] = useState<(typeof PAYROLL_OPTIONS)[number]>("ADP");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<{ requestId: string; message: string } | null>(null);

  const cashcallMonthly = clientStores * 119;
  const r365Monthly = clientStores * 450;
  const annualClientSavings = (r365Monthly - cashcallMonthly) * 12;
  const hoursSavedPerMonth = clientStores * 4;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/trial-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName,
          workEmail,
          phone,
          restaurantName: `[CPA PARTNER] ${firmName}`,
          locationCount: clientStores,
          currentPos: primaryPos,
          currentPayroll: primaryPayroll
        })
      });
      const data = (await res.json().catch(() => ({}))) as {
        requestId?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        setError(data.message ?? data.error ?? "Unable to submit partner application.");
        return;
      }
      setSubmitted({
        requestId: data.requestId ?? "submitted",
        message:
          data.message ??
          "Your CPA Partner wholesale application is queued. We will email your private 30-day multi-client pilot invite shortly."
      });
    } catch {
      setError("Network error submitting your application. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ maxWidth: 960, margin: "0 auto" }}>
      {/* Hero */}
      <div className="cc-card" style={{ borderColor: "#10b981", background: "linear-gradient(135deg, #06281e 0%, #0f172a 70%)" }}>
        <span className="cc-badge cc-badge-ok">HOSPITALITY CPA &amp; FRACTIONAL CFO PARTNER PROGRAM</span>
        <h1 style={{ margin: "12px 0 10px 0", fontSize: 32, lineHeight: 1.15 }}>
          Close Every Restaurant Client&apos;s Books 5× Faster — at $119/Store/Mo Wholesale.
        </h1>
        <p style={{ color: "#cbd5e1", fontSize: 15.5, lineHeight: 1.65, maxWidth: 760, marginTop: 0 }}>
          Stop burning staff hours keying Sysco, US Foods, and Restaurant Depot invoices—and stop
          losing clients to $450–$600/mo legacy ERPs. CashCall gives your firm a{" "}
          <strong>multi-client tenant switcher</strong>, deterministic{" "}
          <strong>±$0.02 math-verified OCR</strong>, balanced{" "}
          <strong>2-way QuickBooks Online &amp; Xero sync</strong>, and a{" "}
          <strong>6:00 AM daily profit &amp; Gross Margin % brief</strong> your restaurant owners
          love.
        </p>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 16 }}>
          <a href="#apply-partner" className="cc-btn-primary" style={{ padding: "11px 18px" }}>
            Apply for $119 Wholesale Pilot (30 Days Free) →
          </a>
          <Link href="/sandbox" className="cc-btn-print" style={{ padding: "11px 18px" }}>
            Inspect Live Multi-Store Sandbox
          </Link>
        </div>
      </div>

      {/* 4 CPA Value Pillars */}
      <div className="cc-grid" style={{ marginTop: 16 }}>
        <div className="cc-card">
          <div style={{ fontSize: 11.5, color: "#34d399", fontWeight: 700 }}>ZERO HALLUCINATION</div>
          <h3 style={{ margin: "6px 0" }}>±$0.02 Math-Verified QBO/Xero Sync</h3>
          <p style={{ margin: 0, fontSize: 13, color: "#94a3b8", lineHeight: 1.55 }}>
            No invoice ever auto-posts unless line items + tax + surcharges match the footer to
            within two cents. Fuel and drop fees auto-isolate out of Food CoGS.
          </p>
        </div>
        <div className="cc-card">
          <div style={{ fontSize: 11.5, color: "#34d399", fontWeight: 700 }}>MULTI-CLIENT CONSOLE</div>
          <h3 style={{ margin: "6px 0" }}>Strict Per-Client Database Isolation</h3>
          <p style={{ margin: 0, fontSize: 13, color: "#94a3b8", lineHeight: 1.55 }}>
            Switch across 5 or 150 client locations under one CPA login while every client&apos;s
            books live in their own isolated database schema and private encryption key.
          </p>
        </div>
        <div className="cc-card">
          <div style={{ fontSize: 11.5, color: "#34d399", fontWeight: 700 }}>CLEAN MONTH-END CLOSE</div>
          <h3 style={{ margin: "6px 0" }}>Unbilled AP Accruals &amp; Period Locks</h3>
          <p style={{ margin: 0, fontSize: 13, color: "#94a3b8", lineHeight: 1.55 }}>
            Lock closed accounting periods with cryptographic ledger checksums, collect W-9s and
            1099-NEC docs in one vault, and eliminate 30-day P&amp;L lag.
          </p>
        </div>
        <div className="cc-card">
          <div style={{ fontSize: 11.5, color: "#34d399", fontWeight: 700 }}>WHOLESALE ECONOMICS</div>
          <h3 style={{ margin: "6px 0" }}>$119/Loc Annual · $0 Onboarding</h3>
          <p style={{ margin: 0, fontSize: 13, color: "#94a3b8", lineHeight: 1.55 }}>
            Includes all Pro features (POS, Payroll, Key-Item Inventory, 1-tap vendor disputes, GPO
            CashBack). Bill clients directly or bundle into your monthly advisory retainer.
          </p>
        </div>
      </div>

      {/* Interactive CPA Wholesale Savings Calculator */}
      <section className="cc-card">
        <h2 style={{ marginTop: 0 }}>CPA Firm Portfolio Savings Calculator</h2>
        <div style={{ marginBottom: 14 }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13.5, marginBottom: 6 }}>
            <label htmlFor="cpa-stores" style={{ color: "#cbd5e1" }}>
              Total Restaurant Client Locations Managed by Your Firm
            </label>
            <strong style={{ color: "#34d399" }}>{clientStores} locations</strong>
          </div>
          <input
            id="cpa-stores"
            type="range"
            min={5}
            max={100}
            step={1}
            value={clientStores}
            onChange={(e) => setClientStores(Number(e.target.value))}
            style={{ width: "100%" }}
          />
        </div>

        <div className="cc-grid" style={{ marginBottom: 0 }}>
          <div style={{ background: "#0f172a", border: "1px solid #1e293b", borderRadius: 10, padding: 14 }}>
            <div style={{ fontSize: 11.5, color: "#94a3b8" }}>CashCall CPA Wholesale ($119/loc)</div>
            <strong style={{ fontSize: 24, color: "#34d399" }}>${cashcallMonthly.toLocaleString()}/mo</strong>
            <div style={{ fontSize: 12, color: "#94a3b8" }}>All Pro features + $0 onboarding</div>
          </div>
          <div style={{ background: "#0f172a", border: "1px solid #1e293b", borderRadius: 10, padding: 14 }}>
            <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Annual Client Software Savings vs. R365</div>
            <strong style={{ fontSize: 24, color: "#6ee7b7" }}>${annualClientSavings.toLocaleString()}/yr</strong>
            <div style={{ fontSize: 12, color: "#94a3b8" }}>vs. $450/store/mo legacy ERP baseline</div>
          </div>
          <div style={{ background: "#0f172a", border: "1px solid #1e293b", borderRadius: 10, padding: 14 }}>
            <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Bookkeeping Hours Reclaimed</div>
            <strong style={{ fontSize: 24, color: "#f8fafc" }}>{hoursSavedPerMonth} hrs/mo</strong>
            <div style={{ fontSize: 12, color: "#94a3b8" }}>Automated OCR, GL coding &amp; POS/payroll tie-out</div>
          </div>
        </div>
      </section>

      {/* Partner Application Form */}
      <section id="apply-partner" className="cc-card" style={{ borderColor: "#334155" }}>
        <h2 style={{ marginTop: 0 }}>Apply for CPA Partner Wholesale Access (30-Day Free Pilot)</h2>
        <p style={{ color: "#94a3b8", fontSize: 13.5, marginTop: 0 }}>
          Start with 1–5 pilot client stores free for 30 days via Stripe ($0.00 due today · cancel
          anytime in 1 click). White-glove onboarding with our founding team included.
        </p>

        {submitted ? (
          <div style={{ background: "#064e3b", border: "1px solid #10b981", borderRadius: 10, padding: 16, color: "#ecfdf5" }}>
            <h3 style={{ marginTop: 0 }}>✓ CPA Partner Application Received</h3>
            <p style={{ marginBottom: 8 }}>{submitted.message}</p>
            <p style={{ fontSize: 12, color: "#a7f3d0", margin: 0 }}>
              Reference ID: <code>{submitted.requestId}</code>
            </p>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)}>
            {error && (
              <div style={{ background: "#7f1d1d", color: "#fecaca", padding: "10px 12px", borderRadius: 8, marginBottom: 12, fontSize: 13 }}>
                {error}
              </div>
            )}

            <div className="cc-grid" style={{ marginBottom: 12 }}>
              <div>
                <label htmlFor="cpa-name" style={{ display: "block", fontSize: 12.5, color: "#cbd5e1", marginBottom: 4 }}>
                  Partner / Principal Name *
                </label>
                <input id="cpa-name" className="cc-input" required value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Rachel Kim, CPA" />
              </div>
              <div>
                <label htmlFor="cpa-email" style={{ display: "block", fontSize: 12.5, color: "#cbd5e1", marginBottom: 4 }}>
                  Firm Email *
                </label>
                <input id="cpa-email" type="email" className="cc-input" required value={workEmail} onChange={(e) => setWorkEmail(e.target.value)} placeholder="rachel@hospitalitycpas.com" />
              </div>
            </div>

            <div className="cc-grid" style={{ marginBottom: 12 }}>
              <div>
                <label htmlFor="cpa-firm" style={{ display: "block", fontSize: 12.5, color: "#cbd5e1", marginBottom: 4 }}>
                  Accounting / Advisory Firm Name *
                </label>
                <input id="cpa-firm" className="cc-input" required value={firmName} onChange={(e) => setFirmName(e.target.value)} placeholder="Summit Hospitality Advisors LLP" />
              </div>
              <div>
                <label htmlFor="cpa-phone" style={{ display: "block", fontSize: 12.5, color: "#cbd5e1", marginBottom: 4 }}>
                  Direct Phone / WhatsApp
                </label>
                <input id="cpa-phone" className="cc-input" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+1 (404) 555-0188" />
              </div>
            </div>

            <div className="cc-grid" style={{ marginBottom: 16 }}>
              <div>
                <label htmlFor="cpa-pos" style={{ display: "block", fontSize: 12.5, color: "#cbd5e1", marginBottom: 4 }}>
                  Most Common Client POS *
                </label>
                <select id="cpa-pos" className="cc-select" value={primaryPos} onChange={(e) => setPrimaryPos(e.target.value as (typeof POS_OPTIONS)[number])}>
                  {POS_OPTIONS.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="cpa-pay" style={{ display: "block", fontSize: 12.5, color: "#cbd5e1", marginBottom: 4 }}>
                  Most Common Client Payroll *
                </label>
                <select id="cpa-pay" className="cc-select" value={primaryPayroll} onChange={(e) => setPrimaryPayroll(e.target.value as (typeof PAYROLL_OPTIONS)[number])}>
                  {PAYROLL_OPTIONS.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </div>
            </div>

            <button type="submit" className="cc-btn-primary" disabled={submitting} style={{ width: "100%", padding: "12px 16px" }}>
              {submitting ? "Submitting CPA Partner Application..." : `Request Wholesale CPA Pilot (${clientStores} Locations · $119/loc) →`}
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
