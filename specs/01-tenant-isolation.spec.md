# Normative Specification 01 — 5-Layer Micro-SaaS Tenant Isolation
- Control Plane (`packages/control-db`, 15 tables): zero customer P&L, POS, payroll, or invoice rows.
- Per-Subscriber Silo (`packages/tenant-db`, 40 tables): isolated Neon Postgres project (`cc-prod-<tenant_ulid>`, 300s scale-to-zero) + defense-in-depth intra-tenant RLS (`app_can_access_location`).
- Cryptographic Isolation (AUD-013, AUD-014): Per-tenant AWS KMS DEK bound to `EncryptionContext{tenant_id, env}`; 1-click crypto-shredding after 30-day export grace period.
- Document Vault (AUD-011): Private S3 SSE-KMS (`BlockPublicAccess=ALL`, Bucket Keys) via 900s AWS STS inline session policy scoped to `tenants/<tenant_id>/*`.
- Subdomain & Session Pinning (AUD-006, AUD-043): `__Host-cc_sid` cookie pinned to `<slug>.app.cashcall.io`; mismatch aborts `403 TENANT_CONTEXT_MISMATCH` + audit event; mandatory MFA for `OWNER`/`SUPER_ADMIN`; 2-hour consent-gated `support_access_grants`.
- Hard Exit Gate: `npm run verify:stage-1` (4 automated cross-tenant breach suites + crypto-shred proof).
