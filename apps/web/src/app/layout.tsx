import React from "react";
import { headers } from "next/headers";
import { AppShell } from "../components/AppShell";
import "./globals.css";

export const metadata = {
  title: "CashCall — Know Your Exact Restaurant Profit Every Morning at 6:00 AM",
  description:
    "CashCall tracks your POS sales, payroll, and vendor invoices automatically—catching hidden broadliner price hikes and overtime before they drain your restaurant margin.",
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
