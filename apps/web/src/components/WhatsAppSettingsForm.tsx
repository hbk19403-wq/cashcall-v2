"use client";

import React, { useState } from "react";

export function WhatsAppSettingsForm() {
  const [phone, setPhone] = useState("+14045550199");
  const [time, setTime] = useState("07:00");
  const [thresholdBps, setThresholdBps] = useState(300);
  const [savedMsg, setSavedMsg] = useState("");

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
      setSavedMsg(`Saved: Daily WhatsApp brief at ${time} local time to ${phone} (> ${(thresholdBps / 100).toFixed(1)}% alert threshold).`);
    } else {
      setSavedMsg("Validation failed: ensure phone is valid E.164 (e.g. +14045550199).");
    }
  }

  return (
    <form onSubmit={save} className="cc-card">
      <h2 style={{ marginTop: 0 }}>Configure 7:00 AM Interactive WhatsApp &amp; Price Guard Alerts</h2>
      <div className="cc-grid">
        <label>
          <div style={{ fontSize: 12, color: "#94a3b8" }}>WhatsApp Phone (E.164)</div>
          <input value={phone} onChange={(e) => setPhone(e.target.value)} style={{ width: "100%", padding: 8 }} />
        </label>
        <label>
          <div style={{ fontSize: 12, color: "#94a3b8" }}>Local Brief Time (HH:MM)</div>
          <input value={time} onChange={(e) => setTime(e.target.value)} style={{ width: "100%", padding: 8 }} />
        </label>
        <label>
          <div style={{ fontSize: 12, color: "#94a3b8" }}>Price Spike Threshold (bps, default 300 = 3.0%)</div>
          <input
            type="number"
            value={thresholdBps}
            onChange={(e) => setThresholdBps(Number(e.target.value))}
            style={{ width: "100%", padding: 8 }}
          />
        </label>
      </div>
      <button type="submit" className="cc-btn-primary">Save WhatsApp &amp; Alert Settings</button>
      {savedMsg && <p style={{ color: "#34d399", fontSize: 13 }}>{savedMsg}</p>}
    </form>
  );
}
