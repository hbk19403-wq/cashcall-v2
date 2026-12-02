import React from "react";
import Link from "next/link";
import { PLANS, SINGLE_TRUTH_METRICS } from "@cashcall/pricing-config";
import {
  InteractiveBleedingDiagnostic,
  InteractivePricingAndRoi,
  WhatsAppDigestPhone
} from "../components/LandingInteractive";

const PRICING_TIERS = [
  {
    code: "CORE",
    name: "Core",
    annualUsd: PLANS.CORE_149_ANNUAL.monthlyPriceUsd,
    monthlyUsd: PLANS.CORE_169_M2M.monthlyPriceUsd,
    badge: "1–3 Locations",
    tagline: "Daily Prime Cost, deterministic invoice OCR, and 2-way QBO/Xero sync.",
    features: [
      "Isolated per-subscriber Neon DB + AWS KMS DEK",
      "POS & Payroll sync included (Toast, Square, Clover, Maghil, ADP, Gusto)",
      "Deterministic OCR math gate (±$0.02) + $0 EDI CSV ingestion",
      "7:00 AM WhatsApp & email Daily P&L Brief",
      "2-way balanced QuickBooks Online / Xero sync + Period Lock",
      "Free $0 ACH Bill-Pay + Dining Alliance GPO CashBack"
    ]
  },
  {
    code: "PRO",
    name: "Pro",
    annualUsd: PLANS.PRO_219_ANNUAL.monthlyPriceUsd,
    monthlyUsd: PLANS.PRO_249_M2M.monthlyPriceUsd,
    badge: "Most Popular · 3–20 Units",
    tagline: "Everything in Core + Key-Item Inventory CoGS, Price Guard & Multi-Store Roll-Up.",
    highlighted: true,
    features: [
      "Everything in Core included",
      "15-Minute Key-Item Mobile Inventory (Mode B Actual CoGS)",
      "Price Guard (>3% spike vs 90-day median) + 1-Tap Vendor Dispute",
      "Short-Pay Credit Recovery state machine + 7-day auto-nudge",
      "K-Anonymous Regional Peer Benchmarks (k≥5 restaurants)",
      "Multi-Store Roll-Up, RBAC (Owner / GM / Chef) & 8-Wk Forecast"
    ]
  },
  {
    code: "CPA",
    name: "CPA Partner",
    annualUsd: PLANS.CPA_119_ANNUAL.monthlyPriceUsd,
    monthlyUsd: PLANS.CPA_139_M2M.monthlyPriceUsd,
    badge: "Wholesale · 5+ Client Stores",
    tagline: "Built for hospitality accounting firms closing multi-unit restaurant books.",
    features: [
      "Multi-client tenant switcher (zero cross-tenant leakage)",
      "Bulk invoice GL review & exception queue",
      "Automated month-end unbilled AP accrual journal entries",
      "Immutable period close with SHA-256 ledger checksum",
      "CPA-ready 1099-NEC / W-9 compliance vault",
      "Zero manual data entry across every client store"
    ]
  }
];

const PRICE_SPIKES = [
  {
    vendor: "Sysco",
    item: "Chicken Breast Boneless 40lb",
    baseline: "$118.90",
    current: "$142.00",
    delta: "+19.4%",
    impact: "$276/wk",
    status: "1-Tap Dispute Ready"
  },
  {
    vendor: "US Foods",
    item: "Heavy Whipping Cream 12/32oz",
    baseline: "$54.20",
    current: "$60.30",
    delta: "+11.3%",
    impact: "$92/wk",
    status: "Peer p50: $55.10 (k=9)"
  },
  {
    vendor: "PFG",
    item: "Clear Fryer Oil 35lb JIB",
    baseline: "$38.40",
    current: "$41.05",
    delta: "+6.9%",
    impact: "$64/wk",
    status: "Flagged >3% Guard"
  },
  {
    vendor: "Sysco",
    item: "Fuel & Drop-Size Surcharge",
    baseline: "$0.00",
    current: "$18.50",
    delta: "Isolated",
    impact: "$74/mo",
    status: "Stripped from Food CoGS"
  }
];

