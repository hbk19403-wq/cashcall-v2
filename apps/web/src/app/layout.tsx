import React from "react";
import Link from "next/link";
import { headers } from "next/headers";
import "./globals.css";

export const metadata = {
  title: "CashCall v2 — Financial & AP Command Center for Independent Restaurant Groups",
  description:
    "POS-agnostic daily Prime Cost, deterministic AI invoice auditing, 2-way QuickBooks sync, and 1-tap WhatsApp vendor credit recovery.",
  manifest: "/manifest.json"
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Reading x-nonce forces per-request SSR nonce stamping on all Next.js hydration scripts (AUD-007)
  const hdrs = await headers();
  const nonce = hdrs.get("x-nonce") ?? undefined;

  return (
    <html lang="en" data-csp-nonce={nonce ? "active" : "none"}>
      <body>
        <div className="cc-shell">
          <aside className="cc-sidebar" aria-label="Primary Navigation">
            <div style={{ fontWeight: 800, fontSize: 18, color: "#34d399", marginBottom: 12 }}>
              CashCall v2
            </div>
            <Link className="cc-nav-link" href="/dashboard">Prime Cost Command</Link>
            <Link className="cc-nav-link" href="/dashboard/rollup">Multi-Store Roll-Up</Link>
            <Link className="cc-nav-link" href="/dashboard/invoices">Invoices &amp; OCR</Link>
            <Link className="cc-nav-link" href="/dashboard/inventory">Key-Item Inventory</Link>
            <Link className="cc-nav-link" href="/dashboard/price-guard">Price Guard</Link>
            <Link className="cc-nav-link" href="/dashboard/accounting">QBO / CPA Close</Link>
            <Link className="cc-nav-link" href="/dashboard/cpa">CPA Multi-Client</Link>
            <Link className="cc-nav-link" href="/dashboard/ordering">Smart Ordering</Link>
            <Link className="cc-nav-link" href="/dashboard/gpo">GPO CashBack</Link>
            <Link className="cc-nav-link" href="/dashboard/forecast">Seasonal Forecast</Link>
            <Link className="cc-nav-link" href="/dashboard/bill-pay">Embedded AP Bill-Pay</Link>
            <Link className="cc-nav-link" href="/dashboard/tax-docs">Tax &amp; Compliance Vault</Link>
            <Link className="cc-nav-link" href="/sandbox">Interactive Sandbox</Link>
            <Link className="cc-nav-link" href="/settings/integrations">Integrations</Link>
            <Link className="cc-nav-link" href="/settings/notifications">WhatsApp &amp; Alerts</Link>
            <Link className="cc-nav-link" href="/settings/billing">Billing &amp; Plan</Link>
            <Link className="cc-nav-link" href="/audit-free">Free 90-Day Audit</Link>
            <hr style={{ borderColor: "#1f2937", width: "100%" }} />
            <Link className="cc-nav-link" href="/pricing">Pricing</Link>
            <Link className="cc-nav-link" href="/investors">Investors</Link>
            <Link className="cc-nav-link" href="/security">Security & Isolation</Link>
            <Link className="cc-nav-link" href="/privacy">Privacy Policy</Link>
            <Link className="cc-nav-link" href="/terms">Terms of Service</Link>
            <Link className="cc-nav-link" href="/dpa">DPA</Link>
          </aside>
          <main className="cc-main">{children}</main>
        </div>
        <nav className="cc-mobile-nav" aria-label="Mobile Navigation">
          <Link href="/dashboard">Home</Link>
          <Link href="/sandbox">Sandbox</Link>
          <Link href="/settings/notifications">Alerts</Link>
          <Link href="/pricing">Pricing</Link>
          <Link href="/security">Security</Link>
        </nav>
      </body>
    </html>
  );
}
