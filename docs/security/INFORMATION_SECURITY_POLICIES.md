# CashCall (Revolve Informatics LLC) — Information Security Policy Suite (SOC 2 Aligned)

**Document Version:** 1.0  
**Effective Date:** December 2026  
**Owner:** Chief Executive Officer / Head of Security (Revolve Informatics LLC)  
**Review Cadence:** Annual (or upon material architectural/regulatory change)

---

## 1. Information Security Policy (`CC1`, `CC3`)
Revolve Informatics LLC (d/b/a CashCall) protects the confidentiality, integrity, and availability of customer financial, POS, hotel PMS, payroll, and invoice data across `https://cashcall.io` and companion mobile applications (`io.cashcall.app`). Security is enforced by design: private-by-default authentication, strict per-tenant database schema isolation (`55/55` tables with `FORCE ROW LEVEL SECURITY`), server-side per-organization AWS KMS envelope encryption, least-privilege role enforcement, and zero unauthorized third-party data sharing.

## 2. Logical Access Control & RBAC Policy (`CC6.1`, `CC6.2`, `CC6.3`)
- **Authentication:** Every user account requires a strong password (`>= 12` characters, hashed with `scrypt`) and mandatory RFC 6238 TOTP two-factor authentication. Sessions are HMAC-SHA256 signed, stored in `__Host-` `HttpOnly`, `Secure`, `SameSite=Lax` cookies (or hardware Android Keystore / iOS Keychain on mobile), expire automatically, and are verified against server-side revocation state in `public.auth_sessions`.
- **Least Privilege & Role Boundaries:**
  - `OWNER`: Full organization administration, billing, support-access consent, period close, and consent ledger.
  - `MULTI_UNIT_DIRECTOR`, `GM`, `CHEF`, `AP_CLERK`, `CPA_ADVISOR`: Scoped to authorized locations and operational duties; restricted financial totals are redacted automatically.
  - `CPA_READONLY`, `LENDER_VIEWER`, `VIEWER`: Strictly read-only across Edge middleware (Layer 2 barrier), API route handlers (`403 READ_ONLY_ROLE_FORBIDDEN`), and PostgreSQL `RESTRICTIVE` RLS policies.
  - Super-Admin (`/admin`): Restricted exclusively to explicitly allowlisted emails (`ADMIN_EMAIL_ALLOWLIST`) with verified MFA and database `is_super_admin = TRUE`.
- **Consent-Gated Customer Support Access:** Internal staff cannot access customer tenant data by default. Access requires an explicit, revocable, time-boxed (`<= 2` hours) grant created by an authenticated tenant `OWNER`, persisted in `public.support_access_grants` and logged immutably in `public.control_audit_events`.
- **Quarterly Access Reviews & Deprovisioning:** Production infrastructure access (GitHub, Vercel, Neon, AWS, Stripe, Twilio, Resend) is reviewed quarterly. Terminated personnel or contractors are revoked within 24 hours (immediately for involuntary termination).

## 3. Cryptography & Key Management Policy (`CC6.6`, `CC6.7`)
- **In Transit:** All external web, API, webhook, and mobile traffic enforces HTTPS / TLS 1.2+ (TLS 1.3 preferred) with HSTS (`max-age=63072000; includeSubDomains; preload`).
- **At Rest:** Database storage (Neon PostgreSQL) and document storage (AWS S3 private bucket) enforce AES-256 encryption at rest. Per-tenant OAuth tokens, provider credentials, and routing envelopes use server-side AWS KMS envelope encryption bound to `EncryptionContext{tenant_id}`. Invoice documents are accessed solely via 900-second AWS STS inline session policies scoped to `tenants/<tenant_id>/*`.
- **Secrets Management:** Production secrets (`SESSION_SECRET`, KMS ARNs, OAuth secrets, webhook signing secrets) are stored exclusively in encrypted platform secret managers (Vercel Environment Variables / AWS KMS) and are never committed to source control. Missing signing secrets cause endpoints and webhooks to fail closed (`503` / `401`).

## 4. Change Management & Secure SDLC Policy (`CC8.1`)
- All production code and SQL schema migrations are version-controlled in Git (`main` branch).
- Every change must pass automated verification prior to production promotion:
  1. Strict TypeScript compilation (`npm run typecheck`)
  2. Static linting (`npm run lint`)
  3. Full automated test suite (`npm test` — financial math invariants, cross-tenant RLS enforcement, OWASP Top 10 API auth/IDOR/XSS gates via `npm run audit:security`)
  4. Production bundle build (`npm run build:web`) and idempotent SQL migration validation
