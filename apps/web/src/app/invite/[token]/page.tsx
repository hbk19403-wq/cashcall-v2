"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { PAID_PLAN_CODES, PLANS, type PaidPlanCode } from "@cashcall/pricing-config";

interface InviteMeta {
  readonly email: string;
  readonly intendedRole: string;
  readonly tenantId?: string | null;
  readonly existingTenantName?: string | null;
  readonly trialDays: number;
  readonly expiresAt: string;
  readonly fullName: string;
  readonly restaurantName: string;
  readonly locationCount: number;
  readonly currentPos: string;
  readonly currentPayroll: string;
}

const TIMEZONES = [
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Phoenix",
  "Pacific/Honolulu"
] as const;

const RESTAURANT_PLANS = PAID_PLAN_CODES.filter((c) => PLANS[c].vertical === "RESTAURANT").map((code) => {
  const p = PLANS[code];
  const suffix = p.onboardingFeeWaived ? " · $0 Setup" : "";
  return {
    code,
    label: `${p.displayName} — $${p.monthlyPriceUsd}/loc/mo after free trial${suffix}`
  };
});

const HOTEL_PLANS = PAID_PLAN_CODES.filter((c) => PLANS[c].vertical === "HOTEL").map((code) => {
  const p = PLANS[code];
  const suffix = p.onboardingFeeWaived ? " · $0 Setup" : "";
  return {
    code,
    label: `${p.displayName} — $${p.monthlyPriceUsd}/property/mo after free trial${suffix}`
  };
});

