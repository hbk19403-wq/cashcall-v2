"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";

const POS_OPTIONS = [
  "Toast",
  "Clover",
  "Square",
  "Cloudbeds (Hotel PMS)",
  "Oracle OPERA (Hotel PMS)",
  "Mews / Maestro (Hotel PMS)",
  "Other"
] as const;
const PAYROLL_OPTIONS = ["ADP", "Gusto", "QuickBooks Payroll", "Paychex", "Other"] as const;

export default function RequestTrialPage() {
  const [fullName, setFullName] = useState("");
  const [workEmail, setWorkEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [restaurantName, setRestaurantName] = useState("");
  const [locationCount, setLocationCount] = useState(1);
  const [currentPos, setCurrentPos] = useState<(typeof POS_OPTIONS)[number]>("Toast");
  const [currentPayroll, setCurrentPayroll] = useState<(typeof PAYROLL_OPTIONS)[number]>("ADP");

  useEffect(() => {
    const qs = new window.URLSearchParams(window.location.search);
    const emailParam = qs.get("email");
    const restParam = qs.get("restaurant");
    const phoneParam = qs.get("phone");
    const locsParam = qs.get("locs");
    if (emailParam) setWorkEmail(emailParam);
    if (restParam) setRestaurantName(restParam);
    if (phoneParam) setPhone(phoneParam);
    if (locsParam) {
      const n = Number(locsParam);
      if (Number.isFinite(n) && n >= 1 && n <= 500) setLocationCount(Math.round(n));
    }
  }, []);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<{
    requestId: string;
    status: string;
    message: string;
  } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/trial-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName,
          workEmail,
          phone,
          restaurantName,
          locationCount,
          currentPos,
          currentPayroll
        })
      });
      const data = (await res.json().catch(() => ({}))) as {
        requestId?: string;
        status?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        setError(data.message ?? data.error ?? "Unable to submit request.");
        return;
      }
      setConfirmed({
        requestId: data.requestId ?? "submitted",
        status: data.status ?? "PENDING",
        message: data.message ?? "Your 30-day trial request is queued for admin approval."
      });
    } catch {
      setError("Network error submitting your request. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ maxWidth: 640, margin: "0 auto" }}>
      <span className="cc-badge cc-badge-ok">INVITE-ONLY PRODUCTION ACCESS · 30-DAY FULL TRIAL</span>
      <h1 style={{ margin: "10px 0 8px 0" }}>Request 30-Day Full Trial Access</h1>
      <p style={{ color: "#94a3b8", marginTop: 0, lineHeight: 1.6 }}>
        Every CashCall subscriber (Restaurants or Hotels &amp; Motels, 20–150 keys) runs inside a
        dedicated isolated database silo with 55/55 <code>FORCE RLS</code> tables and a per-tenant
        AWS KMS key. Submit your details below—once approved, we&apos;ll email your private 72-hour
        invite link unlocking <strong>100% of Pro features for 30 days</strong> via Stripe (
        <strong>$0.00 due today</strong> · cancel anytime in 1 click).
      </p>

      {confirmed ? (
        <div className="cc-card" style={{ borderColor: "#10b981", background: "#064e3b", color: "#ecfdf5" }}>
          <h2 style={{ marginTop: 0 }}>✓ Request Received ({confirmed.status})</h2>
          <p style={{ lineHeight: 1.6 }}>{confirmed.message}</p>
          <p style={{ fontSize: 12, color: "#a7f3d0" }}>
            Reference ID: <code>{confirmed.requestId}</code>
          </p>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 16 }}>
            <Link href="/sandbox" className="cc-btn-primary">
              Explore Live Sandbox While You Wait →
            </Link>
            <Link href="/" className="cc-btn-print">
              Back to CashCall
            </Link>
          </div>
        </div>
      ) : (
        <form className="cc-card" onSubmit={(e) => void handleSubmit(e)}>
          {error && (
            <div style={{ background: "#7f1d1d", color: "#fecaca", padding: "10px 12px", borderRadius: 8, marginBottom: 14, fontSize: 13 }}>
              {error}
            </div>
          )}

          <div className="cc-grid" style={{ marginBottom: 12 }}>
            <div>
              <label htmlFor="req-name" style={{ display: "block", fontSize: 13, marginBottom: 4, color: "#cbd5e1" }}>
                Full Name *
              </label>
              <input
                id="req-name"
                className="cc-input"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Jordan Patel"
              />
            </div>
            <div>
              <label htmlFor="req-email" style={{ display: "block", fontSize: 13, marginBottom: 4, color: "#cbd5e1" }}>
                Work Email *
              </label>
              <input
                id="req-email"
                type="email"
                className="cc-input"
                required
                value={workEmail}
                onChange={(e) => setWorkEmail(e.target.value)}
                placeholder="jordan@bistrogroups.com"
              />
            </div>
          </div>

          <div className="cc-grid" style={{ marginBottom: 12 }}>
            <div>
              <label htmlFor="req-phone" style={{ display: "block", fontSize: 13, marginBottom: 4, color: "#cbd5e1" }}>
                Phone / WhatsApp (for 6:00 AM Brief)
              </label>
              <input
                id="req-phone"
                className="cc-input"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+1 (404) 555-0192"
              />
            </div>
            <div>
              <label htmlFor="req-rest" style={{ display: "block", fontSize: 13, marginBottom: 4, color: "#cbd5e1" }}>
                Restaurant, Hotel/Motel or Group Name *
              </label>
              <input
                id="req-rest"
                className="cc-input"
                required
                value={restaurantName}
                onChange={(e) => setRestaurantName(e.target.value)}
                placeholder="Peachtree Kitchen Group or Oakridge Inn (80 Keys)"
              />
            </div>
          </div>

          <div className="cc-grid" style={{ marginBottom: 16 }}>
            <div>
              <label htmlFor="req-locs" style={{ display: "block", fontSize: 13, marginBottom: 4, color: "#cbd5e1" }}>
                Number of Locations / Properties *
              </label>
              <input
                id="req-locs"
                type="number"
                min={1}
                max={500}
                className="cc-input"
                required
                value={locationCount}
                onChange={(e) => setLocationCount(Number(e.target.value))}
              />
            </div>
            <div>
              <label htmlFor="req-pos" style={{ display: "block", fontSize: 13, marginBottom: 4, color: "#cbd5e1" }}>
                Current POS / Hotel PMS *
              </label>
              <select
                id="req-pos"
                className="cc-select"
                value={currentPos}
                onChange={(e) => setCurrentPos(e.target.value as (typeof POS_OPTIONS)[number])}
              >
                {POS_OPTIONS.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="req-pay" style={{ display: "block", fontSize: 13, marginBottom: 4, color: "#cbd5e1" }}>
                Current Payroll *
              </label>
              <select
                id="req-pay"
                className="cc-select"
                value={currentPayroll}
                onChange={(e) => setCurrentPayroll(e.target.value as (typeof PAYROLL_OPTIONS)[number])}
              >
                {PAYROLL_OPTIONS.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </div>
          </div>

          <button type="submit" className="cc-btn-primary" disabled={submitting} style={{ width: "100%", padding: "12px 16px" }}>
            {submitting ? "Submitting Request..." : "Request 30-Day Full Trial Access →"}
          </button>

          <p style={{ fontSize: 12, color: "#94a3b8", marginTop: 12, marginBottom: 0, textAlign: "center" }}>
            Want to see it immediately without waiting?{" "}
            <Link href="/sandbox">Launch the Read-Only Interactive Sandbox</Link> · Already invited?{" "}
            <Link href="/login">Sign in</Link>
          </p>
        </form>
      )}
    </div>
  );
}
