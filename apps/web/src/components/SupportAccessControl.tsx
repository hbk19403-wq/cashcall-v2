"use client";

import React, { useState } from "react";

export function SupportAccessControl() {
  const [grantId, setGrantId] = useState<string | null>(null);
  const [message, setMessage] = useState<string>("");

  async function grantAccess() {
    const res = await fetch("/api/security/support-access", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tenantId: "tnt_hbk",
        grantedByUserId: "usr_hbk_owner_01",
        scope: "READ_ONLY",
        reason: "Owner-requested troubleshooting session",
        durationMinutes: 120
      })
    });
    const data = (await res.json()) as { grant?: { id: string } };
    if (res.ok && data.grant) {
      setGrantId(data.grant.id);
      setMessage(`Active 2-hour read-only grant: ${data.grant.id} (logged to audit trail)`);
    }
  }

  async function revokeAccess() {
    if (!grantId) return;
    const res = await fetch(`/api/security/support-access?grantId=${encodeURIComponent(grantId)}`, {
      method: "DELETE"
    });
    if (res.ok) {
      setMessage(`Revoked support grant ${grantId}`);
      setGrantId(null);
    }
  }

  return (
    <div style={{ marginTop: 12 }}>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <button type="button" className="cc-btn-primary" onClick={grantAccess}>
          Grant 2-Hour Read-Only Support Access
        </button>
        {grantId && (
          <button type="button" className="cc-btn-print" onClick={revokeAccess}>
            Revoke Now
          </button>
        )}
      </div>
      {message && <p style={{ color: "#34d399", fontSize: 13 }}>{message}</p>}
    </div>
  );
}
