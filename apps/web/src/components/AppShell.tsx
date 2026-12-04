"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { SignOutButton } from "./SignOutButton";

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isLanding = pathname === "/";
  const isAdmin = pathname === "/admin" || pathname.startsWith("/admin/");

  if (isLanding) {
    return <div className="cc-landing-root">{children}</div>;
  }

  if (isAdmin) {
    return (
      <>
        <div className="cc-shell">
          <aside className="cc-sidebar" aria-label="Super-Admin Navigation">
            <Link
              href="/admin"
              style={{
                fontWeight: 800,
                fontSize: 18,
                color: "#34d399",
                marginBottom: 4,
                display: "flex",
                alignItems: "center",
                gap: 8,
                textDecoration: "none"
              }}
            >
              <img
                src="/cashcall-logo.png"
                alt="CashCall logo"
                width={26}
                height={26}
                style={{ borderRadius: 6, display: "block" }}
              />
              CashCall Admin
            </Link>
            <div style={{ fontSize: 11, color: "#94a3b8", marginBottom: 12, paddingLeft: 4 }}>
              Super-Admin Control Plane
            </div>
            <Link className="cc-nav-link" href="/admin">Platform Command Home</Link>
            <Link className="cc-nav-link" href="/admin?tab=subscriptions">Subscribed Clients</Link>
            <Link className="cc-nav-link" href="/admin?tab=finance">Payments, AR &amp; AP</Link>
            <Link className="cc-nav-link" href="/admin?tab=invites">Trial &amp; Audit Leads</Link>
            <Link className="cc-nav-link" href="/admin?tab=crm">Sales CRM (40 Targets)</Link>
            <Link className="cc-nav-link" href="/admin?tab=telemetry">Usage &amp; OCR Telemetry</Link>
            <Link className="cc-nav-link" href="/admin?tab=users">Users &amp; Security</Link>
            <Link className="cc-nav-link" href="/admin?tab=health">System Health &amp; Audits</Link>
            <hr style={{ borderColor: "#1f2937", width: "100%" }} />
            <div style={{ fontSize: 11, color: "#64748b", paddingLeft: 4, marginBottom: 4 }}>
              Operator Preview
            </div>
            <Link className="cc-nav-link" href="/dashboard">HBK Operator Canary →</Link>
            <Link className="cc-nav-link" href="/sandbox">Public Sandbox</Link>
            <Link className="cc-nav-link" href="/">Public Landing Page</Link>
            <SignOutButton />
          </aside>
          <main className="cc-main">{children}</main>
        </div>
        <nav className="cc-mobile-nav" aria-label="Admin Mobile Navigation">
          <Link href="/admin">Overview</Link>
          <Link href="/admin?tab=subscriptions">Clients</Link>
          <Link href="/admin?tab=finance">AR &amp; AP</Link>
          <Link href="/admin?tab=invites">Invites</Link>
          <Link href="/dashboard">Operator</Link>
        </nav>
      </>
    );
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
            <img
              src="/cashcall-logo.png"
              alt="CashCall logo"
              width={26}
              height={26}
              style={{ borderRadius: 6, display: "block" }}
            />
            CashCall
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
