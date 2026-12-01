import React from "react";
import { IntegrationTesterPanel } from "../../../components/IntegrationTesterPanel";

export default function IntegrationsPage() {
  const integrations = [
    { name: "Maghil POS", category: "POS", mode: "Native HTTP Connector (6 HBK Stores Live)" },
    { name: "Square / Clover / SpotOn / Lightspeed / Revel", category: "POS", mode: "Certified OAuth + Service-Window Coalescing" },
    { name: "Toast POS", category: "POS", mode: "Dual-Mode: Day-1 Automated SFTP + Daily Email + Partner API" },
    { name: "Gusto / QuickBooks Payroll / 7shifts", category: "Payroll", mode: "OAuth + API Burdened Labor Engine" },
    { name: "ADP Run / Workforce Now", category: "Payroll", mode: "Automated SFTP / CSV Register Ingestion" },
    { name: "QuickBooks Online & Xero", category: "Accounting", mode: "Two-Way Idempotent Double-Entry JE, Bills & Credits" }
  ];

  return (
    <div>
      <h1>POS, Payroll &amp; Accounting Integrations (Included on Every Plan)</h1>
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
                <td>{i.name}</td>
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
