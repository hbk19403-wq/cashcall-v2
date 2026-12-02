"use client";

import React, { useState } from "react";
import Link from "next/link";

type DigestMode = "good" | "bad" | "dispute";

export function WhatsAppDigestPhone() {
  const [mode, setMode] = useState<DigestMode>("good");

  return (
    <div className="cc-phone-wrap">
      <div className="cc-phone-tabs" role="tablist" aria-label="Morning Digest Scenarios">
        <button
          type="button"
          role="tab"
          aria-selected={mode === "good"}
          className={`cc-pill-btn ${mode === "good" ? "is-active-ok" : ""}`}
          onClick={() => setMode("good")}
        >
          Good day ✓
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "bad"}
          className={`cc-pill-btn ${mode === "bad" ? "is-active-bad" : ""}`}
          onClick={() => setMode("bad")}
        >
          Bad day !
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "dispute"}
          className={`cc-pill-btn ${mode === "dispute" ? "is-active-ok" : ""}`}
          onClick={() => setMode("dispute")}
        >
          Reply 1 → Dispute
        </button>
      </div>

      <div className="cc-phone-frame">
        <div className="cc-wa-header">
          <div className="cc-wa-avatar">⚡</div>
          <div>
            <div className="cc-wa-title">CashCall Daily Brief</div>
            <div className="cc-wa-sub">7:00 AM · Verified POS + OCR + Payroll</div>
          </div>
          <span className="cc-wa-live">LIVE</span>
        </div>

        <div className="cc-wa-body">
          {mode === "good" && (
            <div className="cc-wa-bubble">
              <div className="cc-wa-msg-head">
                <strong>HBK Atlanta · Thu Nov 28</strong>
                <span className="cc-wa-tag-ok">+$1,642 Net Profit</span>
              </div>
              <div className="cc-wa-metrics">
                <div>
                  <span>True Net Sales</span>
                  <strong>$8,420.00</strong>
                </div>
                <div>
                  <span>Food Cost (Mode B)</span>
                  <strong className="cc-txt-ok">27.1% ✓</strong>
                </div>
                <div>
                  <span>Burdened Labor</span>
                  <strong className="cc-txt-ok">28.4% ✓</strong>
                </div>
                <div>
                  <span>Prime Cost</span>
                  <strong className="cc-txt-ok">55.5% ✓</strong>
                </div>
              </div>
              <p className="cc-wa-note">
                Safe Cash variance: <strong>$0.00</strong> · 3 Sysco invoices math-verified &amp;
                synced to QuickBooks Online.
              </p>
              <div className="cc-wa-time">7:00 AM ✓✓</div>
            </div>
          )}

          {mode === "bad" && (
            <div className="cc-wa-bubble cc-wa-bubble-alert">
              <div className="cc-wa-msg-head">
                <strong>HBK Lawrenceville · Fri Nov 29</strong>
                <span className="cc-wa-tag-err">-$418 Margin Bleed</span>
              </div>
              <div className="cc-wa-metrics">
                <div>
                  <span>True Net Sales</span>
                  <strong>$7,890.00</strong>
                </div>
                <div>
                  <span>Food Cost</span>
                  <strong className="cc-txt-err">32.1% (+4.1%)</strong>
                </div>
                <div>
                  <span>Burdened Labor</span>
                  <strong className="cc-txt-err">35.8% (OT spike)</strong>
                </div>
                <div>
                  <span>Prime Cost</span>
                  <strong className="cc-txt-err">67.9% !</strong>
                </div>
              </div>
              <p className="cc-wa-note">
                <strong>Price Guard Alert:</strong> Sysco Chicken Breast 40lb jumped{" "}
                <strong>+19.4%</strong> ($142 vs $119 90-day median = $276/wk impact) + 3 cooks
                crossed 40h OT on Friday dinner.
              </p>
              <p className="cc-wa-reply-hint">
                Reply <strong>1</strong> to auto-send credit dispute to Sysco · Reply{" "}
                <strong>2</strong> to open full store P&amp;L.
              </p>
              <div className="cc-wa-time">7:00 AM ✓✓</div>
            </div>
          )}

          {mode === "dispute" && (
            <>
              <div className="cc-wa-bubble cc-wa-bubble-out">
                <strong>1</strong>
                <div className="cc-wa-time">7:01 AM ✓✓</div>
              </div>
              <div className="cc-wa-bubble">
                <div className="cc-wa-msg-head">
                  <strong>Credit Dispute Sent · $276.00</strong>
                  <span className="cc-wa-tag-ok">DISPATCHED</span>
                </div>
                <p className="cc-wa-note">
                  Emailed <strong>Sysco Rep</strong> (CC&apos;d you) with cropped Invoice #SYS-9001
                  line proof requesting a <strong>$276.00 credit memo</strong>.
                </p>
                <p className="cc-wa-note">
                  Short-Pay Claim <strong>#SPC-4091</strong> opened in CashCall AP — invoice held
                  until credit memo matches (7-day auto-nudge armed).
                </p>
                <div className="cc-wa-time">7:01 AM ✓✓</div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

interface PricingTier {
  code: string;
  name: string;
  annualUsd: number;
  monthlyUsd: number;
  badge: string;
  tagline: string;
  features: string[];
  highlighted?: boolean;
}

export function InteractivePricingAndRoi({ tiers }: { tiers: PricingTier[] }) {
  const [annual, setAnnual] = useState(true);
  const [stores, setStores] = useState(4);

  const proUnit = annual ? 219 : 249;
  const cashCallMonthly = proUnit * stores;
  const marginEdgeMonthly = 330 * stores;
  const r365Monthly = 599 * stores;
  const annualSavingsVsME = (marginEdgeMonthly - cashCallMonthly) * 12;
  const annualSavingsVsR365 = (r365Monthly - cashCallMonthly) * 12;

  return (
    <div>
      {/* ROI & Store Slider */}
      <div className="cc-roi-card">
        <div className="cc-roi-top">
          <div>
            <div className="cc-eyebrow">LIVE COST &amp; SAVINGS CALCULATOR</div>
            <h3 style={{ margin: "6px 0 4px 0", fontSize: 22 }}>
              Half the cost of MarginEdge. A third of Restaurant365.
            </h3>
            <p className="cc-muted" style={{ margin: 0 }}>
              POS sync, Payroll sync, and isolated per-tenant databases are included on every tier —
              never paywalled.
            </p>
          </div>
          <div className="cc-billing-toggle" role="group" aria-label="Billing interval">
            <button
              type="button"
              className={`cc-toggle-opt ${annual ? "is-on" : ""}`}
              onClick={() => setAnnual(true)}
            >
              Annual (Save 12%)
            </button>
            <button
              type="button"
              className={`cc-toggle-opt ${!annual ? "is-on" : ""}`}
              onClick={() => setAnnual(false)}
            >
              Month-to-Month
            </button>
          </div>
        </div>

        <div className="cc-slider-row">
          <label htmlFor="store-slider" style={{ fontWeight: 600 }}>
            Locations in your group: <span className="cc-txt-ok">{stores} {stores === 1 ? "store" : "stores"}</span>
          </label>
          <input
            id="store-slider"
            type="range"
            min={1}
            max={20}
            value={stores}
            onChange={(e) => setStores(Number(e.target.value))}
            className="cc-range"
          />
        </div>

        <div className="cc-roi-grid">
          <div className="cc-roi-stat cc-roi-stat-primary">
            <span>CashCall v2 Pro ({annual ? "Annual" : "Monthly"})</span>
            <strong>${cashCallMonthly.toLocaleString()}/mo</strong>
            <small>${proUnit}/loc · POS + Payroll + Inventory + QBO + $0 ACH</small>
          </div>
          <div className="cc-roi-stat">
            <span>You Save vs. MarginEdge</span>
            <strong className="cc-txt-ok">${annualSavingsVsME.toLocaleString()}/yr</strong>
            <small>vs. ~${marginEdgeMonthly.toLocaleString()}/mo ($330/loc)</small>
          </div>
          <div className="cc-roi-stat">
            <span>You Save vs. Restaurant365</span>
            <strong className="cc-txt-ok">${annualSavingsVsR365.toLocaleString()}/yr</strong>
            <small>vs. ~${r365Monthly.toLocaleString()}/mo ($599/loc)</small>
          </div>
        </div>
      </div>

      {/* Pricing Cards */}
      <div className="cc-pricing-grid">
        {tiers.map((tier) => {
          const price = annual ? tier.annualUsd : tier.monthlyUsd;
          return (
            <div
              key={tier.code}
              className={`cc-tier-card ${tier.highlighted ? "is-featured" : ""}`}
            >
              <div className="cc-tier-head">
                <span className="cc-tier-badge">{tier.badge}</span>
                <h3>{tier.name}</h3>
                <div className="cc-tier-price">
                  <strong>${price}</strong>
                  <span>/loc/mo</span>
                </div>
                <p className="cc-muted" style={{ margin: "6px 0 0 0", fontSize: 13 }}>
                  {tier.tagline}
                </p>
              </div>
              <ul className="cc-tier-list">
                {tier.features.map((f) => (
                  <li key={f}>
                    <span className="cc-check">✓</span> {f}
                  </li>
                ))}
              </ul>
              <Link
                href={tier.code === "CPA" ? "/dashboard/cpa" : "/audit-free"}
                className={tier.highlighted ? "cc-cta-primary cc-full" : "cc-cta-secondary cc-full"}
              >
                {tier.code === "CPA" ? "Explore CPA Console →" : "Start Free 90-Day Audit →"}
              </Link>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const STORE_SNAPS = [
  {
    name: "HBK Atlanta",
    week: "Week of Nov 24–30",
    issues: 1,
    foodPct: "27.3%",
    foodDelta: "-0.7% under target",
    foodWarn: false,
    laborPct: "28.6%",
    laborStatus: "✓ on target",
    categories: [
      { label: "Protein / Meat", pct: "12.4%", width: 62, warn: false },
      { label: "Produce", pct: "6.8%", width: 34, warn: false },
      { label: "Dairy", pct: "3.9%", width: 20, warn: false },
      { label: "Dry Goods & Spices", pct: "4.2%", width: 21, warn: false }
    ],
    days: [
      { d: "M", pct: 27, hot: false },
      { d: "T", pct: 28, hot: false },
      { d: "W", pct: 26, hot: false },
      { d: "T", pct: 29, hot: false },
      { d: "F", pct: 32, hot: true },
      { d: "S", pct: 28, hot: false },
      { d: "S", pct: 29, hot: false }
    ],
    callout: "Friday dinner ran 1.8h overtime on grill line — flagged before Sunday payroll export."
  },
  {
    name: "HBK Lawrenceville",
    week: "Week of Nov 24–30",
    issues: 2,
    foodPct: "32.1%",
    foodDelta: "+4.1% over target",
    foodWarn: true,
    laborPct: "31.4%",
    laborStatus: "⚠ Fri OT spike",
    categories: [
      { label: "Protein / Meat", pct: "15.1%", width: 78, warn: true },
      { label: "Produce", pct: "8.4%", width: 42, warn: false },
      { label: "Dairy", pct: "4.2%", width: 24, warn: true },
      { label: "Dry Goods & Spices", pct: "4.4%", width: 22, warn: false }
    ],
    days: [
      { d: "M", pct: 28, hot: false },
      { d: "T", pct: 31, hot: false },
      { d: "W", pct: 27, hot: false },
      { d: "T", pct: 29, hot: false },
      { d: "F", pct: 38, hot: true },
      { d: "S", pct: 26, hot: false },
      { d: "S", pct: 30, hot: false }
    ],
    callout: "Friday labor spiked to 38% (3 cooks crossed OT) + Sysco protein billed +19.4% over 90-day median."
  },
  {
    name: "HBK Frisco",
    week: "Week of Nov 24–30",
    issues: 0,
    foodPct: "27.9%",
    foodDelta: "✓ on target",
    foodWarn: false,
    laborPct: "29.4%",
    laborStatus: "✓ on target",
    categories: [
      { label: "Protein / Meat", pct: "12.8%", width: 64, warn: false },
      { label: "Produce", pct: "6.9%", width: 35, warn: false },
      { label: "Dairy", pct: "4.0%", width: 20, warn: false },
      { label: "Dry Goods & Spices", pct: "4.2%", width: 21, warn: false }
    ],
    days: [
      { d: "M", pct: 29, hot: false },
      { d: "T", pct: 30, hot: false },
      { d: "W", pct: 28, hot: false },
      { d: "T", pct: 29, hot: false },
      { d: "F", pct: 31, hot: false },
      { d: "S", pct: 29, hot: false },
      { d: "S", pct: 30, hot: false }
    ],
    callout: "All 14 vendor invoices math-verified (±$0.02 gate) and synced balanced to QuickBooks Online."
  }
];

export function InteractiveBleedingDiagnostic() {
  const [idx, setIdx] = useState(1);
  const store = STORE_SNAPS[idx]!;

  return (
    <div className="cc-diag-card">
      <div className="cc-diag-header">
        <div>
          <div className="cc-diag-week">{store.week}</div>
          <div className="cc-diag-store">{store.name}</div>
        </div>
        <div className="cc-store-pills">
          {STORE_SNAPS.map((s, i) => (
            <button
              key={s.name}
              type="button"
              onClick={() => setIdx(i)}
              className={`cc-mini-pill ${i === idx ? "is-active" : ""}`}
            >
              {s.name.replace("HBK ", "")}
            </button>
          ))}
        </div>
      </div>

      <div className="cc-diag-split">
        <div className="cc-diag-panel">
          <div className="cc-diag-panel-head">
            <span>Food Cost Breakdown</span>
            <span className={store.foodWarn ? "cc-wa-tag-err" : "cc-wa-tag-ok"}>
              {store.foodPct} · {store.foodDelta}
            </span>
          </div>
          {store.categories.map((c) => (
            <div key={c.label} className="cc-cat-row">
              <div className="cc-cat-label">
                <span>
                  {c.warn ? "⚠ " : "✓ "}
                  {c.label}
                </span>
                <strong className={c.warn ? "cc-txt-err" : ""}>{c.pct}</strong>
              </div>
              <div className="cc-bar-track">
                <div
                  className={c.warn ? "cc-bar-fill-err" : "cc-bar-fill"}
                  style={{ width: `${c.width}%` }}
                />
              </div>
            </div>
          ))}
        </div>

        <div className="cc-diag-panel">
          <div className="cc-diag-panel-head">
            <span>Daily Burdened Labor %</span>
            <span className={store.foodWarn ? "cc-wa-tag-warn" : "cc-wa-tag-ok"}>
              {store.laborPct} · {store.laborStatus}
            </span>
          </div>
          <div className="cc-day-bars">
            {store.days.map((d, i) => (
              <div key={`${d.d}-${i}`} className="cc-day-col">
                <span className={d.hot ? "cc-txt-err" : "cc-muted"}>{d.pct}%</span>
                <div className="cc-day-track">
                  <div
                    className={d.hot ? "cc-day-fill-hot" : "cc-day-fill"}
                    style={{ height: `${Math.min(100, d.pct * 2.4)}%` }}
                  />
                </div>
                <span className="cc-day-letter">{d.d}</span>
              </div>
            ))}
          </div>
          <div className="cc-diag-callout">{store.callout}</div>
        </div>
      </div>
    </div>
  );
}
