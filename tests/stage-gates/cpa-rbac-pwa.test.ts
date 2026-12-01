import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { GET as getDashboardSummary } from "../../apps/web/src/app/api/dashboard/summary/route.js";
import { POST as postCpaBulkApprove } from "../../apps/web/src/app/api/cpa/bulk-approve/route.js";
import { NextRequest } from "next/server";

describe("Role-Scoped Views (Owner/GM/Chef/CPA), CPA Bulk Console & PWA Manifest (AUD-036, AUD-037, AUD-095)", () => {
  it("enforces role-based data redaction and location RLS filtering in /api/dashboard/summary", async () => {
    // 1. OWNER sees all 6 locations + salaried payroll
    const ownerRes = await getDashboardSummary(
      new NextRequest("http://hbk.app.cashcall.io/api/dashboard/summary?role=OWNER")
    );
    const ownerData = (await ownerRes.json()) as {
      visibleLocationCount: number;
      stores: Array<{ salariedPayrollFormatted?: string }>;
    };
    expect(ownerRes.status).toBe(200);
    expect(ownerData.visibleLocationCount).toBe(6);
    expect(ownerData.stores[0]?.salariedPayrollFormatted).toBe("$14,800.00");

    // 2. GM restricted to loc_hbk_atl sees ONLY 1 store and salaried payroll redacted
    const gmRes = await getDashboardSummary(
      new NextRequest(
        "http://hbk.app.cashcall.io/api/dashboard/summary?role=GM&allowedLocations=loc_hbk_atl"
      )
    );
    const gmData = (await gmRes.json()) as {
      visibleLocationCount: number;
      stores: Array<{ id: string; salariedPayrollFormatted?: string; salariedPayrollRedactedForGm?: boolean }>;
    };
    expect(gmData.visibleLocationCount).toBe(1);
    expect(gmData.stores[0]?.id).toBe("loc_hbk_atl");
    expect(gmData.stores[0]?.salariedPayrollFormatted).toBeUndefined();
    expect(gmData.stores[0]?.salariedPayrollRedactedForGm).toBe(true);

    // 3. CHEF sees food cost % only — ZERO revenue or salary PII exposed
    const chefRes = await getDashboardSummary(
      new NextRequest(
        "http://hbk.app.cashcall.io/api/dashboard/summary?role=CHEF&allowedLocations=loc_hbk_atl"
      )
    );
    const chefData = (await chefRes.json()) as {
      visibleLocationCount: number;
      stores: Array<{ foodPct: string; netSalesFormatted?: string; payrollPiiRedacted?: boolean }>;
    };
    expect(chefData.visibleLocationCount).toBe(1);
    expect(chefData.stores[0]?.foodPct).toBe("27.3%");
    expect(chefData.stores[0]?.netSalesFormatted).toBeUndefined();
    expect(chefData.stores[0]?.payrollPiiRedacted).toBe(true);
  });

  it("bulk-approves CPA client invoices with balanced month-end accrual JE & validates PWA manifest.json", async () => {
    const req = new NextRequest("http://cpa.app.cashcall.io/api/cpa/bulk-approve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        cpaFirmTenantId: "tnt_cpa_1",
        clientTenantSlug: "spice-garden",
        approvedInvoiceIds: ["inv_1", "inv_2"],
        monthEndAccrualAmountUsd: "4250.00"
      })
    });
    const res = await postCpaBulkApprove(req);
    const data = (await res.json()) as {
      invoicesApprovedForGlSync: number;
      monthEndAccrualJe: { amountFormatted: string; balanced: boolean };
    };
    expect(res.status).toBe(200);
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
