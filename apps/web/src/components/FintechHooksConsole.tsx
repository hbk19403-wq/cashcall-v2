"use client";

import React, { useCallback, useEffect, useState } from "react";

interface VendorItem {
  readonly id: string;
  readonly name: string;
  readonly vendorType: string;
  readonly apRemitEmail: string | null;
  readonly paymentTermsDays: number;
  readonly w9Status: string;
  readonly taxIdLast4: string | null;
  readonly taxClassification: string | null;
  readonly is1099Eligible: boolean;
  readonly payableEnabled: boolean;
}

interface PayableItem {
  readonly invoiceId: string;
  readonly locationId: string;
  readonly vendorName: string;
  readonly vendorW9Status: string;
  readonly vendorIs1099Eligible: boolean;
  readonly invoiceNumber: string;
  readonly invoiceDate: string;
  readonly ocrStatus: string;
  readonly mathVerified: boolean;
  readonly payableStatus: string;
  readonly totalFormatted: string;
  readonly externalPaymentRef: string | null;
}

interface LedgerItem {
  readonly id: string;
  readonly entryGroupId: string;
  readonly locationId: string;
  readonly businessDate: string;
  readonly sourceType: string;
  readonly accountCode: string;
  readonly accountName: string;
  readonly debitFormatted: string;
  readonly creditFormatted: string;
  readonly entryGroupSha256: string;
}

interface ConsentStateItem {
  readonly scope: string;
  readonly active: boolean;
  readonly latestAction: string;
  readonly latestPolicyVersion: string | null;
  readonly latestTimestampIso: string | null;
  readonly historyCount: number;
}

interface ConsentHistoryItem {
  readonly id: string;
  readonly consentScope: string;
  readonly action: string;
  readonly actorRole: string;
  readonly policyVersion: string;
  readonly consentTextSha256: string;
  readonly createdAtIso: string;
}

