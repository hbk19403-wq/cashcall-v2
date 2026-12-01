# Normative Specification 06 — Fleet Rollout, Noisy-Neighbor Shield, DR & Stage 7 AP
- Ring-Based Fleet Migrator (AUD-048): `Ring 0` Shadow -> `Ring 1` Canary (`hbk`) -> `Ring 2` (10%) -> `Ring 3` (90%) with instant Neon CoW branch snapshot & `<1s` rollback on invariant failure.
- Noisy-Neighbor Isolation (AUD-045, AUD-046): Per-tenant worker concurrency `limit: 5` + Redis monthly OCR cap (`500/loc/mo`).
- Single-Tenant PITR DR (AUD-049): `<3 min` RTO, 100% ledger checksum match, zero peer downtime.
- Security Headers & Legal (AUD-007, AUD-008, AUD-009): Strict nonce `'strict-dynamic'` CSP (zero `'unsafe-eval'`), `poweredByHeader: false`, public `/privacy`, `/terms`, `/dpa`, `/security`.
- Stage 7 Embedded AP (AUD-078, AUD-081, AUD-082): Free ACH (`$0`), Dual-Control `>$2,500`, Plaid NSF check, W-9 verification, double-entry `ap_payment_ledger_entries` (`0`-cent variance across 1,000 settlements), opt-in Net-30/45 financing.
- Hard Exit Gates: `npm run verify:stage-6` & `npm run verify:stage-7`.
