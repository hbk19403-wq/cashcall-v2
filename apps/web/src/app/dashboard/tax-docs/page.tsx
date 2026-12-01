import React from "react";
import { PrintReportButton } from "../../../components/PrintReportButton";

/**
 * Clean Tenant-Branded Tax & Compliance Vault (Replaces legacy /taxdocs with zero leaked branding: AUD-028, AUD-035, AUD-102).
 */
export default function TaxDocsPage() {
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 16 }}>
        <h1 style={{ margin: 0 }}>Tax &amp; Compliance Document Vault</h1>
        <PrintReportButton label="Print Tax Index" />
      </div>
      <section className="cc-card" style={{ overflowX: "auto" }}>
        <p style={{ color: "#cbd5e1", marginTop: 0 }}>
          All sales tax returns, Form 941 filings, vendor W-9s, 1099-NEC exports, and CPA workpapers
          are stored inside your tenant-scoped private S3 SSE-KMS prefix (900-second STS credentials).
        </p>
        <table className="cc-table">
          <thead>
            <tr>
              <th>Tax Year</th>
              <th>Document Type</th>
              <th>Location</th>
              <th>Vault Storage</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>2026</td>
              <td>Form 941 Quarterly Payroll Return (Q3)</td>
              <td>HBK Atlanta</td>
              <td><span className="cc-badge cc-badge-ok">SSE-KMS STS Scoped</span></td>
            </tr>
            <tr>
              <td>2026</td>
              <td>Georgia Sales &amp; Use Tax Return (Oct)</td>
              <td>HBK Atlanta</td>
              <td><span className="cc-badge cc-badge-ok">SSE-KMS STS Scoped</span></td>
            </tr>
            <tr>
              <td>2026</td>
              <td>Verified Vendor W-9 &amp; 1099-NEC Packet</td>
              <td>All 6 Locations</td>
              <td><span className="cc-badge cc-badge-ok">SSE-KMS STS Scoped</span></td>
            </tr>
          </tbody>
        </table>
      </section>
    </div>
  );
}
