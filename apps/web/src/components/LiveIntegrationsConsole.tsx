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
    readonly squareConfigured: boolean;
    readonly squareEnv: string;
    readonly toastPartnerApiConfigured: boolean;
  };
  readonly redirectUris: {
    readonly qbo: string;
    readonly square: string;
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

export function LiveIntegrationsConsole() {
  const [statusData, setStatusData] = useState<IntegrationsStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ tone: "ok" | "warn" | "err"; text: string } | null>(null);
  const [busyProvider, setBusyProvider] = useState<string | null>(null);

  // Toast Day-1 Live Importer state
  const [toastRawText, setToastRawText] = useState("");
  const [toastStoreName, setToastStoreName] = useState("");
  const [toastGuid, setToastGuid] = useState("");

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
        text: "QuickBooks Online OAuth is wired and ready — add INTUIT_CLIENT_ID & INTUIT_CLIENT_SECRET in Vercel Env Vars to enable 1-click Intuit sign-in."
      });
    } else if (setup === "SQUARE_ENV_REQUIRED") {
      setBanner({
        tone: "warn",
        text: "Square POS OAuth is wired and ready — add SQUARE_APPLICATION_ID & SQUARE_APPLICATION_SECRET in Vercel Env Vars to enable 1-click Square sign-in."
      });
    } else if (err) {
      setBanner({ tone: "err", text: `Integration notice: ${err}` });
    }
    void loadStatus();
  }, [loadStatus]);

  const findConn = (provider: string): ConnectionRow | undefined =>
    statusData?.connections.find((c) => c.provider === provider && c.status === "CONNECTED");

  const qboConn = findConn("QBO");
  const squareConn = findConn("SQUARE");
  const toastConn = findConn("TOAST");

  const handleSync = async (provider: "QBO" | "SQUARE") => {
    setBusyProvider(provider);
    setBanner(null);
    try {
      const endpoint = provider === "QBO" ? "/api/integrations/qbo/sync" : "/api/integrations/square/sync";
      const res = await fetch(endpoint, {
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

  const handleDisconnect = async (provider: "QBO" | "SQUARE" | "TOAST") => {
    setBusyProvider(provider);
    try {
      const res = await fetch("/api/integrations/status", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider })
      });
      if (res.ok) {
        setBanner({ tone: "warn", text: `Disconnected ${provider} and zeroed encrypted OAuth tokens.` });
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
          text: `✓ Toast sales synced (${json.summary?.netSalesFormatted ?? ""} for ${json.summary?.businessDate ?? ""}) directly into your isolated Neon dashboard & 6:00 AM daily profit brief.`
        });
        setToastRawText("");
        await loadStatus();
      }
    } finally {
      setBusyProvider(null);
    }
  };

  const handleToastFileUpload = async (file: File) => {
    const text = await file.text();
    setToastRawText(text);
    setBanner({ tone: "ok", text: `Loaded ${file.name} — click 'Sync Toast Sales to Ledger' to ingest.` });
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
                <h2 style={{ margin: 0, fontSize: 18 }}>QuickBooks Online (Intuit)</h2>
                <span className={qboConn ? "cc-badge cc-badge-ok" : "cc-badge cc-badge-warn"}>
                  {qboConn ? "CONNECTED" : statusData?.envStatus.qboConfigured ? "OAUTH READY" : "ENV SETUP NEEDED"}
                </span>
              </div>
              <p style={{ fontSize: 12.5, color: "#94a3b8", margin: "8px 0" }}>
                Two-way idempotent Bill &amp; Daily Sales JE sync (`±$0.02` math gate) with per-tenant AES-256-GCM encrypted Intuit OAuth 2.0 tokens.
              </p>
              {qboConn ? (
                <div style={{ background: "#0b1220", padding: 10, borderRadius: 8, fontSize: 12, color: "#cbd5e1" }}>
                  <div>
                    <strong>Company:</strong> {qboConn.external_account_name ?? "Connected QBO Realm"}
                  </div>
                  <div>
                    <strong>Realm ID:</strong> <code>{qboConn.external_account_id}</code> ({qboConn.environment})
                  </div>
                  {qboConn.last_sync_at && (
                    <div style={{ color: "#34d399", marginTop: 4 }}>
                      Last synced: {new Date(qboConn.last_sync_at).toLocaleString()}
                    </div>
                  )}
                </div>
              ) : (
                statusData && (
                  <div style={{ background: "#0b1220", padding: 10, borderRadius: 8, fontSize: 11.5, color: "#94a3b8" }}>
                    <div>
                      <strong>Redirect URI:</strong> <code>{statusData.redirectUris.qbo}</code>
                    </div>
                    {!statusData.envStatus.qboConfigured && (
                      <div style={{ marginTop: 4, color: "#fbbf24" }}>
                        Add <code>INTUIT_CLIENT_ID</code> &amp; <code>INTUIT_CLIENT_SECRET</code> in Vercel to activate live OAuth.
                      </div>
                    )}
                  </div>
                )
              )}
            </div>

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {qboConn ? (
                <>
                  <button
                    type="button"
                    className="cc-btn-primary"
                    disabled={busyProvider === "QBO"}
                    onClick={() => void handleSync("QBO")}
                  >
                    {busyProvider === "QBO" ? "Syncing QBO..." : "Sync COA & Bills Now"}
                  </button>
                  <button
                    type="button"
                    className="cc-btn-print"
                    disabled={busyProvider === "QBO"}
                    onClick={() => void handleDisconnect("QBO")}
                  >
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

          {/* 2. SQUARE POS LIVE OAUTH 2.0 */}
          <section className="cc-card" style={{ marginBottom: 0, display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 12 }}>
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <h2 style={{ margin: 0, fontSize: 18 }}>Square POS</h2>
                <span className={squareConn ? "cc-badge cc-badge-ok" : "cc-badge cc-badge-warn"}>
                  {squareConn ? "CONNECTED" : statusData?.envStatus.squareConfigured ? "OAUTH READY" : "ENV SETUP NEEDED"}
                </span>
              </div>
              <p style={{ fontSize: 12.5, color: "#94a3b8", margin: "8px 0" }}>
                Live Square OAuth 2.0 daily sales &amp; tips pull directly into your isolated Neon tenant ledger for your 6:00 AM daily profit brief.
              </p>
              {squareConn ? (
                <div style={{ background: "#0b1220", padding: 10, borderRadius: 8, fontSize: 12, color: "#cbd5e1" }}>
                  <div>
                    <strong>Merchant:</strong> {squareConn.external_account_name ?? "Square Location"}
                  </div>
                  <div>
                    <strong>Merchant ID:</strong> <code>{squareConn.external_account_id}</code> ({squareConn.environment})
                  </div>
                  {squareConn.last_sync_at && (
                    <div style={{ color: "#34d399", marginTop: 4 }}>
                      Last synced: {new Date(squareConn.last_sync_at).toLocaleString()}
                    </div>
                  )}
                </div>
              ) : (
                statusData && (
                  <div style={{ background: "#0b1220", padding: 10, borderRadius: 8, fontSize: 11.5, color: "#94a3b8" }}>
                    <div>
                      <strong>Redirect URI:</strong> <code>{statusData.redirectUris.square}</code>
                    </div>
                    {!statusData.envStatus.squareConfigured && (
                      <div style={{ marginTop: 4, color: "#fbbf24" }}>
                        Add <code>SQUARE_APPLICATION_ID</code> &amp; <code>SQUARE_APPLICATION_SECRET</code> in Vercel to activate live OAuth.
                      </div>
                    )}
                  </div>
                )
              )}
            </div>

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {squareConn ? (
                <>
                  <button
                    type="button"
                    className="cc-btn-primary"
                    disabled={busyProvider === "SQUARE"}
                    onClick={() => void handleSync("SQUARE")}
                  >
                    {busyProvider === "SQUARE" ? "Pulling Sales..." : "Pull Yesterday's Sales"}
                  </button>
                  <button
                    type="button"
                    className="cc-btn-print"
                    disabled={busyProvider === "SQUARE"}
                    onClick={() => void handleDisconnect("SQUARE")}
                  >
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
        </div>
      )}

      {/* 3. TOAST POS — DAY-1 LIVE SYNC (NO PARTNER WAITLIST REQUIRED) */}
      <form className="cc-card" style={{ marginBottom: 0 }} onSubmit={(e) => void handleToastImport(e)}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 18 }}>
              Toast POS — Day-1 Zero-Wait Sync (Automated Daily Email + CSV)
            </h2>
            <p style={{ margin: "4px 0 0 0", fontSize: 12.5, color: "#94a3b8" }}>
              Works immediately without waiting weeks for Toast Partner API approval. Forward Toast&apos;s built-in Daily Sales Summary email to your private CashCall alias or upload/paste a Toast CSV below.
            </p>
          </div>
          <span className={toastConn ? "cc-badge cc-badge-ok" : "cc-badge cc-badge-ok"}>
            {toastConn ? "LIVE SYNCED" : "DAY-1 READY"}
          </span>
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
              <span style={{ color: "#94a3b8" }}>Your Private Toast Auto-Forward Email: </span>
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
          <input
            className="cc-input"
            placeholder="Store Name (optional, e.g. Midtown Kitchen)"
            value={toastStoreName}
            onChange={(e) => setToastStoreName(e.target.value)}
          />
          <input
            className="cc-input"
            placeholder="Toast Restaurant GUID (optional for Partner API)"
            value={toastGuid}
            onChange={(e) => setToastGuid(e.target.value)}
          />
        </div>

        <textarea
          className="cc-input"
          rows={5}
          placeholder="Paste Toast Daily Sales Summary email text OR Toast Sales Summary CSV here..."
          value={toastRawText}
          onChange={(e) => setToastRawText(e.target.value)}
          style={{ marginBottom: 10 }}
        />

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <button type="submit" className="cc-btn-primary" disabled={busyProvider === "TOAST"}>
            {busyProvider === "TOAST" ? "Syncing Toast Sales..." : "Sync Toast Sales to Isolated Ledger →"}
          </button>
          <label className="cc-btn-print" style={{ cursor: "pointer", display: "inline-block" }}>
            Upload Toast CSV
            <input
              type="file"
              accept=".csv,.txt"
              style={{ display: "none" }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleToastFileUpload(file);
                e.target.value = "";
              }}
            />
          </label>
          <button
            type="button"
            className="cc-btn-print"
            onClick={() => setToastRawText(SAMPLE_TOAST_EMAIL)}
          >
            Load Sample Toast Summary
          </button>
        </div>
      </form>
    </div>
  );
}
