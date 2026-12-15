import React from "react";
import Link from "next/link";
import { headers } from "next/headers";
import { SupportAccessControl } from "../../components/SupportAccessControl";

/**
 * Honest, SOC 2-Aligned Security Architecture Page (Resolves AUD-001, AUD-002, AUD-010, AUD-011, AUD-013, AUD-014).
 * Explicitly avoids client-side zero-knowledge encryption and "no admin view" claims.
 */
export default async function SecurityPage() {
  const hdrs = await headers();
  const isAuthenticated = Boolean(hdrs.get("x-cc-user-id"));

  return (
    <div>
      <h1>Security, Tenant Isolation &amp; Support Governance</h1>
      <section className="cc-card">
        <h2 style={{ marginTop: 0 }}>5-Layer Hospitality Silo Isolation (Restaurants + Hotels &amp; Motels)</h2>
        <ul style={{ color: "#cbd5e1", lineHeight: 1.7 }}>
          <li>
            <strong>Private-by-Default Auth &amp; Host-Pinned Cookies:</strong> Every private route
            and API fails closed without a verified HMAC-SHA256 session stored in{" "}
            <code>__Host-</code> HttpOnly, Secure, SameSite=Lax cookies, protected by strict
            per-request nonce Content-Security-Policy and TOTP 2FA.
          </li>
          <li>
            <strong>Isolated Tenant Silos + 100% FORCE RLS (55/55 Tables):</strong> Each subscribing
            restaurant or hotel organization operates inside an isolated Neon PostgreSQL schema
            with <code>FORCE ROW LEVEL SECURITY</code> enabled across all 55 tenant tables and
            CI-verified cross-tenant zero-row isolation tests, plus strictly read-only{" "}
            <code>CPA_READONLY</code> and <code>LENDER_VIEWER</code> roles.
          </li>
          <li>
            <strong>Server-Side Envelope Encryption at Rest (AWS KMS):</strong> All traffic uses TLS
            1.3. Provider credentials, OAuth refresh tokens, and database connection metadata are
            encrypted server-side with per-organization AWS KMS Data Encryption Keys bound to{" "}
            <code>EncryptionContext&#123;tenant_id&#125;</code>. Server-side envelope encryption
            enables automated POS/PMS sync, invoice OCR, QuickBooks/Xero export, and{" "}
            <strong>6:00 AM local-time SMS &amp; WhatsApp briefs</strong>.
          </li>
          <li>
            <strong>Private STS Document Vault &amp; Hardware Mobile Keystore:</strong> Uploaded
            invoices, night-audit PDFs, and receipts live in a private S3 SSE-KMS bucket scoped via
            900-second AWS STS session policies to <code>tenants/&lt;tenant_id&gt;/*</code>. On iOS
            and Android, mobile sessions and offline invoice capture queues are protected by the
            device hardware Keychain/Keystore and OS biometric unlock.
          </li>
          <li>
            <strong>Consent-Gated Support Access &amp; Append-Only Audit Trails:</strong> Internal
            staff cannot access customer dashboards by default. Authenticated owners may grant
            time-boxed, read-only 2-hour support access below, logged immutably in the tenant
            security audit trail.
          </li>
        </ul>
        {isAuthenticated ? (
          <SupportAccessControl />
        ) : (
          <div
            style={{
              marginTop: 14,
              padding: "12px 14px",
              borderRadius: 10,
              background: "#0b1220",
              border: "1px solid #334155",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 10
            }}
          >
            <span style={{ fontSize: 13, color: "#cbd5e1" }}>
              <strong>Owner Support-Access Controls:</strong> Sign in as a tenant owner to grant or
              revoke a time-boxed 2-hour read-only support session.
            </span>
            <Link
              href="/login?next=/security"
              className="cc-btn-print"
              style={{ textDecoration: "none", fontSize: 12.5 }}
            >
              Owner Sign In →
            </Link>
          </div>
        )}
      </section>
    </div>
  );
}
