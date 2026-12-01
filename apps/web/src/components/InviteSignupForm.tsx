"use client";

import React, { useState } from "react";

export function InviteSignupForm() {
  const [inviteToken, setInviteToken] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState("");

  async function activate(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/auth/signup-invite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ inviteToken, fullName, password })
    });
    const data = await res.json();
    setStatus(`HTTP ${res.status}: ${JSON.stringify(data)}`);
  }

  return (
    <form onSubmit={activate} style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 14 }}>
      <label>
        <div style={{ fontSize: 12, color: "#94a3b8" }}>256-Bit Single-Use Invite Token</div>
        <input className="cc-input" value={inviteToken} onChange={(e) => setInviteToken(e.target.value)} placeholder="Paste cryptographic invite token" />
      </label>
      <label>
        <div style={{ fontSize: 12, color: "#94a3b8" }}>Full Name</div>
        <input className="cc-input" value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Managing Partner" />
      </label>
      <label>
        <div style={{ fontSize: 12, color: "#94a3b8" }}>Strong Password (min 12 chars)</div>
        <input className="cc-input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
      </label>
      <button type="submit" className="cc-btn-primary">Activate Invited Account</button>
      {status && <div style={{ fontSize: 12, color: "#fbbf24", wordBreak: "break-all" }}>{status}</div>}
    </form>
  );
}
