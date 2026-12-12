import React from "react";
import Link from "next/link";
import { HbkLocationDashboard } from "../../components/HbkLocationDashboard";
import { PrintReportButton } from "../../components/PrintReportButton";
import { TrialBannerAndOnboarding } from "../../components/TrialBannerAndOnboarding";
import { requirePageSession } from "../../lib/require-page-session";

/**
 * Executive Hospitality Command Center (Server Component — zero client DB calls).
 * Every tenant — including founder-owned properties — runs through the exact same
 * isolated tenant-silo data path with zero tenant-specific special cases.
 */
export default async function DashboardPage() {
  const session = await requirePageSession();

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
            <strong>Operator Preview Mode:</strong> You are signed in as Super-Admin. For
            subscribed clients, Stripe billing, and platform telemetry, open the Super-Admin
            Control Panel.
          </span>
          <Link href="/admin" className="cc-btn-primary" style={{ fontSize: 12.5 }}>
            ⚡ Open Super-Admin Control Panel (/admin) →
          </Link>
        </div>
      )}

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 12,
          flexWrap: "wrap",
          marginBottom: 16
        }}
      >
        <h1 style={{ margin: 0 }}>
          Hospitality Margin Command — {session.tenantSlug}
        </h1>
        <PrintReportButton label="Print Executive Summary" />
      </div>

      <TrialBannerAndOnboarding />

      <HbkLocationDashboard tenantSlug={session.tenantSlug} isCanaryHbk={false} />
    </div>
  );
}
