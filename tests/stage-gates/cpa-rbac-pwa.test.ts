import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";

// The summary route checks every session against the control-plane database and loads
// rows strictly from the tenant's isolated Neon schema (zero hardcoded fallback data).
// Here @neondatabase/serverless is mocked to confirm the session and return 6 tenant store rows.
const MOCK_TENANT_DB_ROWS = [
  { id: "loc_hbk_atl", name: "HBK Atlanta", vertical: "RESTAURANT", net_sales_mc: "16245000000", labor_mc: "4646070000", salaried_mc: "1480000000", inv_cnt: 4, food_mc: "4434885000" },
  { id: "loc_hbk_frs", name: "HBK Frisco", vertical: "RESTAURANT", net_sales_mc: "15590000000", labor_mc: "4583460000", salaried_mc: "1420000000", inv_cnt: 4, food_mc: "4349610000" },
  { id: "loc_hbk_isl", name: "HBK Iselin", vertical: "RESTAURANT", net_sales_mc: "14820000000", labor_mc: "4223700000", salaried_mc: "1390000000", inv_cnt: 4, food_mc: "4001400000" },
  { id: "loc_hbk_law", name: "HBK Lawrenceville", vertical: "RESTAURANT", net_sales_mc: "13910000000", labor_mc: "4061720000", salaried_mc: "1310000000", inv_cnt: 4, food_mc: "3936530000" },
  { id: "loc_hbk_roy", name: "HBK Royersford", vertical: "RESTAURANT", net_sales_mc: "12160000000", labor_mc: "3526400000", salaried_mc: "1240000000", inv_cnt: 4, food_mc: "3368320000" },
  { id: "loc_hbk_tpa", name: "HBK Tampa", vertical: "RESTAURANT", net_sales_mc: "13480000000", labor_mc: "3882240000", salaried_mc: "1290000000", inv_cnt: 4, food_mc: "3707000000" }
];

vi.mock("@neondatabase/serverless", () => ({
  neon: () =>
    Object.assign(
      async (strings: TemplateStringsArray) => {
        const text = strings.join("?");
        if (text.includes("FROM auth_sessions")) return [{ ok: 1 }];
        if (text.includes("information_schema.schemata")) return [{ ok: 1 }];
        return [];
      },
      {
        query: (sqlText: string) => ({ sqlText }),
        transaction: async () => [[], [], MOCK_TENANT_DB_ROWS]
      }
    )
}));

import { GET as getDashboardSummary } from "../../apps/web/src/app/api/dashboard/summary/route.js";
import { POST as postCpaBulkApprove } from "../../apps/web/src/app/api/cpa/bulk-approve/route.js";
import { SESSION_COOKIE, signSession, type SessionRole } from "../../apps/web/src/lib/auth-core.js";
import { NextRequest } from "next/server";

const TEST_SECRET = "test-only-session-secret-0123456789abcdef";

async function requestAs(role: SessionRole, locations: string[], query = ""): Promise<NextRequest> {
  const token = await signSession(
    {
      sid: `sid-${role}-0123456789abcdef0123456789abcdef`,
      uid: `usr_${role.toLowerCase()}`,
      email: `${role.toLowerCase()}@example.com`,
      role,
      tenantId: "ten_hbk_canary",
      tenantSlug: "hbk-group",
      locations,
      exp: Math.floor(Date.now() / 1000) + 600
    },
    TEST_SECRET
  );
  return new NextRequest(`http://hbk.app.cashcall.io/api/dashboard/summary${query}`, {
    headers: { cookie: `${SESSION_COOKIE}=${token}` }
  });
}

