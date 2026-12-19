# CashCall v2.0 — SOC 2 Type I & Type II Readiness Matrix (AICPA Trust Services Criteria)

**Entity:** Revolve Informatics LLC (d/b/a CashCall · `https://cashcall.io`)  
**Scope:** CashCall Web Portal (`apps/web`), Control Plane & Tenant Silos (`packages/control-db`, `packages/tenant-db`), Accounting/OCR/Security Packages (`packages/*`), and Companion Mobile App (`apps/mobile` · `io.cashcall.app`)  
**Status Honesty Statement:** CashCall v2.0 implements **SOC 2-aligned technical controls** verified continuously in CI (`npm run audit:security`). CashCall has **not** yet completed an independent CPA-issued AICPA SOC 2 Type I or Type II attestation report; this matrix maps every Trust Services Criterion (`CC1`–`CC9`) to existing evidence and remaining operational/external milestones.

---

## 1. AICPA Common Criteria (`CC1`–`CC9`) Control Mapping

| Criterion | AICPA Focus | CashCall v2.0 Control & Technical Evidence | Status | Remaining Action for Formal Audit |
|---|---|---|---|---|
| **CC1.1–CC1.5** | Control Environment & Governance | Adopted Information Security, Access Control, Change Management & Incident Response policies in `docs/security/INFORMATION_SECURITY_POLICIES.md`. | `READY_FOR_SIGN_OFF` | Founder formal sign-off, annual review log, background checks & security awareness training via Vanta/Drata. |
| **CC2.1–CC2.3** | Communication & Information | Public security disclosure (`/security`), Privacy Policy (`/privacy`), Terms (`/terms`), DPA (`/dpa`), and Client Onboarding Guide (`docs/client-onboarding-guide.md`). | `IMPLEMENTED` | Publish Subprocessor notice subscription / Trust Center URL once compliance automation is connected. |
| **CC3.1–CC3.4** | Risk Assessment | Threat model focused on multi-tenant financial isolation, invoice fraud/OCR tampering, read-only CPA boundaries, and FinTech blast-radius containment (Phase 9 hooks-only — zero live money movement). | `IMPLEMENTED` | Formal annual Risk Assessment register & tabletop incident exercise log. |
| **CC4.1–CC4.2** | Monitoring Activities | Automated CI security gate (`npm run audit:security`), `/api/health` telemetry, and `control_audit_events` + `tenant_security_audit_log` immutable tables. | `IMPLEMENTED` | Connect centralized SIEM / alert routing (e.g., Vercel Log Drains + PagerDuty/Slack alerts on auth spikes or 5xx). |
| **CC5.1–CC5.3** | Control Activities | Private-by-default Edge middleware (`apps/web/src/middleware.ts`), in-handler `requireSession()` across 100% of protected API routes, Zod schema validation on all inputs, `BigInt` integer money math, and `±$0.02` invoice math gate. | `IMPLEMENTED` | Maintain PR review + branch protection rules on GitHub (`main`). |
| **CC6.1** | Logical Access Security | Mandatory scrypt password hashing + RFC 6238 TOTP 2FA, `__Host-` HttpOnly/Secure/SameSite=Lax HMAC-SHA256 cookies verified against `auth_sessions` DB revocation, 9 RBAC roles including strictly read-only `CPA_READONLY` & `LENDER_VIEWER` (blocked at middleware, API, and Postgres `RESTRICTIVE` RLS), and **55/55 (100%) `FORCE ROW LEVEL SECURITY`** per-tenant schemas (`tests/phase1/rls-enforcement.test.ts`). | `IMPLEMENTED` | Enable quarterly access reviews (GitHub, Vercel, Neon, AWS, Stripe, Twilio) in Vanta/Drata. |
| **CC6.2–CC6.3** | Registration, Provisioning & Offboarding | Invite-only provisioning via 256-bit CSPRNG single-use SHA-256-hashed tokens (`/api/admin/invites`, `/api/invites/redeem`); least-privilege `resolveRedeemedRole()` prevents role escalation; consent-gated 2-hour `support_access_grants` persisted in Postgres + `control_audit_events`. | `IMPLEMENTED` | Document employee onboarding/offboarding checklist & deprovisioning SLA (`< 24h`). |
| **CC6.6–CC6.7** | Encryption in Transit & at Rest | TLS 1.3 + HSTS preload (`63072000s`); per-request cryptographic nonce CSP (`'strict-dynamic'`), `X-Frame-Options: DENY`, `Permissions-Policy`, `COOP`; server-side per-tenant AWS KMS envelope encryption (`EncryptionContext{tenant_id}`); 900s STS-scoped S3 invoice vault; hardware Android Keystore / iOS Keychain + biometric unlock on mobile. | `IMPLEMENTED` | Document annual AWS KMS CMK rotation schedule & verify TLS cipher scan during pen test. |
| **CC6.8** | Malware & XSS / Injection Prevention | Zero `dangerouslySetInnerHTML` (sandboxed `<iframe sandbox="">` previews), zero `eval`/`new Function`, parameterized SQL (`@neondatabase/serverless`), raw-body webhook signature verification (Stripe, Twilio, Inbound Email), verified continuously in `tests/security/owasp-soc2-pentest-gates.test.ts`. | `IMPLEMENTED` | Enforce endpoint MDM / disk encryption (FileVault) on all engineering laptops. |
| **CC7.1–CC7.5** | System Operations & Incident Management | Automated vulnerability tracking (`npm audit`), persistent PostgreSQL audit logs (`control_audit_events`, `support_access_grants`, `tenant_security_audit_log`), and documented Incident Response Playbook (`docs/security/INFORMATION_SECURITY_POLICIES.md`). | `PARTIAL_OPS` | Execute independent gray-box pen test (`docs/security/PENTEST_SCOPE_AND_RFP.md`) & run 1 recorded tabletop DR/IR drill. |
| **CC8.1** | Change Management | Git version control, TypeScript strict typecheck, ESLint, 46+ Vitest suites (185+ tests including mutation-verified security gates), idempotent versioned SQL migrations (`packages/control-db/sql/0001–0010`, `packages/tenant-db/sql/0001–0010`). | `IMPLEMENTED` | Enable GitHub branch protection requiring CI pass + peer PR approval on `main` (once 2nd engineer joins; documented sole-founder compensating control via automated CI gate until then). |
| **CC9.1–CC9.2** | Vendor & Subprocessor Management | Subprocessor inventory documented with SOC 2 / PCI-DSS posture (Vercel, Neon, AWS, Stripe PCI-DSS Level 1, Twilio, Resend, Anthropic, Upstash). Zero third-party tenant data resale; Phase 9 FinTech hooks move zero money. | `IMPLEMENTED` | Collect annual SOC 2 reports from all 8 subprocessors in Vanta/Drata. |

