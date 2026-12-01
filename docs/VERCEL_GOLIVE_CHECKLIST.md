# CashCall v2 — Post-Vercel Go-Live Checklist (Connect Real Cloud Services)

Once your Vercel deployment of `hbk19403-wq/cashcall-v2` (Root Directory: `apps/web`) is live:

## 1. Connect Wildcard Custom Domains in Vercel
- `cashcall.io` & `www.cashcall.io` (public marketing, `/sandbox`, `/pricing`, `/privacy`, `/terms`, `/dpa`, `/security`, `/audit-free`)
- `*.app.cashcall.io` (wildcard subdomain routing for isolated subscriber silos, starting with `hbk.app.cashcall.io`)
- Point Cloudflare DNS CNAME for `*.app.cashcall.io` to Vercel with Wildcard TLS + WAF rules from `infra/terraform/cloudflare.tf`.

## 2. Provision Neon Control Plane + AWS KMS/S3/STS
1. Run `infra/terraform/main.tf` to create AWS KMS CMK (`alias/cashcall-prod-tenant-master`), private S3 vault (`cashcall-vault-prod`, `BlockPublicAccess=ALL` + Bucket Keys), and the 900s STS Broker IAM Role.
2. Create the central Control Plane database in Neon and run `packages/control-db/sql/0001_control_plane_init.sql` (15 tables).

## 3. Add Environment Variables in Vercel Project Settings
Copy the 14 required keys from `.env.example` into **Vercel → Project Settings → Environment Variables** (`Production` + `Preview`), verified at boot by `validateProductionEnv()` in `packages/security-vault/src/env-validator.ts`.

## 4. Register Production Webhooks
- **Stripe:** Point `checkout.session.completed`, `invoice.payment_failed`, `customer.subscription.deleted` → `https://<your-domain>/api/webhooks/stripe`
- **Twilio WhatsApp:** Point inbound WhatsApp/SMS webhook → `https://<your-domain>/api/webhooks/twilio-whatsapp`
- **Resend DKIM Inbound Email:** Route `ap+*@ingest.cashcall.io` → `https://<your-domain>/api/webhooks/inbound-email`

## 5. Seed Tenant #1 Canary (`hbk.app.cashcall.io`)
- Run `npm run migrate:hbk` against your real 6-store HBK `.xlsx` exports and confirm `0.00%` CPA QBO P&L & Safe Cash variance before onboarding external pilot stores.
