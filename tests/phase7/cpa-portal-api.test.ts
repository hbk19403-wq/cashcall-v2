/**
 * CashCall v2.0 — Phase 7 CPA / Lender Portal API & Read-Only RBAC Tests
 *
 * Verifies:
 *   1. Edge middleware Layer 2 blocks CPA_READONLY & LENDER_VIEWER mutations (POST/PATCH/DELETE)
 *      with 403 READ_ONLY_ROLE_FORBIDDEN while allowing GET /api/cpa/pnl & /api/cpa/tax-export.
 *   2. Route-level RBAC defense-in-depth blocks read-only period locks & non-CPA roles (e.g. CHEF).
 *   3. GET /api/cpa/pnl returns exact separated OpEx vs. CapEx/PIP in JSON & formula-safe CSV.
 *   4. GET /api/cpa/tax-export returns Occupancy Tax CSV (Hotel) & Sales Tax CSV (Restaurant).
 *   5. POST /api/accounting/lock-period persists deterministic 64-char SHA-256 control hash in
 *      PostgreSQL and returns 409 ACCOUNTING_PERIOD_ALREADY_LOCKED on duplicate lock attempts.
 *   6. Upgraded /dashboard/cpa and /dashboard/tax-docs pages have zero hardcoded demo tenant rows.
 */

import fs from "node:fs";
import path from "node:path";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const lockedPeriodsState = new Map<
  string,
  { status: "LOCKED"; ledger_sha256_checksum: string; locked_at: string }
>();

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
        query: (sqlText: string, params?: unknown[]) => ({ sqlText, params: params ?? [] }),
        transaction: async (queries: Array<{ sqlText: string; params?: unknown[] }>) =>
          queries.map((q) => {
            const s = q.sqlText;
            const p = q.params ?? [];
            if (s.includes("set_config")) return [];

            // Location lookup
            if (s.includes(".locations") && s.includes("WHERE id = $1")) {
              const locId = String(p[0] ?? "");
              if (locId === "loc_hotel_01") {
                return [
                  {
                    id: "loc_hotel_01",
                    name: "Marriott Express 100",
                    vertical: "HOTEL",
                    state_code: "TX",
                    sales_tax_bps: 1300,
                    include_resort_fees_in_room_rev: false
                  }
                ];
              }
              if (locId === "loc_rest_01") {
                return [
                  {
                    id: "loc_rest_01",
                    name: "Peachtree Kitchen",
                    vertical: "RESTAURANT",
                    state_code: "GA",
                    sales_tax_bps: 800,
                    include_resort_fees_in_room_rev: false
                  }
                ];
              }
              return [];
            }

            // Period lock check
            if (s.includes(".accounting_periods") && s.includes("WHERE location_id = $1")) {
              const key = `${String(p[0])}:${String(p[1])}:${String(p[2])}`;
              const row = lockedPeriodsState.get(key);
              return row ? [row] : [];
            }

            // Persist period lock
            if (s.includes("INSERT INTO") && s.includes(".accounting_periods")) {
              const key = `${String(p[1])}:${String(p[2])}:${String(p[3])}`;
              lockedPeriodsState.set(key, {
                status: "LOCKED",
                ledger_sha256_checksum: String(p[10]),
                locked_at: "2026-11-01T12:00:00Z"
              });
              return [];
            }

            // Invoices
            if (s.includes(".invoices") && !s.includes(".invoice_lines")) {
              const locId = String(p[0] ?? "");
              if (locId === "loc_hotel_01") {
                return [
                  {
                    id: "inv_h_pip_1",
                    invoice_date: "2026-10-12",
                    file_sha256: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
                    opex_mc: "400000000", // $4,000.00 OpEx
                    capex_mc: "2500000000", // $25,000.00 CapEx/PIP
                    food_mc: "0",
                    bev_mc: "0",
                    paper_mc: "0",
                    sup_mc: "0",
                    sur_mc: "5000000", // $50.00 freight surcharge
                    tax_mc: "0",
                    tot_mc: "2905000000"
                  }
                ];
              }
              return [
                {
                  id: "inv_r_1",
                  invoice_date: "2026-10-05",
                  file_sha256: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
                  opex_mc: "800000000",
                  capex_mc: "120000000", // $1,200.00 equipment CapEx
                  food_mc: "700000000",
                  bev_mc: "100000000",
                  paper_mc: "50000000",
                  sup_mc: "25000000",
                  sur_mc: "1500000",
                  tax_mc: "0",
                  tot_mc: "996500000"
                }
              ];
            }

            // Invoice line buckets
            if (s.includes(".invoice_lines")) {
              const locId = String(p[0] ?? "");
              if (locId === "loc_hotel_01") {
                return [
                  { gl_bucket: "CAPEX_PIP_PTAC", ext_mc: "1500000000" }, // $15,000 PTAC
                  { gl_bucket: "CAPEX_PIP_FFE", ext_mc: "1000000000" } // $10,000 FF&E
                ];
              }
              return [];
            }

            // Hotel night audits
            if (s.includes(".hotel_daily_night_audits")) {
              return [
                {
                  business_date: "2026-10-01",
                  available_rooms: 100,
                  paid_occupied_rooms: 80,
                  room_mc: "1000000000", // $10,000.00
                  resort_mc: "40000000", // $400.00
                  occ_tax_mc: "130000000", // $1,300.00 (13%)
                  non_room_mc: "50000000" // $500.00
                }
              ];
            }

            // Hotel cost accruals (includes a CapEx row that MUST be excluded from OpEx!)
            if (s.includes(".daily_cost_accruals")) {
              return [
                {
                  business_date: "2026-10-01",
                  cpor_bucket: "HOUSEKEEPING_LABOR",
                  expense_classification: "OPEX",
                  acc_mc: "200000000" // $2,000
                },
                {
                  business_date: "2026-10-01",
                  cpor_bucket: "ROOM_UTILITIES",
                  expense_classification: "OPEX",
                  acc_mc: "60000000" // $600
                },
                {
                  business_date: "2026-10-01",
                  cpor_bucket: "CAPEX_PIP",
                  expense_classification: "CAPEX_PIP",
                  acc_mc: "2500000000" // MUST NOT count in OpEx
                }
              ];
            }

            // OTA payouts
            if (s.includes(".ota_payout_lines")) {
              return [
                {
                  business_date: "2026-10-01",
                  comm_mc: "90000000", // $900 OTA commission
                  ota_tax_mc: "50000000" // $500 remitted by Expedia/Booking
                }
              ];
            }

            // Restaurant daily sales
            if (s.includes(".daily_sales_ledgers")) {
              return [
                {
                  business_date: "2026-10-01",
                  net_mc: "500000000", // $5,000 net sales
                  tax_mc: "40000000", // $400 sales tax
                  del_gross_mc: "100000000",
                  del_comm_mc: "25000000"
                }
              ];
            }

            // Restaurant daily labor
            if (s.includes(".daily_labor_ledgers")) {
              return [{ business_date: "2026-10-01", labor_mc: "140000000" }];
            }

            // Overhead
            if (s.includes(".overhead_entries")) {
              return [{ ovh_mc: "30000000" }];
            }

            // Delivery marketplace tax
            if (s.includes(".delivery_payout_statements")) {
              return [{ mkt_tax_mc: "8000000" }]; // $80 remitted by DoorDash/Uber Eats
            }

            return [];
          })
      }
    )
}));

