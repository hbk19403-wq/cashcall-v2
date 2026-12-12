import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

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
        query: (sqlText: string, params?: readonly unknown[]) => ({ sqlText, params }),
        transaction: async (
          queries: Array<{ sqlText?: string; params?: readonly unknown[] }>
        ) =>
          queries.map((q) => {
            const t = q.sqlText ?? "";
            if (t.includes("INSERT INTO") && t.includes(".vendors")) {
              return [{ id: "vnd_georgia_power" }];
            }
            if (t.includes(".hotel_daily_night_audits") && t.includes("room_rev_mc")) {
              return [
                {
                  business_date: "2026-11-01",
                  total_physical_rooms: 100,
                  out_of_order_rooms: 0,
                  out_of_service_rooms: 0,
                  available_rooms: 100,
                  paid_occupied_rooms: 80,
                  comp_rooms: 0,
                  house_use_rooms: 0,
                  checkouts_count: 20,
                  stayovers_count: 60,
                  arrivals_count: 20,
                  no_shows_count: 0,
                  room_rev_mc: "1200000000",
                  resort_mc: "0",
                  tax_mc: "144000000",
                  non_room_mc: "0",
                  total_mc: "1344000000",
                  reported_mc: "1344000000",
                  reported_adr_mc: "15000000",
                  reported_revpar_mc: "12000000",
                  provider_reported_occupancy_bps: 8000
                }
              ];
            }
            if (t.includes(".hotel_daily_night_audits") && t.includes("checkouts_count, stayovers_count")) {
              // 20 checkouts, 0 stayovers on Nov 1 -> 1260 min = 63.0 min/checkout-eq (triggers flag!)
              return [{ business_date: "2026-11-01", checkouts_count: 20, stayovers_count: 0 }];
            }
            if (t.includes(".daily_cost_accruals") && t.includes("cpor_bucket, expense_classification")) {
              return [
                {
                  business_date: "2026-11-01",
                  source_type: "INVOICE",
                  source_id: "inv_gp_nov",
                  cpor_bucket: "UTILITIES",
                  expense_classification: "OPEX",
                  accrued_mc: "15000000",
                  sp_start: "2026-11-01",
                  sp_end: "2026-11-30"
                }
              ];
            }
            if (t.includes(".invoices") && t.includes("opex_subtotal_millicents")) {
              return [
                {
                  verified_cnt: 2,
                  hitl_cnt: 1,
                  opex_mc: "450000000",
                  capex_mc: "980000000",
                  surcharges_mc: "8500000"
                }
              ];
            }
            if (t.includes(".housekeeping_daily_metrics") && t.includes("min_per_checkout_eq_tenths")) {
              return [
                {
                  business_date: "2026-11-01",
                  worked_minutes: 1260,
                  overtime_minutes: 60,
                  checkouts_count: 20,
                  stayovers_count: 0,
                  labor_mc: "96000000",
                  min_per_checkout_eq_tenths: 630,
                  alert_threshold_min_per_checkout: 35,
                  is_over_threshold: true
                }
              ];
            }
            return [];
          })
      }
    )
}));

import { POST as postHotelInvoice } from "../../apps/web/src/app/api/hotel/costs/invoices/route.js";
import { POST as postHousekeeping } from "../../apps/web/src/app/api/hotel/costs/housekeeping/route.js";
import { GET as getCostSummary } from "../../apps/web/src/app/api/hotel/costs/summary/route.js";
import { SESSION_COOKIE, signSession, type SessionRole } from "../../apps/web/src/lib/auth-core.js";

const TEST_SECRET = "test-only-phase3-session-secret-0123456789abcdef";
const FIXTURES_DIR = path.resolve(__dirname, "../fixtures/pms");

async function signedCookie(role: SessionRole, locations: string[] = []): Promise<string> {
  const token = await signSession(
    {
      sid: `sid-p3-${role}-0123456789abcdef`,
      uid: `usr_${role.toLowerCase()}`,
      email: `${role.toLowerCase()}@hotel.example.com`,
      role,
      tenantId: "ten_oakridge_hotels",
      tenantSlug: "oakridge-hotels",
      locations,
      exp: Math.floor(Date.now() / 1000) + 600
    },
    TEST_SECRET
  );
  return `${SESSION_COOKIE}=${token}`;
}

