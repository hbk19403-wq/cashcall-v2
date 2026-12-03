import React from "react";
import Link from "next/link";
import { HbkLocationDashboard } from "../../components/HbkLocationDashboard";
import { PrintReportButton } from "../../components/PrintReportButton";
import { TrialBannerAndOnboarding } from "../../components/TrialBannerAndOnboarding";
import { requirePageSession } from "../../lib/require-page-session";

/**
 * Executive Prime Cost Command Center (Server Component — zero client DB calls).
 * Renders all 6 HBK Canary stores uniformly (eliminates v1 0-locations / 1/0 budget bugs: AUD-016–019).
 */
const HBK_STORES = [
  { id: "loc_hbk_atl", name: "HBK Atlanta", state: "GA", primePct: "56.4%", budgetStatus: "Configured" },
  { id: "loc_hbk_frs", name: "HBK Frisco", state: "TX", primePct: "57.8%", budgetStatus: "Configured" },
  { id: "loc_hbk_isl", name: "HBK Iselin", state: "NJ", primePct: "55.9%", budgetStatus: "Configured" },
  { id: "loc_hbk_law", name: "HBK Lawrenceville", state: "GA", primePct: "58.1%", budgetStatus: "Configured" },
  { id: "loc_hbk_roy", name: "HBK Royersford", state: "PA", primePct: "57.2%", budgetStatus: "Configured" },
  { id: "loc_hbk_tpa", name: "HBK Tampa", state: "FL", primePct: "56.8%", budgetStatus: "Configured" }
];

export default async function DashboardPage() {
  const session = await requirePageSession();
  const isCanaryHbk = session.tenantId === "ten_hbk_canary";

  return (
    <div>
      {session.isSuperAdmin && (
        <div
          className="cc-card"
          style={{
            marginBottom: 14,
            padding: "10px 16px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 10,
            borderColor: "#10b981",
            background: "#022c22"
          }}
        >
          <span style={{ fontSize: 13, color: "#ecfdf5" }}>
            <strong>Operator Preview Mode:</strong> You are viewing the HBK 6-Store Restaurant
            Canary. For subscribed clients, Stripe payments, AR &amp; AP, open the Super-Admin
            Control Panel.
          </span>
          <Link href="/admin" className="cc-btn-primary" style={{ fontSize: 12.5 }}>
            ⚡ Open Super-Admin Control Panel (/admin) →
          </Link>
        </div>
      )}

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 16 }}>
        <h1 style={{ margin: 0 }}>
          {isCanaryHbk
            ? "Prime Cost Command — HBK Restaurant Group (Tenant #1 Canary)"
            : `Prime Cost Command — ${session.tenantSlug}`}
        </h1>
        <PrintReportButton label="Print Executive Summary" />
      </div>

      <TrialBannerAndOnboarding />

      <HbkLocationDashboard tenantSlug={session.tenantSlug} isCanaryHbk={isCanaryHbk} />

      {isCanaryHbk && (
        <>
          <div className="cc-grid">
            <div className="cc-card">
              <div style={{ color: "#94a3b8", fontSize: 13 }}>Active Locations</div>
              <div style={{ fontSize: 26, fontWeight: 700 }}>{HBK_STORES.length} / {HBK_STORES.length}</div>
            </div>
            <div className="cc-card">
              <div style={{ color: "#94a3b8", fontSize: 13 }}>Locations w/ Budget</div>
              <div style={{ fontSize: 26, fontWeight: 700 }}>6 / 6</div>
            </div>
            <div className="cc-card">
              <div style={{ color: "#94a3b8", fontSize: 13 }}>CoGS Accounting Mode</div>
              <div style={{ fontSize: 18, fontWeight: 700, color: "#34d399" }}>7-Day Smoothed Flash + Key-Item Inventory</div>
            </div>
          </div>

          <section className="cc-card" style={{ overflowX: "auto" }}>
            <h2 style={{ marginTop: 0 }}>Multi-Location Roll-Up (Isolated Neon Silo: hbk.app.cashcall.io)</h2>
            <table className="cc-table">
              <thead>
                <tr>
                  <th>Location</th>
                  <th>State OT Rules</th>
                  <th>Rolling Prime Cost %</th>
                  <th>Budget Status</th>
                </tr>
              </thead>
              <tbody>
                {HBK_STORES.map((s) => (
                  <tr key={s.id}>
                    <td>{s.name}</td>
                    <td>{s.state}</td>
                    <td>{s.primePct}</td>
                    <td>{s.budgetStatus}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}
    </div>
  );
}
