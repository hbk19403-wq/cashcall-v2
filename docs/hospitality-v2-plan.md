# CashCall v2.0 — Two-Vertical Hospitality Platform Plan (Restaurants + Hotels & Motels)

**Document Status:** Phase 6 Complete (Verified Locally — Ready for Review & Phase 7 Go-Ahead)
**Repository Baseline Commit:** `d09e9f8` (`main`, 2026-12-12)
**Author:** Principal Engineering Review

---

## 1. Baseline Verification Results (Pre-Change)

All existing checks were executed directly against the repository before making any code changes:

| Check | Command | Exit Code | Result |
| :--- | :--- | :---: | :--- |
| Root TypeScript | `npm run typecheck` (`tsc --noEmit -p tsconfig.json`) | `0` | Pass (0 errors) |
| Root ESLint | `npm run lint` (`eslint .`) | `0` | Pass (0 errors; note warning: Next.js ESLint plugin not configured) |
| Vitest Suite | `npm test` (`vitest run`) | `0` | **23 / 23 test files passed, 84 / 84 tests passed** (`1.85s`) |
| Web Production Build | `npm run build:web` (`migrate-control-plane.ts && next build`) | `0` | Pass (62 API routes + 36 pages compiled; Middleware `36.6 kB`, shared First Load JS `103 kB`) |
| Mobile TypeScript | `cd apps/mobile && npm run typecheck` (`tsc --noEmit`) | `0` | Pass (0 errors) |

**Bundled Framework Docs Check:**
- Installed Next.js version: **`next@15.5.29`** (`react@19.0.0`, `react-dom@19.0.0`).
- `node_modules/next/dist/docs/` does **not** exist in Next.js `15.5.29` (bundled `dist/docs` was introduced in Next.js 16+; `node_modules/next/README.md` is present). Verified against installed runtime files and `apps/web/next.config.ts` / `apps/web/src/middleware.ts`.

---

## 2. What Exists Today (Actual Codebase Inventory)

### 2.1 Monorepo, Tooling & Deployment
- **Package manager:** `npm` (`v10.9.9`, Node `v22.23.4`, `engines.node >= 22.0.0`). Root workspaces: `packages/*`, `apps/web`, `apps/worker`, `apps/control-plane`, `tools/*`. (`pnpm-workspace.yaml` and `turbo.json` exist as legacy stubs; root scripts run `npm` workspaces.)
- **Isolated Mobile Workspace:** `apps/mobile` (`@cashcall/mobile v1.0.2`, Expo SDK `52.0.19`, React `18.3.1`, React Native `0.76.9`, Expo Router `v4`) is intentionally excluded from root `workspaces` and `eslint.config.mjs` (with `metro.config.js` blocking hierarchical lookup) so Vercel's React 19 web install never collides with React 18 / RN.
- **Hosting & Cron:** Vercel (`vercel.json`: `buildCommand: "npm run build:web"`, `outputDirectory: "apps/web/.next"`, single cron `GET /api/cron/daily-profit-brief` at `0 11 * * *` UTC).
- **CI:** `docs/ci.github-actions.yml` defines a 9-step pipeline (`typecheck`, `lint`, `verify:stage-0`..`verify:stage-7`, `build:web`), **but `.github/workflows/` does not exist yet** — CI is not actually executing on GitHub pushes.
- **Local Infra:** `docker-compose.yml` defines two Postgres 16 containers (`cashcall_control` on `5432`, `cashcall_tenant_hbk` on `5433`) plus `redis:7-alpine` on `6379`.

### 2.2 Database, Tenancy & Auth
- **Database Client:** `@neondatabase/serverless` (`v1.0.2`) using raw SQL template tags and transactional arrays. (`drizzle-orm` `v0.38.4` is installed in `package.json`, with TypeScript table-name catalogs in `packages/control-db/src/schema.ts` and `packages/tenant-db/src/schema.ts`, while DDL lives in plain `.sql` migrations.)
- **Tenancy Model (Hybrid Control Plane + Schema-per-Tenant Silo):**
  - **Control Plane (`public`, 21+ tables across `packages/control-db/sql/0001`–`0007`):** `tenants`, `tenant_databases`, `subscriptions`, `users`, `user_mfa_factors`, `tenant_memberships`, `auth_sessions`, `invite_tokens`, `support_access_grants`, `canonical_skus`, `regional_commodity_benchmarks`, `hitl_review_queue`, `fleet_migration_runs`, `control_audit_events`, `tenant_monthly_usage`, `trial_access_requests`, `plg_overcharge_audit_leads`, `admin_sales_crm_accounts`, `tenant_integration_connections`, `oauth_state_nonces`.
  - **Per-Tenant Silo (`tenant_<sanitized_id>`, 40 tables across `packages/tenant-db/sql/0001`–`0002`):** Provisioned by `apps/web/src/lib/tenant-silo.ts` (`provisionTenantSiloSchema`).
  - **Current RLS Coverage:** `0002_tenant_rls_hardening.sql` enables + forces intra-tenant `location_id` RLS (`app_can_access_location`) on **17 of 40** tenant tables. **23 tenant tables do not have RLS enabled/forced yet.**
- **Authentication & Authorization:**
  - Stateless-verified + DB-revoked HMAC-SHA256 `v1.<payload>.<sig>` session tokens (`apps/web/src/lib/auth-core.ts`), delivered via `__Host-cc_sid` `HttpOnly; Secure; SameSite=Lax` cookie (web) or `Authorization: Bearer` (mobile, stored in `expo-secure-store`).
  - Passwords hashed with `scrypt`, RFC 6238 TOTP MFA mandatory for `OWNER`, `is_super_admin`, or `mfa_required` users.
  - Private-by-default Edge Middleware (`apps/web/src/middleware.ts`) with explicit allowlist in `auth-core.ts` and fail-closed behavior if `SESSION_SECRET` is absent/weak.
  - Roles: `OWNER`, `CPA_ADVISOR`, `MULTI_UNIT_DIRECTOR`, `GM`, `CHEF`, `AP_CLERK`, `VIEWER`.

### 2.3 Domain Packages & Live Integrations
- `@cashcall/domain-money`: BigInt **millicents** (`1 USD = 100,000`), micro-units (`10^6`), integer bps (`10,000 = 100%`), Hamilton largest-remainder allocation (`allocateLargestRemainder`), broadliner pack-spec parser (`parsePackSpec`).
- `@cashcall/domain-accounting`: Restaurant `computeTrueNetSales`, `computeFlashFoodCost7DaySmoothed`, `computeInventoryAdjustedCogs`, `computeAvtProteinVariance`, `computeFullyBurdenedDailyLabor` (FLSA 40h + CA daily OT), `computeDailyFlashPnl`, `generateSeasonalForecast`, `computeSafeCashVariance`, `buildDeterministicSandboxState`.
- `@cashcall/ocr-pipeline`: Deterministic `±$0.02` line & header math gate, keyword-based GL bucket classifier (isolating surcharges out of food CoGS), `EDI_CSV` parser, `ShortPayClaimState` machine. **No real VLM OCR API call or `pgvector` semantic SKU matching exists yet** (`OCR_JSON` arrives pre-structured; dedup & monthly caps in `InvoiceOcrPipeline` live in process memory).
- `@cashcall/integrations`: Pure parsers for Maghil JSON, Toast SFTP CSV / summary email, ADP CSV; Price Guard (`evaluatePriceGuard`), `k >= 5` regional benchmarks, dispute email template, QBO/Xero double-entry mapper, Twilio WhatsApp signature/session handler, in-memory `EmbeddedApPaymentEngine`, fleet migrator & PITR simulations.
- `apps/web/src/lib/live-integrations.ts`: Real OAuth 2.0 + per-tenant AES-256-GCM encrypted token vault for QuickBooks Online, Square, Clover, Xero, and Toast/Payroll sync routes.
- `apps/worker`: Declarative job specs (`CASHCALL_WORKER_JOBS`) only — no live worker runtime/queue runner is deployed yet; scheduled work runs via Vercel Cron (`GET /api/cron/daily-profit-brief`).
- `apps/control-plane`: Standalone HTTP ops control-plane server.