import { NextRequest } from "next/server";
import { middleware } from "../../apps/web/src/middleware.js";
import { GET as getCpaPnl } from "../../apps/web/src/app/api/cpa/pnl/route.js";
import { GET as getCpaTaxExport } from "../../apps/web/src/app/api/cpa/tax-export/route.js";
import { POST as postLockPeriod } from "../../apps/web/src/app/api/accounting/lock-period/route.js";
import { SESSION_COOKIE, signSession, type SessionRole } from "../../apps/web/src/lib/auth-core.js";

const TEST_SECRET = "phase7-cpa-portal-test-secret-0123456789abcdef";

async function signedReq(
  url: string,
  role: SessionRole,
  options?: { method?: string; body?: unknown; locations?: string[] }
): Promise<NextRequest> {
  const token = await signSession(
    {
      sid: `sid-p7-${role}-0123456789abcdef0123456789`,
      uid: `usr_${role.toLowerCase()}`,
      email: `${role.toLowerCase()}@example.com`,
      role,
      tenantId: "ten_phase7_test",
      tenantSlug: "phase7-hospitality",
      locations: options?.locations ?? [],
      exp: Math.floor(Date.now() / 1000) + 600
    },
    TEST_SECRET
  );
  const init: { method?: string; headers: Record<string, string>; body?: string } = {
    headers: { cookie: `${SESSION_COOKIE}=${token}` }
  };
  if (options?.method) init.method = options.method;
  if (options?.body !== undefined) {
    init.headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(options.body);
  }
  return new NextRequest(url, init);
}