export default function InviteRedeemPage() {
  const params = useParams<{ token: string }>();
  const token = typeof params?.token === "string" ? params.token : "";

  const [loading, setLoading] = useState(true);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [meta, setMeta] = useState<InviteMeta | null>(null);

  const [fullName, setFullName] = useState("");
  const [restaurantName, setRestaurantName] = useState("");
  const [locationCount, setLocationCount] = useState(1);
  const [totalRooms, setTotalRooms] = useState(60);
  const [timezone, setTimezone] = useState("America/New_York");
  const [planCode, setPlanCode] = useState<PaidPlanCode>("PRO_219_ANNUAL");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [activated, setActivated] = useState<{
    tenantSlug: string;
    role: string;
    attachedExistingTenant: boolean;
    nextRoute: string;
    trialDays: number;
    trialEndsAt: string;
    planCode: string;
    stripeCheckoutUrl: string | null;
    totpSecret: string;
    otpauthUri: string;
  } | null>(null);

  const isHotelPlan = PLANS[planCode].vertical === "HOTEL";
  const isExistingTenantInvite = Boolean(meta?.tenantId);

  useEffect(() => {
    if (!token) {
      setInviteError("Missing invite token.");
      setLoading(false);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(`/api/invites/redeem?token=${encodeURIComponent(token)}`, { cache: "no-store" });
        const data = (await res.json().catch(() => ({}))) as Partial<InviteMeta> & { message?: string; error?: string };
        if (cancelled) return;
        if (!res.ok || !data.email) {
          setInviteError(data.message ?? "This invite link is invalid or expired.");
          return;
        }
        setMeta(data as InviteMeta);
        setFullName(data.fullName ?? "");
        setRestaurantName(data.restaurantName ?? "");
        setLocationCount(data.locationCount ?? 1);
        if (
          typeof data.currentPos === "string" &&
          /(cloudbeds|opera|mews|maestro|hotel|pms)/i.test(data.currentPos)
        ) {
          setPlanCode("HOTEL_PRO_299_ANNUAL");
        }
      } catch {
        if (!cancelled) setInviteError("Could not validate your invite link.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await fetch("/api/invites/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token,
          fullName,
          restaurantName: restaurantName || meta?.existingTenantName || "Hospitality Group",
          locationCount,
          ...(isHotelPlan ? { totalRooms } : {}),
          timezone,
          planCode,
          password
        })
      });
      const data = (await res.json().catch(() => ({}))) as {
        provisioned?: boolean;
        role?: string;
        attachedExistingTenant?: boolean;
        nextRoute?: string;
        tenantSlug?: string;
        trialDays?: number;
        trialEndsAt?: string;
        planCode?: string;
        stripeCheckoutUrl?: string | null;
        totpSecret?: string;
        otpauthUri?: string;
        message?: string;
      };
      if (!res.ok || !data.provisioned) {
        setSubmitError(data.message ?? "Activation failed. Please check your password and retry.");
        return;
      }
      setActivated({
        tenantSlug: data.tenantSlug ?? "workspace",
        role: data.role ?? meta?.intendedRole ?? "OWNER",
        attachedExistingTenant: Boolean(data.attachedExistingTenant),
        nextRoute: data.nextRoute ?? "/dashboard",
        trialDays: data.trialDays ?? 30,
        trialEndsAt: data.trialEndsAt ?? "",
        planCode: data.planCode ?? planCode,
        stripeCheckoutUrl: data.stripeCheckoutUrl ?? null,
        totpSecret: data.totpSecret ?? "",
        otpauthUri: data.otpauthUri ?? ""
      });
    } catch {
      setSubmitError("Network error while provisioning your workspace.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="cc-card" style={{ maxWidth: 560, margin: "40px auto" }}>
        Verifying your private CashCall invite link...
      </div>
    );
  }

  if (inviteError || !meta) {
    return (
      <div className="cc-card" style={{ maxWidth: 560, margin: "40px auto", borderColor: "#ef4444" }}>
        <h1 style={{ marginTop: 0 }}>Invite Unavailable</h1>
        <p style={{ color: "#fca5a5" }}>{inviteError ?? "This invite link is no longer valid."}</p>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 16 }}>
          <Link href="/signup" className="cc-btn-primary">Request a Fresh 30-Day Invite</Link>
          <Link href="/login" className="cc-btn-print">Sign In</Link>
        </div>
      </div>
    );
  }

  if (activated) {
    return (
      <div className="cc-card" style={{ maxWidth: 640, margin: "24px auto", borderColor: "#10b981" }}>
        <span className="cc-badge cc-badge-ok">
          {activated.attachedExistingTenant
            ? `✓ SEAT ACTIVATED · ROLE: ${activated.role}`
            : "✓ WORKSPACE PROVISIONED · STEP 2 OF 2: ADD CARD ($0.00 TODAY)"}
        </span>
        <h1 style={{ margin: "10px 0 8px 0" }}>
          {activated.attachedExistingTenant
            ? "Save Your 2FA Key & Open Your Portal"
            : "Save Your 2FA Key & Complete Stripe Free Trial"}
        </h1>
        <p style={{ color: "#cbd5e1", lineHeight: 1.6 }}>
          {activated.attachedExistingTenant ? (
            <>
              Your account is now linked to workspace <code>{activated.tenantSlug}</code> with role{" "}
              <code>{activated.role}</code>.
            </>
          ) : (
            <>
              Your isolated workspace (<code>{activated.tenantSlug}</code>) and per-tenant AES-256
              AWS KMS key are ready with <strong>{activated.trialDays} days free ($0.00 due today)</strong>{" "}
              through <strong>{new Date(activated.trialEndsAt).toLocaleDateString()}</strong>. Cancel
              anytime in 1 click before Day {activated.trialDays} and pay $0.
            </>
          )}
        </p>

        <div style={{ background: "#0f172a", border: "1px solid #334155", borderRadius: 10, padding: 14, margin: "16px 0" }}>
          <strong style={{ color: "#34d399" }}>1. Save Your 2FA Authenticator Key (Shown Once)</strong>
          <p style={{ fontSize: 12.5, color: "#94a3b8", margin: "6px 0" }}>
            Add this key to Google Authenticator, 1Password, or Authy so future logins stay MFA-protected:
          </p>
          <div style={{ fontFamily: "monospace", fontSize: 15, fontWeight: 800, color: "#f8fafc", letterSpacing: "0.08em", wordBreak: "break-all" }}>
            {activated.totpSecret}
          </div>
        </div>

        {activated.attachedExistingTenant ? (
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            <Link
              href={activated.nextRoute}
              className="cc-btn-primary"
              style={{ display: "inline-block", padding: "12px 20px", fontWeight: 700 }}
            >
              Open Workspace ({activated.nextRoute}) →
            </Link>
          </div>
        ) : (
          <div style={{ background: "#064e3b", border: "1px solid #10b981", borderRadius: 10, padding: 14, margin: "16px 0" }}>
            <strong style={{ color: "#ecfdf5" }}>2. Securely Add Your Card via Stripe ($0.00 Charged Today)</strong>
            <p style={{ fontSize: 12.5, color: "#a7f3d0", margin: "6px 0 12px 0", lineHeight: 1.5 }}>
              Powered by Stripe PCI-DSS Checkout. Your card is never touched by CashCall servers,
              nothing is billed for {activated.trialDays} full days, and you can cancel anytime in 1
              click from Billing Settings.
            </p>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
              {activated.stripeCheckoutUrl ? (
                <a
                  href={activated.stripeCheckoutUrl}
                  className="cc-btn-primary"
                  style={{ display: "inline-block", padding: "12px 20px", fontWeight: 700 }}
                >
                  Continue to Stripe Card Setup ($0.00 Due Today) →
                </a>
              ) : (
                <Link
                  href="/settings/billing"
                  className="cc-btn-primary"
                  style={{ display: "inline-block", padding: "12px 20px", fontWeight: 700 }}
                >
                  Add Card in Billing Settings ($0.00 Due Today) →
                </Link>
              )}
              <Link href={activated.nextRoute} className="cc-btn-print" style={{ padding: "11px 16px" }}>
                Open Dashboard First
              </Link>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div style={{ maxWidth: 620, margin: "20px auto" }}>
      <span className="cc-badge cc-badge-ok">
        APPROVED INVITE · {meta.trialDays}-DAY FREE TRIAL · $0.00 DUE TODAY · CANCEL ANYTIME
      </span>
      <h1 style={{ margin: "10px 0 6px 0" }}>Activate Your CashCall Workspace</h1>
      <p style={{ color: "#94a3b8", marginTop: 0 }}>
        Invited email: <strong style={{ color: "#f8fafc" }}>{meta.email}</strong> · Role:{" "}
        <code>{meta.intendedRole}</code> · Pre-configured for <strong>{meta.currentPos}</strong> &amp;{" "}
        <strong>{meta.currentPayroll}</strong>.
      </p>

      <form className="cc-card" onSubmit={(e) => void handleActivate(e)}>
        {submitError && (
          <div style={{ background: "#7f1d1d", color: "#fecaca", padding: "10px 12px", borderRadius: 8, marginBottom: 14, fontSize: 13 }}>
            {submitError}
          </div>
        )}

        <div className="cc-grid" style={{ marginBottom: 12 }}>
          <div>
            <label htmlFor="inv-name" style={{ display: "block", fontSize: 13, marginBottom: 4, color: "#cbd5e1" }}>
              Your Full Name *
            </label>
            <input id="inv-name" className="cc-input" required value={fullName} onChange={(e) => setFullName(e.target.value)} />
          </div>
          {!isExistingTenantInvite ? (
            <div>
              <label htmlFor="inv-org" style={{ display: "block", fontSize: 13, marginBottom: 4, color: "#cbd5e1" }}>
                Restaurant, Hotel/Motel or Group Name *
              </label>
              <input id="inv-org" className="cc-input" required value={restaurantName} onChange={(e) => setRestaurantName(e.target.value)} />
            </div>
          ) : (
            <div>
              <label htmlFor="inv-org-readonly" style={{ display: "block", fontSize: 13, marginBottom: 4, color: "#cbd5e1" }}>
                Organization (Assigned)
              </label>
              <input id="inv-org-readonly" className="cc-input" disabled value={meta.existingTenantName ?? restaurantName} />
            </div>
          )}
        </div>

        {!isExistingTenantInvite && (
          <>
            <div className="cc-grid" style={{ marginBottom: 12 }}>
              <div>
                <label htmlFor="inv-locs" style={{ display: "block", fontSize: 13, marginBottom: 4, color: "#cbd5e1" }}>
                  {isHotelPlan ? "Number of Hotel / Motel Properties *" : "Number of Locations *"}
                </label>
                <input
                  id="inv-locs"
                  type="number"
                  min={1}
                  max={500}
                  className="cc-input"
                  required
                  value={locationCount}
                  onChange={(e) => setLocationCount(Number(e.target.value))}
                />
              </div>
              {isHotelPlan && (
                <div>
                  <label htmlFor="inv-rooms" style={{ display: "block", fontSize: 13, marginBottom: 4, color: "#cbd5e1" }}>
                    Rooms / Keys per Property *
                  </label>
                  <input
                    id="inv-rooms"
                    type="number"
                    min={1}
                    max={2000}
                    className="cc-input"
                    required
                    value={totalRooms}
                    onChange={(e) => setTotalRooms(Number(e.target.value))}
                  />
                </div>
              )}
              <div>
                <label htmlFor="inv-tz" style={{ display: "block", fontSize: 13, marginBottom: 4, color: "#cbd5e1" }}>
                  Local Timezone (for 6:00 AM Digest) *
                </label>
                <select id="inv-tz" className="cc-select" value={timezone} onChange={(e) => setTimezone(e.target.value)}>
                  {TIMEZONES.map((tz) => (
                    <option key={tz} value={tz}>{tz}</option>
                  ))}
                </select>
              </div>
            </div>

            <div style={{ marginBottom: 12 }}>
              <label htmlFor="inv-plan" style={{ display: "block", fontSize: 13, marginBottom: 4, color: "#cbd5e1" }}>
                Post-Trial Plan — Restaurants or Hotels &amp; Motels (Charged Only After Day {meta.trialDays}) *
              </label>
              <select
                id="inv-plan"
                className="cc-select"
                value={planCode}
                onChange={(e) => setPlanCode(e.target.value as PaidPlanCode)}
              >
                <optgroup label="Restaurants &amp; Multi-Unit Groups">
                  {RESTAURANT_PLANS.map((p) => (
                    <option key={p.code} value={p.code}>{p.label}</option>
                  ))}
                </optgroup>
                <optgroup label="Hotels &amp; Motels (20–150 Keys)">
                  {HOTEL_PLANS.map((p) => (
                    <option key={p.code} value={p.code}>{p.label}</option>
                  ))}
                </optgroup>
              </select>
            </div>
          </>
        )}

        <div style={{ marginBottom: 16 }}>
          <label htmlFor="inv-pass" style={{ display: "block", fontSize: 13, marginBottom: 4, color: "#cbd5e1" }}>
            Create Strong Password (12+ characters) *
          </label>
          <input
            id="inv-pass"
            type="password"
            minLength={12}
            required
            className="cc-input"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Use a 12+ character passphrase"
          />
        </div>

        <button type="submit" className="cc-btn-primary" disabled={submitting} style={{ width: "100%", padding: "12px 16px" }}>
          {submitting
            ? "Activating Workspace..."
            : isExistingTenantInvite
              ? `Activate ${meta.intendedRole} Access →`
              : `Continue to Stripe Card Setup ($0.00 Due Today) →`}
        </button>

        <p style={{ fontSize: 12, color: "#94a3b8", marginTop: 10, marginBottom: 0, textAlign: "center" }}>
          🔒 Card verified securely via Stripe · $0.00 charged for {meta.trialDays} days · Cancel anytime with 1 click
        </p>
      </form>
    </div>
  );
}
