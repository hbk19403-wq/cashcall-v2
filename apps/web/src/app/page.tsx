import React from "react";
import Link from "next/link";
import { PLANS, SINGLE_TRUTH_METRICS } from "@cashcall/pricing-config";

export default function HomePage() {
  return (
    <div>
      <section className="cc-card">
        <h1 style={{ marginTop: 0 }}>
          The Financial &amp; AP Command Center for 1–20 Unit Restaurant Groups
        </h1>
        <p style={{ color: "#cbd5e1", maxWidth: 760 }}>
          CPA-reconciled daily Prime Cost, deterministic AI invoice auditing, two-way QuickBooks
          Online &amp; Xero sync, and 1-tap 7:00 AM WhatsApp vendor credit recovery — in 15 minutes
          of setup at half the cost of MarginEdge.
        </p>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 16 }}>
          <Link href="/sandbox" className="cc-btn-primary">
            Explore Verified Sandbox
          </Link>
          <Link href="/audit-free" className="cc-btn-print">
            Run Free 90-Day Invoice Audit
          </Link>
        </div>
      </section>

      <div className="cc-grid">
        <div className="cc-card">
          <h3>Core — ${PLANS.CORE_149_ANNUAL.monthlyPriceUsd}/mo</h3>
          <p style={{ color: "#94a3b8" }}>
            Isolated per-tenant database &amp; KMS key, POS + Payroll sync included (never
            paywalled), unlimited verified OCR, 2-way QBO/Xero, 7:00 AM WhatsApp brief, Free GPO
            rebates.
          </p>
        </div>
        <div className="cc-card">
          <h3>Pro — ${PLANS.PRO_219_ANNUAL.monthlyPriceUsd}/mo</h3>
          <p style={{ color: "#94a3b8" }}>
            Everything in Core + 15-min Key-Item Mobile Inventory CoGS, K-Anonymous Regional Peer
            Benchmarks (k≥5), Short-Pay Credit Recovery, Multi-Store Roll-Up &amp; Seasonal Forecast.
          </p>
        </div>
        <div className="cc-card">
          <h3>CPA Partner — ${PLANS.CPA_119_ANNUAL.monthlyPriceUsd}/mo</h3>
          <p style={{ color: "#94a3b8" }}>
            Wholesale edition for hospitality accounting firms (5+ stores): multi-client switcher,
            bulk GL review, and automated month-end accrual JEs.
          </p>
        </div>
      </div>

      <section className="cc-card">
        <h2 style={{ marginTop: 0 }}>Micro-SaaS Per-Subscriber Isolation</h2>
        <p style={{ color: "#cbd5e1" }}>
          Every subscribing group runs in its own isolated Neon Postgres project, AWS KMS
          EncryptionContext DEK, and STS-scoped private S3 vault (~$
          {SINGLE_TRUTH_METRICS.infraCostPerStoreMonthlyUsd}/store/mo).
        </p>
      </section>
    </div>
  );
}
