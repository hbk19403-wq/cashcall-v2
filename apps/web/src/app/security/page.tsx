import React from "react";
import { SupportAccessControl } from "../../components/SupportAccessControl";

/**
 * Honest, SOC 2-Aligned Security Architecture Page (Resolves AUD-001, AUD-002, AUD-010, AUD-011, AUD-013, AUD-014).
 * Explicitly removes all false client-side zero-knowledge encryption and "no admin view" claims.
 */
export default function SecurityPage() {
  return (
    <div>
      <h1>Security, Tenant Isolation &amp; Support Governance</h1>
      <section className="cc-card">
        <h2 style={{ marginTop: 0 }}>5-Layer Micro-SaaS Isolation</h2>
        <ul style={{ color: "#cbd5e1", lineHeight: 1.7 }}>
          <li>
            <strong>Dedicated Subdomain &amp; Host-Pinned Cookies:</strong> Every subscriber operates
            on <code>&lt;slug&gt;.app.cashcall.io</code> with <code>__Host-</code> HttpOnly, Secure,
            SameSite=Lax cookies and strict nonce-based Content-Security-Policy.
          </li>
          <li>
            <strong>Database-per-Subscriber Silos:</strong> Each subscribing organization receives an
            isolated Neon Postgres project plus intra-tenant Row-Level Security for role/location scoping.
          </li>
          <li>
            <strong>Transport &amp; Envelope Encryption at Rest:</strong> All traffic uses TLS 1.3.
            OAuth refresh tokens, SFTP credentials, and database URLs are encrypted server-side using
            per-tenant AWS KMS Data Encryption Keys bound to <code>EncryptionContext&#123;tenant_id&#125;</code>.
            Server-side encryption enables automated invoice OCR, QuickBooks sync, and 7:00 AM WhatsApp briefs.
          </li>
          <li>
            <strong>Private STS Document Vault:</strong> Invoice PDFs and receipts reside in a private
            S3 SSE-KMS bucket accessed exclusively via 900-second AWS STS inline session policies scoped
            to <code>tenants/&lt;tenant_id&gt;/*</code>.
          </li>
          <li>
            <strong>Consent-Gated Support Access:</strong> Internal staff cannot access customer
            dashboards by default. Owners may grant time-boxed, read-only 2-hour support access below,
            logged immutably in your tenant security audit trail.
          </li>
        </ul>
        <SupportAccessControl />
      </section>
    </div>
  );
}
