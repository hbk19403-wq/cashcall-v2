"use client";

import React, { useState } from "react";

export function ApBillPayPanel() {
  const [amount, setAmount] = useState("3200.00");
  const [credit, setCredit] = useState("100.00");
  const [rail, setRail] = useState<"ACH_FREE" | "VIRTUAL_CARD" | "PHYSICAL_CHECK" | "RTP_FEDNOW">("ACH_FREE");
  const [w9Verified, setW9Verified] = useState(true);
  const [includeOwnerApproval, setIncludeOwnerApproval] = useState(true);
  const [result, setResult] = useState("");

  async function submitPayment(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/ap/pay", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        invoiceId: "inv_sysco_44219",
        vendorId: "vnd_sysco",
        vendorW9Verified: w9Verified,
        rail,
        grossInvoiceUsd: amount,
        creditAppliedUsd: credit,
        operatingBalanceUsd: "50000.00",
        initiatedByUserId: "usr_ap_clerk",
        ...(includeOwnerApproval ? { secondApproverUserId: "usr_hbk_owner_01" } : {})
      })
    });
    const data = await res.json();
    setResult(JSON.stringify(data, null, 2));
  }

  return (
    <form onSubmit={submitPayment} className="cc-card">
      <h2 style={{ marginTop: 0 }}>Execute Embedded AP Payment (Dual-Control &amp; Plaid NSF Check)</h2>
      <div className="cc-grid">
        <label>
          <div style={{ fontSize: 12, color: "#94a3b8" }}>Invoice Gross (USD)</div>
          <input className="cc-input" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <label>
          <div style={{ fontSize: 12, color: "#94a3b8" }}>Matched Vendor Credit (USD)</div>
          <input className="cc-input" value={credit} onChange={(e) => setCredit(e.target.value)} />
        </label>
        <label>
          <div style={{ fontSize: 12, color: "#94a3b8" }}>Payment Rail</div>
          <select className="cc-select" value={rail} onChange={(e) => setRail(e.target.value as typeof rail)}>
            <option value="ACH_FREE">Free Standard ACH ($0.00)</option>
            <option value="VIRTUAL_CARD">Commercial Virtual Card ($0.00)</option>
            <option value="PHYSICAL_CHECK">Physical Check Mail ($1.50)</option>
            <option value="RTP_FEDNOW">Instant RTP / FedNow ($2.50)</option>
          </select>
        </label>
      </div>
      <div style={{ display: "flex", gap: 18, flexWrap: "wrap", marginBottom: 14, fontSize: 13 }}>
        <label><input type="checkbox" checked={w9Verified} onChange={(e) => setW9Verified(e.target.checked)} /> Vendor W-9 Verified</label>
        <label><input type="checkbox" checked={includeOwnerApproval} onChange={(e) => setIncludeOwnerApproval(e.target.checked)} /> Include Owner Dual-Control Sign-Off (&gt;$2,500)</label>
      </div>
      <button type="submit" className="cc-btn-primary">Submit Payment to Double-Entry Ledger</button>
      {result && (
        <pre style={{ marginTop: 12, padding: 10, background: "#0f172a", borderRadius: 8, overflowX: "auto", fontSize: 12 }}>
          {result}
        </pre>
      )}
    </form>
  );
}