---

## 3. Gap & Engineering-Rule Violation Audit (Existing Code vs. Spec)

### 3.1 Architectural & Spec Contradictions (Decisions Needed Before Phase 1)

1. **Tenancy Model (`org_id` Shared-Table RLS vs. Existing Schema-per-Tenant Silo):**
   - *Spec:* Single shared Postgres schema with RLS scoped by `org_id` and `location_id`, designed for 5,000+ locations.
   - *Codebase:* Neon Postgres with Control Plane (`public`) + **per-tenant schema** (`tenant_<id>`) + intra-tenant `location_id` RLS (`app_can_access_location`).
   - *Adapted Approach (Keep Existing Stack per `<first_steps>`):* Keep Neon Postgres and the existing per-tenant schema silo + control-plane model so we do not break existing tenants, provisioning, or Stage 1 isolation guarantees. Add `org_id` / `tenant_id` (or enforce schema + `FORCE RLS` on **all** tenant tables) and add `vertical` directly to `locations` (no parallel `property_id`).
   - *5,000+ Locations Scaling Note:* Schema-per-tenant handles 5,000+ locations cleanly when spread across ~250–1,000 multi-unit orgs (~5–20 locations/org). If CashCall onboards >1,500 single-location orgs in a single Postgres database, PostgreSQL `pg_class` catalog bloat becomes a ceiling (~40+ tables × 1,500 schemas = 60,000+ relations), at which point the existing `tenant_databases.neon_project_id` cell-sharding architecture distributes tenants across multiple Neon projects/cells cleanly.

