import React from "react";
import { ApBillPayPanel } from "../../../components/ApBillPayPanel";

export default function BillPayPage() {
  return (
    <div>
      <h1>Embedded AP Bill-Pay &amp; Net-Terms Financing (Stage 7)</h1>
      <ApBillPayPanel />
      <div className="cc-grid">
        <div className="cc-card">
          <h3 style={{ marginTop: 0 }}>Free Standard ACH ($0)</h3>
          <p style={{ color: "#94a3b8" }}>
            Zero percentage fees for paying Sysco/US Foods bills; auto-reconciles to QuickBooks Online &amp; Xero with Plaid balance verification.
          </p>
        </div>
        <div className="cc-card">
          <h3 style={{ marginTop: 0 }}>Dual-Control Approvals (&gt;$2,500)</h3>
          <p style={{ color: "#94a3b8" }}>
            Invoices above your configured threshold require Owner MFA/WhatsApp sign-off and verified vendor W-9 before funds release.
          </p>
        </div>
        <div className="cc-card">
          <h3 style={{ marginTop: 0 }}>Pay-Later Net-30/45</h3>
          <p style={{ color: "#94a3b8" }}>
            Extend Net-7 broadliner invoices to Net-30/45 via Kanmon/Slope partner underwriting with explicit tenant opt-in consent.
          </p>
        </div>
      </div>
    </div>
  );
}