export function FintechHooksConsole({
  initialTab = "payables"
}: {
  readonly initialTab?: "vendors" | "payables" | "ledger" | "consent";
}) {
  const [tab, setTab] = useState<"vendors" | "payables" | "ledger" | "consent">(initialTab);
  const [readOnly, setReadOnly] = useState(false);
  const [vendors, setVendors] = useState<VendorItem[]>([]);
  const [payables, setPayables] = useState<PayableItem[]>([]);
  const [ledger, setLedger] = useState<{
    balanced: boolean;
    totalDebitsFormatted: string;
    totalCreditsFormatted: string;
    entries: LedgerItem[];
  }>({ balanced: true, totalDebitsFormatted: "$0.00", totalCreditsFormatted: "$0.00", entries: [] });
  const [consent, setConsent] = useState<{
    effectiveStates: ConsentStateItem[];
    history: ConsentHistoryItem[];
  }>({ effectiveStates: [], history: [] });

  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Vendor form state
  const [vendorName, setVendorName] = useState("");
  const [vendorType, setVendorType] = useState("BROADLINE");
  const [w9Status, setW9Status] = useState("MISSING");
  const [is1099, setIs1099] = useState(false);
  const [taxLast4, setTaxLast4] = useState("");

  // Consent form state
  const [consentScope, setConsentScope] = useState("CPA_LENDER_DATA_EXPORT");
  const [consentAction, setConsentAction] = useState<"GRANTED" | "REVOKED">("GRANTED");

  const loadAll = useCallback(async () => {
    const [vRes, pRes, lRes, cRes] = await Promise.all([
      fetch("/api/fintech/vendors", { cache: "no-store" }),
      fetch("/api/fintech/payables", { cache: "no-store" }),
      fetch("/api/fintech/ledger", { cache: "no-store" }),
      fetch("/api/fintech/consent", { cache: "no-store" })
    ]);
    if (vRes.ok) {
      const vj = (await vRes.json()) as { readOnly: boolean; vendors: VendorItem[] };
      setReadOnly(vj.readOnly);
      setVendors(vj.vendors);
    }
    if (pRes.ok) {
      const pj = (await pRes.json()) as { payables: PayableItem[] };
      setPayables(pj.payables);
    }
    if (lRes.ok) {
      const lj = (await lRes.json()) as {
        balanced: boolean;
        totalDebitsFormatted: string;
        totalCreditsFormatted: string;
        entries: LedgerItem[];
      };
      setLedger(lj);
    }
    if (cRes.ok) {
      const cj = (await cRes.json()) as {
        effectiveStates: ConsentStateItem[];
        history: ConsentHistoryItem[];
      };
      setConsent(cj);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function onCreateVendor(e: React.FormEvent) {
    e.preventDefault();
    if (readOnly || !vendorName.trim()) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch("/api/fintech/vendors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: vendorName,
          vendorType,
          w9Status,
          is1099Eligible: is1099,
          taxIdLast4: /^\d{4}$/.test(taxLast4.trim()) ? taxLast4.trim() : null,
          payableEnabled: w9Status === "VERIFIED"
        })
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok) {
        setNotice({ kind: "err", text: `Vendor save blocked: ${json.error ?? res.status}` });
      } else {
        setNotice({ kind: "ok", text: `Saved vendor hook '${vendorName.trim()}'.` });
        setVendorName("");
        setTaxLast4("");
        await loadAll();
      }
    } finally {
      setBusy(false);
    }
  }

  async function onTransitionPayable(invoiceId: string, targetPayableStatus: string) {
    if (readOnly) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch("/api/fintech/payables", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ invoiceId, targetPayableStatus })
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        message?: string;
      };
      if (!res.ok) {
        setNotice({ kind: "err", text: json.message ?? json.error ?? `HTTP ${res.status}` });
      } else {
        setNotice({ kind: "ok", text: `Updated invoice ${invoiceId} → ${targetPayableStatus}.` });
        await loadAll();
      }
    } finally {
      setBusy(false);
    }
  }

  async function onRecordConsent(e: React.FormEvent) {
    e.preventDefault();
    if (readOnly) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch("/api/fintech/consent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          consentScope,
          action: consentAction,
          policyVersion: "2026-12-v2.0",
          disclosureText: `CashCall v2 explicit ${consentAction} record for scope ${consentScope}. Hooks only — no third-party data transfer or payment disbursement occurs until a licensed partner agreement is activated.`
        })
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok) {
        setNotice({ kind: "err", text: `Consent append rejected: ${json.error ?? res.status}` });
      } else {
        setNotice({
          kind: "ok",
          text: `Appended immutable ${consentAction} record for ${consentScope} (append-only consent ledger).`
        });
        await loadAll();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <section className="cc-card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
          <div>
            <div style={{ fontSize: 12, color: "#94a3b8" }}>
              Phase 9 · Fintech Architecture Hooks (55/55 Tenant FORCE RLS)
            </div>
            <h1 style={{ margin: "4px 0 0 0", fontSize: 22 }}>
              Vendor Compliance, Payable Status, Double-Entry &amp; Consent Ledger
            </h1>
          </div>
          <span className="cc-badge cc-badge-warn">HOOKS ONLY · NO LIVE MONEY MOVEMENT</span>
        </div>

        <p style={{ color: "#cbd5e1", fontSize: 13, marginTop: 10, marginBottom: 12 }}>
          Live ACH/virtual-card disbursement, GPO rebate payouts, working-capital / PIP credit
          origination, and third-party data sharing are <strong>intentionally disabled</strong>{" "}
          pending licensed partner onboarding. This console manages the underlying auditable
          accounting and compliance hooks only.
        </p>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {(
            [
              ["vendors", `1. Vendors & W-9 (${vendors.length})`],
              ["payables", `2. Payable Status (${payables.length})`],
              ["ledger", `3. Append-Only Ledger (${ledger.entries.length})`],
              ["consent", `4. Consent Ledger (${consent.history.length})`]
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={tab === id ? "cc-btn-primary" : "cc-btn-print"}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </div>

        {notice && (
          <div
            style={{
              marginTop: 12,
              padding: "10px 12px",
              borderRadius: 8,
              fontSize: 13,
              background:
                notice.kind === "err" ? "rgba(239,68,68,0.15)" : "rgba(16,185,129,0.15)",
              border: "1px solid rgba(148,163,184,0.25)"
            }}
          >
            {notice.text}
          </div>
        )}
      </section>

      {tab === "vendors" && (
        <section className="cc-card" style={{ overflowX: "auto" }}>
          <h2 style={{ marginTop: 0, fontSize: 18 }}>Vendor Entity &amp; W-9 / 1099 Compliance Hooks</h2>
          {!readOnly && (
            <form
              onSubmit={onCreateVendor}
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
                gap: 10,
                marginBottom: 16
              }}
            >
              <input
                className="cc-input"
                placeholder="Vendor Name (e.g. HD Supply)"
                value={vendorName}
                onChange={(e) => setVendorName(e.target.value)}
                required
              />
              <select
                className="cc-select"
                value={vendorType}
                onChange={(e) => setVendorType(e.target.value)}
              >
                <option value="BROADLINE">Broadline Food</option>
                <option value="LINEN">Linen / Laundry</option>
                <option value="UTILITY">Utility</option>
                <option value="MAINTENANCE">Maintenance</option>
                <option value="CAPEX_PIP">CapEx / PIP</option>
              </select>
              <select
                className="cc-select"
                value={w9Status}
                onChange={(e) => setW9Status(e.target.value)}
              >
                <option value="MISSING">W-9 Missing</option>
                <option value="PENDING_REVIEW">W-9 Pending Review</option>
                <option value="VERIFIED">W-9 Verified</option>
                <option value="EXPIRED">W-9 Expired</option>
              </select>
              <input
                className="cc-input"
                placeholder="TIN Last 4 (Optional)"
                maxLength={4}
                value={taxLast4}
                onChange={(e) => setTaxLast4(e.target.value.replace(/\D/g, ""))}
              />
              <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={is1099}
                  onChange={(e) => setIs1099(e.target.checked)}
                />
                1099 Eligible
              </label>
              <button type="submit" className="cc-btn-primary" disabled={busy}>
                Save Vendor Hook
              </button>
            </form>
          )}
          <table className="cc-table">
            <thead>
              <tr>
                <th>Vendor</th>
                <th>Type</th>
                <th>W-9 Status</th>
                <th>1099</th>
                <th>TIN Last 4</th>
                <th>Terms</th>
              </tr>
            </thead>
            <tbody>
              {vendors.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ color: "#94a3b8" }}>
                    No vendors registered in this tenant silo yet.
                  </td>
                </tr>
              ) : (
                vendors.map((v) => (
                  <tr key={v.id}>
                    <td>{v.name}</td>
                    <td>{v.vendorType}</td>
                    <td>
                      <span
                        className={
                          v.w9Status === "VERIFIED"
                            ? "cc-badge cc-badge-ok"
                            : "cc-badge cc-badge-warn"
                        }
                      >
                        {v.w9Status}
                      </span>
                    </td>
                    <td>{v.is1099Eligible ? "Yes" : "No"}</td>
                    <td>{v.taxIdLast4 ? `•••-${v.taxIdLast4}` : "—"}</td>
                    <td>Net-{v.paymentTermsDays}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </section>
      )}

      {tab === "payables" && (
        <section className="cc-card" style={{ overflowX: "auto" }}>
          <h2 style={{ marginTop: 0, fontSize: 18 }}>
            Invoice Payable Status Lifecycle (Zero Disbursement)
          </h2>
          <table className="cc-table">
            <thead>
              <tr>
                <th>Invoice #</th>
                <th>Vendor (W-9)</th>
                <th>Date</th>
                <th>Amount</th>
                <th>Math Gate</th>
                <th>Payable Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {payables.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ color: "#94a3b8" }}>
                    No verified invoices queued yet.
                  </td>
                </tr>
              ) : (
                payables.map((p) => (
                  <tr key={p.invoiceId}>
                    <td>{p.invoiceNumber}</td>
                    <td>
                      {p.vendorName} ({p.vendorW9Status})
                    </td>
                    <td>{p.invoiceDate}</td>
                    <td style={{ fontVariantNumeric: "tabular-nums" }}>{p.totalFormatted}</td>
                    <td>{p.mathVerified ? "Verified" : "Unverified"}</td>
                    <td>
                      <span className="cc-badge cc-badge-warn">{p.payableStatus}</span>
                    </td>
                    <td>
                      {!readOnly && p.payableStatus === "NOT_PAYABLE" && (
                        <button
                          type="button"
                          className="cc-btn-print"
                          disabled={busy}
                          onClick={() => void onTransitionPayable(p.invoiceId, "PENDING_APPROVAL")}
                        >
                          Queue Approval
                        </button>
                      )}
                      {!readOnly && p.payableStatus === "PENDING_APPROVAL" && (
                        <button
                          type="button"
                          className="cc-btn-primary"
                          disabled={busy}
                          onClick={() => void onTransitionPayable(p.invoiceId, "APPROVED_PAYABLE")}
                        >
                          Mark Approved Payable
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </section>
      )}

      {tab === "ledger" && (
        <section className="cc-card" style={{ overflowX: "auto" }}>
          <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
            <h2 style={{ marginTop: 0, fontSize: 18 }}>
              Append-Only Double-Entry Ledger (Period-Close Enforced)
            </h2>
            <span className={ledger.balanced ? "cc-badge cc-badge-ok" : "cc-badge cc-badge-warn"}>
              Debits {ledger.totalDebitsFormatted} · Credits {ledger.totalCreditsFormatted} (
              {ledger.balanced ? "Balanced" : "Variance"})
            </span>
          </div>
          <p style={{ color: "#94a3b8", fontSize: 12.5 }}>
            PostgreSQL triggers unconditionally reject UPDATE and DELETE on this ledger and reject
            inserts into LOCKED accounting periods. Corrections must be appended as reversing
            entries.
          </p>
          <table className="cc-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Group</th>
                <th>Source</th>
                <th>Account</th>
                <th>Debit</th>
                <th>Credit</th>
                <th>SHA-256</th>
              </tr>
            </thead>
            <tbody>
              {ledger.entries.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ color: "#94a3b8" }}>
                    No double-entry ledger lines posted yet.
                  </td>
                </tr>
              ) : (
                ledger.entries.map((l) => (
                  <tr key={l.id}>
                    <td>{l.businessDate}</td>
                    <td>
                      <code>{l.entryGroupId}</code>
                    </td>
                    <td>{l.sourceType}</td>
                    <td>
                      {l.accountCode} · {l.accountName}
                    </td>
                    <td style={{ fontVariantNumeric: "tabular-nums" }}>{l.debitFormatted}</td>
                    <td style={{ fontVariantNumeric: "tabular-nums" }}>{l.creditFormatted}</td>
                    <td>
                      <code style={{ fontSize: 11 }}>{l.entryGroupSha256.slice(0, 12)}…</code>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </section>
      )}

      {tab === "consent" && (
        <section className="cc-card" style={{ overflowX: "auto" }}>
          <h2 style={{ marginTop: 0, fontSize: 18 }}>
            Append-Only Tenant Consent Ledger (Zero Third-Party Sharing Today)
          </h2>
          {!readOnly && (
            <form
              onSubmit={onRecordConsent}
              style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 16 }}
            >
              <select
                className="cc-select"
                value={consentScope}
                onChange={(e) => setConsentScope(e.target.value)}
              >
                <option value="CPA_LENDER_DATA_EXPORT">CPA / Lender Data Export</option>
                <option value="AP_PAYMENTS_ROADMAP">AP Payments (Roadmap)</option>
                <option value="GPO_REBATE_BENCHMARKING">GPO Rebates &amp; Benchmarking (Roadmap)</option>
                <option value="WORKING_CAPITAL_UNDERWRITING">Working Capital (Roadmap)</option>
                <option value="PIP_FINANCING_UNDERWRITING">Hotel PIP Financing (Roadmap)</option>
              </select>
              <select
                className="cc-select"
                value={consentAction}
                onChange={(e) => setConsentAction(e.target.value as "GRANTED" | "REVOKED")}
              >
                <option value="GRANTED">Append GRANTED</option>
                <option value="REVOKED">Append REVOKED</option>
              </select>
              <button type="submit" className="cc-btn-primary" disabled={busy}>
                Append Immutable Consent Entry
              </button>
            </form>
          )}
          <table className="cc-table">
            <thead>
              <tr>
                <th>Consent Scope</th>
                <th>Effective Status</th>
                <th>Latest Action</th>
                <th>Policy Version</th>
                <th>Audit Entries</th>
              </tr>
            </thead>
            <tbody>
              {consent.effectiveStates.map((st) => (
                <tr key={st.scope}>
                  <td>
                    <code>{st.scope}</code>
                  </td>
                  <td>
                    <span className={st.active ? "cc-badge cc-badge-ok" : "cc-badge cc-badge-warn"}>
                      {st.active ? "ACTIVE" : "INACTIVE"}
                    </span>
                  </td>
                  <td>{st.latestAction}</td>
                  <td>{st.latestPolicyVersion ?? "—"}</td>
                  <td>{st.historyCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
