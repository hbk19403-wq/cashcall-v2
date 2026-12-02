import React from "react";
import { headers } from "next/headers";
import { AppShell } from "../components/AppShell";
import "./globals.css";

export const metadata = {
  title: "CashCall v2 — Restaurant Financial & AP Command Center",
  description:
    "Know if you made money today — not in 3 weeks. CPA-reconciled daily Prime Cost, deterministic AI invoice auditing, 2-way QuickBooks sync, and 1-tap 7:00 AM WhatsApp credit recovery.",
  manifest: "/manifest.json"
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Reading x-nonce forces per-request SSR nonce stamping on all Next.js hydration scripts (AUD-007)
  const hdrs = await headers();
  const nonce = hdrs.get("x-nonce") ?? undefined;

  return (
    <html lang="en" data-csp-nonce={nonce ? "active" : "none"}>
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
