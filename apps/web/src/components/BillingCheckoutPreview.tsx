"use client";

import React, { useCallback, useEffect, useState } from "react";

interface SubscriptionView {
  readonly stripeConfigured: boolean;
  readonly stripeMode: "live" | "test" | "unconfigured";
  readonly tenantName: string;
  readonly tenantSlug: string;
  readonly tenantStatus: string;
  readonly planCode: string;
  readonly planDisplayName: string;
  readonly pendingPlanCode: string;
  readonly pendingPlanDisplayName: string;
  readonly pendingMonthlyUsdPerLocation: number;
  readonly billingInterval: string;
  readonly licensedLocations: number;
  readonly ocrMonthlyAllowance: number;
  readonly stripeCustomerId: string | null;
  readonly stripeSubscriptionId: string | null;
  readonly stripeStatus: string;
  readonly hasPaymentMethod: boolean;
  readonly cardBrand: string | null;
  readonly cardLast4: string | null;
  readonly isTrial: boolean;
  readonly daysRemaining: number | null;
  readonly trialEndsAt: string | null;
  readonly currentPeriodEnd: string | null;
  readonly cancelAtPeriodEnd: boolean;
  readonly canceledAt: string | null;
  readonly canManageBilling: boolean;
}

const PLAN_OPTIONS = [
  { code: "CORE_149_ANNUAL", label: "Core — $149/loc/mo (Annual, Onboarding Waived)" },
  { code: "CORE_169_M2M", label: "Core — $169/loc/mo (Month-to-Month)" },
  { code: "PRO_219_ANNUAL", label: "Pro — $219/loc/mo (Annual, Onboarding Waived)" },
  { code: "PRO_249_M2M", label: "Pro — $249/loc/mo (Month-to-Month)" },
  { code: "CPA_119_ANNUAL", label: "CPA Partner Wholesale — $119/loc/mo (Annual)" },
  { code: "CPA_139_M2M", label: "CPA Partner Wholesale — $139/loc/mo (M2M)" }
] as const;