describe("Phase 7 — CPA/Lender Read-Only Portal APIs, RBAC Middleware & PostgreSQL Period Lock", () => {
  beforeAll(() => {
    process.env["SESSION_SECRET"] = TEST_SECRET;
    process.env["DATABASE_URL"] = "postgres://phase7-test";
  });

  beforeEach(() => {
    lockedPeriodsState.clear();
  });

  it("blocks CPA_READONLY and LENDER_VIEWER mutations at edge middleware while permitting GET exports", async () => {
    for (const role of ["CPA_READONLY", "LENDER_VIEWER"] as const) {
      for (const pathName of [
        "/api/accounting/lock-period",
        "/api/anomalies/scan",
        "/api/hotel/costs/invoices"
      ]) {
        const res = await middleware(
          await signedReq(`https://app.cashcall.io${pathName}`, role, {
            method: "POST",
            body: { dummy: true }
          })
        );
        expect(res.status).toBe(403);
        const body = (await res.json()) as { error: string };
        expect(body.error).toBe("READ_ONLY_ROLE_FORBIDDEN");
      }

      const getPnlRes = await middleware(
        await signedReq(
          "https://app.cashcall.io/api/cpa/pnl?locationId=loc_hotel_01&periodStart=2026-10-01&periodEnd=2026-10-31",
          role
        )
      );
      expect(getPnlRes.status).toBe(200);
    }
  });

  it("enforces route-level defense-in-depth RBAC on lock-period and CPA export routes", async () => {
    const unauth = await getCpaPnl(
      new NextRequest("https://app.cashcall.io/api/cpa/pnl?locationId=loc_hotel_01&periodStart=2026-10-01&periodEnd=2026-10-31")
    );
    expect(unauth.status).toBe(401);

    const chefDenied = await getCpaPnl(
      await signedReq(
        "https://app.cashcall.io/api/cpa/pnl?locationId=loc_rest_01&periodStart=2026-10-01&periodEnd=2026-10-31",
        "CHEF",
        { locations: ["loc_rest_01"] }
      )
    );
    expect(chefDenied.status).toBe(403);

    for (const role of ["CPA_READONLY", "LENDER_VIEWER"] as const) {
      const lockDenied = await postLockPeriod(
        await signedReq("https://app.cashcall.io/api/accounting/lock-period", role, {
          method: "POST",
          body: {
            locationId: "loc_hotel_01",
            periodStart: "2026-10-01",
            periodEnd: "2026-10-31"
          }
        })
      );
      expect(lockDenied.status).toBe(403);
      const data = (await lockDenied.json()) as { error: string };
      expect(data.error).toBe("READ_ONLY_ROLE_FORBIDDEN");
    }
  });

  it("serves Hotel Lender P&L (OpEx strictly separated from CapEx/PIP) and Occupancy/Sales Tax CSVs", async () => {
    const jsonRes = await getCpaPnl(
      await signedReq(
        "https://app.cashcall.io/api/cpa/pnl?locationId=loc_hotel_01&periodStart=2026-10-01&periodEnd=2026-10-31",
        "LENDER_VIEWER"
      )
    );
    expect(jsonRes.status).toBe(200);
    const json = (await jsonRes.json()) as {
      vertical: string;
      totalOperatingRevenueFormatted: string;
      totalOpexFormatted: string;
      noiFormatted: string;
      totalCapexPipFormatted: string;
      netCashFlowAfterCapexFormatted: string;
      computedControlHash: string;
    };
    expect(json.vertical).toBe("HOTEL");
    // Operating Rev = $10,000 room + $500 non-room = $10,500.00 (resort fee excluded per flag)
    expect(json.totalOperatingRevenueFormatted).toBe("$10,500.00");
    // Routine OpEx = $2,000 HK + $600 Utilities + $900 OTA + $50 Surcharge = $3,550.00 (ZERO CapEx leaked!)
    expect(json.totalOpexFormatted).toBe("$3,550.00");
    // NOI = $10,500 - $3,550 = $6,950.00
    expect(json.noiFormatted).toBe("$6,950.00");
    // Below-the-line CapEx/PIP = $15,000 PTAC + $10,000 FF&E = $25,000.00
    expect(json.totalCapexPipFormatted).toBe("$25,000.00");
    // Net Cash Flow After CapEx = $6,950 - $25,000 = -$18,050.00
    expect(json.netCashFlowAfterCapexFormatted).toBe("-$18,050.00");
    expect(json.computedControlHash).toMatch(/^[a-f0-9]{64}$/);

    // CSV download check for Lender P&L
    const pnlCsvRes = await getCpaPnl(
      await signedReq(
        "https://app.cashcall.io/api/cpa/pnl?locationId=loc_hotel_01&periodStart=2026-10-01&periodEnd=2026-10-31&format=csv",
        "CPA_READONLY"
      )
    );
    expect(pnlCsvRes.status).toBe(200);
    expect(pnlCsvRes.headers.get("content-type")).toContain("text/csv");
    expect(pnlCsvRes.headers.get("content-disposition")).toContain("cashcall-lender-pnl-loc_hotel_01");
    const pnlCsv = await pnlCsvRes.text();
    expect(pnlCsv).toContain('NOI,NET_OPERATING_INCOME,Net Operating Income (NOI / Operating EBITDA),"$6,950.00",66.19%');
    expect(pnlCsv).toContain('CAPEX_PIP_TOTAL,TOTAL_CAPEX_PIP,Total Below-the-Line CapEx / Franchise PIP,"$25,000.00"');
    expect(pnlCsv).toContain(`SHA256:${json.computedControlHash}`);

    // Hotel Occupancy Tax CSV: $1,300 collected - $500 OTA remitted = $800.00 direct remittance due
    const occTaxRes = await getCpaTaxExport(
      await signedReq(
        "https://app.cashcall.io/api/cpa/tax-export?locationId=loc_hotel_01&periodStart=2026-10-01&periodEnd=2026-10-31&format=csv",
        "CPA_READONLY"
      )
    );
    expect(occTaxRes.status).toBe(200);
    expect(occTaxRes.headers.get("content-disposition")).toContain("occupancy_tax");
    const occTaxCsv = await occTaxRes.text();
    expect(occTaxCsv).toContain("OCCUPANCY_TAX");
    expect(occTaxCsv).toContain("$800.00");

    // Restaurant Sales Tax CSV: $400 collected - $80 marketplace remitted = $320.00 direct remittance due
    const salesTaxRes = await getCpaTaxExport(
      await signedReq(
        "https://app.cashcall.io/api/cpa/tax-export?locationId=loc_rest_01&periodStart=2026-10-01&periodEnd=2026-10-31&format=csv",
        "CPA_READONLY"
      )
    );
    expect(salesTaxRes.status).toBe(200);
    expect(salesTaxRes.headers.get("content-disposition")).toContain("sales_tax");
    const salesTaxCsv = await salesTaxRes.text();
    expect(salesTaxCsv).toContain("SALES_TAX");
    expect(salesTaxCsv).toContain("$320.00");
  });

  it("persists period close SHA-256 control hash in PostgreSQL and rejects duplicate lock with 409", async () => {
    const firstLock = await postLockPeriod(
      await signedReq("https://app.cashcall.io/api/accounting/lock-period", "OWNER", {
        method: "POST",
        body: {
          locationId: "loc_hotel_01",
          periodStart: "2026-10-01",
          periodEnd: "2026-10-31"
        }
      })
    );
    expect(firstLock.status).toBe(200);
    const firstBody = (await firstLock.json()) as {
      locked: boolean;
      ledgerSha256Checksum: string;
      vertical: string;
    };
    expect(firstBody.locked).toBe(true);
    expect(firstBody.vertical).toBe("HOTEL");
    expect(firstBody.ledgerSha256Checksum).toMatch(/^[a-f0-9]{64}$/);

    // Attempting to re-lock the already-locked period returns HTTP 409 with stored control hash
    const dupLock = await postLockPeriod(
      await signedReq("https://app.cashcall.io/api/accounting/lock-period", "OWNER", {
        method: "POST",
        body: {
          locationId: "loc_hotel_01",
          periodStart: "2026-10-01",
          periodEnd: "2026-10-31"
        }
      })
    );
    expect(dupLock.status).toBe(409);
    const dupBody = (await dupLock.json()) as { error: string; existingChecksum: string };
    expect(dupBody.error).toBe("ACCOUNTING_PERIOD_ALREADY_LOCKED");
    expect(dupBody.existingChecksum).toBe(firstBody.ledgerSha256Checksum);
  });

  it("removes legacy hardcoded demo tenant strings from /dashboard/cpa and /dashboard/tax-docs", () => {
    for (const rel of [
      "apps/web/src/app/dashboard/cpa/page.tsx",
      "apps/web/src/app/dashboard/tax-docs/page.tsx",
      "apps/web/src/components/CpaLenderPortalPanel.tsx"
    ]) {
      const content = fs.readFileSync(path.join(process.cwd(), rel), "utf8");
      expect(content).not.toContain("HBK Atlanta");
      expect(content).not.toContain("Spice Garden");
      expect(content).not.toContain("Southfork");
    }
  });
});
