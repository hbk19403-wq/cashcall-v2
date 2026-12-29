/**
 * CashCall v2 — Idempotent 55-Table Neon Migrator & HBK Canary Seeder
 * 1. Applies packages/control-db/sql/0001_control_plane_init.sql (15 tables + 6 indexes) to `public`.
 * 2. Provisions isolated HBK Canary Tenant Silo schema `tenant_hbk` and applies
 *    packages/tenant-db/sql/0001_tenant_silo_init.sql (40 tables, 6 generated cols, 10 indexes,
 *    7 RLS policies, 4 period-lock & audit-immutability triggers).
 * 3. Registers HBK Canary Tenant #1 (`ten_hbk_canary`) and seeds all 6 HBK locations + ledgers.
 * Safe to run on every Vercel build/deploy; skips cleanly when no DATABASE_URL is configured.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { neon } from "@neondatabase/serverless";

/**
 * Splits PostgreSQL DDL into top-level statements while preserving $$ ... $$ PL/pgSQL bodies
 * and single-quoted string literals.
 */
function splitPostgresStatements(sqlText: string): string[] {
  const statements: string[] = [];
  let current = "";
  let inSingleQuote = false;
  let inDollarQuote = false;
  let i = 0;

  while (i < sqlText.length) {
    const ch = sqlText[i]!;
    const next = sqlText[i + 1] ?? "";

    // Strip -- line comments when outside quotes
    if (!inSingleQuote && !inDollarQuote && ch === "-" && next === "-") {
      while (i < sqlText.length && sqlText[i] !== "\n") i++;
      continue;
    }

    // Toggle $$ dollar-quoted PL/pgSQL blocks
    if (!inSingleQuote && ch === "$" && next === "$") {
      inDollarQuote = !inDollarQuote;
      current += "$$";
      i += 2;
      continue;
    }

    // Toggle single-quoted strings (respecting '' escape)
    if (!inDollarQuote && ch === "'") {
      current += ch;
      if (inSingleQuote && next === "'") {
        current += "'";
        i += 2;
        continue;
      }
      inSingleQuote = !inSingleQuote;
      i++;
      continue;
    }

    if (!inSingleQuote && !inDollarQuote && ch === ";") {
      const trimmed = current.trim();
      if (trimmed.length > 0) statements.push(trimmed);
      current = "";
      i++;
      continue;
    }

    current += ch;
    i++;
  }

  const tail = current.trim();
  if (tail.length > 0) statements.push(tail);
  return statements;
}

const HBK_SEED_LOCATIONS = [
  {
    id: "loc_hbk_atl",
    code: "HBK-ATL",
    name: "HBK Atlanta",
    state: "GA",
    tz: "America/New_York",
    taxBps: 890,
    netSalesMc: "16245000000", // $162,450.00
    salariedMc: "1480000000", // $14,800.00
    hourlyRegMc: "2350000000",
    hourlyOtMc: "300000000",
    burdenMc: "516070000"
  },
  {
    id: "loc_hbk_frs",
    code: "HBK-FRS",
    name: "HBK Frisco",
    state: "TX",
    tz: "America/Chicago",
    taxBps: 825,
    netSalesMc: "15590000000", // $155,900.00
    salariedMc: "1420000000",
    hourlyRegMc: "2340000000",
    hourlyOtMc: "310000000",
    burdenMc: "513460000"
  },
  {
    id: "loc_hbk_isl",
    code: "HBK-ISL",
    name: "HBK Iselin",
    state: "NJ",
    tz: "America/New_York",
    taxBps: 663,
    netSalesMc: "14820000000", // $148,200.00
    salariedMc: "1390000000",
    hourlyRegMc: "2120000000",
    hourlyOtMc: "240000000",
    burdenMc: "473700000"
  },
  {
    id: "loc_hbk_law",
    code: "HBK-LAW",
    name: "HBK Lawrenceville",
    state: "GA",
    tz: "America/New_York",
    taxBps: 600,
    netSalesMc: "13910000000", // $139,100.00
    salariedMc: "1310000000",
    hourlyRegMc: "2050000000",
    hourlyOtMc: "250000000",
    burdenMc: "451720000"
  },
  {
    id: "loc_hbk_roy",
    code: "HBK-ROY",
    name: "HBK Royersford",
    state: "PA",
    tz: "America/New_York",
    taxBps: 600,
    netSalesMc: "12160000000", // $121,600.00
    salariedMc: "1240000000",
    hourlyRegMc: "1730000000",
    hourlyOtMc: "160000000",
    burdenMc: "396400000"
  },
  {
    id: "loc_hbk_tpa",
    code: "HBK-TPA",
    name: "HBK Tampa",
    state: "FL",
    tz: "America/New_York",
    taxBps: 750,
    netSalesMc: "13480000000", // $134,800.00
    salariedMc: "1290000000",
    hourlyRegMc: "1940000000",
    hourlyOtMc: "220000000",
    burdenMc: "432240000"
  }
];