describe("Role-Scoped Views (Owner/GM/Chef/CPA), CPA Bulk Console & PWA Manifest (AUD-036, AUD-037, AUD-095)", () => {
  beforeAll(() => {
    process.env["SESSION_SECRET"] = TEST_SECRET;
    process.env["DATABASE_URL"] = "postgres://stand-in";
  });

  it("refuses /api/dashboard/summary without a signed-in session, whatever role the URL asks for", async () => {
    const res = await getDashboardSummary(
      new NextRequest("http://hbk.app.cashcall.io/api/dashboard/summary?role=OWNER")
    );
    expect(res.status).toBe(401);

    const forged = await getDashboardSummary(
      new NextRequest("http://hbk.app.cashcall.io/api/dashboard/summary?role=OWNER", {
        headers: { cookie: `${SESSION_COOKIE}=v1.eyJyb2xlIjoiT1dORVIifQ.AAAA`, "x-cc-role": "OWNER" }
      })
    );
    expect(forged.status).toBe(401);
  });

  it("enforces role-based data redaction and location filtering from the session in /api/dashboard/summary", async () => {
    // 1. OWNER sees all 6 locations + salaried payroll
    const ownerRes = await getDashboardSummary(await requestAs("OWNER", []));
    const ownerData = (await ownerRes.json()) as {
      visibleLocationCount: number;
      stores: Array<{ salariedPayrollFormatted?: string }>;
    };
    expect(ownerRes.status).toBe(200);
    expect(ownerData.visibleLocationCount).toBe(6);
    expect(ownerData.stores[0]?.salariedPayrollFormatted).toBe("$14,800.00");

    // 2. GM restricted to loc_hbk_atl sees ONLY 1 store and salaried payroll redacted,
    //    even when the URL asks for OWNER and for more locations
    const gmRes = await getDashboardSummary(
      await requestAs("GM", ["loc_hbk_atl"], "?role=OWNER&allowedLocations=loc_hbk_atl,loc_hbk_frs")
    );
    const gmData = (await gmRes.json()) as {
      role: string;
      visibleLocationCount: number;
      stores: Array<{ id: string; salariedPayrollFormatted?: string; salariedPayrollRedactedForGm?: boolean }>;
    };
    expect(gmData.role).toBe("GM");
    expect(gmData.visibleLocationCount).toBe(1);
    expect(gmData.stores[0]?.id).toBe("loc_hbk_atl");
    expect(gmData.stores[0]?.salariedPayrollFormatted).toBeUndefined();
    expect(gmData.stores[0]?.salariedPayrollRedactedForGm).toBe(true);

    // 3. CHEF sees food cost % only — ZERO revenue or salary PII exposed
    const chefRes = await getDashboardSummary(await requestAs("CHEF", ["loc_hbk_atl"], "?role=OWNER"));
    const chefData = (await chefRes.json()) as {
      role: string;
      visibleLocationCount: number;
      stores: Array<{ foodPct: string; netSalesFormatted?: string; payrollPiiRedacted?: boolean }>;
    };
    expect(chefData.role).toBe("CHEF");
    expect(chefData.visibleLocationCount).toBe(1);
    expect(chefData.stores[0]?.foodPct).toBe("27.3%");
    expect(chefData.stores[0]?.netSalesFormatted).toBeUndefined();
    expect(chefData.stores[0]?.payrollPiiRedacted).toBe(true);

    // 4. A member with no assigned locations sees none
    const noneRes = await getDashboardSummary(await requestAs("CHEF", []));
    expect(((await noneRes.json()) as { visibleLocationCount: number }).visibleLocationCount).toBe(0);

    // 5. An owner may preview what a narrower role sees
    const previewRes = await getDashboardSummary(
      await requestAs("OWNER", [], "?role=GM&allowedLocations=loc_hbk_atl")
    );
    const previewData = (await previewRes.json()) as { role: string; visibleLocationCount: number };
    expect(previewData.role).toBe("GM");
    expect(previewData.visibleLocationCount).toBe(1);
  });

  it("bulk-approves CPA client invoices with session + RBAC enforcement & validates PWA manifest.json", async () => {
    const body = JSON.stringify({
      cpaFirmTenantId: "tnt_spoofed_firm",
      clientTenantSlug: "spice-garden",
      approvedInvoiceIds: ["inv_1", "inv_2"],
      monthEndAccrualAmountUsd: "4250.00"
    });

    // 1. Unauthenticated must fail closed with 401
    const unauthRes = await postCpaBulkApprove(
      new NextRequest("http://cpa.app.cashcall.io/api/cpa/bulk-approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body
      })
    );
    expect(unauthRes.status).toBe(401);

    // 2. CPA_READONLY must be blocked with 403
    const roToken = await signSession(
      {
        sid: "sid-cpa-ro-0123456789abcdef0123456789abcdef",
        uid: "usr_cpa_ro",
        email: "ro@cpa.example.com",
        role: "CPA_READONLY",
        tenantId: "ten_hbk_canary",
        tenantSlug: "hbk-group",
        locations: [],
        exp: Math.floor(Date.now() / 1000) + 600
      },
      TEST_SECRET
    );
    const roRes = await postCpaBulkApprove(
      new NextRequest("http://cpa.app.cashcall.io/api/cpa/bulk-approve", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie: `${SESSION_COOKIE}=${roToken}` },
        body
      })
    );
    expect(roRes.status).toBe(403);

    // 3. Authenticated CPA_ADVISOR succeeds and tenant ID comes from verified session (not body)
    const advisorToken = await signSession(
      {
        sid: "sid-cpa-adv-0123456789abcdef0123456789abcdef",
        uid: "usr_cpa_adv",
        email: "adv@cpa.example.com",
        role: "CPA_ADVISOR",
        tenantId: "ten_cpa_verified",
        tenantSlug: "cpa-firm",
        locations: [],
        exp: Math.floor(Date.now() / 1000) + 600
      },
      TEST_SECRET
    );
    const req = new NextRequest("http://cpa.app.cashcall.io/api/cpa/bulk-approve", {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: `${SESSION_COOKIE}=${advisorToken}` },
      body
    });
    const res = await postCpaBulkApprove(req);
    const data = (await res.json()) as {
      cpaFirmTenantId: string;
      invoicesApprovedForGlSync: number;
      monthEndAccrualJe: { amountFormatted: string; balanced: boolean };
    };
    expect(res.status).toBe(200);
    expect(data.cpaFirmTenantId).toBe("ten_cpa_verified");
    expect(data.invoicesApprovedForGlSync).toBe(2);
    expect(data.monthEndAccrualJe.amountFormatted).toBe("$4,250.00");
    expect(data.monthEndAccrualJe.balanced).toBe(true);

    const manifestPath = path.join(process.cwd(), "apps/web/public/manifest.json");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as {
      display: string;
      start_url: string;
    };
    expect(manifest.display).toBe("standalone");
    expect(manifest.start_url).toBe("/dashboard");
  });
});
