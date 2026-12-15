import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ALL_TENANT_SILO_TABLE_NAMES,
  TENANT_SILO_TABLE_NAMES
} from "@cashcall/tenant-db";

const REPO_ROOT = path.resolve(__dirname, "../..");
const TENANT_SQL_DIR = path.join(REPO_ROOT, "packages/tenant-db/sql");
const CONTROL_SQL_DIR = path.join(REPO_ROOT, "packages/control-db/sql");

function stripSqlComments(sql: string): string {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/--[^\n]*/g, "");
}

function loadAllSqlInDir(dir: string): { files: string[]; combined: string; ddlOnly: string } {
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  const combined = files
    .map((f) => fs.readFileSync(path.join(dir, f), "utf8"))
    .join("\n\n");
  return { files, combined, ddlOnly: stripSqlComments(combined) };
}

/**
 * Pure parser usable both by CI gate and mutation tests.
 * Strips SQL comments first so commented-out policies cannot bypass the gate.
 * Fails if ANY tenant table lacks ENABLE RLS, FORCE RLS, or CREATE POLICY.
 */
export function auditTenantRlsCoverage(combinedTenantSql: string): {
  readonly tables: string[];
  readonly missingEnableRls: string[];
  readonly missingForceRls: string[];
  readonly missingPolicy: string[];
} {
  const cleanSql = stripSqlComments(combinedTenantSql);
  const tables = new Set<string>();
  const createTableRe = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([a-z_][a-z0-9_]*)\s*\(/gi;
  for (const m of cleanSql.matchAll(createTableRe)) {
    tables.add(m[1]!.toLowerCase());
  }

  const enableRls = new Set<string>();
  const enableRe = /ALTER\s+TABLE\s+([a-z_][a-z0-9_]*)\s+ENABLE\s+ROW\s+LEVEL\s+SECURITY/gi;
  for (const m of cleanSql.matchAll(enableRe)) {
    enableRls.add(m[1]!.toLowerCase());
  }

  const forceRls = new Set<string>();
  const forceRe = /ALTER\s+TABLE\s+([a-z_][a-z0-9_]*)\s+FORCE\s+ROW\s+LEVEL\s+SECURITY/gi;
  for (const m of cleanSql.matchAll(forceRe)) {
    forceRls.add(m[1]!.toLowerCase());
  }

  const hasPolicy = new Set<string>();
  const policyRe = /CREATE\s+POLICY\s+[a-z_][a-z0-9_]*\s+ON\s+([a-z_][a-z0-9_]*)\b/gi;
  for (const m of cleanSql.matchAll(policyRe)) {
    hasPolicy.add(m[1]!.toLowerCase());
  }

  const sortedTables = [...tables].sort();
  return {
    tables: sortedTables,
    missingEnableRls: sortedTables.filter((t) => !enableRls.has(t)),
    missingForceRls: sortedTables.filter((t) => !forceRls.has(t)),
    missingPolicy: sortedTables.filter((t) => !hasPolicy.has(t))
  };
}

describe("Phase 1: 100% Tenant FORCE RLS Policy Gate & Vertical Schema Conformance", () => {
  it("enforces ENABLE RLS, FORCE RLS, and >=1 CREATE POLICY on EVERY tenant table (55/55 = 100%)", () => {
    const { files, combined } = loadAllSqlInDir(TENANT_SQL_DIR);
    expect(files).toContain("0001_tenant_silo_init.sql");
    expect(files).toContain("0002_tenant_rls_hardening.sql");
    expect(files).toContain("0003_hospitality_v2_foundation.sql");
    expect(files).toContain("0004_hotel_night_audit.sql");
    expect(files).toContain("0005_hotel_costs_and_accruals.sql");
    expect(files).toContain("0006_payout_reconciliation.sql");
    expect(files).toContain("0007_digest_dispatch.sql");
    expect(files).toContain("0008_anomaly_alerts.sql");
    expect(files).toContain("0009_cpa_readonly_and_exports.sql");
    expect(files).toContain("0010_fintech_hooks_only.sql");

    const audit = auditTenantRlsCoverage(combined);
    expect(audit.tables.length).toBe(55);
    expect(audit.missingEnableRls).toEqual([]);
    expect(audit.missingForceRls).toEqual([]);
    expect(audit.missingPolicy).toEqual([]);

    // Keep Stage 1 catalog intact (40 tables) while ALL_TENANT_SILO_TABLE_NAMES tracks all 55
    expect(TENANT_SILO_TABLE_NAMES.length).toBe(40);
    expect([...ALL_TENANT_SILO_TABLE_NAMES].sort()).toEqual(audit.tables);
  });

  it("rejects any new tenant table lacking FORCE RLS or a policy (CI gate self-check)", () => {
    const syntheticWithUnprotectedTable = `
      CREATE TABLE foo_unprotected (id TEXT PRIMARY KEY, location_id TEXT NOT NULL);
      ALTER TABLE foo_unprotected ENABLE ROW LEVEL SECURITY;
    `;
    const audit = auditTenantRlsCoverage(syntheticWithUnprotectedTable);
    expect(audit.tables).toEqual(["foo_unprotected"]);
    expect(audit.missingEnableRls).toEqual([]);
    expect(audit.missingForceRls).toEqual(["foo_unprotected"]);
    expect(audit.missingPolicy).toEqual(["foo_unprotected"]);
  });

  it("extends locations with vertical ('RESTAURANT', 'HOTEL') with zero parallel property_id hierarchy", () => {
    const mig0003 = fs.readFileSync(
      path.join(TENANT_SQL_DIR, "0003_hospitality_v2_foundation.sql"),
      "utf8"
    );
    expect(mig0003).toMatch(/ADD COLUMN IF NOT EXISTS vertical TEXT NOT NULL DEFAULT 'RESTAURANT'/);
    expect(mig0003).toMatch(/CHECK \(vertical IN \('RESTAURANT', 'HOTEL'\)\)/);
    expect(mig0003).toContain("total_rooms INTEGER");
    expect(mig0003).toContain("night_audit_local_time TIME");
    expect(mig0003).toContain("franchise_flag TEXT");
    expect(mig0003).toContain("comp_rooms_in_occupancy BOOLEAN");
    expect(mig0003).toContain("include_resort_fees_in_room_rev BOOLEAN");
    expect(mig0003).toContain("trg_lock_daily_kpi_snapshots");

    // Must never introduce a parallel property_id hierarchy in active SQL DDL
    const { ddlOnly } = loadAllSqlInDir(TENANT_SQL_DIR);
    expect(ddlOnly).not.toMatch(/\bproperty_id\b/i);
    expect(ddlOnly).not.toMatch(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?properties\b/i);
  });

  it("prohibits IEEE-754 floating-point columns across all tenant and control SQL migrations", () => {
    const tenantDdl = loadAllSqlInDir(TENANT_SQL_DIR).ddlOnly;
    const controlDdl = loadAllSqlInDir(CONTROL_SQL_DIR).ddlOnly;
    const floatTypeRe = /\b(DOUBLE\s+PRECISION|FLOAT4|FLOAT8|FLOAT|REAL)\b/i;

    expect(tenantDdl).not.toMatch(floatTypeRe);
    expect(controlDdl).not.toMatch(floatTypeRe);
  });

  it("ships real PostgreSQL 16 cross-tenant RLS script and Control-Plane Hotel plan migration", () => {
    const rlsScriptPath = path.join(REPO_ROOT, "scripts/verify-postgres-rls.sh");
    expect(fs.existsSync(rlsScriptPath)).toBe(true);
    const scriptBody = fs.readFileSync(rlsScriptPath, "utf8");
    expect(scriptBody).toContain("CROSS_TENANT_BREACH");
    expect(scriptBody).toContain("UNAUTHENTICATED_RLS_BREACH");
    expect(scriptBody).toContain("INTRA_TENANT_GM_BREACH");
    expect(scriptBody).toContain("relforcerowsecurity");

    const plans0008 = fs.readFileSync(
      path.join(CONTROL_SQL_DIR, "0008_hospitality_v2_plans.sql"),
      "utf8"
    );
    expect(plans0008).toContain("HOTEL_CORE_179_ANNUAL");
    expect(plans0008).toContain("HOTEL_CORE_199_M2M");
    expect(plans0008).toContain("HOTEL_PRO_299_ANNUAL");
    expect(plans0008).toContain("HOTEL_PRO_339_M2M");
    expect(plans0008).toContain("HOTEL_CPA_149_ANNUAL");
    expect(plans0008).toContain("HOTEL_CPA_169_M2M");
  });
});
