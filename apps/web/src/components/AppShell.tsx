"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { SignOutButton } from "./SignOutButton";

export function AppShell({
  children,
  isAuthenticated = false
}: {
  children: React.ReactNode;
  isAuthenticated?: boolean;
}) {
  const pathname = usePathname();
  const [moreOpen, setMoreOpen] = useState<boolean>(false);
  const isLanding = pathname === "/";
  const isAdmin = pathname === "/admin" || pathname.startsWith("/admin/");
  const isGuestPublic =
    !isAuthenticated ||
    pathname === "/sandbox" ||
    pathname === "/audit-free" ||
    pathname === "/investors" ||
    pathname.startsWith("/investors/") ||
    pathname === "/partners" ||
    pathname === "/pricing" ||
    pathname === "/security" ||
    pathname === "/privacy" ||
    pathname === "/terms" ||
    pathname === "/dpa" ||
    pathname === "/login" ||
    pathname === "/signup";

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
          {isAuthenticated ? (
            <>
              <Link className="cc-nav-link" href="/dashboard">Prime Cost Command</Link>
              <Link className="cc-nav-link" href="/dashboard/hotel">Hotels &amp; Motels (Night Audit)</Link>
              <Link className="cc-nav-link" href="/dashboard/reconciliation">Payout Reconciliation (OTA &amp; 3PD)</Link>
              <Link className="cc-nav-link" href="/dashboard/rollup">Multi-Store Roll-Up</Link>
              <Link className="cc-nav-link" href="/dashboard/invoices">Invoices &amp; OCR</Link>
              <Link className="cc-nav-link" href="/dashboard/inventory">Key-Item Inventory</Link>
              <Link className="cc-nav-link" href="/dashboard/price-guard">Price Guard</Link>
              <Link className="cc-nav-link" href="/dashboard/accounting">QBO / CPA Close</Link>
              <Link className="cc-nav-link" href="/dashboard/cpa">CPA &amp; Lender Portal</Link>
              <Link className="cc-nav-link" href="/dashboard/ordering">Smart Ordering</Link>
              <Link className="cc-nav-link" href="/dashboard/gpo">Consent &amp; GPO Hooks</Link>
              <Link className="cc-nav-link" href="/dashboard/forecast">Seasonal Forecast</Link>
              <Link className="cc-nav-link" href="/dashboard/bill-pay">Payables &amp; Ledger Hooks</Link>
              <Link className="cc-nav-link" href="/dashboard/tax-docs">Sales &amp; Occupancy Tax</Link>
              <Link className="cc-nav-link" href="/sandbox">Interactive Sandbox</Link>
              <Link className="cc-nav-link" href="/settings/integrations">Integrations</Link>
              <Link className="cc-nav-link" href="/settings/notifications">WhatsApp &amp; Alerts</Link>
              <Link className="cc-nav-link" href="/settings/billing">Billing &amp; Plan</Link>
              <Link className="cc-nav-link" href="/audit-free">Free 90-Day Audit</Link>
              <SignOutButton />
            </>
          ) : (
            <>
              <Link className="cc-nav-link" href="/">Home</Link>
              <Link className="cc-nav-link" href="/sandbox">Interactive Sandbox</Link>
              <Link className="cc-nav-link" href="/pricing">Pricing (Restaurants &amp; Hotels)</Link>
              <Link className="cc-nav-link" href="/partners">CPA Partners</Link>
              <Link className="cc-nav-link" href="/audit-free">Free 90-Day Audit</Link>
              <Link className="cc-nav-link" href="/investors">Investors &amp; NDA</Link>
              <Link className="cc-nav-link" href="/security">Security &amp; Isolation</Link>
              <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10 }}>
                <Link
                  href="/signup"
                  className="cc-btn-primary"
                  style={{ textAlign: "center", textDecoration: "none", fontSize: 13 }}
                >
                  Start 30-Day Free Trial →
                </Link>
                <Link
                  href="/login"
                  className="cc-btn-print"
                  style={{ textAlign: "center", textDecoration: "none", fontSize: 13 }}
                >
                  Operator Sign In
                </Link>
              </div>
            </>
          )}
          <hr style={{ borderColor: "#1f2937", width: "100%" }} />
          {isAuthenticated ? (
            <>
              <Link className="cc-nav-link" href="/pricing">Pricing</Link>
              <Link className="cc-nav-link" href="/partners">CPA Partners</Link>
              <Link className="cc-nav-link" href="/investors">Investors</Link>
              <Link className="cc-nav-link" href="/security">Security &amp; Isolation</Link>
            </>
          ) : null}
          <Link className="cc-nav-link" href="/privacy">Privacy Policy</Link>
          <Link className="cc-nav-link" href="/terms">Terms of Service</Link>
          <Link className="cc-nav-link" href="/dpa">DPA</Link>
        </aside>
        <main className="cc-main">{children}</main>
      </div>
      {/* 5-Slot Thumb-Zone Mobile Bottom Tab Bar (CC-ARCH-MOB-001) */}
      <nav className="cc-mobile-nav" aria-label="Mobile Bottom Navigation">
        <Link
          href={isGuestPublic ? "/sandbox" : "/dashboard"}
          className={pathname === "/dashboard" || pathname === "/sandbox" ? "is-active" : ""}
        >
          <span className="cc-tab-ico" aria-hidden="true">◉</span>
          <span>{isGuestPublic ? "Sandbox" : "Today"}</span>
        </Link>
        <Link
          href={isGuestPublic ? "/pricing" : "/dashboard/price-guard"}
          className={pathname === "/dashboard/price-guard" || pathname === "/pricing" ? "is-active" : ""}
        >
          <span className="cc-tab-ico" aria-hidden="true">▤</span>
          <span>{isGuestPublic ? "Pricing" : "Costs"}</span>
        </Link>
        <Link
          href={isGuestPublic ? "/audit-free" : "/dashboard/invoices"}
          className={`cc-mobile-scan-slot${pathname === "/dashboard/invoices" || pathname === "/audit-free" ? " is-active" : ""}`}
          aria-label="Scan vendor invoice"
        >
          <span className="cc-mobile-scan-fab" aria-hidden="true">📷</span>
          <span>Scan</span>
        </Link>
        <Link
          href={isGuestPublic ? "/investors" : "/dashboard/rollup"}
          className={pathname === "/dashboard/rollup" || pathname.startsWith("/investors") ? "is-active" : ""}
        >
          <span className="cc-tab-ico" aria-hidden="true">▅</span>
          <span>{isGuestPublic ? "Investors" : "Labor"}</span>
        </Link>
        <button
          type="button"
          className={moreOpen || pathname === "/dashboard/bill-pay" || pathname === "/dashboard/gpo" ? "is-active" : ""}
          aria-expanded={moreOpen}
          aria-label="Open FinTech and More menu"
          onClick={() => setMoreOpen((v) => !v)}
        >
          <span className="cc-tab-ico" aria-hidden="true">☰</span>
          <span>FinTech</span>
        </button>
      </nav>

      {/* Thumb-Friendly Bottom Sheet Drawer (Bill Pay, GPO, Vault, Settings) */}
      {moreOpen ? (
        <div
          className="cc-mobile-sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="FinTech and More Navigation"
          onClick={() => setMoreOpen(false)}
        >
          <div className="cc-mobile-sheet" onClick={(e) => e.stopPropagation()}>
            <div style={{ width: 38, height: 4, background: "#475569", borderRadius: 99, margin: "0 auto 10px auto" }} />
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong style={{ fontSize: 16, color: "#f8fafc" }}>FinTech, Vault &amp; More</strong>
              <button
                type="button"
                aria-label="Close drawer"
                onClick={() => setMoreOpen(false)}
                style={{ minWidth: 44, minHeight: 40, borderRadius: 8, background: "#1e293b", border: "1px solid #334155", color: "#f8fafc", fontWeight: 700, cursor: "pointer" }}
              >
                ✕
              </button>
            </div>
            <div className="cc-mobile-sheet-grid">
              {isAuthenticated ? (
                <>
                  <Link className="cc-mobile-sheet-link" href="/dashboard/hotel" onClick={() => setMoreOpen(false)}>🏨 Hotel Night Audit</Link>
                  <Link className="cc-mobile-sheet-link" href="/dashboard/reconciliation" onClick={() => setMoreOpen(false)}>🔎 OTA &amp; 3PD Audit</Link>
                  <Link className="cc-mobile-sheet-link" href="/dashboard/bill-pay" onClick={() => setMoreOpen(false)}>📋 Payables &amp; Ledger</Link>
                  <Link className="cc-mobile-sheet-link" href="/dashboard/gpo" onClick={() => setMoreOpen(false)}>✅ Consent Ledger</Link>
                  <Link className="cc-mobile-sheet-link" href="/dashboard/cpa" onClick={() => setMoreOpen(false)}>📒 CPA &amp; Lender P&amp;L</Link>
                  <Link className="cc-mobile-sheet-link" href="/dashboard/tax-docs" onClick={() => setMoreOpen(false)}>🧾 Tax Exports</Link>
                  <Link className="cc-mobile-sheet-link" href="/settings/integrations" onClick={() => setMoreOpen(false)}>🔌 POS &amp; Payroll</Link>
                  <Link className="cc-mobile-sheet-link" href="/settings/notifications" onClick={() => setMoreOpen(false)}>📲 6AM Brief</Link>
                </>
              ) : (
                <>
                  <Link className="cc-mobile-sheet-link" href="/" onClick={() => setMoreOpen(false)}>⚡ Home</Link>
                  <Link className="cc-mobile-sheet-link" href="/sandbox" onClick={() => setMoreOpen(false)}>🧪 Sample Sandbox</Link>
                  <Link className="cc-mobile-sheet-link" href="/pricing" onClick={() => setMoreOpen(false)}>💵 Pricing</Link>
                  <Link className="cc-mobile-sheet-link" href="/privacy" onClick={() => setMoreOpen(false)}>🔒 Privacy Policy</Link>
                </>
              )}
              <Link className="cc-mobile-sheet-link" href="/audit-free" onClick={() => setMoreOpen(false)}>🧾 Free Audit</Link>
              <Link className="cc-mobile-sheet-link" href="/investors" onClick={() => setMoreOpen(false)}>📈 Investors &amp; NDA</Link>
              <Link className="cc-mobile-sheet-link" href="/partners" onClick={() => setMoreOpen(false)}>🤝 CPA Partners</Link>
              <Link className="cc-mobile-sheet-link" href="/security" onClick={() => setMoreOpen(false)}>🛡 Security</Link>
            </div>
            <div style={{ marginTop: 12, display: "flex", gap: 8 }}>
              <Link
                href="/login"
                onClick={() => setMoreOpen(false)}
                className="cc-btn-print"
                style={{ flex: 1, textAlign: "center", textDecoration: "none", minHeight: 44, display: "inline-flex", alignItems: "center", justifyContent: "center" }}
              >
                Sign In
              </Link>
              <Link
                href="/signup"
                onClick={() => setMoreOpen(false)}
                className="cc-btn-primary"
                style={{ flex: 1, textAlign: "center", textDecoration: "none", minHeight: 44, display: "inline-flex", alignItems: "center", justifyContent: "center" }}
              >
                30-Day Trial →
              </Link>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
