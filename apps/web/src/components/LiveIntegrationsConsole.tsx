"use client";

import React, { useCallback, useEffect, useState } from "react";

interface ConnectionRow {
  readonly provider: string;
  readonly status: string;
  readonly external_account_id: string | null;
  readonly external_account_name: string | null;
  readonly environment: string;
  readonly last_sync_at: string | null;
  readonly last_sync_status: string | null;
  readonly last_sync_summary_json: Record<string, unknown>;
}

interface IntegrationsStatusResponse {
  readonly tenantId: string;
  readonly envStatus: {
    readonly qboConfigured: boolean;
    readonly qboEnv: string;
    readonly xeroConfigured: boolean;
    readonly squareConfigured: boolean;
    readonly squareEnv: string;
    readonly cloverConfigured: boolean;
    readonly cloverEnv: string;
    readonly toastPartnerApiConfigured: boolean;
  };
  readonly redirectUris: {
    readonly qbo: string;
    readonly xero: string;
    readonly square: string;
    readonly clover: string;
  };
  readonly toastInboundEmail: string;
  readonly connections: readonly ConnectionRow[];
}

const SAMPLE_TOAST_EMAIL = [
  "Toast Daily Sales Summary",
  `Business Date: ${new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)}`,
  "Gross Sales: $8,420.50",
  "Discounts: $215.00",
  "Net Sales: $8,205.50",
  "Sales Tax: $656.44",
  "Tips: $1,148.20",
  "3PD Commissions: $384.00"
].join("\n");

const SAMPLE_ADP_PAYROLL_CSV = [
  "period_start,period_end,employee_id,reg_pay,ot_pay,salary_pay,er_fica,er_futa_suta,er_benefits",
  "2026-11-16,2026-11-29,GM-01,0.00,0.00,3200.00,244.80,32.00,280.00",
  "2026-11-16,2026-11-29,CHEF-02,0.00,0.00,2950.00,225.68,29.50,240.00",
  "2026-11-16,2026-11-29,LINE-03,1840.00,312.50,0.00,164.67,45.20,0.00",
  "2026-11-16,2026-11-29,LINE-04,1720.00,195.00,0.00,146.50,40.10,0.00",
  "2026-11-16,2026-11-29,FOH-05,1480.00,84.00,0.00,119.65,34.40,0.00",
  "2026-11-16,2026-11-29,DISH-06,1360.00,142.00,0.00,114.90,32.80,0.00"
].join("\n");

