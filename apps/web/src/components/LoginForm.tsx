"use client";

import React, { useState } from "react";

export function LoginForm() {
  const [email, setEmail] = useState("owner@hbk.cashcall.io");
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [status, setStatus] = useState("");

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setStatus("Authenticating...");
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password, ...(totpCode ? { totpCode } : {}) })
    });
    const data = (await res.json()) as { authenticated?: boolean; error?: string; tenantSlug?: string };
    if (res.ok && data.authenticated) {
      setStatus(`Signed in to ${data.tenantSlug}.app.cashcall.io`);
    } else {
      setStatus(`Blocked (${res.status}): ${data.error ?? "Authentication failed"}`);
    }
  }

  return (
    <form onSubmit={onSubmit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <label>
        <div style={{ fontSize: 12, color: "#94a3b8" }}>Email</div>
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required style={{ width: "100%", padding: 8 }} />
      </label>
      <label>
        <div style={{ fontSize: 12, color: "#94a3b8" }}>Password</div>
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required style={{ width: "100%", padding: 8 }} />
      </label>
      <label>
        <div style={{ fontSize: 12, color: "#94a3b8" }}>TOTP MFA Code (Required for Owners)</div>
        <input value={totpCode} onChange={(e) => setTotpCode(e.target.value)} placeholder="6-digit code" style={{ width: "100%", padding: 8 }} />
      </label>
      <button type="submit" className="cc-btn-primary">Sign In</button>
      {status && <div style={{ fontSize: 13, color: "#34d399" }}>{status}</div>}
    </form>
  );
}
