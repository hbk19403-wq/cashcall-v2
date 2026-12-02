"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";

interface TrialStatusPayload {
  readonly tenantName: string;
  readonly tenantSlug: string;
  readonly planCode: string;
  readonly pendingPlanCode: string;
  readonly licensedLocations: number;
  readonly isTrial: boolean;
  readonly isCanaryHbk: boolean;
  readonly daysRemaining: number | null;
  readonly trialEndsAt: string | null;
  readonly isExpiredReadOnly: boolean;
  readonly reminderStage: string;
  readonly stripeStatus: string;
  readonly hasPaymentMethod: boolean;
  readonly cardBrand: string | null;
  readonly cardLast4: string | null;
  readonly cancelAtPeriodEnd: boolean;
  readonly onboarding: {
    readonly posConnected: boolean;
    readonly payrollConnected: boolean;
    readonly firstInvoiceUploaded: boolean;
    readonly digestEnabled: boolean;
  };
}

export function TrialBannerAndOnboarding() {
  const [status, setStatus] = useState<TrialStatusPayload | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/trial/status", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as TrialStatusPayload;
        if (!cancelled) setStatus(data);
      } catch {
        /* non-blocking */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!status) return null;

  const showChecklist =
    !status.isCanaryHbk ||
    !status.onboarding.posConnected ||
    !status.onboarding.payrollConnected ||
    !status.onboarding.firstInvoiceUploaded;

  const cardLabel =
    status.cardBrand && status.cardLast4
      ? `${status.cardBrand.toUpperCase()} •••• ${status.cardLast4}`
      : status.hasPaymentMethod
        ? "Card on file via Stripe"
        : null;

  return (
    <div style={{ marginBottom: 16 }}>
      {status.isTrial && (
        <div
          className="cc-card"
          style={{
            marginBottom: 12,
            padding: "12px 16px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 12,
            borderColor: status.isExpiredReadOnly
              ? "#ef4444"
              : status.cancelAtPeriodEnd || (status.daysRemaining ?? 30) <= 7
                ? "#f59e0b"
                : "#10b981",
            background: status.isExpiredReadOnly
              ? "#450a0a"
              : status.cancelAtPeriodEnd || (status.daysRemaining ?? 30) <= 7
                ? "#451a03"
                : "#064e3b"
          }}
        >
          <div style={{ fontSize: 13.5, color: "#f8fafc" }}>
            {status.isExpiredReadOnly ? (
              <>
                <strong>30-Day Trial Ended (Read-Only Vault Mode):</strong> All your historical data
                and Document Vault invoices are safely preserved. Reactivate via Stripe to resume
                live POS/OCR sync and 6:00 AM briefs.
              </>
            ) : status.cancelAtPeriodEnd ? (
              <>
                <strong>Trial Canceled ($0.00 Will Be Charged):</strong> Full Pro access for{" "}
                <strong>{status.tenantName}</strong> stays active for{" "}
                <span style={{ color: "#fde68a", fontWeight: 800 }}>
                  {status.daysRemaining ?? 0} more days
                </span>{" "}
                {status.trialEndsAt ? `(until ${new Date(status.trialEndsAt).toLocaleDateString()})` : ""}.
                Resume anytime in 1 click.
              </>
            ) : (
              <>
                <strong>30-Day Full Access Trial</strong> —{" "}
                <span style={{ color: "#6ee7b7", fontWeight: 800 }}>
                  {status.daysRemaining ?? 30} days remaining
                </span>{" "}
                for <strong>{status.tenantName}</strong> ({status.licensedLocations}{" "}
                {status.licensedLocations === 1 ? "location" : "locations"}) •{" "}
                {cardLabel ? (
                  <span>
                    {cardLabel} · $0 due until{" "}
                    {status.trialEndsAt ? new Date(status.trialEndsAt).toLocaleDateString() : "Day 30"} · Cancel anytime
                  </span>
                ) : (
                  <span style={{ color: "#fde68a" }}>
                    Add card via Stripe ($0.00 due today · cancel anytime)
                  </span>
                )}
              </>
            )}
          </div>
          <Link href="/settings/billing" className="cc-btn-primary" style={{ fontSize: 12.5 }}>
            {status.isExpiredReadOnly
              ? "Reactivate via Stripe →"
              : status.cancelAtPeriodEnd
                ? "Resume Subscription →"
                : status.hasPaymentMethod
                  ? "Manage Billing / Cancel Anytime →"
                  : "Add Card on Stripe ($0 Today) →"}
          </Link>
        </div>
      )}

      {showChecklist && (
        <div className="cc-card" style={{ borderColor: "#334155" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
            <div>
              <span className="cc-badge cc-badge-ok">QUICK-START ONBOARDING · 3 STEPS</span>
              <h2 style={{ margin: "6px 0 2px 0", fontSize: 18 }}>
                Activate Your Live 6:00 AM Profit Brief ({status.tenantName})
              </h2>
            </div>
            <Link href="/settings/notifications" style={{ fontSize: 13 }}>
              Configure 6:00 AM WhatsApp / SMS →
            </Link>
          </div>

          <div className="cc-grid" style={{ marginBottom: 0 }}>
            <div style={{ background: "#0f172a", border: "1px solid #1f2937", borderRadius: 10, padding: 14 }}>
              <div style={{ fontSize: 12, color: "#34d399", fontWeight: 700 }}>
                {status.onboarding.posConnected ? "✓ STEP 1 COMPLETE" : "STEP 1 · 2 MIN"}
              </div>
              <strong style={{ display: "block", margin: "4px 0" }}>Connect POS &amp; Backfill 90 Days</strong>
              <p style={{ margin: "0 0 10px 0", fontSize: 12.5, color: "#94a3b8" }}>
                Toast, Clover, Square, or Maghil — strips tax, tips &amp; 3PD commissions automatically.
              </p>
              <Link href="/settings/integrations" className="cc-btn-primary" style={{ fontSize: 12 }}>
                Connect POS →
              </Link>
            </div>

            <div style={{ background: "#0f172a", border: "1px solid #1f2937", borderRadius: 10, padding: 14 }}>
              <div style={{ fontSize: 12, color: "#34d399", fontWeight: 700 }}>
                {status.onboarding.payrollConnected ? "✓ STEP 2 COMPLETE" : "STEP 2 · 2 MIN"}
              </div>
              <strong style={{ display: "block", margin: "4px 0" }}>Connect Payroll &amp; Overtime</strong>
              <p style={{ margin: "0 0 10px 0", fontSize: 12.5, color: "#94a3b8" }}>
                ADP, Gusto, QuickBooks Payroll, or Paychex — aligns burdened labor to daily sales.
              </p>
              <Link href="/settings/integrations" className="cc-btn-primary" style={{ fontSize: 12 }}>
                Connect Payroll →
              </Link>
            </div>

            <div style={{ background: "#0f172a", border: "1px solid #1f2937", borderRadius: 10, padding: 14 }}>
              <div style={{ fontSize: 12, color: "#34d399", fontWeight: 700 }}>
                {status.onboarding.firstInvoiceUploaded ? "✓ STEP 3 COMPLETE" : "STEP 3 · 1 MIN"}
              </div>
              <strong style={{ display: "block", margin: "4px 0" }}>Upload First Vendor Invoice</strong>
              <p style={{ margin: "0 0 10px 0", fontSize: 12.5, color: "#94a3b8" }}>
                Sysco, US Foods, Restaurant Depot, or Costco — SHA-256 vault &amp; price-creep alerts.
              </p>
              <Link href="/dashboard/invoices" className="cc-btn-primary" style={{ fontSize: 12 }}>
                Upload Invoice →
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