export default function HomePage() {
  return (
    <div className="cc-lp">
      {/* Sticky Glass Navbar */}
      <header className="cc-lp-nav">
        <div className="cc-lp-container cc-lp-nav-inner">
          <Link href="/" className="cc-lp-brand">
            <span className="cc-bolt">⚡</span>
            <span>CashCall</span>
            <span className="cc-v2-chip">v2</span>
          </Link>

          <nav className="cc-lp-nav-links" aria-label="Landing Navigation">
            <a href="#digest">Daily Brief</a>
            <a href="#diagnostics">Prime Cost</a>
            <a href="#price-guard">Price Guard</a>
            <a href="#isolation">Security</a>
            <a href="#pricing">Pricing</a>
            <Link href="/investors">Investors</Link>
            <Link href="/sandbox">Live Demo</Link>
          </nav>

          <div className="cc-lp-nav-actions">
            <Link href="/login" className="cc-nav-ghost">
              Sign In
            </Link>
            <Link href="/dashboard" className="cc-cta-primary cc-cta-sm">
              Open Command Center →
            </Link>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="cc-lp-hero">
        <div className="cc-lp-glow" aria-hidden="true" />
        <div className="cc-lp-container cc-lp-hero-grid">
          <div className="cc-lp-hero-copy">
            <div className="cc-live-pill">
              <span className="cc-pulse-dot" />
              Live on your phone every morning at 7:00 AM
            </div>
            <h1>
              Know if you made money today.{" "}
              <span className="cc-grad-text">Not in 3 weeks.</span>
            </h1>
            <p className="cc-lp-lead">
              CashCall v2 sends your CPA-reconciled daily P&amp;L to WhatsApp before your first
              coffee — True Net Sales, Mode B Food Cost %, Fully Burdened Labor %, and vendor price
              spike alerts with 1-tap credit recovery. Zero manual entry.
            </p>
            <div className="cc-lp-cta-row">
              <Link href="/audit-free" className="cc-cta-primary">
                Run Free 90-Day Overcharge Audit →
              </Link>
              <Link href="/sandbox" className="cc-cta-secondary">
                See Interactive Sandbox
              </Link>
            </div>
            <div className="cc-hero-trust">
              <span>✓ 15-min setup</span>
              <span>✓ POS &amp; Payroll sync included</span>
              <span>✓ Isolated DB + KMS key per restaurant group</span>
              <span>✓ Free $0 ACH Bill-Pay</span>
            </div>
          </div>

          <div className="cc-lp-hero-phone">
            <WhatsAppDigestPhone />
          </div>
        </div>
      </section>

      {/* Metrics Proof Strip */}
      <section className="cc-lp-strip">
        <div className="cc-lp-container cc-strip-grid">
          <div>
            <strong>100,000</strong>
            <span>BigInt millicents per $1 (zero float drift)</span>
          </div>
          <div>
            <strong>±$0.02</strong>
            <span>Deterministic OCR math gate before posting</span>
          </div>
          <div>
            <strong>$0.00</strong>
            <span>Operator ACH fee on Embedded AP Bill-Pay</span>
          </div>
          <div>
            <strong>15 min</strong>
            <span>Weekly Key-Item Mobile Inventory CoGS</span>
          </div>
        </div>
      </section>

      {/* The Real Problem */}
      <section className="cc-lp-section">
        <div className="cc-lp-container">
          <div className="cc-section-head">
            <div className="cc-eyebrow">THE REAL PROBLEM</div>
            <h2>You find out you lost $12,000 three weeks after it happened.</h2>
            <p className="cc-muted">
              By the time your accountant closes last month&apos;s books, the vendor already
              overcharged you five times, Friday overtime ran unchecked, and hidden fuel surcharges
              silently ate your food margin.
            </p>
          </div>
          <div className="cc-three-col">
            <div className="cc-feature-card">
              <div className="cc-icon-chip cc-chip-err">01</div>
              <h3>Silent Vendor Price Creep</h3>
              <p className="cc-muted">
                Broadliners raise protein, oil, and dairy prices 6–20% between deliveries without
                warning. Nobody catches it on paper stacks.
              </p>
            </div>
            <div className="cc-feature-card">
              <div className="cc-icon-chip cc-chip-warn">02</div>
              <h3>Unchecked Shift Overtime</h3>
              <p className="cc-muted">
                Knowing &ldquo;labor was high last month&rdquo; is useless. You need to see which
                Friday shift crossed FLSA/CA daily overtime before Sunday payroll locks.
              </p>
            </div>
            <div className="cc-feature-card">
              <div className="cc-icon-chip cc-chip-ok">03</div>
              <h3>5 Disconnected Tools, 0 Clarity</h3>
              <p className="cc-muted">
                POS reports include sales tax &amp; tips, spreadsheets drift by hundreds of dollars,
                and enterprise ERPs charge $330–$599/store/mo before you even connect payroll.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Zero Manual Entry / Integrations */}
      <section id="digest" className="cc-lp-section cc-lp-alt">
        <div className="cc-lp-container">
          <div className="cc-section-head">
            <div className="cc-eyebrow">ZERO MANUAL ENTRY · INCLUDED ON EVERY TIER</div>
            <h2>Your data flows in automatically. You just run your restaurant.</h2>
            <p className="cc-muted">
              No spreadsheets. No midnight data entry. Every system you already run connects
              directly and normalizes to True Net Sales (pre-tax, pre-tip, net of 3PD commissions).
            </p>
          </div>

          <div className="cc-four-col">
            <div className="cc-int-card">
              <div className="cc-int-kicker">POS &amp; 3PD SALES</div>
              <h3>Toast · Square · Clover · Maghil</h3>
              <p className="cc-muted">
                Automatic daily sales normalization stripping sales tax, tips liability, gift card
                loads, and DoorDash/UberEats commissions.
              </p>
            </div>
            <div className="cc-int-card">
              <div className="cc-int-kicker">INVOICE OCR &amp; $0 EDI</div>
              <h3>Sysco · US Foods · PFG · Camera</h3>
              <p className="cc-muted">
                Email PDFs, ingest $0 broadliner EDI CSVs, or snap from mobile. Every line passes a
                deterministic ±$0.02 math gate or routes to HITL.
              </p>
            </div>
            <div className="cc-int-card">
              <div className="cc-int-kicker">BURDENED PAYROLL</div>
              <h3>ADP · Gusto · 7shifts</h3>
              <p className="cc-muted">
                Computes FLSA + California daily/double overtime plus FICA, FUTA, SUTA, and
                workers&apos; comp — strictly excluding pass-through tips.
              </p>
            </div>
            <div className="cc-int-card">
              <div className="cc-int-kicker">2-WAY ACCOUNTING</div>
              <h3>QuickBooks Online · Xero</h3>
              <p className="cc-muted">
                Idempotent balanced double-entry daily sales JEs, AP bills, vendor credits, and
                cryptographically locked monthly periods.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Interactive Weekly Cost & Overtime Diagnostic */}
      <section id="diagnostics" className="cc-lp-section">
        <div className="cc-lp-container">
          <div className="cc-section-head">
            <div className="cc-eyebrow">LIVE PRIME COST DIAGNOSTIC</div>
            <h2>Pinpoint the exact category, vendor, and shift killing your margin.</h2>
            <p className="cc-muted">
              Switch locations below to see how CashCall breaks down Food Cost by category and
              Burdened Labor by weekday — before the week is even over.
            </p>
          </div>
          <InteractiveBleedingDiagnostic />
        </div>
      </section>

      {/* Price Guard & Vendor Intelligence */}
      <section id="price-guard" className="cc-lp-section cc-lp-alt">
        <div className="cc-lp-container">
          <div className="cc-section-head">
            <div className="cc-eyebrow">PRICE GUARD &amp; CREDIT RECOVERY</div>
            <h2>Catch vendor price spikes before they hit your P&amp;L.</h2>
            <p className="cc-muted">
              Every invoice line item is compared against your 90-day rolling median and anonymized
              regional peers (k≥5 restaurants). Spikes over 3% (&gt;$25/wk impact) trigger a 1-tap
              dispute email with cropped invoice proof and Short-Pay tracking.
            </p>
          </div>

          <div className="cc-table-card">
            <table className="cc-table">
              <thead>
                <tr>
                  <th>Vendor</th>
                  <th>Canonical SKU</th>
                  <th>90-Day Median</th>
                  <th>Billed Now</th>
                  <th>Variance</th>
                  <th>Impact</th>
                  <th>CashCall Action</th>
                </tr>
              </thead>
              <tbody>
                {PRICE_SPIKES.map((row) => (
                  <tr key={`${row.vendor}-${row.item}`}>
                    <td>
                      <strong>{row.vendor}</strong>
                    </td>
                    <td>{row.item}</td>
                    <td>{row.baseline}</td>
                    <td>{row.current}</td>
                    <td>
                      <span className={row.delta === "Isolated" ? "cc-wa-tag-warn" : "cc-wa-tag-err"}>
                        {row.delta}
                      </span>
                    </td>
                    <td>
                      <strong>{row.impact}</strong>
                    </td>
                    <td>
                      <span className="cc-wa-tag-ok">{row.status}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* CashCall v2 Ecosystem (Live, Not Roadmap) */}
      <section className="cc-lp-section">
        <div className="cc-lp-container">
          <div className="cc-section-head">
            <div className="cc-eyebrow">ONE PORTAL. EVERYTHING BUILT IN.</div>
            <h2>What&apos;s live in CashCall v2 — not &ldquo;on the roadmap.&rdquo;</h2>
            <p className="cc-muted">
              Every module works together on one deterministic ledger — replacing 5 separate tools
              for independent groups and hospitality CPAs.
            </p>
          </div>

          <div className="cc-four-col">
            <div className="cc-feature-card">
              <h3>Free $0 ACH Bill-Pay</h3>
              <p className="cc-muted">
                Pay Sysco, US Foods, and local purveyors directly with $0 ACH fee, automatic
                Short-Pay credit deduction, W-9 compliance gate, and dual-control approval over
                $2,500.
              </p>
              <Link href="/dashboard/bill-pay" className="cc-inline-link">
                Inspect AP Bill-Pay →
              </Link>
            </div>
            <div className="cc-feature-card">
              <h3>Dining Alliance GPO Rebates</h3>
              <p className="cc-muted">
                Earn $1,500–$3,000+/store/year in quarterly manufacturer cashback rebates on the
                exact broadliner invoices you already scan — zero switching required.
              </p>
              <Link href="/dashboard/gpo" className="cc-inline-link">
                Calculate GPO Rebates →
              </Link>
            </div>
            <div className="cc-feature-card">
              <h3>15-Min Key-Item Inventory</h3>
              <p className="cc-muted">
                Count your top 25–40 protein, dairy, and oil items once a week on mobile to unlock
                CPA-grade Mode B Actual CoGS without 4-hour full-shelf counts.
              </p>
              <Link href="/dashboard/inventory" className="cc-inline-link">
                Try Mobile Count →
              </Link>
            </div>
            <div className="cc-feature-card">
              <h3>Multi-Client CPA Console</h3>
              <p className="cc-muted">
                Hospitality CPAs manage 5–100+ isolated restaurant clients from one console with
                bulk GL approval, month-end accruals, and immutable period locks.
              </p>
              <Link href="/dashboard/cpa" className="cc-inline-link">
                Open CPA Console →
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* 5-Layer Security & Isolation */}
      <section id="isolation" className="cc-lp-section cc-lp-alt">
        <div className="cc-lp-container">
          <div className="cc-iso-banner">
            <div>
              <div className="cc-eyebrow">MICRO-SAAS PER-SUBSCRIBER ISOLATION</div>
              <h2 style={{ margin: "6px 0 10px 0" }}>
                Your financial data never shares a database with another restaurant.
              </h2>
              <p className="cc-muted" style={{ maxWidth: 680 }}>
                Unlike legacy shared-database tools, every subscribing restaurant group runs inside
                its own dedicated Neon Serverless Postgres database, encrypted with a per-tenant AWS
                KMS envelope key (<code>EncryptionContext: &#123; tenant_id, env &#125;</code>),
                900-second STS-scoped private S3 document vault, and intra-tenant Postgres RLS — at
                ~${SINGLE_TRUTH_METRICS.infraCostPerStoreMonthlyUsd}/store/mo infrastructure cost.
              </p>
              <div className="cc-lp-cta-row" style={{ marginTop: 18 }}>
                <Link href="/security" className="cc-cta-secondary">
                  Read Full Security Architecture →
                </Link>
                <Link href="/dpa" className="cc-nav-ghost">
                  View Data Processing Addendum
                </Link>
              </div>
            </div>
            <div className="cc-iso-layers">
              <div className="cc-iso-item">
                <span>L1</span>
                <div>
                  <strong>Dedicated Subdomain &amp; Host-Pinned Cookies</strong>
                  <small>__Host- cookies + strict nonce CSP (&apos;strict-dynamic&apos;)</small>
                </div>
              </div>
              <div className="cc-iso-item">
                <span>L2</span>
                <div>
                  <strong>Database-Per-Subscriber Silo (Neon)</strong>
                  <small>Zero cross-tenant SQL joins possible by design</small>
                </div>
              </div>
              <div className="cc-iso-item">
                <span>L3</span>
                <div>
                  <strong>Per-Tenant AWS KMS Envelope DEK</strong>
                  <small>Cryptographic offboarding via DEK shredding</small>
                </div>
              </div>
              <div className="cc-iso-item">
                <span>L4</span>
                <div>
                  <strong>900s AWS STS Scoped Private S3 Vault</strong>
                  <small>Locked to tenants/&lt;tenant_id&gt;/* prefix only</small>
                </div>
              </div>
              <div className="cc-iso-item">
                <span>L5</span>
                <div>
                  <strong>Intra-Tenant Postgres RLS + Role Redaction</strong>
                  <small>Owners, GMs, Chefs &amp; CPAs see only authorized data</small>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Transparent Pricing + Live ROI Calculator */}
      <section id="pricing" className="cc-lp-section">
        <div className="cc-lp-container">
          <div className="cc-section-head">
            <div className="cc-eyebrow">SIMPLE, HONEST PRICING</div>
            <h2>Built for independent operators — not enterprise ERP budgets.</h2>
            <p className="cc-muted">
              Every plan includes isolated database infrastructure, POS &amp; Payroll sync, 2-way
              QuickBooks/Xero accounting sync, and 7:00 AM WhatsApp briefs.
            </p>
          </div>
          <InteractivePricingAndRoi tiers={PRICING_TIERS} />
        </div>
      </section>

      {/* Final CTA */}
      <section className="cc-lp-section cc-lp-final">
        <div className="cc-lp-container cc-final-box">
          <div className="cc-eyebrow">START IN 15 MINUTES</div>
          <h2>Stop finding out you lost money three weeks later.</h2>
          <p className="cc-muted" style={{ maxWidth: 620, margin: "0 auto 24px auto" }}>
            Upload 5 recent broadliner invoices for a free 90-Day Overcharge &amp; Surcharge Audit
            (auto-purged in 7 days), or explore our verified 6-store interactive sandbox right now.
          </p>
          <div className="cc-lp-cta-row" style={{ justifyContent: "center" }}>
            <Link href="/audit-free" className="cc-cta-primary">
              Run Free 90-Day Audit →
            </Link>
            <Link href="/dashboard" className="cc-cta-secondary">
              Launch Live Command Center
            </Link>
            <Link href="/sandbox" className="cc-nav-ghost">
              Try Sandbox
            </Link>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="cc-lp-footer">
        <div className="cc-lp-container cc-footer-grid">
          <div>
            <div className="cc-lp-brand" style={{ marginBottom: 8 }}>
              <span className="cc-bolt">⚡</span> CashCall v2
            </div>
            <p className="cc-muted" style={{ fontSize: 13, maxWidth: 320, margin: 0 }}>
              The Financial &amp; AP Command Center for 1–20 unit independent restaurant groups and
              hospitality CPAs.
            </p>
          </div>
          <div className="cc-footer-col">
            <strong>Product</strong>
            <Link href="/dashboard">Prime Cost Command</Link>
            <Link href="/dashboard/invoices">Invoices &amp; OCR</Link>
            <Link href="/dashboard/price-guard">Price Guard</Link>
            <Link href="/dashboard/bill-pay">Embedded AP Bill-Pay</Link>
            <Link href="/dashboard/cpa">CPA Multi-Client</Link>
          </div>
          <div className="cc-footer-col">
            <strong>Resources</strong>
            <Link href="/sandbox">Interactive Sandbox</Link>
            <Link href="/audit-free">Free 90-Day Audit</Link>
            <Link href="/pricing">Pricing</Link>
            <Link href="/investors">Investors</Link>
          </div>
          <div className="cc-footer-col">
            <strong>Trust &amp; Legal</strong>
            <Link href="/security">Security &amp; Isolation</Link>
            <Link href="/privacy">Privacy Policy</Link>
            <Link href="/terms">Terms of Service</Link>
            <Link href="/dpa">Data Processing Addendum</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
