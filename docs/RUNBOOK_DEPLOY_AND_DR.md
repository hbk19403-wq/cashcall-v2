# CashCall v2 — Production Deployment, Fleet Migration & PITR Disaster Recovery Runbook

## 1. Initial Cloud Provisioning Order
1. Apply Terraform (`infra/terraform/main.tf` & `cloudflare.tf`) to create:
   - AWS KMS Master CMK (`alias/cashcall-prod-tenant-master`) with automatic annual rotation.
   - Private S3 Vault (`cashcall-vault-prod`, `BlockPublicAccess=ALL`, SSE-KMS + Bucket Keys, 7-day `plg-audits/` lifecycle purge).
   - AWS STS Tenant Broker IAM Role (`cashcall-prod-sts-tenant-broker`).
2. Create the central HA Control Plane Neon Postgres database and run `packages/control-db/sql/0001_control_plane_init.sql`.
3. Configure `.env` secrets in Vercel & Inngest matching `.env.example` (`NEON_API_KEY`, `AWS_KMS_MASTER_KEY_ARN`, `STRIPE_WEBHOOK_SECRET`, `TWILIO_AUTH_TOKEN`, `RESEND_API_KEY`, `ANTHROPIC_API_KEY`).
4. Deploy `apps/web` to `cashcall.io` + wildcard `*.app.cashcall.io`, and deploy `apps/control-plane` strictly behind Cloudflare Access Zero Trust at `ops.cashcall.io`.
5. Migrate the 6 HBK Restaurant Group stores as **Tenant #1 (`hbk.app.cashcall.io`, `migration_ring = 1`)** via `tools/migrate-hbk-xlsx`.

## 2. Zero-Downtime Ring-Based Fleet Schema Rollout
1. Run `npm run verify:all` in CI (`0` errors, all 9 suites green).
2. Trigger Fleet Migrator from `ops.cashcall.io`:
   - **Ring 0 (Shadow):** Ephemeral synthetic tenant.
   - **Ring 1 (Canary):** `hbk.app.cashcall.io` — Neon instant CoW branch snapshot taken first, then accounting-invariant smoke check runs. Any failure aborts rollout in `<1s` and resets branch.
   - **Ring 2 (10% Early Adopters)** → **Ring 3 (90% GA)** at concurrency `20`.

## 3. Single-Tenant PITR Disaster Recovery Drill (`<3 Min` RTO, Zero Peer Downtime)
1. Identify affected tenant's `neon_project_id` in Control Plane `tenant_databases`.
2. Call Neon PITR branch restore targeting `T0 - 1 minute` (pre-corruption timestamp).
3. Verify `accounting_periods.ledger_sha256_checksum` matches 100% against pre-incident audit log.
4. Atomically swap tenant's encrypted connection URI in `tenant_databases` & invalidate Upstash Redis slug cache — zero other tenant silos experience downtime.

## 4. Provable Offboarding (30-Day Grace → Crypto-Shredding)
1. Owner triggers MFA-confirmed export & offboarding from `/security`.
2. System exports full JSON/CSV/PDF archive and sets `tenants.offboard_grace_ends_at = NOW() + INTERVAL '30 days'`.
3. After day 30, `tenant-offboard-crypto-shred` worker deletes `tenant_databases.wrapped_dek`, deletes the isolated Neon project, and purges `s3://cashcall-vault-prod/tenants/<tenant_id>/*`.
