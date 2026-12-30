import React from "react";
import Link from "next/link";
import { LiveIntegrationsConsole } from "../../../components/LiveIntegrationsConsole";
import { IntegrationTesterPanel } from "../../../components/IntegrationTesterPanel";

export default function IntegrationsPage() {
  const integrations = [
    { name: "Hotel PMS Night Audit (Opera, Cloudbeds, Choice, Wyndham, Maestro, Mews)", category: "Hotel PMS", mode: "Day-1 Universal Night-Audit PDF & CSV Importer + Custom Field Mapper (No PMS Partner API Wait)" },
    { name: "OTA & Delivery Payouts (Expedia, Booking.com, Airbnb, DoorDash, Uber Eats)", category: "Payout Reconciliation", mode: "Statement & Folio VCC Reconciliation (Uncharged Virtual Cards & Commission Creep Alerts)" },
    { name: "QuickBooks Online & Xero", category: "Accounting", mode: "Live Intuit OAuth 2.0 + Two-Way Idempotent Bills & Daily Sales JE (±$0.02)" },
    { name: "Toast POS", category: "POS", mode: "Day-1 Automated Daily Email + CSV Ingestion + Partner API Ready" },
    { name: "Square POS", category: "POS", mode: "Live Square OAuth 2.0 + Daily Completed Payments & Tips Pull" },
    { name: "Maghil POS", category: "POS", mode: "Native HTTP Connector (6 HBK Stores Live)" },
    { name: "Clover / SpotOn / Lightspeed / Revel", category: "POS", mode: "OAuth + Daily Sales CSV Ingestion & Service-Window Coalescing" },
    { name: "Gusto / QuickBooks Payroll / 7shifts", category: "Payroll", mode: "OAuth + API Burdened Labor Engine" },
    { name: "ADP Run / Workforce Now", category: "Payroll", mode: "Automated SFTP / CSV Register Ingestion" }
  ];

  return (
    <div>
      <span className="cc-badge cc-badge-ok">PER-TENANT AES-256-GCM ENCRYPTED OAUTH VAULT</span>
      <h1 style={{ marginTop: 8 }}>POS, Hotel PMS, Payroll &amp; Accounting Integrations (Included on Every Plan)</h1>

      <section
        className="cc-card"
        style={{
          borderColor: "#38bdf8",
          background: "#082f49",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 12,
          marginBottom: 16
        }}
      >
        <div style={{ maxWidth: 680 }}>
          <span className="cc-badge cc-badge-ok">HOTELS &amp; MOTELS (20–150 KEYS) · LIVE DAY 1</span>
          <h2 style={{ margin: "6px 0 4px", fontSize: 18 }}>
            Opera, Cloudbeds, Choice, Wyndham &amp; Legacy Motel PMS Night-Audit Import
          </h2>
          <p style={{ margin: 0, fontSize: 13, color: "#e0f2fe" }}>
            Go live in under 15 minutes with zero PMS partner API approval wait: upload yesterday&apos;s Night-Audit
            PDF or CSV export to compute Occupancy, ADR, RevPAR, CPOR, Net RevPAR, and catch uncharged Expedia/Booking
            virtual credit cards.
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Link href="/dashboard/hotel" className="cc-btn-primary" style={{ fontSize: 13 }}>
            Upload Night Audit (PMS) →
          </Link>
          <Link href="/dashboard/reconciliation" className="cc-btn-print" style={{ fontSize: 13 }}>
            OTA &amp; 3PD Reconciliation →
          </Link>
        </div>
      </section>
      <LiveIntegrationsConsole />
      <IntegrationTesterPanel />
      <section className="cc-card" style={{ overflowX: "auto" }}>
        <table className="cc-table">
          <thead>
            <tr>
              <th>Provider</th>
              <th>Category</th>
              <th>Connection Architecture</th>
            </tr>
          </thead>
          <tbody>
            {integrations.map((i) => (
              <tr key={i.name}>
                <td><strong>{i.name}</strong></td>
                <td>{i.category}</td>
                <td>{i.mode}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