export function LiveIntegrationsConsole() {
  const [statusData, setStatusData] = useState<IntegrationsStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ tone: "ok" | "warn" | "err"; text: string } | null>(null);
  const [busyProvider, setBusyProvider] = useState<string | null>(null);

  // Toast Day-1 Live Importer state
  const [toastRawText, setToastRawText] = useState("");
  const [toastStoreName, setToastStoreName] = useState("");
  const [toastGuid, setToastGuid] = useState("");

  // Payroll Day-1 Live Importer state
  const [payrollProvider, setPayrollProvider] = useState<
    "ADP Run / WFN" | "Gusto" | "QuickBooks Payroll" | "Paychex" | "Other"
  >("ADP Run / WFN");
  const [payrollCsvText, setPayrollCsvText] = useState("");

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/integrations/status", { cache: "no-store" });
      if (res.ok) {
        setStatusData((await res.json()) as IntegrationsStatusResponse);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const qs = new window.URLSearchParams(window.location.search);
    const connected = qs.get("connected");
    const setup = qs.get("setup");
    const err = qs.get("error");
    if (connected) {
      setBanner({
        tone: "ok",
        text: `✓ ${connected} connected with per-tenant AES-256-GCM encrypted OAuth tokens. You can run a live sync now.`
      });
    } else if (setup === "QBO_ENV_REQUIRED") {
      setBanner({
        tone: "warn",
        text: "QuickBooks Online OAuth is wired and ready — add INTUIT_CLIENT_ID & INTUIT_CLIENT_SECRET in Vercel to enable 1-click Intuit sign-in."
      });
    } else if (setup === "SQUARE_ENV_REQUIRED") {
      setBanner({
        tone: "warn",
        text: "Square POS OAuth is wired and ready — add SQUARE_APPLICATION_ID & SQUARE_APPLICATION_SECRET in Vercel."
      });
    } else if (setup === "CLOVER_ENV_REQUIRED") {
      setBanner({
        tone: "warn",
        text: "Clover POS OAuth is wired and ready — add CLOVER_APP_ID & CLOVER_APP_SECRET in Vercel to enable 1-click Clover sign-in."
      });
    } else if (setup === "XERO_ENV_REQUIRED") {
      setBanner({
        tone: "warn",
        text: "Xero Accounting OAuth is wired and ready — add XERO_CLIENT_ID & XERO_CLIENT_SECRET in Vercel to enable 1-click Xero sign-in."
      });
    } else if (err) {
      setBanner({ tone: "err", text: `Integration notice: ${err}` });
    }
    void loadStatus();
  }, [loadStatus]);

  const findConn = (provider: string): ConnectionRow | undefined =>
    statusData?.connections.find((c) => c.provider === provider && c.status === "CONNECTED");

  const qboConn = findConn("QBO");
  const xeroConn = findConn("XERO");
  const squareConn = findConn("SQUARE");
  const cloverConn = findConn("CLOVER");
  const toastConn = findConn("TOAST");
  const payrollConn = findConn("PAYROLL");

  const handleSync = async (provider: "QBO" | "XERO" | "SQUARE" | "CLOVER") => {
    setBusyProvider(provider);
    setBanner(null);
    try {
      const endpointMap = {
        QBO: "/api/integrations/qbo/sync",
        XERO: "/api/integrations/xero/sync",
        SQUARE: "/api/integrations/square/sync",
        CLOVER: "/api/integrations/clover/sync"
      } as const;
      const res = await fetch(endpointMap[provider], {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({})
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; message?: string };
      if (!res.ok) {
        setBanner({ tone: "err", text: json.message ?? json.error ?? `${provider} sync failed.` });
      } else {
        setBanner({ tone: "ok", text: `✓ Live ${provider} sync completed and persisted to your isolated tenant silo.` });
        await loadStatus();
      }
    } finally {
      setBusyProvider(null);
    }
  };

  const handleDisconnect = async (provider: "QBO" | "XERO" | "SQUARE" | "CLOVER" | "TOAST" | "PAYROLL") => {
    setBusyProvider(provider);
    try {
      const res = await fetch("/api/integrations/status", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider })
      });
      if (res.ok) {
        setBanner({ tone: "warn", text: `Disconnected ${provider} and zeroed encrypted tokens.` });
        await loadStatus();
      }
    } finally {
      setBusyProvider(null);
    }
  };

  const handleToastImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!toastRawText.trim()) {
      setBanner({ tone: "err", text: "Paste a Toast Daily Sales Summary email or upload a Toast CSV first." });
      return;
    }
    setBusyProvider("TOAST");
    setBanner(null);
    try {
      const res = await fetch("/api/integrations/toast/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rawText: toastRawText,
          storeName: toastStoreName.trim() || undefined,
          restaurantGuid: toastGuid.trim() || undefined
        })
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        message?: string;
        summary?: { netSalesFormatted?: string; businessDate?: string };
      };
      if (!res.ok) {
        setBanner({ tone: "err", text: json.message ?? json.error ?? "Toast import failed." });
      } else {
        setBanner({
          tone: "ok",
          text: `✓ Toast sales synced (${json.summary?.netSalesFormatted ?? ""} for ${json.summary?.businessDate ?? ""}) directly into your isolated Neon dashboard & 6:00 AM brief.`
        });
        setToastRawText("");
        await loadStatus();
      }
    } finally {
      setBusyProvider(null);
    }
  };

  const handlePayrollImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payrollCsvText.trim()) {
      setBanner({ tone: "err", text: "Upload or paste a payroll register CSV (or click Load Sample ADP Payroll) first." });
      return;
    }
    setBusyProvider("PAYROLL");
    setBanner(null);
    try {
      const res = await fetch("/api/integrations/payroll/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          providerName: payrollProvider,
          csvText: payrollCsvText
        })
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        message?: string;
        summary?: {
          dailyProratedLaborFormatted?: string;
          effectiveBurdenPct?: string;
          employeeCount?: number;
        };
      };
      if (!res.ok) {
        setBanner({ tone: "err", text: json.message ?? json.error ?? "Payroll CSV import failed." });
      } else {
        setBanner({
          tone: "ok",
          text: `✓ ${payrollProvider} burdened labor synced (${json.summary?.employeeCount ?? 0} staff · ${json.summary?.dailyProratedLaborFormatted ?? ""}/day · ${json.summary?.effectiveBurdenPct ?? ""} employer burden) into your isolated Neon ledger.`
        });
        setPayrollCsvText("");
        await loadStatus();
      }
    } finally {
      setBusyProvider(null);
    }
  };

  const handleSendTestBrief = async () => {
    setBusyProvider("BRIEF");
    setBanner(null);
    try {
      const res = await fetch("/api/notifications/send-digest", { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        sentTo?: string;
        reason?: string;
      };
      if (res.ok && data.ok) {
        setBanner({
          tone: "ok",
          text: `✓ Live 6:00 AM Daily Profit Brief emailed to ${data.sentTo ?? "your inbox"} via Resend!`
        });
      } else {
        setBanner({ tone: "err", text: `Could not send live brief right now (${data.reason ?? res.status}).` });
      }
    } finally {
      setBusyProvider(null);
    }
  };

  const copyText = (value: string, label: string) => {
    void window.navigator.clipboard?.writeText(value);
    setBanner({ tone: "ok", text: `Copied ${label} to clipboard.` });
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, marginBottom: 18 }}>
      {banner && (
        <div
          className="cc-card"
          style={{
            marginBottom: 0,
            padding: "12px 16px",
            borderColor: banner.tone === "ok" ? "#10b981" : banner.tone === "warn" ? "#f59e0b" : "#ef4444",
            background:
              banner.tone === "ok"
                ? "rgba(6,78,59,0.45)"
                : banner.tone === "warn"
                  ? "rgba(120,53,15,0.45)"
                  : "rgba(127,29,29,0.45)",
            color: "#f8fafc",
            fontSize: 13
          }}
        >
          {banner.text}
        </div>
      )}

      {loading ? (
        <div className="cc-card" style={{ color: "#94a3b8", fontSize: 13 }}>
          Loading encrypted tenant integrations...
        </div>
      ) : (
        <div className="cc-grid" style={{ marginBottom: 0 }}>
          {/* 1. QUICKBOOKS ONLINE LIVE OAUTH 2.0 */}
          <section className="cc-card" style={{ marginBottom: 0, display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 12 }}>
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <h2 style={{ margin: 0, fontSize: 17 }}>QuickBooks Online (Intuit)</h2>
                <span className={qboConn ? "cc-badge cc-badge-ok" : "cc-badge cc-badge-warn"}>
                  {qboConn ? "CONNECTED" : statusData?.envStatus.qboConfigured ? `OAUTH READY (${statusData.envStatus.qboEnv})` : "ENV SETUP"}
                </span>
              </div>
              <p style={{ fontSize: 12, color: "#94a3b8", margin: "8px 0" }}>
                Two-way idempotent Bill &amp; Daily Sales JE sync (±$0.02 math gate) via encrypted Intuit OAuth 2.0.
              </p>
              {qboConn ? (
                <div style={{ background: "#0b1220", padding: 10, borderRadius: 8, fontSize: 12, color: "#cbd5e1" }}>
                  <div><strong>Company:</strong> {qboConn.external_account_name}</div>
                  <div><strong>Realm:</strong> <code>{qboConn.external_account_id}</code> ({qboConn.environment})</div>
                </div>
              ) : (
                statusData && (
                  <div style={{ background: "#0b1220", padding: 8, borderRadius: 8, fontSize: 11, color: "#94a3b8", wordBreak: "break-all" }}>
                    Callback: <code>{statusData.redirectUris.qbo}</code>
                  </div>
                )
              )}
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {qboConn ? (
                <>
                  <button type="button" className="cc-btn-primary" disabled={busyProvider === "QBO"} onClick={() => void handleSync("QBO")}>
                    {busyProvider === "QBO" ? "Syncing..." : "Sync COA & Bills"}
                  </button>
                  <button type="button" className="cc-btn-print" disabled={busyProvider === "QBO"} onClick={() => void handleDisconnect("QBO")}>
                    Disconnect
                  </button>
                </>
              ) : (
                <a href="/api/integrations/qbo/connect" className="cc-btn-primary" style={{ textDecoration: "none" }}>
                  Connect QuickBooks Online →
                </a>
              )}
            </div>
          </section>

          {/* 2. XERO ACCOUNTING LIVE OAUTH 2.0 */}
          <section className="cc-card" style={{ marginBottom: 0, display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 12 }}>
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <h2 style={{ margin: 0, fontSize: 17 }}>Xero Accounting</h2>
                <span className={xeroConn ? "cc-badge cc-badge-ok" : "cc-badge cc-badge-warn"}>
                  {xeroConn ? "CONNECTED" : statusData?.envStatus.xeroConfigured ? "OAUTH READY" : "ENV SETUP"}
                </span>
              </div>
              <p style={{ fontSize: 12, color: "#94a3b8", margin: "8px 0" }}>
                Live Xero OAuth 2.0 Chart of Accounts discovery &amp; Direct Costs / AP Bill mapping.
              </p>
              {xeroConn ? (
                <div style={{ background: "#0b1220", padding: 10, borderRadius: 8, fontSize: 12, color: "#cbd5e1" }}>
                  <div><strong>Org:</strong> {xeroConn.external_account_name}</div>
                </div>
              ) : (
                statusData && (
                  <div style={{ background: "#0b1220", padding: 8, borderRadius: 8, fontSize: 11, color: "#94a3b8", wordBreak: "break-all" }}>
                    Callback: <code>{statusData.redirectUris.xero}</code>
                  </div>
                )
              )}
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {xeroConn ? (
                <>
                  <button type="button" className="cc-btn-primary" disabled={busyProvider === "XERO"} onClick={() => void handleSync("XERO")}>
                    {busyProvider === "XERO" ? "Syncing..." : "Sync Xero COA"}
                  </button>
                  <button type="button" className="cc-btn-print" disabled={busyProvider === "XERO"} onClick={() => void handleDisconnect("XERO")}>
                    Disconnect
                  </button>
                </>
              ) : (
                <a href="/api/integrations/xero/connect" className="cc-btn-primary" style={{ textDecoration: "none" }}>
                  Connect Xero Accounting →
                </a>
              )}
            </div>
          </section>

          {/* 3. SQUARE POS LIVE PRODUCTION OAUTH 2.0 */}
          <section className="cc-card" style={{ marginBottom: 0, display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 12 }}>
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <h2 style={{ margin: 0, fontSize: 17 }}>Square POS</h2>
                <span className={squareConn ? "cc-badge cc-badge-ok" : statusData?.envStatus.squareConfigured ? "cc-badge cc-badge-ok" : "cc-badge cc-badge-warn"}>
                  {squareConn ? "CONNECTED" : statusData?.envStatus.squareConfigured ? `LIVE ${statusData.envStatus.squareEnv}` : "ENV SETUP"}
                </span>
              </div>
              <p style={{ fontSize: 12, color: "#94a3b8", margin: "8px 0" }}>
                Production Square OAuth 2.0 + automated nightly 6:00 AM sales &amp; tips pull straight to Neon.
              </p>
              {squareConn ? (
                <div style={{ background: "#0b1220", padding: 10, borderRadius: 8, fontSize: 12, color: "#cbd5e1" }}>
                  <div><strong>Merchant:</strong> {squareConn.external_account_name}</div>
                  <div><strong>ID:</strong> <code>{squareConn.external_account_id}</code></div>
                </div>
              ) : (
                statusData && (
                  <div style={{ background: "#0b1220", padding: 8, borderRadius: 8, fontSize: 11, color: "#94a3b8", wordBreak: "break-all" }}>
                    Callback: <code>{statusData.redirectUris.square}</code>
                  </div>
                )
              )}
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {squareConn ? (
                <>
                  <button type="button" className="cc-btn-primary" disabled={busyProvider === "SQUARE"} onClick={() => void handleSync("SQUARE")}>
                    {busyProvider === "SQUARE" ? "Pulling..." : "Pull Yesterday's Sales"}
                  </button>
                  <button type="button" className="cc-btn-print" disabled={busyProvider === "SQUARE"} onClick={() => void handleDisconnect("SQUARE")}>
                    Disconnect
                  </button>
                </>
              ) : (
                <a href="/api/integrations/square/connect" className="cc-btn-primary" style={{ textDecoration: "none" }}>
                  Connect Square POS →
                </a>
              )}
            </div>
          </section>

          {/* 4. CLOVER POS LIVE OAUTH 2.0 */}
          <section className="cc-card" style={{ marginBottom: 0, display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 12 }}>
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <h2 style={{ margin: 0, fontSize: 17 }}>Clover POS</h2>
                <span className={cloverConn ? "cc-badge cc-badge-ok" : "cc-badge cc-badge-warn"}>
                  {cloverConn ? "CONNECTED" : statusData?.envStatus.cloverConfigured ? `OAUTH READY (${statusData.envStatus.cloverEnv})` : "ENV SETUP"}
                </span>
              </div>
              <p style={{ fontSize: 12, color: "#94a3b8", margin: "8px 0" }}>
                Clover OAuth 2.0 daily order &amp; gross sales ingestion directly into your isolated tenant ledger.
              </p>
              {cloverConn ? (
                <div style={{ background: "#0b1220", padding: 10, borderRadius: 8, fontSize: 12, color: "#cbd5e1" }}>
                  <div><strong>Merchant:</strong> {cloverConn.external_account_name}</div>
                </div>
              ) : (
                statusData && (
                  <div style={{ background: "#0b1220", padding: 8, borderRadius: 8, fontSize: 11, color: "#94a3b8", wordBreak: "break-all" }}>
                    Callback: <code>{statusData.redirectUris.clover}</code>
                  </div>
                )
              )}
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {cloverConn ? (
                <>
                  <button type="button" className="cc-btn-primary" disabled={busyProvider === "CLOVER"} onClick={() => void handleSync("CLOVER")}>
                    {busyProvider === "CLOVER" ? "Pulling..." : "Pull Yesterday's Sales"}
                  </button>
                  <button type="button" className="cc-btn-print" disabled={busyProvider === "CLOVER"} onClick={() => void handleDisconnect("CLOVER")}>
                    Disconnect
                  </button>
                </>
              ) : (
                <a href="/api/integrations/clover/connect" className="cc-btn-primary" style={{ textDecoration: "none" }}>
                  Connect Clover POS →
                </a>
              )}
            </div>
          </section>
        </div>
      )}

      {/* 5. TOAST POS — DAY-1 LIVE SYNC */}
      <form className="cc-card" style={{ marginBottom: 0 }} onSubmit={(e) => void handleToastImport(e)}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 18 }}>
              Toast POS — Day-1 Zero-Wait Sales Sync (Automated Email + CSV)
            </h2>
            <p style={{ margin: "4px 0 0 0", fontSize: 12.5, color: "#94a3b8" }}>
              No multi-week Toast Partner API waitlist. Forward Toast&apos;s built-in Daily Sales Summary email or paste/upload a Toast CSV below.
            </p>
          </div>
          <span className="cc-badge cc-badge-ok">{toastConn ? "LIVE SYNCED" : "DAY-1 READY"}</span>
        </div>

        {statusData && (
          <div
            style={{
              background: "#0b1220",
              border: "1px solid #1f2937",
              borderRadius: 8,
              padding: "10px 12px",
              marginBottom: 12,
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 8
            }}
          >
            <div style={{ fontSize: 12.5 }}>
              <span style={{ color: "#94a3b8" }}>Private Toast Auto-Forward Email: </span>
              <code style={{ color: "#34d399", fontWeight: 700 }}>{statusData.toastInboundEmail}</code>
            </div>
            <button
              type="button"
              className="cc-btn-print"
              style={{ fontSize: 11.5, padding: "4px 10px" }}
              onClick={() => copyText(statusData.toastInboundEmail, "Toast forwarding address")}
            >
              Copy Forwarding Email
            </button>
          </div>
        )}

        <div className="cc-grid" style={{ marginBottom: 10 }}>
          <input className="cc-input" placeholder="Store Name (optional)" value={toastStoreName} onChange={(e) => setToastStoreName(e.target.value)} />
          <input className="cc-input" placeholder="Toast Restaurant GUID (optional)" value={toastGuid} onChange={(e) => setToastGuid(e.target.value)} />
        </div>

        <textarea
          className="cc-input"
          rows={4}
          placeholder="Paste Toast Daily Sales Summary email text OR Toast Sales Summary CSV here..."
          value={toastRawText}
          onChange={(e) => setToastRawText(e.target.value)}
          style={{ marginBottom: 10 }}
        />

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <button type="submit" className="cc-btn-primary" disabled={busyProvider === "TOAST"}>
            {busyProvider === "TOAST" ? "Syncing Toast Sales..." : "Sync Toast Sales to Ledger →"}
          </button>
          <label className="cc-btn-print" style={{ cursor: "pointer", display: "inline-block" }}>
            Upload Toast CSV
            <input
              type="file"
              accept=".csv,.txt"
              style={{ display: "none" }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  void file.text().then((t) => {
                    setToastRawText(t);
                    setBanner({ tone: "ok", text: `Loaded ${file.name} — click Sync Toast Sales to ingest.` });
                  });
                }
                e.target.value = "";
              }}
            />
          </label>
          <button type="button" className="cc-btn-print" onClick={() => setToastRawText(SAMPLE_TOAST_EMAIL)}>
            Load Sample Toast Summary
          </button>
        </div>
      </form>

      {/* 6. ADP / GUSTO / PAYCHEX — DAY-1 BURDENED LABOR SYNC */}
      <form className="cc-card" style={{ marginBottom: 0 }} onSubmit={(e) => void handlePayrollImport(e)}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 18 }}>
              ADP / Gusto / Paychex Payroll — Day-1 Burdened Labor Sync (CSV)
            </h2>
            <p style={{ margin: "4px 0 0 0", fontSize: 12.5, color: "#94a3b8" }}>
              Completes your Prime Cost Triangle (POS Sales + Invoices + Burdened Labor). Prorates regular, overtime, salary &amp; employer FICA/FUTA/benefits straight into your isolated Neon labor ledger.
            </p>
          </div>
          <span className="cc-badge cc-badge-ok">{payrollConn ? "LIVE SYNCED" : "DAY-1 READY"}</span>
        </div>

        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
          <select
            className="cc-select"
            style={{ width: 220 }}
            value={payrollProvider}
            onChange={(e) =>
              setPayrollProvider(
                e.target.value as "ADP Run / WFN" | "Gusto" | "QuickBooks Payroll" | "Paychex" | "Other"
              )
            }
          >
            <option value="ADP Run / WFN">ADP Run / Workforce Now</option>
            <option value="Gusto">Gusto Payroll</option>
            <option value="QuickBooks Payroll">QuickBooks Payroll</option>
            <option value="Paychex">Paychex Flex</option>
            <option value="Other">Other Payroll CSV</option>
          </select>
          <label className="cc-btn-print" style={{ cursor: "pointer", display: "inline-block" }}>
            Upload Payroll Register CSV
            <input
              type="file"
              accept=".csv,.txt"
              style={{ display: "none" }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  void file.text().then((t) => {
                    setPayrollCsvText(t);
                    setBanner({ tone: "ok", text: `Loaded ${file.name} — click Sync Burdened Labor to ingest.` });
                  });
                }
                e.target.value = "";
              }}
            />
          </label>
          <button type="button" className="cc-btn-print" onClick={() => setPayrollCsvText(SAMPLE_ADP_PAYROLL_CSV)}>
            Load Sample ADP Payroll Register
          </button>
        </div>

        <textarea
          className="cc-input"
          rows={4}
          placeholder="period_start,period_end,employee_id,reg_pay,ot_pay,salary_pay,er_fica,er_futa_suta,er_benefits"
          value={payrollCsvText}
          onChange={(e) => setPayrollCsvText(e.target.value)}
          style={{ marginBottom: 10 }}
        />

        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
          <button type="submit" className="cc-btn-primary" disabled={busyProvider === "PAYROLL"}>
            {busyProvider === "PAYROLL" ? "Syncing Labor..." : "Sync Burdened Labor to Ledger →"}
          </button>
          <button
            type="button"
            className="cc-btn-print"
            style={{ borderColor: "#10b981", color: "#34d399" }}
            disabled={busyProvider === "BRIEF"}
            onClick={() => void handleSendTestBrief()}
          >
            {busyProvider === "BRIEF" ? "Emailing Brief..." : "⚡ Send Live 6:00 AM Profit Brief to My Email Now →"}
          </button>
        </div>
      </form>
    </div>
  );
}