export function BillingCheckoutPreview() {
  const [sub, setSub] = useState<SubscriptionView | null>(null);
  const [loading, setLoading] = useState(true);
  const [planCode, setPlanCode] = useState("PRO_219_ANNUAL");
  const [locations, setLocations] = useState("1");
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "warn" | "err"; text: string } | null>(null);
  const [previewSummary, setPreviewSummary] = useState<string>("");
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);

  const loadSubscription = useCallback(async () => {
    try {
      const res = await fetch("/api/billing/subscription", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as SubscriptionView;
      setSub(data);
      if (data.pendingPlanCode && PLAN_OPTIONS.some((p) => p.code === data.pendingPlanCode)) {
        setPlanCode(data.pendingPlanCode);
      }
      setLocations(String(data.licensedLocations || 1));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void (async () => {
      const params = new window.URLSearchParams(window.location.search);
      const checkoutState = params.get("checkout");
      const sessionId = params.get("session_id");

      if (checkoutState === "success" && sessionId && sessionId.startsWith("cs_")) {
        setBusyAction("verify");
        try {
          const vRes = await fetch("/api/billing/verify-session", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ sessionId })
          });
          const vData = (await vRes.json().catch(() => ({}))) as {
            verified?: boolean;
            cardBrand?: string | null;
            cardLast4?: string | null;
            trialEndsAt?: string | null;
            message?: string;
          };
          if (vRes.ok && vData.verified) {
            const cardText =
              vData.cardBrand && vData.cardLast4
                ? ` (${vData.cardBrand.toUpperCase()} •••• ${vData.cardLast4} saved securely via Stripe)`
                : "";
            setNotice({
              kind: "ok",
              text: `✓ Free Trial Payment Method Confirmed${cardText}. $0.00 charged today — cancel anytime in 1 click before ${vData.trialEndsAt ? new Date(vData.trialEndsAt).toLocaleDateString() : "Day 30"}.`
            });
          } else {
            setNotice({
              kind: "warn",
              text: vData.message ?? "Stripe checkout returned — syncing your subscription status..."
            });
          }
          // Clean query string without page reload
          window.history.replaceState({}, "", "/settings/billing");
        } finally {
          setBusyAction(null);
        }
      } else if (checkoutState === "canceled") {
        setNotice({
          kind: "warn",
          text: "Stripe card setup was canceled — nothing was charged. You can add a card anytime below."
        });
        window.history.replaceState({}, "", "/settings/billing");
      }

      await loadSubscription();
    })();
  }, [loadSubscription]);

  async function handleStartStripeCheckout(e: React.FormEvent) {
    e.preventDefault();
    setBusyAction("checkout");
    setNotice(null);
    try {
      const res = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          planCode,
          locationCount: Math.max(1, Number(locations) || 1),
          includeTrial: !sub?.stripeSubscriptionId
        })
      });
      const data = (await res.json().catch(() => ({}))) as {
        checkoutUrl?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok || !data.checkoutUrl) {
        setNotice({
          kind: "err",
          text: data.message ?? data.error ?? "Unable to launch Stripe Checkout."
        });
        return;
      }
      window.location.href = data.checkoutUrl;
    } catch {
      setNotice({ kind: "err", text: "Network error launching Stripe Checkout." });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleOpenBillingPortal() {
    setBusyAction("portal");
    setNotice(null);
    try {
      const res = await fetch("/api/billing/portal", { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { portalUrl?: string; message?: string; error?: string };
      if (!res.ok || !data.portalUrl) {
        setNotice({ kind: "err", text: data.message ?? data.error ?? "Could not open Stripe Billing Portal." });
        return;
      }
      window.location.href = data.portalUrl;
    } catch {
      setNotice({ kind: "err", text: "Network error opening Stripe Billing Portal." });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCancelOrResume(action: "CANCEL_AT_PERIOD_END" | "RESUME" | "CANCEL_IMMEDIATELY") {
    setBusyAction(action);
    setNotice(null);
    try {
      const res = await fetch("/api/billing/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action })
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string; error?: string };
      if (!res.ok || !data.ok) {
        setNotice({ kind: "err", text: data.message ?? data.error ?? "Could not update cancellation status." });
        return;
      }
      setConfirmCancelOpen(false);
      setNotice({ kind: action === "RESUME" ? "ok" : "warn", text: data.message ?? "Subscription updated." });
      await loadSubscription();
    } catch {
      setNotice({ kind: "err", text: "Network error updating subscription status." });
    } finally {
      setBusyAction(null);
    }
  }

  async function handlePreviewPrice() {
    const res = await fetch("/api/billing/checkout-preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ planCode, locationCount: Math.max(1, Number(locations) || 1) })
    });
    const data = await res.json().catch(() => ({}));
    setPreviewSummary(JSON.stringify(data, null, 2));
  }

  const cardText =
    sub?.cardBrand && sub?.cardLast4
      ? `${sub.cardBrand.toUpperCase()} •••• ${sub.cardLast4}`
      : sub?.hasPaymentMethod
        ? "Card Saved on Stripe"
        : "No Card Attached Yet";

  return (
    <div>
      {notice && (
        <div
          className="cc-card"
          style={{
            borderColor: notice.kind === "ok" ? "#10b981" : notice.kind === "warn" ? "#f59e0b" : "#ef4444",
            background: notice.kind === "ok" ? "#064e3b" : notice.kind === "warn" ? "#451a03" : "#450a0a",
            color: "#f8fafc",
            marginBottom: 16
          }}
        >
          {notice.text}
        </div>
      )}

      {/* LIVE SUBSCRIPTION & CARD-ON-FILE STATUS CARD */}
      <section className="cc-card" style={{ marginBottom: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
          <div>
            <span className={sub?.cancelAtPeriodEnd || sub?.stripeStatus === "canceled" ? "cc-badge cc-badge-warn" : "cc-badge cc-badge-ok"}>
              {loading
                ? "LOADING STRIPE STATUS..."
                : sub?.stripeStatus === "canceled"
                  ? "CANCELED · VAULT PRESERVED"
                  : sub?.cancelAtPeriodEnd
                    ? "CANCELING AT PERIOD END · $0 FUTURE CHARGE"
                    : sub?.isTrial
                      ? `30-DAY FREE TRIAL · ${sub.daysRemaining ?? 30} DAYS LEFT · $0 DUE TODAY`
                      : `ACTIVE SUBSCRIPTION · ${sub?.stripeStatus?.toUpperCase() ?? "ACTIVE"}`}
            </span>
            <h2 style={{ margin: "8px 0 4px 0" }}>
              {sub ? `${sub.tenantName} — ${sub.planDisplayName}` : "Stripe Subscription Status"}
            </h2>
            <p style={{ margin: 0, fontSize: 13, color: "#94a3b8" }}>
              {sub
                ? `${sub.licensedLocations} licensed ${sub.licensedLocations === 1 ? "location" : "locations"} · ${sub.ocrMonthlyAllowance.toLocaleString()} OCR invoices/mo · Post-trial tier: ${sub.pendingPlanDisplayName} ($${sub.pendingMonthlyUsdPerLocation}/loc/mo)`
                : "Checking live Stripe billing state..."}
            </p>
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {sub?.stripeCustomerId && (
              <button
                type="button"
                className="cc-btn-print"
                disabled={busyAction !== null}
                onClick={() => void handleOpenBillingPortal()}
              >
                {busyAction === "portal" ? "Opening Stripe..." : "Manage Card & Invoices (Stripe Portal)"}
              </button>
            )}
            {sub?.canManageBilling && sub.stripeStatus !== "canceled" && (
              sub.cancelAtPeriodEnd ? (
                <button
                  type="button"
                  className="cc-btn-primary"
                  disabled={busyAction !== null}
                  onClick={() => void handleCancelOrResume("RESUME")}
                >
                  {busyAction === "RESUME" ? "Resuming..." : "Resume Subscription →"}
                </button>
              ) : (
                <button
                  type="button"
                  className="cc-btn-print"
                  style={{ borderColor: "#ef4444", color: "#fca5a5" }}
                  disabled={busyAction !== null}
                  onClick={() => setConfirmCancelOpen((v) => !v)}
                >
                  Cancel Anytime
                </button>
              )
            )}
          </div>
        </div>

        {sub && (
          <div className="cc-grid" style={{ marginTop: 14, marginBottom: 0 }}>
            <div style={{ background: "#0f172a", border: "1px solid #1e293b", borderRadius: 8, padding: 12 }}>
              <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Payment Method (Stripe PCI-DSS)</div>
              <strong style={{ fontSize: 15, color: sub.hasPaymentMethod ? "#34d399" : "#fde68a" }}>
                {cardText}
              </strong>
            </div>
            <div style={{ background: "#0f172a", border: "1px solid #1e293b", borderRadius: 8, padding: 12 }}>
              <div style={{ fontSize: 11.5, color: "#94a3b8" }}>
                {sub.isTrial ? "Free Trial Ends (First Charge Date)" : "Next Billing Date"}
              </div>
              <strong style={{ fontSize: 15 }}>
                {sub.cancelAtPeriodEnd
                  ? "$0.00 — Canceled (No Renewal)"
                  : sub.trialEndsAt && sub.isTrial
                    ? new Date(sub.trialEndsAt).toLocaleDateString()
                    : sub.currentPeriodEnd
                      ? new Date(sub.currentPeriodEnd).toLocaleDateString()
                      : "Pending Card Setup"}
              </strong>
            </div>
            <div style={{ background: "#0f172a", border: "1px solid #1e293b", borderRadius: 8, padding: 12 }}>
              <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Stripe Gateway Mode</div>
              <strong style={{ fontSize: 15, color: sub.stripeConfigured ? "#34d399" : "#fca5a5" }}>
                {sub.stripeConfigured
                  ? `Connected (${sub.stripeMode === "live" ? "Live Mode" : "Test Mode"})`
                  : "Not Configured"}
              </strong>
            </div>
          </div>
        )}

        {/* 1-CLICK CANCEL ANYTIME CONFIRMATION DRAWER */}
        {confirmCancelOpen && sub && !sub.cancelAtPeriodEnd && (
          <div
            style={{
              marginTop: 14,
              padding: 14,
              borderRadius: 10,
              background: "#450a0a",
              border: "1px solid #ef4444"
            }}
          >
            <strong style={{ color: "#fecaca" }}>Cancel Your Subscription Anytime — Zero Friction</strong>
            <p style={{ fontSize: 13, color: "#fee2e2", margin: "6px 0 12px 0", lineHeight: 1.5 }}>
              Choosing <strong>Cancel at Period End</strong> immediately stops all future Stripe
              charges ($0.00 billed at trial end) while keeping 100% of your CashCall access active
              until{" "}
              <strong>
                {sub.trialEndsAt && sub.isTrial
                  ? new Date(sub.trialEndsAt).toLocaleDateString()
                  : sub.currentPeriodEnd
                    ? new Date(sub.currentPeriodEnd).toLocaleDateString()
                    : "the end of your billing period"}
              </strong>
              . All Document Vault files and historical reports stay preserved.
            </p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                className="cc-btn-primary"
                style={{ background: "#dc2626", borderColor: "#ef4444" }}
                disabled={busyAction !== null}
                onClick={() => void handleCancelOrResume("CANCEL_AT_PERIOD_END")}
              >
                {busyAction === "CANCEL_AT_PERIOD_END"
                  ? "Canceling on Stripe..."
                  : "Confirm Cancel ($0 Future Charge)"}
              </button>
              <button
                type="button"
                className="cc-btn-print"
                disabled={busyAction !== null}
                onClick={() => setConfirmCancelOpen(false)}
              >
                Keep My Subscription
              </button>
            </div>
          </div>
        )}
      </section>

      {/* STRIPE CHECKOUT PLAN SELECTOR & CARD CAPTURE */}
      <form onSubmit={(e) => void handleStartStripeCheckout(e)} className="cc-card">
        <h2 style={{ marginTop: 0 }}>
          {sub?.hasPaymentMethod
            ? "Upgrade Plan or Add Locations via Stripe"
            : "Start 30-Day Free Trial — Add Credit Card via Stripe ($0.00 Due Today)"}
        </h2>
        <p style={{ fontSize: 13, color: "#94a3b8", marginTop: 0 }}>
          Credit card details are collected securely on Stripe&apos;s PCI-DSS Level 1 Checkout.{" "}
          <strong>$0.00 is charged today</strong> during your 30-day free trial—cancel anytime in 1
          click above and pay nothing.
        </p>

        <div className="cc-grid">
          <label>
            <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 4 }}>
              Plan Tier (POS, Payroll, OCR &amp; 6:00 AM Brief Always Included)
            </div>
            <select className="cc-select" value={planCode} onChange={(e) => setPlanCode(e.target.value)}>
              {PLAN_OPTIONS.map((p) => (
                <option key={p.code} value={p.code}>{p.label}</option>
              ))}
            </select>
          </label>
          <label>
            <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 4 }}>Rooftops (Locations)</div>
            <input
              className="cc-input"
              type="number"
              min={1}
              max={500}
              value={locations}
              onChange={(e) => setLocations(e.target.value)}
            />
          </label>
        </div>

        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          <button
            type="submit"
            className="cc-btn-primary"
            disabled={busyAction !== null || (sub !== null && !sub.stripeConfigured)}
            style={{ padding: "11px 18px" }}
          >
            {busyAction === "checkout"
              ? "Redirecting to Stripe Checkout..."
              : sub?.hasPaymentMethod
                ? "Update Plan via Stripe Checkout →"
                : "Add Card & Start 30-Day Free Trial ($0 Today) →"}
          </button>
          <button
            type="button"
            className="cc-btn-print"
            onClick={() => void handlePreviewPrice()}
          >
            Preview Pricing Breakdown
          </button>
        </div>

        {previewSummary && (
          <pre style={{ marginTop: 12, padding: 10, background: "#0f172a", borderRadius: 8, overflowX: "auto", fontSize: 12 }}>
            {previewSummary}
          </pre>
        )}
      </form>
    </div>
  );
}
