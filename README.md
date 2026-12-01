# CashCall v2 — Executable Monorepo (`cashcall-v2`)

POS-agnostic Financial & AP Command Center for 1–20 unit independent restaurant groups with 5-layer Micro-SaaS per-subscriber isolation.

## Verification Stage Gates

Run all checks (strict TypeScript, architectural ESLint boundaries, Stages 0–7 test gates, and Next.js 15 production build):

```bash
npm run verify:all
```

Individual Stage Gates:
- `npm run verify:stage-0` — 100% branch coverage on `@cashcall/domain-money` (`1 USD = 100,000 millicents`), 10,000 `fast-check` allocation runs, 200-string broadliner UOM corpus.
- `npm run verify:stage-1` — 55-table schema verification, 4 automated cross-tenant isolation breach suites (DB, S3 STS + path traversal, KMS `EncryptionContext`, Subdomain/Cookie replay), intra-tenant RLS, crypto-shredding, MFA, invite tokens, support grants.
- `npm run verify:stage-2` — CPA True Net Sales, 3-level Food CoGS, FLSA + CA Burdened Labor, 8-week Seasonal Forecast, HBK 6-store 8-tab migration (incl. Safe Cash), 60,000-row aggregation, deterministic `/sandbox`.
- `npm run verify:stage-3` — 50-invoice golden OCR corpus (`0.0%` false auto-post, `>=90%` STP, `<$0.04/invoice`), EDI/CSV `$0` cost, dedup, surcharge isolation, OCR circuit breaker, Short-Pay 7-day nudge state machine.
- `npm run verify:stage-4` — 30-day QBO/Xero Double-Entry Trial Balance under 3x retry chaos, Maghil/Toast SFTP+Email/ADP CSV, service-window webhook coalescer, PLG 90-day Overcharge Audit.
- `npm run verify:stage-5` — K-Anonymity (`k >= 5`) regional peer benchmarks, Price Guard (`>3%` vs 90d median + bid-sheet), 1-click vendor dispute emails, Twilio WhatsApp signature/replay/timezone/Reply 1 & 2, GPO rebates, Smart Order Guides.
- `npm run verify:stage-6` — Ring 0→1→2→3 Fleet Migrator w/ canary rollback, Noisy-Neighbor 500-PDF vs 50 tenants SLA, Single-Tenant PITR DR `<3 min`, strict nonce CSP, and repo-wide legacy-leak compliance scan.
- `npm run verify:stage-7` — 1,000-settlement Embedded AP double-entry ledger (`0`-cent discrepancy), Free ACH, Dual-Control `>$2,500`, Plaid NSF check, W-9 gate, and opt-in Net-30/45 financing.
# cashcall-v2
