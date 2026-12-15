"use client";

import React, { useState } from "react";

export function SupportAccessControl() {
  const [grantId, setGrantId] = useState<string | null>(null);
  const [message, setMessage] = useState<string>("");
  const [error, setError] = useState<string>("");

  async function grantAccess() {
    setError("");
    const res = await fetch("/api/security/support-access", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scope: "READ_ONLY",
        reason: "Owner-requested troubleshooting session",
        durationMinutes: 120
      })
    });
    const data = (await res.json().catch(() => ({}))) as {
      grant?: { id: string };
      message?: string;
      error?: string;
    };
    if (res.ok && data.grant) {
      setGrantId(data.grant.id);
      setMessage(`Active 2-hour read-only grant: ${data.grant.id} (logged to audit trail)`);
    } else {
      setError(data.message ?? data.error ?? "Owner authentication required to issue a support grant.");
    }
  }

  async function revokeAccess() {
    if (!grantId) return;
    setError("");
    const res = await fetch(`/api/security/support-access?grantId=${encodeURIComponent(grantId)}`, {
      method: "DELETE"
    });
    if (res.ok) {
      setMessage(`Revoked support grant ${grantId}`);
      setGrantId(null);
    } else {
      setError("Unable to revoke support grant.");
    }
  }

  return (
    <div style={{ marginTop: 12 }}>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <button type="button" className="cc-btn-primary" onClick={() => void grantAccess()}>
          Grant 2-Hour Read-Only Support Access
        </button>
        {grantId && (
          <button type="button" className="cc-btn-print" onClick={() => void revokeAccess()}>
            Revoke Now
          </button>
        )}
      </div>
      {message && <p style={{ color: "#34d399", fontSize: 13 }}>{message}</p>}
      {error && <p style={{ color: "#fca5a5", fontSize: 13 }}>{error}</p>}
    </div>
  );
}
