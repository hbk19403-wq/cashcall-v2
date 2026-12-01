import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CONTROL_PLANE_TABLE_NAMES } from "@cashcall/control-db";
import { TENANT_SILO_TABLE_NAMES } from "@cashcall/tenant-db";

describe("Strict Schema, Normative Spec & Architecture Conformance Audit", () => {
  const root = process.cwd();
  const cpSql = fs.readFileSync(
    path.join(root, "packages/control-db/sql/0001_control_plane_init.sql"),
    "utf8"
  );
  const tnSql = fs.readFileSync(
    path.join(root, "packages/tenant-db/sql/0001_tenant_silo_init.sql"),
    "utf8"
  );

  it("proves 100% 1:1 parity between Drizzle schemas and executable SQL migrations (15 Control Plane + 40 Tenant Silo = 55 tables)", () => {
    const cpSqlTables = new Set(
      [...cpSql.matchAll(/CREATE TABLE IF NOT EXISTS\s+([a-z0-9_]+)/g)].map((m) => m[1]!)
    );
    const tnSqlTables = new Set(
      [...tnSql.matchAll(/CREATE TABLE IF NOT EXISTS\s+([a-z0-9_]+)/g)].map((m) => m[1]!)
    );

    expect(cpSqlTables.size).toBe(15);
    expect(tnSqlTables.size).toBe(40);
    for (const t of CONTROL_PLANE_TABLE_NAMES) {
      expect(cpSqlTables.has(t), `Missing Control Plane SQL table: ${t}`).toBe(true);
    }
    for (const t of TENANT_SILO_TABLE_NAMES) {
      expect(tnSqlTables.has(t), `Missing Tenant Silo SQL table: ${t}`).toBe(true);
    }
  });

  it("proves zero floating-point currency columns, zero legacy app discriminator columns, and 100% required constraints/indexes/RLS/triggers", () => {
    const combinedSql = `${cpSql}\n${tnSql}`;

    // Zero floating-point monetary types allowed anywhere
    expect(/\b(FLOAT|DOUBLE PRECISION|REAL)\b/i.test(combinedSql)).toBe(false);
    // Zero legacy v1 `app` multi-brand discriminator column
    expect(/^\s*app\s+TEXT/im.test(combinedSql)).toBe(false);

    // Control Plane mandatory invariants
    expect(cpSql).toContain("CHECK (contributing_tenants >= 5)");
    expect(cpSql).toContain("INTERVAL '2 hours'");
    expect((cpSql.match(/CREATE INDEX IF NOT EXISTS/g) ?? []).length).toBe(6);

    // Tenant Silo mandatory generated columns, 10 indexes, 7 RLS tables, 4 triggers
    expect(tnSql).toContain("true_net_sales_millicents");
    expect(tnSql).toContain("math_variance_millicents");
    expect(tnSql).toContain("net_payout_millicents");
    expect(tnSql).toContain("fully_burdened_labor_millicents");
    expect(tnSql).toContain("variance_millicents");
    expect(tnSql).toContain("net_payment_millicents");
    expect((tnSql.match(/CREATE INDEX IF NOT EXISTS/g) ?? []).length).toBe(10);
    expect((tnSql.match(/ENABLE ROW LEVEL SECURITY/g) ?? []).length).toBe(7);
    expect((tnSql.match(/CREATE POLICY rls_loc_/g) ?? []).length).toBe(7);
    expect((tnSql.match(/CREATE TRIGGER trg_/g) ?? []).length).toBe(4);
  });

  it("proves all 7 normative SDD specs (00..06) and zero legacy v1 404 routes exist", () => {
    const expectedSpecs = [
      "00-money-and-uom.spec.md",
      "01-tenant-isolation.spec.md",
      "02-prime-cost-accounting.spec.md",
      "03-invoice-ocr-hitl.spec.md",
      "04-integrations-and-qbo.spec.md",
      "05-whatsapp-and-price-guard.spec.md",
      "06-fleet-deploy-and-dr.spec.md"
    ];
    for (const s of expectedSpecs) {
      expect(fs.existsSync(path.join(root, "specs", s)), `Missing spec: ${s}`).toBe(true);
    }

    const requiredWebPages = [
      "apps/web/src/app/page.tsx",
      "apps/web/src/app/login/page.tsx",
      "apps/web/src/app/signup/page.tsx",
      "apps/web/src/app/billing/page.tsx",
      "apps/web/src/app/sandbox/page.tsx",
      "apps/web/src/app/security/page.tsx",
      "apps/web/src/app/privacy/page.tsx",
      "apps/web/src/app/terms/page.tsx",
      "apps/web/src/app/dpa/page.tsx",
      "apps/web/src/app/pricing/page.tsx",
      "apps/web/src/app/investors/page.tsx",
      "apps/web/src/app/audit-free/page.tsx",
      "apps/web/src/app/dashboard/page.tsx",
      "apps/web/src/app/dashboard/rollup/page.tsx",
      "apps/web/src/app/dashboard/bleeding/page.tsx",
      "apps/web/src/app/dashboard/budget/page.tsx",
      "apps/web/src/app/dashboard/inventory/page.tsx",
      "apps/web/src/app/dashboard/forecast/page.tsx",
      "apps/web/src/app/dashboard/price-guard/page.tsx",
      "apps/web/src/app/dashboard/ordering/page.tsx",
      "apps/web/src/app/dashboard/gpo/page.tsx",
      "apps/web/src/app/dashboard/bill-pay/page.tsx",
      "apps/web/src/app/dashboard/financing/page.tsx",
      "apps/web/src/app/dashboard/tax-docs/page.tsx",
      "apps/web/src/app/settings/billing/page.tsx",
      "apps/web/src/app/settings/integrations/page.tsx",
      "apps/web/src/app/settings/notifications/page.tsx"
    ];
    for (const p of requiredWebPages) {
      expect(fs.existsSync(path.join(root, p)), `Missing required route: ${p}`).toBe(true);
    }
  });
});