- Emergency hotfixes follow the same automated verification gates and are logged in the commit history and incident record.

## 5. Vulnerability Management & Patch SLA Policy (`CC7.1`)
- Automated dependency scanning (`npm audit`) and CI security tests (`npm run audit:security`) run prior to releases.
- An independent third-party gray-box penetration test is conducted annually and after major architectural changes.
- **Remediation SLAs (from validated discovery):**
  - **Critical (CVSS 9.0–10.0):** Patch or mitigate within **24–72 hours**
  - **High (CVSS 7.0–8.9):** Patch or mitigate within **14 days**
  - **Medium (CVSS 4.0–6.9):** Patch within **30 days**
  - **Low (CVSS 0.1–3.9):** Patch within **90 days** or accept risk in writing

## 6. Incident Response & Breach Notification Playbook (`CC7.3`, `CC7.4`, `CC7.5`)
1. **Detection & Triage (`0–1 hour`):** Monitor `control_audit_events`, auth failure spikes, webhook anomalies, and `/api/health`. Classify severity (`SEV-1` active data exposure/auth compromise, `SEV-2` service outage/high-risk vuln, `SEV-3` minor/non-sensitive defect).
2. **Containment (`1–4 hours`):** Revoke compromised sessions in `auth_sessions`, rotate affected credentials/OAuth tokens or `SESSION_SECRET`, revoke active `support_access_grants`, and isolate affected tenant schemas or routes.
3. **Eradication & Recovery:** Patch root cause, add a regression test proving the flaw is caught, deploy verified fix, and validate integrity across affected ledgers.
4. **Customer & Regulatory Notification:** For confirmed unauthorized access to customer data (`SEV-1`), notify affected customer owners in writing within **72 hours** (or sooner if required by applicable law/DPA), detailing scope, timeline, containment actions, and remediation steps.
5. **Post-Incident Review:** Complete a blameless Root Cause Analysis (RCA) within 5 business days and update controls/tests accordingly.

## 7. Data Retention, Offboarding & Cryptographic Shredding SOP (`CC6.5`)
- Active tenant financial ledgers and documents are retained for the life of the subscription.
- Upon verified account deletion request (`support@cashcall.io`) or subscription termination:
  1. Ownership is verified within 2 business days and all web/mobile sessions are revoked immediately.
  2. A 30-day data export window is provided (or immediate purge upon written owner instruction).
  3. Upon purge execution, the tenant's isolated schema, S3 objects, OAuth tokens, and per-tenant Data Encryption Key (DEK) are permanently destroyed (`< 72 hours` crypto-shredding target). Minimal billing/tax records required by law are retained only for the statutory period.

## 8. Approved Subprocessor & Vendor Risk Register (`CC9.2`)

| Subprocessor | Function | Data Processed | Compliance Posture |
|---|---|---|---|
| **Vercel Inc.** | Web & API Hosting / Edge Middleware | HTTPS requests, encrypted session cookies | SOC 2 Type II, ISO 27001 |
| **Neon Inc.** | Managed PostgreSQL 16 (Control Plane + Per-Tenant Schemas) | Tenant operational/financial ledgers, hashed creds | SOC 2 Type II |
| **Amazon Web Services (AWS)** | KMS Envelope Keys & Private S3 Document Vault | Wrapped DEKs, encrypted invoice/night-audit PDFs | SOC 2 Type II, ISO 27001, PCI-DSS |
| **Stripe Inc.** | Subscription Billing & Card Tokenization | Payment cards (never touch CashCall servers) | PCI-DSS Level 1, SOC 2 Type II |
| **Twilio Inc.** | 6:00 AM SMS & WhatsApp Digests | Phone numbers, role-redacted summary text | SOC 2 Type II, ISO 27001 |
| **Resend Inc.** | Transactional Email & Digests | Email addresses, invite links, daily briefs | SOC 2 Type II |
| **Anthropic PBC** | Multimodal Vision Invoice OCR Extraction | Uploaded invoice/receipt document scans | SOC 2 Type II, zero-data-training API |
| **Upstash Inc.** | Serverless Redis Rate Limiting & Ephemeral Cache | IP rate-limit counters | SOC 2 Type II |