describe("Phase 3: Hotel Cost & Housekeeping API Routes", () => {
  beforeAll(() => {
    process.env["SESSION_SECRET"] = TEST_SECRET;
    process.env["DATABASE_URL"] = "postgres://stand-in";
  });

  it("refuses unauthenticated requests (401) and out-of-scope GM writes (403)", async () => {
    const unauth = await getCostSummary(
      new NextRequest("http://cashcall.io/api/hotel/costs/summary")
    );
    expect(unauth.status).toBe(401);

    const gmDenied = await postHotelInvoice(
      new NextRequest("http://cashcall.io/api/hotel/costs/invoices", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: await signedCookie("GM", ["loc_htl_1"])
        },
        body: JSON.stringify({
          locationId: "loc_htl_2",
          vendorName: "Georgia Power",
          invoiceNumber: "GP-1",
          invoiceDate: "2026-11-30",
          servicePeriodStart: "2026-11-01",
          servicePeriodEnd: "2026-11-30",
          totalUsd: "4500.00",
          lines: [
            {
              rawDescription: "Electric kWh Service",
              quantity: "1",
              unitPriceUsd: "4500.00",
              extendedUsd: "4500.00"
            }
          ]
        })
      })
    );
    expect(gmDenied.status).toBe(403);
  });

  it("accrues monthly utility invoice across 30 days (200) and routes missing-period utility bill to HITL (422)", async () => {
    const cookie = await signedCookie("OWNER");

    const okRes = await postHotelInvoice(
      new NextRequest("http://cashcall.io/api/hotel/costs/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({
          locationId: "loc_htl_oak",
          vendorName: "Georgia Power",
          invoiceNumber: "GP-NOV-2026",
          invoiceDate: "2026-11-30",
          servicePeriodStart: "2026-11-01",
          servicePeriodEnd: "2026-11-30",
          totalUsd: "4500.00",
          lines: [
            {
              rawDescription: "Commercial Electric kWh Service",
              quantity: "1",
              unitPriceUsd: "4500.00",
              extendedUsd: "4500.00"
            }
          ]
        })
      })
    );
    expect(okRes.status).toBe(200);
    const okJson = (await okRes.json()) as {
      status: string;
      expenseClassification: string;
      accrualRowsCreated: number;
    };
    expect(okJson.status).toBe("VERIFIED");
    expect(okJson.expenseClassification).toBe("OPEX");
    expect(okJson.accrualRowsCreated).toBe(30);
    expect((okJson as { snapshotsRecomputed?: number }).snapshotsRecomputed).toBe(1);

    // Utility bill missing service period -> 422 PENDING_HITL_REVIEW, 0 accruals!
    const badRes = await postHotelInvoice(
      new NextRequest("http://cashcall.io/api/hotel/costs/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({
          locationId: "loc_htl_oak",
          vendorName: "Georgia Power",
          invoiceNumber: "GP-NO-PERIOD",
          invoiceDate: "2026-11-30",
          totalUsd: "4500.00",
          lines: [
            {
              rawDescription: "Commercial Electric kWh Service",
              quantity: "1",
              unitPriceUsd: "4500.00",
              extendedUsd: "4500.00"
            }
          ]
        })
      })
    );
    expect(badRes.status).toBe(422);
    const badJson = (await badRes.json()) as {
      status: string;
      accrualRowsCreated: number;
      failureReasons: string[];
    };
    expect(badJson.status).toBe("PENDING_HITL_REVIEW");
    expect(badJson.accrualRowsCreated).toBe(0);
    expect(badJson.failureReasons).toContain("MISSING_UTILITY_SERVICE_PERIOD");
  });

  it("imports bi-weekly housekeeping timeclock CSV and flags days at/above threshold", async () => {
    const cookie = await signedCookie("OWNER");
    const csvBase64 = fs
      .readFileSync(path.join(FIXTURES_DIR, "housekeeping-timeclock-nov-2026.csv"))
      .toString("base64");

    const res = await postHousekeeping(
      new NextRequest("http://cashcall.io/api/hotel/costs/housekeeping", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({
          locationId: "loc_htl_oak",
          csvBase64,
          biWeeklyPayrollTotalUsd: "14400.00",
          payPeriodStart: "2026-11-01",
          payPeriodEnd: "2026-11-15",
          targetMinutesPerCheckout: 30,
          alertThresholdMinutesPerCheckout: 35
        })
      })
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      daysProcessed: number;
      flaggedDaysCount: number;
      totalBurdenedPayrollFormatted: string;
    };
    expect(json.ok).toBe(true);
    expect(json.daysProcessed).toBe(15);
    expect(json.flaggedDaysCount).toBe(1); // Nov 1 had 20 checkouts & 1260 min -> 63.0 min/checkout-eq -> flagged!
    expect(json.totalBurdenedPayrollFormatted).toBe("$14,400.00");
    expect((json as { snapshotsRecomputed?: number }).snapshotsRecomputed).toBe(1);

    // Also verify GET /api/hotel/costs/summary returns server-formatted OpEx vs CapEx/PIP + housekeeping metrics
    const sumRes = await getCostSummary(
      new NextRequest("http://cashcall.io/api/hotel/costs/summary?locationId=loc_htl_oak", {
        headers: { cookie }
      })
    );
    expect(sumRes.status).toBe(200);
    const sumJson = (await sumRes.json()) as {
      opexTotalFormatted: string;
      capexPipTotalFormatted: string;
      surchargesTotalFormatted: string;
      verifiedInvoiceCount: number;
      hitlPendingCount: number;
      housekeepingDays: Array<{ minutesPerCheckoutEqFormatted: string; isOverThreshold: boolean }>;
    };
    expect(sumJson.opexTotalFormatted).toBe("$4,500.00");
    expect(sumJson.capexPipTotalFormatted).toBe("$9,800.00");
    expect(sumJson.surchargesTotalFormatted).toBe("$85.00");
    expect(sumJson.verifiedInvoiceCount).toBe(2);
    expect(sumJson.hitlPendingCount).toBe(1);
    expect(sumJson.housekeepingDays[0]?.minutesPerCheckoutEqFormatted).toBe("63.0 min");
    expect(sumJson.housekeepingDays[0]?.isOverThreshold).toBe(true);
  });
});