async function main(): Promise<void> {
  const dbUrl =
    process.env.CONTROL_PLANE_DATABASE_URL ||
    process.env.DATABASE_URL_UNPOOLED ||
    process.env.POSTGRES_URL_NON_POOLING ||
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL;

  if (!dbUrl) {
    console.log("[migrate-control-plane] No DATABASE_URL configured; skipping migration.");
    return;
  }

  const __filename = fileURLToPath(import.meta.url);
  const __dirname = path.dirname(__filename);
  const controlSqlPath = path.resolve(
    __dirname,
    "../packages/control-db/sql/0001_control_plane_init.sql"
  );
  const trialSqlPath = path.resolve(
    __dirname,
    "../packages/control-db/sql/0002_trial_access_requests.sql"
  );
  const stripeSqlPath = path.resolve(
    __dirname,
    "../packages/control-db/sql/0003_stripe_billing.sql"
  );
  const plgAuditSqlPath = path.resolve(
    __dirname,
    "../packages/control-db/sql/0004_plg_audit_leads.sql"
  );
  const salesCrmSqlPath = path.resolve(
    __dirname,
    "../packages/control-db/sql/0005_admin_sales_crm.sql"
  );
  const integrationsSqlPath = path.resolve(
    __dirname,
    "../packages/control-db/sql/0006_tenant_integrations.sql"
  );
  const crmContactsSqlPath = path.resolve(
    __dirname,
    "../packages/control-db/sql/0007_sales_crm_contacts.sql"
  );
  const hospitalityPlansSqlPath = path.resolve(
    __dirname,
    "../packages/control-db/sql/0008_hospitality_v2_plans.sql"
  );
  const readonlyRolesSqlPath = path.resolve(
    __dirname,
    "../packages/control-db/sql/0009_readonly_cpa_lender_roles.sql"
  );
  const trialHotelPmsSqlPath = path.resolve(
    __dirname,
    "../packages/control-db/sql/0010_trial_requests_hotel_pms.sql"
  );
  const paperclipControlSqlPath = path.resolve(
    __dirname,
    "../packages/control-db/sql/0011_paperclip_ai_control_plane.sql"
  );
  const tenantSqlPath = path.resolve(
    __dirname,
    "../packages/tenant-db/sql/0001_tenant_silo_init.sql"
  );
  const tenantRlsPath = path.resolve(
    __dirname,
    "../packages/tenant-db/sql/0002_tenant_rls_hardening.sql"
  );
  const tenantV2FoundationPath = path.resolve(
    __dirname,
    "../packages/tenant-db/sql/0003_hospitality_v2_foundation.sql"
  );
  const tenantHotelNightAuditPath = path.resolve(
    __dirname,
    "../packages/tenant-db/sql/0004_hotel_night_audit.sql"
  );
  const tenantHotelCostsPath = path.resolve(
    __dirname,
    "../packages/tenant-db/sql/0005_hotel_costs_and_accruals.sql"
  );
  const tenantPayoutReconcilPath = path.resolve(
    __dirname,
    "../packages/tenant-db/sql/0006_payout_reconciliation.sql"
  );
  const tenantDigestDispatchPath = path.resolve(
    __dirname,
    "../packages/tenant-db/sql/0007_digest_dispatch.sql"
  );
  const tenantAnomalyAlertsPath = path.resolve(
    __dirname,
    "../packages/tenant-db/sql/0008_anomaly_alerts.sql"
  );
  const tenantCpaReadonlyPath = path.resolve(
    __dirname,
    "../packages/tenant-db/sql/0009_cpa_readonly_and_exports.sql"
  );
  const tenantFintechHooksPath = path.resolve(
    __dirname,
    "../packages/tenant-db/sql/0010_fintech_hooks_only.sql"
  );

  const sql = neon(dbUrl);

  // 1. Apply 15-table Control Plane schema + 0002–0007 migrations to `public`
  const controlStatements = splitPostgresStatements(fs.readFileSync(controlSqlPath, "utf8"));
  for (const stmt of controlStatements) {
    await sql.query(stmt);
  }
  if (fs.existsSync(trialSqlPath)) {
    const trialStatements = splitPostgresStatements(fs.readFileSync(trialSqlPath, "utf8"));
    for (const stmt of trialStatements) {
      await sql.query(stmt);
    }
  }
  if (fs.existsSync(stripeSqlPath)) {
    const stripeStatements = splitPostgresStatements(fs.readFileSync(stripeSqlPath, "utf8"));
    for (const stmt of stripeStatements) {
      await sql.query(stmt);
    }
  }
  if (fs.existsSync(plgAuditSqlPath)) {
    const plgStatements = splitPostgresStatements(fs.readFileSync(plgAuditSqlPath, "utf8"));
    for (const stmt of plgStatements) {
      await sql.query(stmt);
    }
  }
  if (fs.existsSync(salesCrmSqlPath)) {
    const crmStatements = splitPostgresStatements(fs.readFileSync(salesCrmSqlPath, "utf8"));
    for (const stmt of crmStatements) {
      await sql.query(stmt);
    }
  }
  if (fs.existsSync(integrationsSqlPath)) {
    const intStatements = splitPostgresStatements(fs.readFileSync(integrationsSqlPath, "utf8"));
    for (const stmt of intStatements) {
      await sql.query(stmt);
    }
  }
  if (fs.existsSync(crmContactsSqlPath)) {
    const ccStatements = splitPostgresStatements(fs.readFileSync(crmContactsSqlPath, "utf8"));
    for (const stmt of ccStatements) {
      await sql.query(stmt);
    }
  }
  if (fs.existsSync(hospitalityPlansSqlPath)) {
    const hpStatements = splitPostgresStatements(fs.readFileSync(hospitalityPlansSqlPath, "utf8"));
    for (const stmt of hpStatements) {
      await sql.query(stmt);
    }
  }
  if (fs.existsSync(readonlyRolesSqlPath)) {
    const rrStatements = splitPostgresStatements(fs.readFileSync(readonlyRolesSqlPath, "utf8"));
    for (const stmt of rrStatements) {
      await sql.query(stmt);
    }
  }
  if (fs.existsSync(trialHotelPmsSqlPath)) {
    const thStatements = splitPostgresStatements(fs.readFileSync(trialHotelPmsSqlPath, "utf8"));
    for (const stmt of thStatements) {
      await sql.query(stmt);
    }
  }
  if (fs.existsSync(paperclipControlSqlPath)) {
    const pcStatements = splitPostgresStatements(fs.readFileSync(paperclipControlSqlPath, "utf8"));
    for (const stmt of pcStatements) {
      await sql.query(stmt);
    }
  }

  // 2. Provision isolated HBK Canary Tenant Silo schema (`tenant_hbk`) with all 41 tables, indexes, 100% FORCE RLS & triggers
  await sql.query("CREATE SCHEMA IF NOT EXISTS tenant_hbk");
  const tenantFiles = [
    tenantSqlPath,
    ...(fs.existsSync(tenantRlsPath) ? [tenantRlsPath] : []),
    ...(fs.existsSync(tenantV2FoundationPath) ? [tenantV2FoundationPath] : []),
    ...(fs.existsSync(tenantHotelNightAuditPath) ? [tenantHotelNightAuditPath] : []),
    ...(fs.existsSync(tenantHotelCostsPath) ? [tenantHotelCostsPath] : []),
    ...(fs.existsSync(tenantPayoutReconcilPath) ? [tenantPayoutReconcilPath] : []),
    ...(fs.existsSync(tenantDigestDispatchPath) ? [tenantDigestDispatchPath] : []),
    ...(fs.existsSync(tenantAnomalyAlertsPath) ? [tenantAnomalyAlertsPath] : []),
    ...(fs.existsSync(tenantCpaReadonlyPath) ? [tenantCpaReadonlyPath] : []),
    ...(fs.existsSync(tenantFintechHooksPath) ? [tenantFintechHooksPath] : [])
  ];
  for (const tf of tenantFiles) {
    const tenantStatements = splitPostgresStatements(fs.readFileSync(tf, "utf8"));
    for (const stmt of tenantStatements) {
      try {
        await sql.transaction([
          sql.query("SET LOCAL search_path TO tenant_hbk, public"),
          sql.query(stmt)
        ]);
      } catch (err: unknown) {
        const code = (err as { code?: string })?.code;
        // 42710 = duplicate_object (idempotent re-run on CREATE POLICY / CREATE TRIGGER)
        if (code === "42710") continue;
        throw err;
      }
    }
  }

  // Pin search_path on tenant_hbk PL/pgSQL trigger & RLS functions so inserts from any session resolve locally
  await sql.query(
    "ALTER FUNCTION tenant_hbk.enforce_open_accounting_period() SET search_path = tenant_hbk, public"
  );
  await sql
    .query(
      "ALTER FUNCTION tenant_hbk.app_is_authorized_tenant_session() SET search_path = tenant_hbk, public"
    )
    .catch(() => null);
  await sql.query(
    "ALTER FUNCTION tenant_hbk.app_can_access_location(TEXT) SET search_path = tenant_hbk, public"
  );
  await sql
    .query(
      "ALTER FUNCTION tenant_hbk.app_can_mutate_tenant_data() SET search_path = tenant_hbk, public"
    )
    .catch(() => null);
  await sql
    .query(
      "ALTER FUNCTION tenant_hbk.enforce_append_only_record() SET search_path = tenant_hbk, public"
    )
    .catch(() => null);

  // 3. Seed HBK Canary Tenant #1 in Control Plane (idempotent)
  await sql`
    INSERT INTO public.tenants (
      id, slug, legal_name, display_name, isolation_tier, status,
      region_code, inbound_email_token, s3_bucket_name, s3_prefix
    ) VALUES (
      'ten_hbk_canary', 'hbk-group', 'HBK Restaurant Group LLC', 'HBK 6-Store Canary',
      'SILO_SERVERLESS', 'ACTIVE', 'us-east-1', 'hbk-canary-ap',
      'cashcall-vault-prod', 'tenants/ten_hbk_canary/'
    )
    ON CONFLICT (id) DO NOTHING
  `;

  await sql`
    INSERT INTO public.subscriptions (
      tenant_id, plan_code, billing_interval, licensed_locations,
      onboarding_fee_waived, ocr_monthly_cap_per_loc
    ) VALUES (
      'ten_hbk_canary', 'INTERNAL_CANARY', 'ANNUAL', 6, TRUE, 1000
    )
    ON CONFLICT (tenant_id) DO NOTHING
  `;

  // 4. Seed 6 HBK locations + baseline monthly sales/labor/safe-cash ledgers in `tenant_hbk`
  for (const loc of HBK_SEED_LOCATIONS) {
    await sql`
      INSERT INTO tenant_hbk.locations (
        id, code, name, legal_entity_name, timezone, state_code,
        sales_tax_bps, payroll_burden_bps, prime_cost_target_bps, food_cost_mode
      ) VALUES (
        ${loc.id}, ${loc.code}, ${loc.name}, 'HBK Restaurant Group LLC',
        ${loc.tz}, ${loc.state}, ${loc.taxBps}, 1250, 5800, 'KEY_ITEM_INVENTORY'
      )
      ON CONFLICT (id) DO NOTHING
    `;

    await sql`
      INSERT INTO tenant_hbk.daily_sales_ledgers (
        id, location_id, business_date, gross_pos_millicents, source_system
      ) VALUES (
        ${`dsl_${loc.id}_2026_11_30`}, ${loc.id}, '2026-11-30',
        ${loc.netSalesMc}, 'MAGHIL_CANARY_SEED'
      )
      ON CONFLICT (location_id, business_date) DO NOTHING
    `;

    await sql`
      INSERT INTO tenant_hbk.daily_labor_ledgers (
        id, location_id, business_date,
        hourly_regular_millicents, hourly_overtime_millicents,
        salaried_prorated_millicents, employer_burden_bps,
        employer_burden_millicents, source_system
      ) VALUES (
        ${`dll_${loc.id}_2026_11_30`}, ${loc.id}, '2026-11-30',
        ${loc.hourlyRegMc}, ${loc.hourlyOtMc},
        ${loc.salariedMc}, 1250, ${loc.burdenMc}, 'ADP_CANARY_SEED'
      )
      ON CONFLICT (location_id, business_date) DO NOTHING
    `;

    await sql`
      INSERT INTO tenant_hbk.safe_cash_ledgers (
        id, location_id, business_date,
        opening_safe_millicents, cash_sales_in_millicents,
        paid_outs_millicents, bank_deposit_millicents, closing_safe_millicents, notes
      ) VALUES (
        ${`scl_${loc.id}_2026_11_30`}, ${loc.id}, '2026-11-30',
        200000000, 120000000, 0, 120000000, 200000000, 'Zero-variance HBK canary baseline'
      )
      ON CONFLICT (location_id, business_date) DO NOTHING
    `;
  }

  const cpCount = (await sql`
    SELECT count(*)::int AS cnt FROM information_schema.tables WHERE table_schema = 'public'
  `) as Array<{ cnt: number }>;
  const siloCount = (await sql`
    SELECT count(*)::int AS cnt FROM information_schema.tables WHERE table_schema = 'tenant_hbk'
  `) as Array<{ cnt: number }>;
  const locCount = (await sql`
    SELECT count(*)::int AS cnt FROM tenant_hbk.locations
  `) as Array<{ cnt: number }>;

  console.log(
    `[migrate-control-plane] Verified live Neon architecture: control_plane=${cpCount[0]?.cnt ?? 0}/15, tenant_hbk_silo=${siloCount[0]?.cnt ?? 0}/40, total=${(cpCount[0]?.cnt ?? 0) + (siloCount[0]?.cnt ?? 0)}/55, hbk_locations=${locCount[0]?.cnt ?? 0}/6`
  );
}

main().catch((err: unknown) => {
  console.error("[migrate-control-plane] Migration failed:", err);
  process.exit(1);
});
