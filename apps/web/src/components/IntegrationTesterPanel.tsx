"use client";

import React, { useState } from "react";

const PROVIDERS = ["MAGHIL", "TOAST_EMAIL", "ADP_CSV", "SQUARE", "CLOVER", "GUSTO", "QBO", "XERO"] as const;

export function IntegrationTesterPanel() {
  const [output, setOutput] = useState<string>("");

  async function testProvider(provider: (typeof PROVIDERS)[number]) {
    setOutput(`Testing ${provider}...`);
    const res = await fetch("/api/integrations/test-sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider })
    });
    const data = await res.json();
    setOutput(JSON.stringify(data, null, 2));
  }

  return (
    <section className="cc-card">
      <h2 style={{ marginTop: 0 }}>Live Connector Verification &amp; OAuth Scopes</h2>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {PROVIDERS.map((p) => (
          <button key={p} type="button" className="cc-btn-primary" onClick={() => testProvider(p)}>
            Test {p}
          </button>
        ))}
      </div>
      {output && (
        <pre style={{ marginTop: 12, padding: 10, background: "#0f172a", borderRadius: 8, overflowX: "auto", fontSize: 12 }}>
          {output}
        </pre>
      )}
    </section>
  );
}
