"use client";

import React, { useState } from "react";

export function InvoiceIngestPanel() {
  const [csvText, setCsvText] = useState(
    "invoice_no,invoice_date,sku,description,pack_spec,qty,unit_price,extended,tax\nSYS-5510,2026-10-18,S1,CHKN BRST 4/10 LB,4/10 LB,2,92.00,184.00,0.00\nSYS-5510,2026-10-18,S9,FUEL SURCHARGE,1 EA,1,20.00,20.00,0.00"
  );
  const [result, setResult] = useState<string>("");
  const [cameraFileName, setCameraFileName] = useState<string>("");
  const [claimId, setClaimId] = useState<string>("");
  const [claimStatus, setClaimStatus] = useState<string>("");

  async function ingest() {
    setResult("Validating deterministic math & UOM...");
    const res = await fetch("/api/invoices/ingest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "EDI_CSV",
        locationId: "loc_hbk_atl",
        vendorId: "vnd_sysco",
        csvText
      })
    });
    const data = await res.json();
    setResult(JSON.stringify(data, null, 2));
  }

  async function openShortPayClaim() {
    const res = await fetch("/api/invoices/short-pay", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ invoiceId: "inv_sysco_5510", claimedAmountUsd: "92.00" })
    });
    const data = (await res.json()) as { claimId: string; status: string };
    if (res.ok) {
      setClaimId(data.claimId);
      setClaimStatus(`${data.claimId}: ${data.status}`);
    }
  }

  async function advanceShortPay(nextStatus: "CREDIT_REQUESTED" | "CREDIT_MEMO_MATCHED" | "CLOSED") {
    if (!claimId) return;
    const res = await fetch("/api/invoices/short-pay", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ claimId, nextStatus })
    });
    const data = (await res.json()) as { status?: string; error?: string };
    setClaimStatus(res.ok ? `${claimId}: ${data.status}` : `Error: ${data.error}`);
  }

  return (
    <div>
      <section className="cc-card">
        <h2 style={{ marginTop: 0 }}>Mobile PWA Camera Capture / PDF Upload (STS Private S3 Vault)</h2>
        <input
          type="file"
          accept="image/*,.pdf,.csv"
          capture="environment"
          aria-label="Capture or upload invoice photo or PDF"
          onChange={(e) => setCameraFileName(e.target.files?.[0]?.name ?? "")}
        />
        {cameraFileName && (
          <p style={{ fontSize: 13, color: "#34d399", marginBottom: 0 }}>
            Ready for 900s STS pre-signed upload to <code>tenants/tnt_hbk/invoices/{cameraFileName}</code>
          </p>
        )}
      </section>

      <section className="cc-card">
        <h2 style={{ marginTop: 0 }}>Ingest Broadliner EDI / CSV Invoice ($0 LLM Cost)</h2>
        <textarea
          rows={5}
          value={csvText}
          onChange={(e) => setCsvText(e.target.value)}
          style={{ width: "100%", padding: 10, fontFamily: "monospace", background: "#0f172a", color: "#e2e8f0", border: "1px solid #334155", borderRadius: 8 }}
        />
        <div style={{ marginTop: 12 }}>
          <button type="button" className="cc-btn-primary" onClick={ingest}>
            Run Dedup + Deterministic Math Gate
          </button>
        </div>
        {result && (
          <pre style={{ marginTop: 12, padding: 12, background: "#0f172a", borderRadius: 8, overflowX: "auto", fontSize: 12 }}>
            {result}
          </pre>
        )}
      </section>

      <section className="cc-card">
        <h2 style={{ marginTop: 0 }}>Driver Short-Pay &amp; Credit Memo State Machine</h2>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="cc-btn-primary" onClick={openShortPayClaim}>
            1. Report Short-Ship ($92.00)
          </button>
          <button type="button" className="cc-btn-print" onClick={() => advanceShortPay("CREDIT_REQUESTED")} disabled={!claimId}>
            2. Request Credit (+7d Nudge)
          </button>
          <button type="button" className="cc-btn-print" onClick={() => advanceShortPay("CREDIT_MEMO_MATCHED")} disabled={!claimId}>
            3. Match Credit Memo
          </button>
          <button type="button" className="cc-btn-print" onClick={() => advanceShortPay("CLOSED")} disabled={!claimId}>
            4. Close Claim
          </button>
        </div>
        {claimStatus && <p style={{ color: "#34d399", fontSize: 13 }}>{claimStatus}</p>}
      </section>
    </div>
  );
}
