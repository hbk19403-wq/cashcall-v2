"use client";

import React, { useState } from "react";

export function SignOutButton() {
  const [busy, setBusy] = useState(false);
  async function signOut() {
    if (busy) return;
    setBusy(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      window.location.assign("/login");
    }
  }
  return (
    <button type="button" className="cc-nav-link" onClick={signOut} disabled={busy}
      style={{ background: "none", border: "none", textAlign: "left", cursor: "pointer", font: "inherit", width: "100%" }}>
      {busy ? "Signing out…" : "Sign Out"}
    </button>
  );
}