2. **Money Scale & Rounding (`BigInt millicents` + half-up vs. Spec `integer cents` + half-even):**
   - *Codebase:* Uses `BIGINT` millicents (`1 USD = 100,000`, 10⁻⁵ USD) everywhere across 40 DB tables and 84 passing tests, with **round half-up**.
   - *Spec:* Integer minor units (cents) end-to-end, **round half-even** only at the final step, ratios in integer bps.
   - *Gap:* Millicents are strictly integer (zero IEEE-754 floats) and preserve sub-cent unit prices (e.g. `$0.04375/oz` or catch-weight prices), avoiding intermediate rounding loss. However, rounding is currently **half-up** instead of **half-even**, and `computeRatioBps` returns `0` on a zero denominator instead of `null`.
   - *Plan:* Keep `BIGINT` millicents in existing columns (or store integer cents for new hotel columns if preferred — see Decision #2 below), introduce pure **round half-even** integer division/rounding primitives (`divRoundHalfEven`, `computeRatioBpsOrNull`, `millicentsToCentsHalfEven`), and enforce `null` on every zero denominator in the shared hospitality formula package.

3. **Pricing Mismatch (`packages/pricing-config` vs. Spec):**
   - *Codebase (`packages/pricing-config/src/index.ts`, Stripe checkout, `/pricing`, `/partners`):* Core `$149/mo` Annual (`$169` M2M), Pro `$219/mo` Annual (`$249` M2M), CPA Wholesale `$119/mo` Annual (`$139` M2M).
   - *Spec:* Core `$199/loc/mo`, Pro `$349–$399/loc/mo`.
   - *Action:* Do **not** alter `packages/pricing-config` or Stripe price IDs until you confirm the exact pricing decision (Decision #5 below).

### 3.2 Concrete Engineering-Rule Violations Found in Existing Code (Must Remediate)

| # | Rule Violated | Exact Codebase Location | Concrete Fix Planned |
| :---: | :--- | :--- | :--- |
| 1 | **Zero denominator returns `0`, not `null`** | `packages/domain-money/src/money.ts#L167-L170`, `packages/domain-accounting/src/index.ts#L322-L325` | Add `computeRatioBpsOrNull` returning `number \| null`; distinguish `SYNCED`, `ZERO_ACTIVITY`, `CLOSED`, `UNSYNCED`, `PARTIAL` day states. |
| 2 | **Fabricated default percentages & sample fallbacks in live paths** | `apps/web/src/lib/daily-brief-dispatcher.ts#L130-L149` (invents `26.4%` CoGS, `28.0%` labor, `14.97%` overhead, and `$6,420` sample numbers when empty); `apps/web/src/app/api/dashboard/summary/route.ts#L165` (defaults `"27.5%"` food %) | Remove all invented defaults/fallbacks in Phases 1 & 5; compute from stored snapshots only, mark missing inputs `PARTIAL`, and name missing sources. |
| 3 | **Hardcoded tenant special cases (`ten_hbk_canary` / `tnt_hbk`)** | 14 files incl. `tenant-silo.ts#L22`, `dashboard/summary/route.ts#L53,L137,L178`, `daily-brief-dispatcher.ts#L130` (`divisor = 30n`), `runtime.ts#L50`, `dashboard/page.tsx` | Remove all tenant-ID branches; run founder properties as ordinary tenants configured via standard DB columns. |
| 4 | **UTC bucketing & broken table name in cron** | `apps/web/src/app/api/cron/daily-profit-brief/route.ts#L46,L111` (uses UTC `Date.now() - 86_400_000`, queries nonexistent `memberships` instead of `tenant_memberships`, runs once at 11:00 UTC instead of per-location local time) | Fix table name, bucket strictly by location IANA timezone + business-day cutoff (or PMS night-audit date), and run hourly/15-min timezone dispatcher in Phase 5. |
| 5 | **In-memory server state lost on restart** | `apps/web/src/lib/runtime.ts` (`shortPayClaims`, `lockedPeriods`, `notificationPrefs`, `supportGrants`, `ocrPipeline.seenSha256`, `whatsapp` sessions, `apEngine`, `qboClient`) imported by 11 API routes | Persist dedup keys, dispatch idempotency, period locks, notification prefs, reconciliation runs, and ledger state in PostgreSQL. |
| 6 | **23 of 40 tenant tables lack RLS; CI RLS test is in-memory only** | `packages/tenant-db/sql/0002_tenant_rls_hardening.sql` (covers 17/40 tables); `tests/isolation-breach/stage1-isolation.test.ts` (tests `EphemeralSiloDatabase` Map, not real Postgres) | Enable + `FORCE ROW LEVEL SECURITY` on all 40+ tenant tables; add a real Postgres two-tenant CI test AND a DDL static guard that fails CI if any tenant table lacks a policy. |
| 7 | **"Zero-knowledge" copy still present** | 7 files: `apps/web/src/app/security/page.tsx`, `AppShell.tsx`, `InvestorDataRoom.tsx`, `MutualNdaDocument.tsx`, `apps/mobile/app.config.js`, `apps/mobile/app/(tabs)/fintech.tsx`, `apps/mobile/src/security/biometric-gate.ts` | Replace with accurate server-side KMS envelope encryption wording (cloud) and hardware Keystore/biometric wording (mobile). |
| 8 | **Active AP payment simulator vs. Fintech "hooks only" rule** | `apps/web/src/app/api/ap/pay/route.ts`, `apps/web/src/app/api/ap/net-terms/route.ts`, `apps/web/src/components/ApBillPayPanel.tsx` | Keep vendor entity, invoice payable status, append-only double-entry ledger, period close, and append-only consent ledger; gate/disable money-movement & financing execution paths until a licensed partner is contracted; label roadmap items honestly on public pages. |
| 9 | **Missing Hotel Vertical, PMS/OTA Ingestion, Utility Accruals, VLM OCR & `pgvector`** | Entire Vertical 2 (`HOTEL` attributes, night-audit CSV/PDF import, 5 hotel KPIs, utility service-period accruals, housekeeping min/room, OTA/VCC & delivery payout reconciliation, PIP/CapEx split) | Built incrementally across Phases 1–7 below. |
| 10 | **Missing Mobile Tablet Layouts, API 26 minSdk & CameraX/ML Kit** | `apps/mobile/app.config.js` (`minSdkVersion: 24`, `orientation: "portrait"`), `scan.tsx` (`expo-camera`), `assetlinks.json` (placeholder SHA-256) | Addressed in Phase 8. |

---

## 4. Pinned Financial & Accounting Definitions (Enforced in Code)

1. **Restaurant Net Sales:** Excludes sales tax, pass-through tips, and gift-card loads; subtracts discounts, comps, refunds, and **voids** (note: existing `daily_sales_ledgers` stored `voids_millicents` without subtracting it in `computeTrueNetSales` — each POS connector will declare whether its raw gross already nets voids, tax, or tips so nothing is double-subtracted or missed).
2. **Restaurant Prime Cost:** `COGS + Fully Burdened Total Labor` against per-location `prime_cost_target_bps` (default `5800` = `58.0%`). Headline Food & Supply Cost uses a **rolling 7-day** window (`SUM(7d purchases - credits) / SUM(7d net sales)`) — never averaged daily percentages.
3. **Hotel Available Rooms:** `Total Physical Rooms - Out-of-Order (OOO) Rooms`.
4. **Hotel Complimentary & House-Use Rooms:** Configurable per location via `comp_rooms_in_occupancy` (default `false`: paid occupied rooms only for RevPAR/ADR parity with USALI 12th Ed.) and `house_use_reduces_available` (default `false`). Stored explicitly on every night-audit snapshot so KPIs are reproducible.
5. **Hotel Room Revenue:** Excludes occupancy/transient taxes, non-room F&B/parking/pet revenue, and resort/amenity fees unless `include_resort_fees_in_room_rev = true` is explicitly configured per property.
6. **Hotel 5 Core KPIs (all integer math, round half-even at final step, `null` if denominator = `0`):**
   - `Occupancy (bps)` = `roundHalfEven(occupiedRooms * 10_000, availableRooms)`
   - `ADR` = `roundHalfEven(roomRevenue, occupiedRooms)`
   - `RevPAR` = `roundHalfEven(roomRevenue, availableRooms)` *(reconciles to `ADR × Occupancy` within rounding tolerance; computed directly from underlying sums on roll-ups, never by averaging percentages)*
   - `CPOR` = `roundHalfEven(accruedHousekeepingLabor + accruedLinensAmenities + accruedBreakfastFnb + accruedRoomUtilities, occupiedRooms)` *(marked `PARTIAL` with missing component names if any of the 4 inputs is absent)*
   - `Net RevPAR` = `RevPAR - roundHalfEven(CPOR * occupiedRooms, availableRooms)` *(equivalently `(RoomRevenue - OccupiedRoomDirectCosts) / AvailableRooms` — zero double-rounding!)*
7. **Accrual Accounting (Zero Lump Spikes):**
   - Monthly utility bills (water, sewer, electric, gas) spread evenly across `[service_period_start, service_period_end]` using `allocateLargestRemainder` so `SUM(daily accruals) === invoice total` with zero penny drift.
   - Bi-weekly/semi-monthly payroll registers spread across `[pay_period_start, pay_period_end]` weighted by daily hours worked (`allocateLargestRemainder`).
   - Invoices are classified as `OPEX` vs. `CAPEX_PIP` (FF&E, bedding, PTAC units, signage) at the line level so CapEx never pollutes daily CPOR or operating P&L.
8. **Business Date:** Every ledger row belongs to the location's IANA timezone + business-day cutoff (restaurants, default `04:00` local for late-night bars/diners) or the PMS night-audit date (hotels). Never UTC.

---

## 5. Phased Execution Plan (Adapted to Real Codebase)

### Phase 0: Baseline *(This Document)*
- Baseline `typecheck`, `lint`, `test` (`23/23`, `84/84`), `build:web`, and `apps/mobile typecheck` recorded green.
- Plan written to `docs/hospitality-v2-plan.md`. **Stop here for owner decisions & go-ahead.**

### Phase 1: Vertical-Aware Foundation, Formula Engine & Real Postgres RLS Gate *(Completed 2026-12-12)*
- **Completed Commits:**
  - `6d2c5d7`: Locked Phase 0 plan and all 6 founder decisions.
  - `6bfec9b`: Added pure BigInt round half-even & null-safe ratio primitives (`@cashcall/domain-money`) + 5,000-run `fast-check` property tests (`tests/phase1/money-half-even.test.ts`).
  - `6d95bb0`: Added unified two-vertical formula engine (`@cashcall/domain-accounting`: all 5 hotel KPIs + operating/post-OTA Net RevPAR bridge, housekeeping minutes/room, service-period utility/payroll accruals, restaurant v2 voids & connector flags, sum-based roll-ups) + hand-reconciled worked-example tests (`tests/phase1/hospitality-formulas.test.ts`).
  - `7c5669e`: Added `0003_hospitality_v2_foundation.sql` (`locations.vertical`, hotel attributes, `daily_kpi_snapshots`, 100% `FORCE RLS` across 41/41 tenant tables), `0008_hospitality_v2_plans.sql`, `scripts/verify-postgres-rls.sh`, Postgres 16 CI job in `docs/ci.github-actions.yml`, and static DDL policy CI gate (`tests/phase1/rls-enforcement.test.ts`).
  - `66a9f3a`: Added separate competitive Restaurant (`$149/$219/$119` Annual) and Hotel & Motel (`$179/$299/$149` Annual) pricing tiers in `@cashcall/pricing-config`, wired Stripe/billing routes to one single source of truth, updated `/pricing`, and added `tests/phase1/pricing-verticals.test.ts`.
  - `10fabef`: Scrubbed all user-facing `"Zero-Knowledge"` / `"ZK Vault"` copy across web & mobile, removed `ten_hbk_canary` special-cases, invented default percentages (`26.4%`/`28.0%`/`14.97%`/`27.5%`/`$6,420`), and browser-side dashboard math, fixed `JOIN tenant_memberships` cron SQL bug, labeled FinTech Bill Pay as Roadmap/Hooks-Only, and added `tests/phase1/honesty-and-no-estimates.test.ts`.
- **Remaining Unverified Item (requires live PostgreSQL 16 / Docker):** `scripts/verify-postgres-rls.sh` passed `bash -n` syntax validation and static DDL verification, but could not be executed live on this machine because neither `psql` nor `docker` is installed locally; run it against `postgres:16-alpine` or in GitHub Actions CI before deploying migrations.
- **Phase 1 Production Deploy Verified:** Pushed by founder (`c62779d`) and live on Vercel (`dpl_A2byTpmZ3cPEBTWBb1mTqNJBQLRw`); `migrate-control-plane.ts` applied `0008` + `0003` cleanly on Neon (`41` tenant tables).

### Phase 2: Hotel Night-Audit Ingestion (CSV & PDF File-First Connector Interface) *(Completed 2026-12-12)*
- **Decision Recorded (2026-12-12):** Founder confirmed no real PMS sample files were available yet and directed us to model realistic industry-standard formats from official vendor documentation (**Cloudbeds Insights Daily Financial / Room Production & Folio CSV** and **Oracle OPERA PMS / OPERA Cloud `Manager's Report` `STA5.FMX` PDF/CSV**), plus a configurable per-PMS field-mapping step covering **Maestro, Mews, and legacy motel CSVs**.
- **Completed Commits:**
  - `ea4e3a0`: Added `packages/tenant-db/sql/0004_hotel_night_audit.sql` (`pms_import_runs`, `pms_field_mappings`, `hotel_daily_night_audits` with closed-period trigger, `hotel_folios`), updated Drizzle schema, silo provisioner, migrator, `verify-postgres-rls.sh`, and RLS CI gate (**45/45 = 100% FORCE RLS**).
  - `96e2a2e`: Built unified `PmsNightAuditConnector` interface, strict RFC-4180 CSV parser, zero-dependency binary `%PDF-1.4` FlateDecode text extractor, Cloudbeds/Mews/Maestro/Custom CSV connectors, Oracle OPERA Manager's Report PDF/CSV connector, shape-only error logging (`summarizePayloadShape`), exact reconciliation gate, and SHA-256 idempotent ingestion service in `packages/integrations/src/pms/`.
  - `d14fffb`: Added realistic industry-standard fixtures (`cloudbeds-daily-production-2026-10.csv`, `cloudbeds-folio-journal-2026-10-15.csv`, `maestro-custom-motel-2026-10-15.csv`, binary FlateDecode `opera-managers-report-2026-10-15.pdf`) and mutation-verified `tests/phase2/hotel-night-audit.test.ts`.
  - `d807ea0`: Built Neon PostgreSQL tenant-silo repository (`hotel-night-audit-repo.ts`) and private API routes (`/api/hotel/night-audit/preview`, `/commit`, `/snapshots`) + `tests/phase2/hotel-night-audit-api.test.ts`.
  - `bfce8a8`: Web UI (`/dashboard/hotel` + `HotelNightAuditWorkspace.tsx` + `AppShell.tsx` nav links) providing Hotel property registration, PMS file upload, per-PMS column/label mapping, reconciliation preview/review, idempotent commit, and server-computed Daily Hotel Snapshot board (`Occupancy %`, `ADR`, `RevPAR`, `CPOR = No data` pending Phase 3).
- **Phase 2 Production Deploy Verified:** Pushed by founder (`bfce8a8`) and live on Vercel (`dpl_H7hw5DFSo8odtnBihsfiT89eefpQ`, `READY`); `migrate-control-plane.ts` applied `0004` cleanly on Neon (`45/45` tenant tables with `FORCE RLS`).
- **Remaining Unverified Items:** (1) Live PostgreSQL 16 execution of `scripts/verify-postgres-rls.sh` requires local Docker/`psql` or GitHub Actions CI; (2) real vendor PMS files from live hotels should be run through `/dashboard/hotel` field-mapping verification once customer properties onboard.

### Phase 3: Hotel Cost Side (OCR Categories, Utility Accruals & Housekeeping Labor) *(Completed 2026-12-12)*
- **Completed Commits:**
  - `0885ec3`: Added `packages/tenant-db/sql/0005_hotel_costs_and_accruals.sql` extending `invoices` (`expense_classification`, `service_period_start`, `service_period_end`, `opex_subtotal_millicents`, `capex_pip_subtotal_millicents`) and `invoice_lines` (`expense_classification`), adding `daily_cost_accruals` (#46) and `housekeeping_daily_metrics` (#47) with closed-period triggers and `ENABLE + FORCE ROW LEVEL SECURITY` (**47/47 = 100% FORCE RLS**); updated `schema.ts`, `tenant-silo.ts`, `migrate-control-plane.ts`, `verify-postgres-rls.sh`, and static RLS CI gate (`tests/phase1/rls-enforcement.test.ts`).
  - `1fa7009`: Added hotel OCR classifier & deterministic `±$0.02` math gate (`packages/ocr-pipeline/src/hotel-invoice.ts`) supporting `HOTEL_LINENS_AMENITIES`, `HOTEL_BREAKFAST_FNB`, `HOTEL_UTILITIES_WATER_SEWER`, `HOTEL_UTILITIES_ELECTRIC_GAS`, `HOTEL_MAINTENANCE`, `CAPEX_PIP_FFE`, `CAPEX_PIP_PTAC`, `CAPEX_PIP_SIGNAGE`, `CAPEX_PIP_BEDDING`, and `SURCHARGE_FEE`; isolates surcharges & CapEx/PIP from daily CPOR and routes utility bills missing a service period to `PENDING_HITL_REVIEW` (`eligibleForPnlAndCpor = false`).
  - `8d9f52a`: Built hotel cost accrual, housekeeping timeclock/bi-weekly payroll CSV parser, minutes-per-room threshold evaluator (`>= alertThreshold` tenths, silent below threshold and on 0 rooms), and daily CPOR / Operating Net RevPAR snapshot recomputation engine (`packages/integrations/src/hotel-costs/`).
  - `da8c0a5`: Added 30-day realistic fixture month (`tests/fixtures/pms/housekeeping-timeclock-nov-2026.csv`) and mutation-verified acceptance suite (`tests/phase3/hotel-cost-side.test.ts`), proving zero single-day electric-bill CPOR spike, exact `OpEx + CapEx/PIP` reconciliation, CapEx exclusion from CPOR, and exact `34.9 vs. 35.0` min/checkout-eq threshold firing.
  - `bfd2825`: Built Neon PostgreSQL tenant-silo repository (`apps/web/src/lib/hotel-costs-repo.ts`), private API routes (`POST /api/hotel/costs/invoices`, `POST /api/hotel/costs/housekeeping`, `GET /api/hotel/costs/summary`), upgraded `/dashboard/hotel` UI (`HotelCostAndHousekeepingPanel.tsx`, `HotelNightAuditWorkspace.tsx` showing OpEx vs. CapEx/PIP totals, CPOR, Operating Net RevPAR, and housekeeping flags with zero browser money math), and API acceptance tests (`tests/phase3/hotel-costs-api.test.ts`).
  - `625bff3`: Recorded Phase 3 completion and added Phase 3 CI gate.
- **Phase 3 Production Deploy Verified:** Pushed by founder (`625bff3`) and live on Vercel (`dpl_FbvDzUMutNpLje7PAd5bvbEfRwrB`, `READY`); `migrate-control-plane.ts` applied `0005_hotel_costs_and_accruals.sql` cleanly on Neon (`47/47` tenant tables with `FORCE RLS`).
- **Remaining Unverified Item:** Live PostgreSQL 16 execution of `scripts/verify-postgres-rls.sh` requires local Docker/`psql` or GitHub Actions CI.

### Phase 4: OTA & Delivery Payout Reconciliation *(Completed 2026-12-13)*
- **Completed Commits:**
  - `dc6216c`: Added `packages/tenant-db/sql/0006_payout_reconciliation.sql` (`ota_payout_statements`, `ota_payout_lines`, `delivery_payout_statements`, `payout_reconciliation_mismatches`) with SHA-256 idempotency, zero float columns, and `ENABLE + FORCE ROW LEVEL SECURITY` (**51/51 tenant tables = 100% FORCE RLS**); updated `schema.ts`, `tenant-silo.ts`, `migrate-control-plane.ts`, `verify-postgres-rls.sh`, and `tests/phase1/rls-enforcement.test.ts`.
  - `c456c39`: Built file-first CSV connectors behind `OtaPayoutConnector` & `DeliveryPayoutConnector` plus deterministic reconciliation engines in `packages/integrations/src/reconciliation/`:
    - **Hotel OTA & VCC (`ota-reconciliation.ts`):** Matches Expedia, Booking.com, Airbnb, Vrbo, and Card Processor payouts against `hotel_folios`, detecting `UNCHARGED_VCC`, `PARTIAL_VCC_CHARGE`, `COMMISSION_CREEP`, `NOSHOW_DISPUTE`, `CANCELLATION_DISPUTE`, `UNMATCHED_PAYOUT_LINE`, `UNMATCHED_FOLIO`, and `CLEAN_MATCH`, plus computing `otaCommissionsByDate` for **Post-OTA Net RevPAR**.
    - **Restaurant 3PD Delivery & Tax (`delivery-reconciliation.ts`):** Matches DoorDash, Uber Eats, and Grubhub payouts against POS `delivery_channel_daily_sales` & store `sales_tax_bps`, detecting `COMMISSION_CREEP`, `WITHHELD_REFUND`, `TAX_DISCREPANCY`, `GROSS_SALES_MISMATCH`, `UNMATCHED_PAYOUT_LINE`, `UNMATCHED_POS_CHANNEL_DAY`, and `CLEAN_MATCH`.
    - Both connectors enforce exact per-line & statement-total reconciliation (`0n` diff — write nothing on failure) and log field names & types ONLY (`summarizePayloadShape`) on unrecognized shapes.
  - `da4edf4`: Added realistic CSV fixtures (`tests/fixtures/reconciliation/ota-payout-statement-2026-10.csv`, `doordash-payout-2026-10.csv`) and mutation-verified acceptance tests (`tests/phase4/payout-reconciliation.test.ts`).
  - `2188516`: Built Neon RLS repository (`apps/web/src/lib/reconciliation-repo.ts`), wired `ota_payout_lines` into `hotel-costs-repo.ts` to persist **Post-OTA Net RevPAR** on `daily_kpi_snapshots`, added private API routes (`POST /api/reconciliation/ota`, `POST /api/reconciliation/delivery`, `GET /api/reconciliation/mismatches`), added dual-vertical UI (`PayoutReconciliationPanel.tsx`, `/dashboard/reconciliation`, wired into `/dashboard/hotel` & `AppShell.tsx`), and added API tests (`tests/phase4/payout-reconciliation-api.test.ts`).
  - `447608f`: Recorded Phase 4 completion and added Phase 4 CI gate.
- **Phase 4 Production Deploy Verified:** Pushed by founder (`447608f`) and live on Vercel (`dpl_4YiC7VgK9tDG8seHkgQNAzyAskAM`, `READY`); `migrate-control-plane.ts` applied `0006_payout_reconciliation.sql` cleanly on Neon (`51/51` tenant tables with `FORCE RLS`).
- **Remaining Unverified Item:** Live PostgreSQL 16 execution of `scripts/verify-postgres-rls.sh` requires local Docker/`psql` or GitHub Actions CI.

### Phase 5: Dual-Vertical 6:00 AM Local-Time Digest (SMS, WhatsApp & Email) *(Completed 2026-12-13)*
- **Completed Commits:**
  - `7dcb371`: Added `packages/tenant-db/sql/0007_digest_dispatch.sql` introducing `digest_dispatch_log` (`UNIQUE (user_id, location_id, business_date, channel)` for strict database-enforced idempotency) and extending `notification_preferences` (`daily_brief_local_time` default `06:00:00`, `skip_when_partial`, `timezone_override`, `sms_phone_e164`) with `ENABLE + FORCE ROW LEVEL SECURITY` (**52/52 tenant tables = 100% FORCE RLS**); updated `schema.ts`, `tenant-silo.ts`, `migrate-control-plane.ts`, `verify-postgres-rls.sh`, and `tests/phase1/rls-enforcement.test.ts`.
  - `cd86d41`: Built pure IANA timezone/DST scheduler (`packages/integrations/src/digest/timezone-scheduler.ts` — zero UTC bucketing, handles 5+ US zones, business-day cutoffs/night-audit times, Spring Forward 23h days & skipped-hour catchup, and Fall Back 25h days) + pure snapshot-only dual-vertical digest engine (`packages/integrations/src/digest/snapshot-digest.ts` — zero math in rendering, skips missing/`UNSYNCED` snapshots, marks `PARTIAL` with named missing inputs, distinct `CLOSED`/`ZERO_ACTIVITY`, role-based redaction for `GM`/`CHEF`/`AP_CLERK`/`VIEWER`, verified HTTPS deep links, HTML escaping, and idempotent `dispatchDualVerticalDigests`).
  - `b60b6ba`: Added mutation-verified Phase 5 acceptance tests (`tests/phase5/dual-vertical-digest.test.ts`) across 5 US timezones (`America/New_York`, `America/Chicago`, `America/Denver`, `America/Los_Angeles`, `America/Phoenix`) + 2026 Spring Forward & Fall Back DST boundaries, role redaction, missing/partial rules, and strict idempotency.
  - `46d5baf`, `ba3d641`, `d2d4ce0`: Built Neon RLS digest repository (`apps/web/src/lib/digest-repo.ts`), migrated `GET`/`POST /api/settings/notifications` off server memory to PostgreSQL `notification_preferences` (strict `requireSession` + IANA timezone validation), upgraded `GET /api/cron/daily-profit-brief` to dispatch both Hotel & Restaurant stored snapshots idempotently per local send window, upgraded `GET /api/notifications/digest-preview` & `WhatsAppSettingsForm.tsx`, and added API acceptance tests (`tests/phase5/digest-api.test.ts`).
- **Phase 5 Production Deploy Verified:** Pushed by founder (`d2d4ce0`) and live on Vercel (`dpl_3XxoLWMDYshKHayFWNqeTni4yXDN`, `READY`); `migrate-control-plane.ts` applied `0007_digest_dispatch.sql` cleanly on Neon (`52/52` tenant tables with `FORCE RLS`).
- **Remaining Unverified Items:** (1) Live PostgreSQL 16 execution of `scripts/verify-postgres-rls.sh` requires local Docker/`psql` or GitHub Actions CI; (2) `vercel.json` retains `"0 11 * * *"` so Vercel Hobby deployments stay valid — switch to `"0 * * * *"` (or `"*/15 * * * *"`) on Vercel Pro or an external scheduler calling `/api/cron/daily-profit-brief` with `Bearer $CRON_SECRET` to trigger every US timezone at exact local 6:00 AM.

### Phase 6: Alerts & Anomaly Detection (Both Verticals) *(Completed 2026-12-13)*
- **Completed Commits:**
  - `bc19266`: Added `packages/tenant-db/sql/0008_anomaly_alerts.sql` introducing `operational_anomaly_alerts` (`UNIQUE (location_id, alert_category, reference_key)`) and configurable per-location thresholds (`baseline_window_days`, `utility_spike_threshold_bps`, `labor_ot_drift_threshold_bps`) with `ENABLE + FORCE ROW LEVEL SECURITY` (**53/53 tenant tables = 100% FORCE RLS**); updated `schema.ts`, `tenant-silo.ts`, `migrate-control-plane.ts`, `verify-postgres-rls.sh`, and `tests/phase1/rls-enforcement.test.ts`.
  - `b63d531`: Built deterministic BigInt anomaly detection engines in `packages/integrations/src/anomalies/`:
    - **Normalized Unit-Cost Price Creep & Pack-Size Shrink (`invoice-anomalies.ts`):** Uses `parsePackSpec` + `divRoundHalfEven` to detect shrinkflation even when case price is unchanged (e.g. `1/40 LB` → `1/36 LB` at `$120/case` = `+11.11%/LB` → `PACK_SIZE_SHRINK`), enforces exact threshold silence (`2.9%` & `2.99%` silent at `3.0%` threshold), detects `SUBSTITUTION_UPCHARGE` and `SHORT_SHIP`, and stays strictly silent on zero/missing baselines.
    - **Hotel Utility $/Occupied Room & Dual-Vertical Labor OT Drift (`utility-and-labor-anomalies.ts`):** Detects hotel water/sewer/electric/HVAC leaks normalized per occupied room (`UTILITY_PER_OCC_ROOM_SPIKE`) and kitchen/housekeeping overtime drift (`LABOR_OVERTIME_DRIFT`) with zero-room / zero-hour / missing-baseline silence.
  - `9172d07`: Added mutation-verified acceptance suite (`tests/phase6/anomaly-detection.test.ts`).
  - `6afacfd`: Built Neon RLS repository (`apps/web/src/lib/anomalies-repo.ts`), wired `operational_anomaly_alerts` into `digest-repo.ts` so utility/pack-shrink spikes automatically surface in the 6:00 AM digest, added private APIs (`GET`/`PATCH /api/anomalies`, `POST /api/anomalies/scan`), replaced hardcoded HBK demo rows on `/dashboard/price-guard` with live private `AnomalyCommandPanel.tsx`, and added API tests (`tests/phase6/anomalies-api.test.ts`).
- **Phase 6 Production Deploy Verified:** Pushed by founder (`1abf5e4`) and live on Vercel (`dpl_88as4Bp7jCvsMfo44yrw4VDpihip`, `READY`); `migrate-control-plane.ts` applied `0008_anomaly_alerts.sql` cleanly on Neon (`53/53` tenant tables with `FORCE RLS`).
- **Remaining Unverified Item:** Live PostgreSQL 16 execution of `scripts/verify-postgres-rls.sh` (`53/53` tables) requires local Docker/`psql` or GitHub Actions CI; optional `pgvector` semantic SKU matching awaits an approved embedding provider API key & Neon extension enablement (deterministic pack-spec + canonical SKU matching works without external credentials).

### Phase 7: CPA Portal & Lender/Franchisor Exports *(Completed 2026-12-14)*
- **Completed Commits:**
  - `f223397`: Added `packages/control-db/sql/0009_readonly_cpa_lender_roles.sql` (`CPA_READONLY`, `LENDER_VIEWER` in `tenant_memberships.role`), `packages/tenant-db/sql/0009_cpa_readonly_and_exports.sql` (`app_can_mutate_tenant_data()` + PostgreSQL `AS RESTRICTIVE FOR INSERT/UPDATE/DELETE` policies across core financial tables + `accounting_periods` P&L totals & control-hash payload JSON), Edge Middleware Layer 2 Read-Only Role Barrier (`403 READ_ONLY_ROLE_FORBIDDEN` on non-`GET`/`HEAD`/`OPTIONS` `protected-api` calls), and `verify-postgres-rls.sh` read-only write-denial check.
  - `b9f8028`: Built pure integer-millicent accounting export engine in `packages/domain-accounting/src/cpa-exports.ts`:
    - **Lender-Ready Monthly P&L (`buildMonthlyLenderPnl`):** Strictly separates routine **OpEx** (`NOI`) from below-the-line **CapEx / Franchise PIP** (`FF&E`, `PTAC`, `Signage`, `Bedding`) for Hotels (USALI 12th Ed.) and Restaurants, computes sum-based KPI roll-ups (never averaged percentages), and excludes pass-through sales/occupancy taxes from revenue & OpEx.
    - **Period Close Control Hash (`computePeriodCloseControlHash`):** Deterministic, order-independent, 1-millicent tamper-sensitive 64-char hex SHA-256 over daily ledgers, verified invoices, and P&L totals.
    - **Sales & Occupancy Tax Exports (`buildTaxExportReport`, `renderLenderPnlCsv`, `renderTaxExportCsv`):** Generates Restaurant `SALES_TAX` and Hotel `OCCUPANCY_TAX` filing reports net of OTA/marketplace-remitted tax with CWE-1236 formula-injection neutralization (`escapeSafeCsvText`).
  - `7500c32`: Added mutation-verified unit test suite (`tests/phase7/cpa-exports-and-period-close.test.ts` — proved all 3 injected bugs caught: CapEx/PIP leak into OpEx, omitted invoice in control hash, and unescaped CSV formula injection).
  - `97a2e2e`: Built Neon RLS repository (`apps/web/src/lib/cpa-exports-repo.ts`), private export endpoints (`GET /api/cpa/pnl` and `GET /api/cpa/tax-export` supporting `?format=json|csv`), and migrated `POST`/`GET /api/accounting/lock-period` off legacy server memory (`rt.lockedPeriods`) onto PostgreSQL `accounting_periods` with SHA-256 control hash persistence and `409 ACCOUNTING_PERIOD_ALREADY_LOCKED` on re-lock.
  - `0a4bc27`: Built live private `CpaLenderPortalPanel.tsx`, upgraded `/dashboard/cpa` and `/dashboard/tax-docs` with `requirePageSession()` (eliminating legacy hardcoded `"HBK Atlanta"` / `"Spice Garden"` / `"Southfork"` demo rows), and added mutation-verified API & RBAC middleware tests (`tests/phase7/cpa-portal-api.test.ts`).
- **Phase 7 Production Deploy Verified:** Pushed by founder (`82a75d1`) and live on Vercel (`dpl_GXQhbsUBf3uEAqx3Wcnfc5pN6pyF`, `READY`); `migrate-control-plane.ts` applied `0009_readonly_cpa_lender_roles.sql` and `0009_cpa_readonly_and_exports.sql` cleanly on Neon.
- **Remaining Unverified Item:** Live PostgreSQL 16 execution of `scripts/verify-postgres-rls.sh` (including the new `CPA_READONLY` `RESTRICTIVE` INSERT-rejection check) requires local Docker/`psql` or GitHub Actions CI.

### Phase 8: Mobile (`apps/mobile` Expo iOS & Android) *(Completed 2026-12-14)*
- **Completed Commits:**
  - `c309b70`: Upgraded `apps/mobile/app.config.js` & `package.json` to v2.0.0 (`minSdkVersion: 26`, `targetSdkVersion: 35`, `compileSdkVersion: 35`, `versionCode: 4`, `orientation: "default"` for tablet split views, `.aab` production build in `eas.json`), added idempotent Expo Config Plugin `apps/mobile/plugins/withCameraXAndMlKit.js` injecting Jetpack CameraX `1.4.0` + Google ML Kit Document Scanner `16.0.0-beta1`, replaced static placeholder `public/.well-known/assetlinks.json` with env-driven `apps/web/src/app/.well-known/assetlinks.json/route.ts` (`ANDROID_SHA256_CERT_FINGERPRINTS`), and expanded `apple-app-site-association/route.ts` (`APPLE_TEAM_ID`) with all Hotel, Reconciliation, Price Guard & CPA deep-link routes.
  - `1170aaa`: Built pure, unit-tested `apps/mobile/src/navigation/deep-links.ts` (strict allowlist for `cashcall.io` / `app.cashcall.io` / `portal.hbk-usa.net` / `cashcall://`), `apps/mobile/src/layout/responsive.ts` + `useResponsiveLayout.ts` (`>= 600dp` tablet split master-detail breakpoint), dual-vertical `apps/mobile/src/offline/scan-queue-core.ts` (`invoice`, `z_report`, `hotel_night_audit`, `hotel_utility_bill`, `ota_statement`, SHA-256 local dedup, stale upload recovery, 12-retry backoff ceiling), and `apps/mobile/src/scanner/document-scanner.ts` (CameraX + ML Kit bridge).
  - `f0c26b7`: Hardened `apps/mobile/src/security/biometric-gate.ts` & `AuthContext.tsx` (removed `UNLOCK_ZK_VAULT` & `APPROVE_BILL_PAY`, added hardware-keystore biometric session lock toggle), removed client-side floating-point money math & `/api/ap/pay` payment execution from `apps/mobile/src/api/client.ts`, added Zod-validated server-only clients for Hotel Snapshots, Hotel Costs/Housekeeping, OTA/3PD Mismatches, Anomalies & CPA Overview, and replaced unlabeled demo data in `mobile-dto.ts` with explicitly labeled dual-vertical static sample fixtures.
  - `d7d2608`: Upgraded all mobile screens (`_layout.tsx`, `sandbox.tsx`, and all 5 tabs) with verified deep-link listener + biometric session unlock gate, Hotel + Restaurant command cards, `>= 600dp` tablet split master-detail layouts, CameraX + ML Kit offline dual-vertical capture (zero fabricated line items), Hotel Housekeeping minutes/room pulse, read-only CPA closed-period hashes, and honest FinTech Hooks-Only Roadmap card (zero live money movement).
  - `d481dae`: Hardened raw percent-encoded dot-segment traversal check prior to WHATWG URL normalization in `deep-links.ts` and added mutation-verified Phase 8 test suites (`tests/phase8/mobile-deep-links-and-tablet.test.ts` & `tests/phase8/mobile-offline-queue.test.ts`).
- **Phase 8 Production Deploy Verified:** Pushed by founder (`3fe17be`) and live on Vercel (`dpl_D1oCjXnfbnGyHctsX8c5DDQZs5Nw`, `READY`).
- **Remaining Unverified Items:** (1) Native `.aab` compilation via `eas build --profile production --platform android` and on-device hardware testing of Android CameraX / ML Kit Document Scanner & Face ID / Biometrics require an EAS build + physical iOS/Android phone & `>= 600dp` tablet; (2) Set `ANDROID_SHA256_CERT_FINGERPRINTS` (Play App Signing SHA-256) and `APPLE_TEAM_ID` (10-char Apple Team ID) in Vercel production env vars for OS-verified App Links / Universal Links.

### Phase 9: Fintech Hooks Only (Zero Money Movement, Credit, or Third-Party Data Sharing) *(Completed 2026-12-15)*
- **Completed Commits:**
  - `58e36ae`: Added `packages/tenant-db/sql/0010_fintech_hooks_only.sql` extending `vendors` (W-9/1099 metadata, masked `tax_id_last4`, `payable_enabled`, KMS remit placeholder) & `invoices` (`payable_status`, dual-control approver timestamps, `external_payment_ref`), creating append-only `fintech_double_entry_ledger` (enforced by both `enforce_append_only_record()` trigger blocking `UPDATE`/`DELETE` AND `enforce_open_accounting_period()` blocking inserts into `LOCKED` periods; also attached append-only trigger to `ap_payment_ledger_entries`) and append-only `tenant_consent_ledger` (immutability trigger on `UPDATE`/`DELETE`), with **55/55 tenant tables = 100% `FORCE RLS`** + `RESTRICTIVE` read-only barriers; updated `schema.ts`, `tenant-silo.ts`, `migrate-control-plane.ts`, `verify-postgres-rls.sh`, and `rls-enforcement.test.ts`.
  - `689c988`, `bdf4172`: Built pure integer-millicent Fintech hooks domain engine (`packages/domain-accounting/src/fintech-hooks.ts` — `evaluatePayableStatusTransition`, `buildBalancedDoubleEntryGroup`, `buildReversingDoubleEntryGroup`, `deriveEffectiveConsentStates`, `hashConsentDisclosureText`) and added mutation-verified unit tests (`tests/phase9/fintech-hooks.test.ts`).
  - `823a48c`: Quarantined legacy mock execution endpoints (`POST /api/ap/pay` → `501 FINTECH_EXECUTION_DISABLED_HOOKS_ONLY`, `POST /api/ap/net-terms` → `501 FINTECH_CREDIT_DISABLED_HOOKS_ONLY`, `POST /api/gpo/enroll` → `501 FINTECH_DATA_SHARING_DISABLED_HOOKS_ONLY`, all requiring verified sessions) and built Neon RLS hooks-only APIs (`/api/fintech/vendors`, `/api/fintech/payables`, `/api/fintech/ledger`, `/api/fintech/consent`).
  - `a207bdf`: Built live `FintechHooksConsole.tsx`, upgraded `/dashboard/bill-pay`, `/dashboard/financing`, and `/dashboard/gpo` with `requirePageSession()` (removing legacy mock live ACH/Kanmon/Dining Alliance claims), and added mutation-verified quarantine & hooks API tests (`tests/phase9/fintech-hooks-api.test.ts`).
- **Remaining Unverified Items:** (1) Live PostgreSQL 16 execution of `scripts/verify-postgres-rls.sh` (`55/55` tables + `enforce_append_only_record()` trigger check) requires local Docker/`psql` or GitHub Actions CI; (2) Neon production migration `0010_fintech_hooks_only.sql` applies automatically via `scripts/migrate-control-plane.ts` upon push & Vercel deploy; (3) Actual payment disbursement, GPO rebate payouts, and working-capital/PIP financing remain intentionally disabled until licensed partner contracts are executed.

---

## 6. Assumptions Made

1. **Stack Continuity:** We keep Next.js `15.5.29` (Vercel), Neon Serverless PostgreSQL (`@neondatabase/serverless`), custom HMAC-SHA256 + TOTP session auth, Resend (email), Twilio (SMS/WhatsApp), Stripe (SaaS billing), and Expo SDK `52` (`apps/mobile`).
2. **Existing Restaurant Tests Remain Green:** All 84 existing tests stay passing (or are explicitly upgraded with your approval where they tested old defaults like `computeRatioBps(_, 0n) === 0` or HBK canary fallbacks).
3. **File-First Ingestion Before Partner APIs:** All hotel PMS (Cloudbeds, Mews, Opera, Maestro, legacy motel exports), OTA statements (Expedia, Booking.com, Airbnb, Vrbo), and payroll registers ship with **CSV/PDF file import behind a connector interface first**; live API clients are added only after partner credentials and current vendor API documentation are obtained.
4. **No Production Pushes or Paid Accounts:** All work runs locally with small, reviewable commits; push/deploy commands are handed to you.
5. **Untracked Workspace Artifacts Left Untouched:** Existing untracked local files (`CashCall_v2_Audit_Remediation_and_Live_Production_Report.pdf`, `Cashcall_antigravity/`, `docs/audit-artifacts/`, `push_v2_auth_live.command`) will not be modified or staged.

---

## 7. Locked Founder Decisions (`<ask_before_you_build>`) — Confirmed 2026-12-12

All 6 pre-Phase-1 decisions were approved by the founder (`"use your recommendations and start Phase 1" and reprice both seperately as being competitive in the market and little lesser`):

| # | Decision Topic | Locked Decision | Implementation Impact |
| :---: | :--- | :--- | :--- |
| **1** | **Tenancy & Money Precision** | **Keep Neon Postgres schema-per-tenant (`tenant_<id>`)** with `FORCE ROW LEVEL SECURITY` + explicit policies on **100% of tenant tables** (41/41) + real PostgreSQL two-tenant CI gate. **Keep `BIGINT` millicents** (`10⁻⁵` USD) internally, enforcing **round half-even** (banker's rounding) at final steps and `null` (displayed as `"No data"`) on every zero denominator. | Single `locations` table with `vertical IN ('RESTAURANT', 'HOTEL')`; zero parallel `property_id`; zero floating point in money paths. |
| **2** | **Hotel Room Accounting Rules** | USALI 12th Ed. defaults, all configurable per location: **Available Rooms** = `Total − OOO` (`house_use_reduces_available = false` default); **Comp rooms** excluded from paid Occupancy/ADR (`comp_rooms_in_occupancy = false` default); **Resort fees** excluded from Room Revenue (`include_resort_fees_in_room_rev = false` default). Store **both** `netRevparOperating` (ex-OTA) and `netRevparPostOta` (post-OTA commissions). | Stored on `locations` and snapshotted on every `daily_kpi_snapshots` row for exact reproducibility. |
| **3** | **Business-Day Cutoff** | **Restaurants:** location IANA timezone + configurable cutoff (default `04:00` local). **Hotels:** PMS night-audit date (`night_audit_local_time` default `03:00` local). Never bucket by UTC. | Enforced in `locations` schema and Phase 2/5 ingestion & digest logic. |
| **4** | **First 2 Hotel PMS Export Formats (Phase 2)** | **Pending real anonymized sample files from founder before Phase 2.** Do not invent a PMS export format. | Phase 1 builds vertical foundation, KPI formulas, RLS, and pricing; we pause before Phase 2 for 2 real PMS sample CSV/PDF files (e.g., Cloudbeds, Opera, Maestro, Mews, or motel PMS). |
| **5** | **Separate Competitive Pricing Tiers (`packages/pricing-config`)** | Separate competitive pricing for both verticals, positioned slightly below market leaders (Restaurant365 / MarginEdge `$300–$450+`; Hotel M3 / profit tools `$350–$600+`) and below the spec's `$199 / $349–$399` ceiling:<br>• **Restaurants (Annual / M2M):** Core **`$149 / $169`**, Pro **`$219 / $249`**, CPA Wholesale **`$119 / $139`**.<br>• **Hotels & Motels (20–150 keys, Annual / M2M):** Hotel Core **`$179 / $199`**, Hotel Pro **`$299 / $339`**, Hotel CPA Wholesale **`$149 / $169`**. | One single source of truth in `packages/pricing-config/src/index.ts`, mirrored in `packages/control-db/sql/0008_hospitality_v2_plans.sql`, Stripe checkout, and `/pricing`. |
| **6** | **Fintech Hooks-Only & "Zero-Knowledge" Scrub** | Scrub all user-facing `"Zero-Knowledge"` / `"ZK Vault"` claims across web & mobile → accurate server-side KMS envelope encryption / hardware keystore wording. Label Bill Pay / Net-Terms / GPO / PIP Financing explicitly as **Roadmap / Hooks Only** (zero live money movement or credit). Remove `ten_hbk_canary` special-cases and invented default percentages from live digest/summary paths. | Enforced in Phase 1 with regression tests asserting zero ZK strings and zero fabricated numbers on missing inputs. |

---

## 8. Reconciliation Against Attached PDF (`Master Product & Technical Specification v2.0`)

The attached 5-page PDF aligns closely with the **product vision and feature set** (dual-vertical Restaurants + Hotels & Motels 20–150 keys, 3-tier hotel ingestion, 5 hotel modules, 6:00 AM digest, 5-tab mobile UX + 600dp+ tablets, and `$199 / $349–$399` SaaS pricing), **but directly conflicts with the prompt's `<engineering_rules>` and the live codebase in 6 places** (where `<engineering_rules>` explicitly take precedence):

| # | Conflict | Attached PDF (v2.0) | Prompt `<engineering_rules>` / Codebase | Recommended Resolution |
| :---: | :--- | :--- | :--- | :--- |
| **A** | **Database provider** | "PostgreSQL on **Supabase**" (pp. 1, 5) | Keep existing stack (**Neon Serverless PostgreSQL**); `@supabase/supabase-js` is banned in ESLint (`AUD-039`). | **Follow prompt / codebase:** stay on Neon Postgres with full `FORCE RLS` + real Postgres CI test. |
| **B** | **Hotel entity key** | Separate `property_id` for hotels (p. 1) | *"A hotel is a location with `vertical = 'HOTEL'`; do not create a parallel `property_id` hierarchy."* | **Follow prompt:** single `locations` table with `vertical IN ('RESTAURANT', 'HOTEL')`. |
| **C** | **"Zero-Knowledge" encryption** | Claims client-side "Zero-Knowledge AES-256" for bank creds & pricing (pp. 1, 2, 5) | Cannot apply to server-synced credentials/OCR/digest; use **server-side KMS envelope encryption** and never call it "zero-knowledge". | **Follow prompt:** KMS envelope encryption + Android Keystore/biometrics; scrub "zero-knowledge" copy. |
| **D** | **`Net RevPAR` formula** | `RevPAR − (CPOR × Occ%) − Per-Available-Room OTA Commissions` (p. 3) | `RevPAR − (CPOR × Occ%)` (no OTA deduction) | **Store and display both** (`netRevparOperating` ex-OTA and `netRevparPostOta` after OTA commissions, marked `PARTIAL` if OTA payouts are missing) so owners & lenders see the exact bridge. |
| **E** | **Price-creep threshold & baseline** | `>2% vs. trailing 30-day baseline` (p. 2) | Phase 6 acceptance tests `3%` (`2.9%` silent); codebase defaults to `>3%` (`300 bps`) vs. 90-day median + `$25/wk` floor. | **Keep configurable per location** (default `300 bps` / 90d median, with configurable `baseline_window_days` `30 | 90`). |
| **F** | **"Completed" claims & marketing honesty** | Claims VLM OCR, Supabase RLS & 35+ locations "Completed" (p. 5); adds dual-vertical ROI calculator (pp. 4–5). | State only what is actually deployed; label roadmap items as roadmap; fintech is hooks-only (no live money movement or credit). | **Follow prompt:** build honest, labeled roadmap copy + clearly labeled illustrative ROI calculator (if wanted in web phase), zero unverified claims. |

