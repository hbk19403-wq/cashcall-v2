"use client";

import React, { useState } from "react";
import Link from "next/link";
import { PLANS } from "@cashcall/pricing-config";

const PAYROLL_OPTIONS = ["ADP", "Gusto", "QuickBooks Payroll", "Paychex", "Other"] as const;
const POS_PMS_OPTIONS = [
  "Toast (Restaurant POS)",
  "Clover (Restaurant POS)",
  "Square (Restaurant POS)",
  "Cloudbeds (Hotel PMS)",
  "Oracle OPERA (Hotel PMS)",
  "Mews / Maestro (Hotel PMS)",
  "Mixed Restaurants + Hotels",
  "Other"
] as const;

export default function CpaPartnersPage() {
  const [vertical, setVertical] = useState<"RESTAURANT" | "HOTEL">("RESTAURANT");
  const [clientUnits, setClientUnits] = useState(15);
  const [fullName, setFullName] = useState("");
  const [workEmail, setWorkEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [firmName, setFirmName] = useState("");
  const [primarySystem, setPrimarySystem] = useState<(typeof POS_PMS_OPTIONS)[number]>("Toast (Restaurant POS)");
  const [primaryPayroll, setPrimaryPayroll] = useState<(typeof PAYROLL_OPTIONS)[number]>("ADP");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<{ requestId: string; message: string } | null>(null);

  const restAnnualUsd = PLANS.CPA_119_ANNUAL.monthlyPriceUsd;
  const hotelAnnualUsd = PLANS.HOTEL_CPA_149_ANNUAL.monthlyPriceUsd;
  const unitPriceUsd = vertical === "HOTEL" ? hotelAnnualUsd : restAnnualUsd;
  const legacyBaselineUsd = vertical === "HOTEL" ? 500 : 450;
  const unitNoun = vertical === "HOTEL" ? "properties" : "locations";
  const unitSingular = vertical === "HOTEL" ? "property" : "location";

  const cashcallMonthly = clientUnits * unitPriceUsd;
  const legacyMonthly = clientUnits * legacyBaselineUsd;
  const annualClientSavings = (legacyMonthly - cashcallMonthly) * 12;
  const hoursSavedPerMonth = clientUnits * 4;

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
          restaurantName: `[CPA PARTNER · ${vertical}] ${firmName}`,
          locationCount: clientUnits,
          currentPos: primarySystem,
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
        <h1 style={{ margin: "12px 0 10px 0", fontSize: 30, lineHeight: 1.18 }}>
          Close Every Restaurant &amp; Hotel Client&apos;s Books Faster — From ${restAnnualUsd}/Loc
          (Restaurants) &amp; ${hotelAnnualUsd}/Property (Hotels).
        </h1>
        <p style={{ color: "#cbd5e1", fontSize: 15.5, lineHeight: 1.65, maxWidth: 780, marginTop: 0 }}>
          Stop burning staff hours keying Sysco, US Foods, HD Supply, and hotel utility bills—and
          stop losing hospitality clients to $450–$600/mo legacy ERPs. CashCall gives your firm a{" "}
          <strong>multi-client tenant switcher</strong>, strictly read-only{" "}
          <strong>CPA &amp; Lender Portal seats</strong>, deterministic{" "}
          <strong>±$0.02 math-verified OCR</strong>,{" "}
          <strong>OpEx vs. CapEx/PIP lender P&amp;Ls with SHA-256 period-close hashes</strong>, and{" "}
          <strong>Sales &amp; Occupancy Tax CSV exports</strong>.
        </p>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 16 }}>
          <a href="#apply-partner" className="cc-btn-primary" style={{ padding: "11px 18px" }}>
            Apply for Wholesale CPA Pilot (30 Days Free) →
          </a>
          <Link href="/sandbox" className="cc-btn-print" style={{ padding: "11px 18px" }}>
            Inspect Static Sample Sandbox
          </Link>
        </div>
      </div>

      {/* 4 CPA Value Pillars */}
      <div className="cc-grid" style={{ marginTop: 16 }}>
        <div className="cc-card">
          <div style={{ fontSize: 11.5, color: "#34d399", fontWeight: 700 }}>ZERO HALLUCINATION</div>
          <h3 style={{ margin: "6px 0" }}>±$0.02 Math-Verified OCR + Accruals</h3>
          <p style={{ margin: 0, fontSize: 13, color: "#94a3b8", lineHeight: 1.55 }}>
            No invoice touches a P&amp;L unless line extensions + tax + surcharges match the footer
            to within two cents. Freight isolates out of CoGS, and monthly hotel utility bills accrue
            across service days.
          </p>
        </div>
        <div className="cc-card">
          <div style={{ fontSize: 11.5, color: "#34d399", fontWeight: 700 }}>MULTI-CLIENT ISOLATION</div>
          <h3 style={{ margin: "6px 0" }}>55/55 FORCE RLS + Read-Only Roles</h3>
          <p style={{ margin: 0, fontSize: 13, color: "#94a3b8", lineHeight: 1.55 }}>
            Switch across restaurant and 20–150 key hotel clients while every client lives in an
            isolated database schema with per-org AWS KMS keys and strictly read-only{" "}
            <code>CPA_READONLY</code> / <code>LENDER_VIEWER</code> seats.
          </p>
        </div>
        <div className="cc-card">
          <div style={{ fontSize: 11.5, color: "#34d399", fontWeight: 700 }}>LENDER-READY MONTH-END</div>
          <h3 style={{ margin: "6px 0" }}>OpEx vs. CapEx/PIP + SHA-256 Close</h3>
          <p style={{ margin: 0, fontSize: 13, color: "#94a3b8", lineHeight: 1.55 }}>
            Export monthly lender-ready P&amp;Ls separating routine OpEx from franchise CapEx/PIP,
            lock periods with SHA-256 control hashes, and download Sales &amp; Occupancy Tax CSVs.
          </p>
        </div>
        <div className="cc-card">
          <div style={{ fontSize: 11.5, color: "#34d399", fontWeight: 700 }}>WHOLESALE ECONOMICS</div>
          <h3 style={{ margin: "6px 0" }}>
            ${restAnnualUsd} Rest. / ${hotelAnnualUsd} Hotel · $0 Setup
          </h3>
          <p style={{ margin: 0, fontSize: 13, color: "#94a3b8", lineHeight: 1.55 }}>
            Includes all Pro features (POS &amp; PMS Night Audit, OTA &amp; 3PD reconciliation,
            housekeeping/kitchen labor, QBO/Xero exports). Bill Pay &amp; GPO rebates are Roadmap
            modules with accounting &amp; consent hooks live today.
          </p>
        </div>
      </div>

      {/* Interactive CPA Wholesale Savings Calculator */}
      <section className="cc-card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
          <h2 style={{ margin: 0 }}>Illustrative CPA Portfolio Savings Estimator</h2>
          <div style={{ display: "flex", gap: 6 }}>
            <button
              type="button"
              className={vertical === "RESTAURANT" ? "cc-btn-primary" : "cc-btn-print"}
              style={{ fontSize: 12, padding: "6px 12px" }}
              onClick={() => setVertical("RESTAURANT")}
            >
              Restaurants (${restAnnualUsd}/loc)
            </button>
            <button
              type="button"
              className={vertical === "HOTEL" ? "cc-btn-primary" : "cc-btn-print"}
              style={{ fontSize: 12, padding: "6px 12px" }}
              onClick={() => setVertical("HOTEL")}
            >
              Hotels &amp; Motels (${hotelAnnualUsd}/prop)
            </button>
          </div>
        </div>
        <div style={{ marginBottom: 14 }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13.5, marginBottom: 6 }}>
            <label htmlFor="cpa-stores" style={{ color: "#cbd5e1" }}>
              Total Client {vertical === "HOTEL" ? "Hotel / Motel Properties" : "Restaurant Locations"} Managed by Your Firm
            </label>
            <strong style={{ color: "#34d399" }}>
              {clientUnits} {unitNoun}
            </strong>
          </div>
          <input
            id="cpa-stores"
            type="range"
            min={5}
            max={100}
            step={1}
            value={clientUnits}
            onChange={(e) => setClientUnits(Number(e.target.value))}
            style={{ width: "100%" }}
          />
        </div>

        <div className="cc-grid" style={{ marginBottom: 0 }}>
          <div style={{ background: "#0f172a", border: "1px solid #1e293b", borderRadius: 10, padding: 14 }}>
            <div style={{ fontSize: 11.5, color: "#94a3b8" }}>
              CashCall CPA Wholesale (${unitPriceUsd}/{unitSingular})
            </div>
            <strong style={{ fontSize: 24, color: "#34d399" }}>${cashcallMonthly.toLocaleString()}/mo</strong>
            <div style={{ fontSize: 12, color: "#94a3b8" }}>All Pro features + $0 onboarding</div>
          </div>
          <div style={{ background: "#0f172a", border: "1px solid #1e293b", borderRadius: 10, padding: 14 }}>
            <div style={{ fontSize: 11.5, color: "#94a3b8" }}>
              Annual Software Savings vs. Legacy {vertical === "HOTEL" ? "Hotel ERP" : "R365"}
            </div>
            <strong style={{ fontSize: 24, color: "#6ee7b7" }}>${annualClientSavings.toLocaleString()}/yr</strong>
            <div style={{ fontSize: 12, color: "#94a3b8" }}>
              vs. ${legacyBaselineUsd}/{unitSingular}/mo legacy ERP baseline
            </div>
          </div>
          <div style={{ background: "#0f172a", border: "1px solid #1e293b", borderRadius: 10, padding: 14 }}>
            <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Est. Bookkeeping Hours Reclaimed</div>
            <strong style={{ fontSize: 24, color: "#f8fafc" }}>{hoursSavedPerMonth} hrs/mo</strong>
            <div style={{ fontSize: 12, color: "#94a3b8" }}>
              Illustrative 4 hrs/{unitSingular} saved on OCR, tie-outs &amp; period close
            </div>
          </div>
        </div>
      </section>

      {/* Partner Application Form */}
      <section id="apply-partner" className="cc-card" style={{ borderColor: "#334155" }}>
        <h2 style={{ marginTop: 0 }}>Apply for CPA Partner Wholesale Access (30-Day Free Pilot)</h2>
        <p style={{ color: "#94a3b8", fontSize: 13.5, marginTop: 0 }}>
          Start with 1–5 pilot client {unitNoun} free for 30 days via Stripe ($0.00 due today · cancel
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
                  Most Common Client POS / Hotel PMS *
                </label>
                <select id="cpa-pos" className="cc-select" value={primarySystem} onChange={(e) => setPrimarySystem(e.target.value as (typeof POS_PMS_OPTIONS)[number])}>
                  {POS_PMS_OPTIONS.map((p) => (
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
              {submitting
                ? "Submitting CPA Partner Application..."
                : `Request Wholesale CPA Pilot (${clientUnits} ${unitNoun} · $${unitPriceUsd}/${unitSingular}) →`}
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
