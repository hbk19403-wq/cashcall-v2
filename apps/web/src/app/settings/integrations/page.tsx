import React from "react";
import { LiveIntegrationsConsole } from "../../../components/LiveIntegrationsConsole";
import { IntegrationTesterPanel } from "../../../components/IntegrationTesterPanel";

export default function IntegrationsPage() {
  const integrations = [
    { name: "QuickBooks Online & Xero", category: "Accounting", mode: "Live Intuit OAuth 2.0 + Two-Way Idempotent Bills & Daily Sales JE (±$0.02)" },
    { name: "Toast POS", category: "POS", mode: "Day-1 Automated Daily Email + CSV Ingestion + Partner API Ready" },
    { name: "Square POS", category: "POS", mode: "Live Square OAuth 2.0 + Daily Completed Payments & Tips Pull" },
    { name: "Maghil POS", category: "POS", mode: "Native HTTP Connector (6 HBK Stores Live)" },
    { name: "Clover / SpotOn / Lightspeed / Revel", category: "POS", mode: "Certified OAuth + Service-Window Coalescing" },
    { name: "Gusto / QuickBooks Payroll / 7shifts", category: "Payroll", mode: "OAuth + API Burdened Labor Engine" },
    { name: "ADP Run / Workforce Now", category: "Payroll", mode: "Automated SFTP / CSV Register Ingestion" }
  ];

  return (
    <div>
      <span className="cc-badge cc-badge-ok">PER-TENANT AES-256-GCM ENCRYPTED OAUTH VAULT</span>
      <h1 style={{ marginTop: 8 }}>POS, Payroll &amp; Accounting Integrations (Included on Every Plan)</h1>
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
