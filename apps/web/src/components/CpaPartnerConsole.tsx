"use client";

import React, { useState } from "react";

const CLIENT_GROUPS = [
  { slug: "hbk", name: "HBK Restaurant Group", stores: 6, plan: "INTERNAL_CANARY", openGlExceptions: 2 },
  { slug: "spice-garden", name: "Spice Garden Hospitality", stores: 4, plan: "CPA_119_ANNUAL", openGlExceptions: 3 },
  { slug: "southfork", name: "Southfork Bistro Group", stores: 3, plan: "CPA_119_ANNUAL", openGlExceptions: 1 }
] as const;

export function CpaPartnerConsole() {
  const [selectedSlug, setSelectedSlug] = useState<string>("hbk");
  const [accrualUsd, setAccrualUsd] = useState("4250.00");
  const [output, setOutput] = useState("");

  async function bulkApprove() {
    const res = await fetch("/api/cpa/bulk-approve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cpaFirmTenantId: "tnt_cpa_partner_01",
        clientTenantSlug: selectedSlug,
        approvedInvoiceIds: ["inv_101", "inv_102", "inv_103"],
        monthEndAccrualAmountUsd: accrualUsd
      })
    });
    const data = await res.json();
    setOutput(JSON.stringify(data, null, 2));
  }

  return (
    <div>
      <section className="cc-card">
        <h2 style={{ marginTop: 0 }}>Multi-Tenant CPA Client Switcher ($119/mo Wholesale Edition)</h2>
        <div className="cc-grid">
          <label>
            <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 4 }}>Active Client Silo</div>
            <select className="cc-select" value={selectedSlug} onChange={(e) => setSelectedSlug(e.target.value)}>
              {CLIENT_GROUPS.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.name} ({c.slug}.app.cashcall.io · {c.stores} stores · {c.openGlExceptions} GL items)
                </option>
              ))}
            </select>
          </label>
          <label>
            <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 4 }}>Month-End Unbilled CoGS Accrual (USD)</div>
            <input className="cc-input" value={accrualUsd} onChange={(e) => setAccrualUsd(e.target.value)} />
          </label>
        </div>
        <button type="button" className="cc-btn-primary" onClick={bulkApprove}>
          Bulk Approve GL Queue &amp; Generate Month-End Accrual JE
        </button>
        {output && (
          <pre style={{ marginTop: 12, padding: 10, background: "#0f172a", borderRadius: 8, overflowX: "auto", fontSize: 12 }}>
            {output}
          </pre>
        )}
      </section>

      <section className="cc-card" style={{ overflowX: "auto" }}>
        <h2 style={{ marginTop: 0 }}>Managed Hospitality Client Portfolio (13 Rooftops · Isolated Silos)</h2>
        <table className="cc-table">
          <thead>
            <tr>
              <th>Client Group</th>
              <th>Isolated Subdomain</th>
              <th>Rooftops</th>
              <th>Plan</th>
              <th>GL Queue</th>
            </tr>
          </thead>
          <tbody>
            {CLIENT_GROUPS.map((c) => (
              <tr key={c.slug}>
                <td>{c.name}</td>
                <td><code>{c.slug}.app.cashcall.io</code></td>
                <td>{c.stores}</td>
                <td>{c.plan}</td>
                <td><span className="cc-badge cc-badge-warn">{c.openGlExceptions} Pending</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
