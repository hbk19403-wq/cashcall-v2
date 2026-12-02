"use client";

import React, { useState } from "react";

const MESSAGES: Record<string, string> = {
  SETUP_NOT_ENABLED: "First-time setup is not enabled on this server.",
  INVALID_SETUP_TOKEN: "That setup token is not correct.",
  SETUP_ALREADY_COMPLETED: "An account already exists. Go to Sign In.",
  WEAK_PASSWORD_REJECTED: "Use at least 12 characters and avoid common passwords.",
  NO_TENANT: "No restaurant group exists to attach the owner to.",
  INVALID_PAYLOAD: "Check the fields and try again.",
  SETUP_FAILED: "Setup could not be completed. Try again."
};

/** One-time creation of the first owner account. The owner types their own password here. */
export function SetupForm() {
  const [setupToken, setSetupToken] = useState("");
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ email: string; totpSecret: string; otpauthUri: string } | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (password !== confirm) { setError("The two passwords do not match."); return; }
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/auth/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ setupToken, email, fullName, password })
      });
      const data = (await res.json().catch(() => ({}))) as { created?: boolean; error?: string; email?: string; totpSecret?: string; otpauthUri?: string };
      if (res.status === 201 && data.created && data.totpSecret && data.otpauthUri && data.email) {
        setPassword(""); setConfirm(""); setSetupToken("");
        setDone({ email: data.email, totpSecret: data.totpSecret, otpauthUri: data.otpauthUri });
      } else {
        setError(MESSAGES[data.error ?? ""] ?? "Setup failed. Try again.");
      }
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <strong style={{ color: "#34d399" }}>Owner account created for {done.email}</strong>
        <p style={{ margin: 0, fontSize: 14, color: "#cbd5e1" }}>
          Add this key to an authenticator app (Google Authenticator, 1Password, Authy) now. Choose
          &ldquo;enter a setup key&rdquo;, type of key &ldquo;time based&rdquo;. It is shown only once.
        </p>
        <code style={{ padding: 10, background: "#0f172a", borderRadius: 8, fontSize: 16, letterSpacing: 2, wordBreak: "break-all" }}>
          {done.totpSecret.replace(/(.{4})/g, "$1 ").trim()}
        </code>
        <a className="cc-btn-primary" href="/login" style={{ textAlign: "center", textDecoration: "none" }}>Continue to Sign In</a>
      </div>
    );
  }

  const field = { width: "100%", padding: 8 } as const;
  const label = { fontSize: 12, color: "#94a3b8" } as const;
  return (
    <form onSubmit={onSubmit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <label><div style={label}>Setup token (from the server settings)</div>
        <input type="password" autoComplete="off" value={setupToken} onChange={(e) => setSetupToken(e.target.value)} required style={field} /></label>
      <label><div style={label}>Your name</div>
        <input value={fullName} onChange={(e) => setFullName(e.target.value)} required minLength={2} style={field} /></label>
      <label><div style={label}>Email</div>
        <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required style={field} /></label>
      <label><div style={label}>Choose a password (12 characters or more)</div>
        <input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={12} style={field} /></label>
      <label><div style={label}>Repeat the password</div>
        <input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required minLength={12} style={field} /></label>
      <button type="submit" className="cc-btn-primary" disabled={busy}>{busy ? "Creating…" : "Create Owner Account"}</button>
      {error && <div role="alert" style={{ fontSize: 13, color: "#f87171" }}>{error}</div>}
    </form>
  );
}
