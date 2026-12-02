"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { SignOutButton } from "./SignOutButton";

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isLanding = pathname === "/";

  if (isLanding) {
    return <div className="cc-landing-root">{children}</div>;
  }

  return (
    <>
      <div className="cc-shell">
        <aside className="cc-sidebar" aria-label="Primary Navigation">
          <Link
            href="/"
            style={{
              fontWeight: 800,
              fontSize: 18,
              color: "#34d399",
              marginBottom: 12,
              display: "flex",
              alignItems: "center",
              gap: 8,
              textDecoration: "none"
            }}
          >
            <span className="cc-bolt">⚡</span> CashCall v2
          </Link>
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
          <SignOutButton />
          <hr style={{ borderColor: "#1f2937", width: "100%" }} />
          <Link className="cc-nav-link" href="/pricing">Pricing</Link>
          <Link className="cc-nav-link" href="/investors">Investors</Link>
          <Link className="cc-nav-link" href="/security">Security &amp; Isolation</Link>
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
    </>
  );
}
