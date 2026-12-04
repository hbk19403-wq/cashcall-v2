"use client";

import React, { useEffect, useState } from "react";

interface DigestPreviewPayload {
  readonly isLiveData: boolean;
  readonly showingSample: boolean;
  readonly restaurantName: string;
  readonly businessDate: string;
  readonly metrics: {
    readonly netSales: string;
    readonly grossProfit: string;
    readonly grossMarginPct: string;
    readonly foodCostPct: string;
    readonly laborCostPct: string;
    readonly primeCostPct: string;
    readonly ownerMadePerDay: string;
    readonly ownerDailyProfitMarginPct: string;
  };
  readonly messageText: string;
}

export function WhatsAppSettingsForm() {
  const [phone, setPhone] = useState("+14045550199");
  const [time, setTime] = useState("06:00");
  const [thresholdBps, setThresholdBps] = useState(300);
  const [savedMsg, setSavedMsg] = useState("");
  const [sendingTest, setSendingTest] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [preview, setPreview] = useState<DigestPreviewPayload | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/notifications/digest-preview", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as DigestPreviewPayload;
        if (!cancelled) setPreview(data);
      } catch {
        /* non-blocking */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/settings/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        whatsappEnabled: true,
        whatsappPhoneE164: phone,
        smsFallbackEnabled: true,
        emailEnabled: true,
        dailyBriefLocalTime: time,
        priceAlertThresholdBps: thresholdBps,
        minWeeklyImpactUsd: "25.00"
      })
    });
    if (res.ok) {
      setSavedMsg(`Saved: Daily WhatsApp, SMS & Email Profit Digest at ${time} local time to ${phone} (> ${(thresholdBps / 100).toFixed(1)}% alert threshold).`);
    } else {
      setSavedMsg("Validation failed: ensure phone is valid E.164 (e.g. +14045550199).");
    }
  }

  async function sendLiveTestBrief() {
    setSendingTest(true);
    setTestResult(null);
    try {
      const res = await fetch("/api/notifications/send-digest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phoneE164: phone })
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        sentTo?: string;
        twilio?: { sent?: boolean; channel?: string } | null;
        reason?: string;
      };
      if (res.ok && data.ok) {
        const waNote = data.twilio?.sent ? ` + ${data.twilio.channel} sent to ${phone}` : "";
        setTestResult(`✓ Live 6:00 AM Daily Profit Brief emailed to ${data.sentTo ?? "your inbox"} via Resend${waNote}!`);
      } else {
        setTestResult(`Could not dispatch brief right now (${data.reason ?? res.status}).`);
      }
    } finally {
      setSendingTest(false);
    }
  }

  return (
    <div>
      <form onSubmit={save} className="cc-card">
        <h2 style={{ marginTop: 0 }}>Configure 6:00 AM Interactive WhatsApp, SMS &amp; Email Daily Profit Digest</h2>
        <p style={{ fontSize: 13, color: "#94a3b8", marginTop: 0 }}>
          Every morning in your store&apos;s local timezone, CashCall sends how much you made
          yesterday (<code>$/day</code>), your exact <strong>Gross Margin %</strong>, True Net Sales,
          Food &amp; Labor %, Prime Cost %, and top vendor price-creep alerts.
        </p>
        <div className="cc-grid">
          <label>
            <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 4 }}>WhatsApp / SMS Phone (E.164)</div>
            <input className="cc-input" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </label>
          <label>
            <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 4 }}>Local Brief Time (HH:MM)</div>
            <input className="cc-input" value={time} onChange={(e) => setTime(e.target.value)} />
          </label>
          <label>
            <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 4 }}>Price Spike Threshold (bps, default 300 = 3.0%)</div>
            <input
              className="cc-input"
              type="number"
              value={thresholdBps}
              onChange={(e) => setThresholdBps(Number(e.target.value))}
            />
          </label>
        </div>
        <button type="submit" className="cc-btn-primary">Save Daily Profit Digest Settings</button>
        {savedMsg && <p style={{ color: "#34d399", fontSize: 13, marginBottom: 0 }}>{savedMsg}</p>}
      </form>

      {preview && (
        <section className="cc-card" style={{ borderColor: "#10b981" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
            <div>
              <span className="cc-badge cc-badge-ok">
                {preview.isLiveData ? "LIVE TENANT DIGEST PREVIEW" : "SAMPLE DIGEST PREVIEW (CONNECT POS FOR LIVE DATA)"}
              </span>
              <h2 style={{ margin: "6px 0 0 0", fontSize: 18 }}>
                {time} AM Daily Digest — {preview.restaurantName}
              </h2>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <span style={{ fontSize: 12, color: "#94a3b8" }}>Business Date: {preview.businessDate}</span>
              <button
                type="button"
                className="cc-btn-primary"
                disabled={sendingTest}
                onClick={() => void sendLiveTestBrief()}
                style={{ fontSize: 12, padding: "6px 12px" }}
              >
                {sendingTest ? "Sending Email..." : "Send Live 6:00 AM Brief to My Email Now →"}
              </button>
            </div>
          </div>
          {testResult && (
            <div style={{ marginBottom: 12, padding: "8px 12px", borderRadius: 8, background: "#064e3b", color: "#ecfdf5", fontSize: 12.5 }}>
              {testResult}
            </div>
          )}

          <div className="cc-grid" style={{ marginBottom: 14 }}>
            <div style={{ background: "#064e3b", border: "1px solid #10b981", borderRadius: 10, padding: 14 }}>
              <div style={{ fontSize: 11.5, color: "#a7f3d0", fontWeight: 700 }}>YOU MADE YESTERDAY (DAILY PROFIT)</div>
              <div style={{ fontSize: 26, fontWeight: 800, color: "#ecfdf5", marginTop: 4 }}>
                {preview.metrics.ownerMadePerDay}
                <span style={{ fontSize: 13, fontWeight: 600, color: "#6ee7b7" }}> / day</span>
              </div>
              <div style={{ fontSize: 12, color: "#a7f3d0" }}>
                {preview.metrics.ownerDailyProfitMarginPct} daily net profit margin
              </div>
            </div>

            <div style={{ background: "#0f172a", border: "1px solid #334155", borderRadius: 10, padding: 14 }}>
              <div style={{ fontSize: 11.5, color: "#94a3b8", fontWeight: 700 }}>GROSS MARGIN %</div>
              <div style={{ fontSize: 26, fontWeight: 800, color: "#34d399", marginTop: 4 }}>
                {preview.metrics.grossMarginPct}
              </div>
              <div style={{ fontSize: 12, color: "#94a3b8" }}>
                {preview.metrics.grossProfit} gross profit on {preview.metrics.netSales} net sales
              </div>
            </div>

            <div style={{ background: "#0f172a", border: "1px solid #334155", borderRadius: 10, padding: 14 }}>
              <div style={{ fontSize: 11.5, color: "#94a3b8", fontWeight: 700 }}>PRIME COST BREAKDOWN</div>
              <div style={{ fontSize: 26, fontWeight: 800, color: "#f8fafc", marginTop: 4 }}>
                {preview.metrics.primeCostPct}
              </div>
              <div style={{ fontSize: 12, color: "#94a3b8" }}>
                Food {preview.metrics.foodCostPct} · Burdened Labor {preview.metrics.laborCostPct}
              </div>
            </div>
          </div>

          <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 6 }}>Exact WhatsApp / SMS / Email Message Delivered at {time} AM:</div>
          <pre
            style={{
              margin: 0,
              padding: 14,
              background: "#020617",
              border: "1px solid #1e293b",
              borderRadius: 10,
              color: "#e2e8f0",
              fontSize: 12.5,
              lineHeight: 1.6,
              whiteSpace: "pre-wrap"
            }}
          >
            {preview.messageText}
          </pre>
        </section>
      )}
    </div>
  );
}
