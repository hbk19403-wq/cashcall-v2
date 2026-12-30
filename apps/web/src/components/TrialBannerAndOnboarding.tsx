"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";

interface TrialStatusPayload {
  readonly tenantName: string;
  readonly tenantSlug: string;
  readonly vertical?: "HOTEL" | "RESTAURANT";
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
    readonly pmsConnected?: boolean;
    readonly salesOrAuditConnected?: boolean;
    readonly payrollConnected: boolean;
    readonly firstInvoiceUploaded: boolean;
    readonly digestEnabled: boolean;
    readonly completedSteps?: number;
    readonly totalSteps?: number;
  };
}

export function TrialBannerAndOnboarding() {
  const [status, setStatus] = useState<TrialStatusPayload | null>(null);
  const [dismissed, setDismissed] = useState(false);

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

  const isHotel = status.vertical === "HOTEL";
  const step1Done = Boolean(status.onboarding.salesOrAuditConnected ?? status.onboarding.posConnected);
  const step2Done = Boolean(status.onboarding.firstInvoiceUploaded);
  const step3Done = Boolean(status.onboarding.digestEnabled);
  const completedSteps = (step1Done ? 1 : 0) + (step2Done ? 1 : 0) + (step3Done ? 1 : 0);
  const progressPct = Math.round((completedSteps / 3) * 100);
  const showChecklist = !dismissed && (!status.isCanaryHbk || completedSteps < 3);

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
        <div className="cc-card" style={{ borderColor: completedSteps === 3 ? "#10b981" : "#334155" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 10, marginBottom: 10 }}>
            <div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <span className="cc-badge cc-badge-ok">GO LIVE IN &lt;15 MINUTES · {completedSteps}/3 COMPLETE</span>
                {status.isTrial && (
                  <span className="cc-badge">FIRST 50 FOUNDING LOCATIONS · $0 SETUP FEE</span>
                )}
              </div>
              <h2 style={{ margin: "6px 0 2px 0", fontSize: 18 }}>
                {completedSteps === 3
                  ? `You're Live for Tomorrow's 6:00 AM Brief (${status.tenantName})`
                  : `Activate Your 6:00 AM WhatsApp Margin Brief (${status.tenantName})`}
              </h2>
              <p style={{ margin: 0, fontSize: 12.5, color: "#94a3b8" }}>
                {isHotel
                  ? "Drop 1 night-audit export, snap 1 vendor or utility bill, and confirm your WhatsApp number — zero spreadsheets."
                  : "Connect POS (or drop daily sales), snap 1 vendor invoice photo, and confirm your WhatsApp number — zero spreadsheets."}
              </p>
            </div>
            <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
              <Link href={isHotel ? "/settings/integrations" : "/dashboard/hotel"} style={{ fontSize: 12.5, color: "#93c5fd" }}>
                {isHotel ? "Restaurant POS / Accounting →" : "Hotel / Motel? Upload Night Audit →"}
              </Link>
              <button
                type="button"
                className="cc-btn-print"
                style={{ fontSize: 12, padding: "5px 10px" }}
                onClick={() => setDismissed(true)}
              >
                Hide
              </button>
            </div>
          </div>

          <div style={{ height: 6, background: "#1e293b", borderRadius: 4, marginBottom: 12, overflow: "hidden" }}>
            <div
              style={{
                width: `${progressPct}%`,
                height: "100%",
                background: completedSteps === 3 ? "#10b981" : "#34d399",
                transition: "width 200ms ease"
              }}
            />
          </div>

          <div className="cc-grid" style={{ marginBottom: 0 }}>
            <div style={{ background: "#0f172a", border: `1px solid ${step1Done ? "#10b981" : "#1f2937"}`, borderRadius: 10, padding: 14 }}>
              <div style={{ fontSize: 12, color: step1Done ? "#34d399" : "#fbbf24", fontWeight: 700 }}>
                {step1Done ? "✓ STEP 1 COMPLETE" : "STEP 1 · 4 MIN"}
              </div>
              <strong style={{ display: "block", margin: "4px 0" }}>
                {isHotel ? "Drop Yesterday's Night Audit" : "Connect POS or Daily Sales"}
              </strong>
              <p style={{ margin: "0 0 10px 0", fontSize: 12.5, color: "#94a3b8" }}>
                {isHotel
                  ? "Opera, Cloudbeds, Choice, Wyndham, or Maestro PDF/CSV — computes Occupancy, ADR & RevPAR automatically."
                  : "Square 1-click OAuth, Toast daily email, Clover, or CSV — strips tax, tips & 3PD fees automatically."}
              </p>
              <Link href={isHotel ? "/dashboard/hotel" : "/settings/integrations"} className="cc-btn-primary" style={{ fontSize: 12 }}>
                {isHotel ? "Upload Night Audit →" : "Connect POS →"}
              </Link>
            </div>

            <div style={{ background: "#0f172a", border: `1px solid ${step2Done ? "#10b981" : "#1f2937"}`, borderRadius: 10, padding: 14 }}>
              <div style={{ fontSize: 12, color: step2Done ? "#34d399" : "#fbbf24", fontWeight: 700 }}>
                {step2Done ? "✓ STEP 2 COMPLETE" : "STEP 2 · 1 MIN"}
              </div>
              <strong style={{ display: "block", margin: "4px 0" }}>Snap 1 Vendor or Utility Invoice</strong>
              <p style={{ margin: "0 0 10px 0", fontSize: 12.5, color: "#94a3b8" }}>
                {isHotel
                  ? "HD Supply, Guest Supply, Sysco, laundry, or electric/water bill — checks arithmetic & utility CPOR leaks."
                  : "Sysco, US Foods, Restaurant Depot, or Costco — catches chicken/oil price hikes & short-ships in 60s."}
              </p>
              <Link href="/dashboard/invoices?firstScan=1" className="cc-btn-primary" style={{ fontSize: 12 }}>
                Snap First Invoice →
              </Link>
            </div>

            <div style={{ background: "#0f172a", border: `1px solid ${step3Done ? "#10b981" : "#1f2937"}`, borderRadius: 10, padding: 14 }}>
              <div style={{ fontSize: 12, color: step3Done ? "#34d399" : "#fbbf24", fontWeight: 700 }}>
                {step3Done ? "✓ STEP 3 COMPLETE" : "STEP 3 · 1 MIN"}
              </div>
              <strong style={{ display: "block", margin: "4px 0" }}>Turn On 6:00 AM WhatsApp Brief</strong>
              <p style={{ margin: "0 0 10px 0", fontSize: 12.5, color: "#94a3b8" }}>
                Confirm your WhatsApp/SMS number &amp; local timezone so yesterday&apos;s dollar leaks land before coffee.
              </p>
              <Link href="/settings/notifications" className="cc-btn-primary" style={{ fontSize: 12 }}>
                Confirm 6:00 AM Brief →
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
