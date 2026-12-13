import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { computeTenantDailyDigest } from "../../apps/web/src/lib/daily-brief-dispatcher";

const REPO_ROOT = path.resolve(__dirname, "../..");

function collectFiles(dir: string, exts: readonly string[]): string[] {
  const out: string[] = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (
      entry.name === "node_modules" ||
      entry.name === ".next" ||
      entry.name === ".expo" ||
      entry.name === "dist"
    ) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectFiles(full, exts));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

function stripBlockAndLineComments(code: string): string {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|\s)\/\/[^\n]*/g, "$1");
}

describe("Phase 1: Security Honesty, Zero-Knowledge Scrub & No-Estimates Enforcement", () => {
  it("removes all user-facing 'zero-knowledge' and 'ZK Vault' strings from web and mobile", () => {
    const webFiles = collectFiles(path.join(REPO_ROOT, "apps/web/src"), [".ts", ".tsx"]);
    const mobileFiles = collectFiles(path.join(REPO_ROOT, "apps/mobile"), [".ts", ".tsx", ".js"]);

    const violations: string[] = [];
    for (const f of [...webFiles, ...mobileFiles]) {
      const codeOnly = stripBlockAndLineComments(fs.readFileSync(f, "utf8"));
      if (/zero[- ]knowledge|zk\s+vault/i.test(codeOnly)) {
        violations.push(path.relative(REPO_ROOT, f));
      }
    }
    expect(violations).toEqual([]);
  });

  it("eliminates hardcoded tenant hacks, invented percentages, and broken memberships table query", () => {
    const liveRoutes = [
      "apps/web/src/lib/daily-brief-dispatcher.ts",
      "apps/web/src/app/api/dashboard/summary/route.ts",
      "apps/web/src/lib/digest-repo.ts",
      "apps/web/src/app/api/notifications/digest-preview/route.ts",
      "apps/web/src/app/api/trial/status/route.ts",
      "apps/web/src/app/dashboard/page.tsx"
    ];

    for (const rel of liveRoutes) {
      const src = fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
      expect(src, `${rel} must not contain ten_hbk_canary special case`).not.toContain("ten_hbk_canary");
      expect(src, `${rel} must not invent 26.4% CoGS`).not.toContain("2640n");
      expect(src, `${rel} must not invent 14.97% overhead`).not.toContain("1497n");
      expect(src, `${rel} must not invent 27.5% food cost`).not.toContain('"27.5%"');
      expect(src, `${rel} must not inject $6,420 sample fallback`).not.toContain("6420.00");
      expect(src, `${rel} must not contain FALLBACK_STORE_DATA`).not.toContain("FALLBACK_STORE_DATA");
    }

    const cronSrc = fs.readFileSync(
      path.join(REPO_ROOT, "apps/web/src/app/api/cron/daily-profit-brief/route.ts"),
      "utf8"
    );
    const digestRepoSrc = fs.readFileSync(
      path.join(REPO_ROOT, "apps/web/src/lib/digest-repo.ts"),
      "utf8"
    );
    expect(cronSrc).toContain("dispatchDualVerticalDigests");
    expect(digestRepoSrc).toContain("FROM tenant_memberships m");
    expect(cronSrc).not.toMatch(/(?:FROM|JOIN)\s+memberships\s+m\b/);
    expect(digestRepoSrc).not.toMatch(/(?:FROM|JOIN)\s+memberships\s+m\b/);
  });

  it("never fabricates $6,420 or default percentages when a tenant has no synced data", async () => {
    const res = await computeTenantDailyDigest({
      sql: null,
      tenantId: "ten_brand_new_hotel",
      fallbackName: "Oakridge Motor Inn"
    });

    expect(res.dayState).toBe("UNSYNCED");
    expect(res.isLiveData).toBe(false);
    expect(res.isReadyToSend).toBe(false);
    expect(res.summary).toBeNull();
    expect(res.missingInputs).toEqual([
      "pos_sales",
      "food_cogs",
      "payroll_labor",
      "overhead_allocation"
    ]);
    expect(res.formatted.netSales).toBe("No data");
    expect(res.formatted.foodCostPct).toBe("No data");
    expect(res.formatted.laborCostPct).toBe("No data");
    expect(res.formatted.primeCostPct).toBe("No data");
    expect(res.formatted.ownerMadePerDay).toBe("No data");
    expect(res.htmlEmail).not.toContain("6,420");
    expect(res.plainText).not.toContain("6,420");
  });

  it("marks digest PARTIAL and reports 'No data' for missing food/overhead rather than inventing percentages", async () => {
    // Mock Sql client returning sales ($10,000) and labor ($3,000) ONLY — 0 invoices, 0 overhead rows
    const mockSql = Object.assign(
      async (strings: TemplateStringsArray) => {
        const q = strings.join(" ");
        if (q.includes("FROM tenants")) {
          return [{ display_name: "Cedar Grill" }];
        }
        if (q.includes("information_schema.schemata")) {
          return [{ ok: 1 }];
        }
        return [];
      },
      {
        query: (text: string) => ({ text }),
        transaction: async () => [
          [], // SET LOCAL app.role
          [], // SET LOCAL app.tenant_schema
          [{ business_date: "2026-10-15", row_cnt: 1, sales_mc: "1000000000" }], // $10,000.00
          [{ row_cnt: 1, labor_mc: "300000000", hours_micro: "100000000" }], // $3,000.00
          [{ row_cnt: 0, food_mc: "0" }], // Missing verified food invoices!
          [{ row_cnt: 0, monthly_overhead_mc: "0" }] // Missing overhead entries!
        ]
      }
    );

    const res = await computeTenantDailyDigest({
      sql: mockSql as unknown as Parameters<typeof computeTenantDailyDigest>[0]["sql"],
      tenantId: "ten_cedar_grill"
    });

    expect(res.restaurantName).toBe("Cedar Grill");
    expect(res.dayState).toBe("PARTIAL");
    expect(res.isLiveData).toBe(true);
    expect(res.isReadyToSend).toBe(true);
    expect(res.missingInputs).toEqual(["food_cogs", "overhead_allocation"]);
    expect(res.formatted.netSales).toBe("$10,000.00");
    expect(res.formatted.laborCostPct).toBe("30.0%");
    expect(res.formatted.foodCostPct).toBe("No data");
    expect(res.formatted.primeCostPct).toBe("No data");
    expect(res.formatted.ownerMadePerDay).toBe("No data");
    expect(res.htmlEmail).toContain("PARTIAL");
    expect(res.htmlEmail).toContain("food_cogs");
  });
});