---

## 2. Current Dependency Vulnerability Triage Register (`npm audit --omit=dev`)

Snapshot date: **2026-12-19** · **0 Critical**, **3 High**, **1 Moderate** (production dependency tree):

| Package | Severity | Advisory | Reachability & Risk Assessment in CashCall v2.0 | Planned Remediation |
|---|---|---|---|---|
| `drizzle-orm` (`<0.45.2`) | High | SQL injection via improperly escaped SQL identifiers | **Not reachable in production runtime:** `drizzle-orm` is only used for static TypeScript schema definitions (`packages/*/src/schema.ts`); 100% of live runtime SQL executes via parameterized `@neondatabase/serverless` queries with strict regex-validated schema names (`SAFE_SCHEMA_RE`). | Upgrade to `drizzle-orm@^0.45.4` or remove runtime dep in next maintenance PR. |
| `postcss` (`<=8.5.22`, via `next@15.x`) | High | CSS stringify `</style>` XSS & `sourceMappingURL` arbitrary file read on attacker-controlled CSS | **Build-time only / Not reachable:** CashCall never accepts user-supplied CSS or runs PostCSS at runtime. | Resolved automatically in scheduled Next.js `16.x` major upgrade window. |
| `next` (`15.x`) | Moderate | Transitive via `postcss` above | Build-time only (see above). | Scheduled Next.js `16.x` major upgrade window. |
| `zod` (`3.x`) | High | Memory exhaustion on oversized constrained collections | **Mitigated by payload/array bounds:** Next.js/Vercel body limits + explicit `.max()` bounds on public routes + per-IP rate limiting. | Scheduled Zod `4.x` major upgrade window (requires schema migration test pass). |

---

## 3. Recommended Path to Formal Pen Test & SOC 2 Type II Certification

| Phase | Timeline | Scope & Deliverables | Typical External Cost |
|---|---|---|---|
| **Phase A — Internal Hardening (Done)** | Complete | 100% in-handler auth (`79/79` API routes audited), `55/55` `FORCE RLS`, Postgres `support_access_grants` audit trail, zero `dangerouslySetInnerHTML`, `A+` headers, `npm run audit:security`, SOC 2 policy suite & Pen-Test RFP. | `$0` (completed) |
| **Phase B — Compliance Automation + Independent Pen Test** | Weeks 1–4 | Onboard **Vanta** or **Drata** (connect GitHub, Vercel, AWS, Neon, Google Workspace/M365); engage independent CREST/OSCP pen-test firm using `docs/security/PENTEST_SCOPE_AND_RFP.md`; remediate any findings & obtain clean re-test Letter of Attestation. | `$8K–$15K` pen test + `$7K–$12K/yr` Vanta/Drata |
| **Phase C — SOC 2 Type I Audit** | Weeks 5–8 | Independent AICPA CPA firm (e.g., Johanson Group, Prescient Assurance, Insight Assurance, Sensiba) audits point-in-time design of `CC1`–`CC9` controls → issues **SOC 2 Type I Report**. | `$8K–$14K` |
| **Phase D — SOC 2 Type II Observation & Report** | Months 3–6 | 3-month (minimum) to 6-month continuous monitoring window proving controls operated consistently → CPA firm issues **SOC 2 Type II Report** (unlocks enterprise hotel groups, franchise flags, and bank/lender underwriting). | `$12K–$20K` |
