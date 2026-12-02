"use client";

import React, { useState } from "react";

/** Only same-site relative paths are followed after sign-in. The server re-checks access anyway. */
function nextDestination(isSuperAdmin: boolean): string {
  const next = new URL(window.location.href).searchParams.get("next");
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.includes("\\") || next.includes("://")) {
    return isSuperAdmin ? "/admin" : "/dashboard";
  }
  return next;
}

const MESSAGES: Record<string, string> = {
  INVALID_CREDENTIALS: "Email or password is incorrect.",
  MFA_REQUIRED: "Enter the 6-digit code from your authenticator app.",
  INVALID_MFA_CODE: "That code is not valid. Wait for a new code and try again.",
  MFA_NOT_ENROLLED: "This account has no authenticator set up. Contact the account owner.",
  NO_ACTIVE_TENANT: "This account is not an active member of any restaurant group.",
  TOO_MANY_ATTEMPTS: "Too many failed attempts. Try again in 15 minutes.",
  AUTH_NOT_CONFIGURED: "Sign-in is not configured on this server yet.",
  AUTH_UNAVAILABLE: "Sign-in is temporarily unavailable. Try again shortly."
};

export function LoginForm() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [status, setStatus] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setStatus({ text: "Signing in…", ok: true });
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, ...(totpCode ? { totpCode } : {}) })
      });
      const data = (await res.json().catch(() => ({}))) as {
        authenticated?: boolean;
        isSuperAdmin?: boolean;
        error?: string;
      };
      if (res.ok && data.authenticated) {
        window.location.assign(nextDestination(Boolean(data.isSuperAdmin)));
        return;
      }
      setStatus({ text: MESSAGES[data.error ?? ""] ?? "Sign-in failed. Try again.", ok: false });
    } catch {
      setStatus({ text: "Could not reach the server. Check your connection and try again.", ok: false });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <label>
        <div style={{ fontSize: 12, color: "#94a3b8" }}>Email</div>
        <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required style={{ width: "100%", padding: 8 }} />
      </label>
      <label>
        <div style={{ fontSize: 12, color: "#94a3b8" }}>Password</div>
        <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required style={{ width: "100%", padding: 8 }} />
      </label>
      <label>
        <div style={{ fontSize: 12, color: "#94a3b8" }}>Authenticator code (required for owners)</div>
        <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={totpCode} onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ""))} placeholder="6-digit code" style={{ width: "100%", padding: 8 }} />
      </label>
      <button type="submit" className="cc-btn-primary" disabled={busy}>{busy ? "Signing in…" : "Sign In"}</button>
      {status && <div role="status" style={{ fontSize: 13, color: status.ok ? "#34d399" : "#f87171" }}>{status.text}</div>}
    </form>
  );
}
