import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mockState = {
  otaShaSeen: new Set<string>(),
  deliveryShaSeen: new Set<string>()
};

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
            const p = q.params ?? [];
            if (t.includes("FROM") && t.includes(".ota_payout_statements") && t.includes("file_sha256 = $2")) {
              const sha = String(p[1] ?? "");
              if (mockState.otaShaSeen.has(sha)) {
                return [{ id: "otast_existing", lines_ingested: 5, mismatches_found: 5 }];
              }
              return [];
            }
            if (t.includes("INSERT INTO") && t.includes(".ota_payout_statements")) {
              mockState.otaShaSeen.add(String(p[5] ?? ""));
              return [];
            }
            if (t.includes("FROM") && t.includes(".hotel_folios")) {
              return [
                {
                  id: "hfol_1",
                  business_date: "2026-10-15",
                  folio_number: "FOL-10411",
                  reservation_id: "RES-98101",
                  external_ota_confirmation: "EXP-77419022",
                  booking_channel: "Expedia",
                  guest_name: "Elena Morales",
                  folio_status: "CHECKED_OUT",
                  payment_method: "OTA_VIRTUAL_CARD",
                  room_mc: "16400000",
                  tax_mc: "0",
                  fee_mc: "0",
                  other_mc: "0",
                  paid_mc: "16400000",
                  bal_mc: "0"
                },
                {
                  id: "hfol_2",
                  business_date: "2026-10-15",
                  folio_number: "FOL-10412",
                  reservation_id: "RES-98102",
                  external_ota_confirmation: "BKG-44910218",
                  booking_channel: "Booking.com",
                  guest_name: "Marcus Chen",
                  folio_status: "CHECKED_OUT",
                  payment_method: "OTA_VIRTUAL_CARD",
                  room_mc: "13600000",
                  tax_mc: "0",
                  fee_mc: "0",
                  other_mc: "0",
                  paid_mc: "0",
                  bal_mc: "13600000"
                },
                {
                  id: "hfol_3",
                  business_date: "2026-10-15",
                  folio_number: "FOL-10415",
                  reservation_id: "RES-98105",
                  external_ota_confirmation: "EXP-77419099",
                  booking_channel: "Expedia",
                  guest_name: "Priya Nair",
                  folio_status: "CHECKED_OUT",
                  payment_method: "OTA_VIRTUAL_CARD",
                  room_mc: "31400000",
                  tax_mc: "0",
                  fee_mc: "0",
                  other_mc: "0",
                  paid_mc: "31400000",
                  bal_mc: "0"
                },
                {
                  id: "hfol_4",
                  business_date: "2026-10-16",
                  folio_number: "FOL-10416",
                  reservation_id: "RES-98106",
                  external_ota_confirmation: "BKG-44910305",
                  booking_channel: "Booking.com",
                  guest_name: "David Brooks",
                  folio_status: "NO_SHOW",
                  payment_method: "OTA_VIRTUAL_CARD",
                  room_mc: "14000000",
                  tax_mc: "0",
                  fee_mc: "0",
                  other_mc: "0",
                  paid_mc: "0",
                  bal_mc: "14000000"
                }
              ];
            }
            if (t.includes("FROM") && t.includes(".delivery_payout_statements") && t.includes("file_sha256 = $2")) {
              const sha = String(p[1] ?? "");
              if (mockState.deliveryShaSeen.has(sha)) {
                return [{ id: "delst_existing", days_ingested: 5, mismatches_found: 5 }];
              }
              return [];
            }
            if (t.includes("INSERT INTO") && t.includes(".delivery_payout_statements")) {
              mockState.deliveryShaSeen.add(String(p[5] ?? ""));
              return [];
            }
            if (t.includes("SELECT sales_tax_bps FROM")) {
              return [{ sales_tax_bps: 890 }];
            }
            if (t.includes("FROM") && t.includes(".delivery_channel_daily_sales")) {
              return [
                { business_date: "2026-10-14", channel: "DOORDASH", gross_mc: "100000000", comm_mc: "25000000" },
                { business_date: "2026-10-15", channel: "DOORDASH", gross_mc: "200000000", comm_mc: "50000000" },
                { business_date: "2026-10-16", channel: "DOORDASH", gross_mc: "100000000", comm_mc: "25000000" },
                { business_date: "2026-10-17", channel: "DOORDASH", gross_mc: "112000000", comm_mc: "28000000" },
                { business_date: "2026-10-18", channel: "DOORDASH", gross_mc: "84000000", comm_mc: "21000000" }
              ];
            }
            if (t.includes("FROM") && t.includes(".payout_reconciliation_mismatches")) {
              return [
                {
                  id: "pmm_1",
                  location_id: "loc_htl_oak",
                  vertical: "HOTEL",
                  provider: "BOOKING_COM",
                  business_date: "2026-10-15",
                  reference_id: "BKG-44910218",
                  classification: "UNCHARGED_VCC",
                  severity: "CRITICAL",
                  exp_mc: "13600000",
                  act_mc: "0",
                  var_mc: "13600000",
                  contracted_rate_bps: 1500,
                  actual_rate_bps: 1500,
                  summary_text: "Uncharged VCC $136.00",
                  evidence_json: { vccLast4: "9104" },
                  status: "OPEN"
                }
              ];
            }
            return [];
          })
      }
    )
}));

import { POST as postOtaRecon } from "../../apps/web/src/app/api/reconciliation/ota/route.js";
import { POST as postDeliveryRecon } from "../../apps/web/src/app/api/reconciliation/delivery/route.js";
import { GET as getMismatches } from "../../apps/web/src/app/api/reconciliation/mismatches/route.js";
import { SESSION_COOKIE, signSession, type SessionRole } from "../../apps/web/src/lib/auth-core.js";

const TEST_SECRET = "test-only-phase4-session-secret-0123456789abcdef";
const FIXTURES_DIR = path.resolve(__dirname, "../fixtures/reconciliation");

async function signedCookie(role: SessionRole, locations: string[] = []): Promise<string> {
  const token = await signSession(
    {
      sid: `sid-p4-${role}-0123456789abcdef`,
      uid: `usr_${role.toLowerCase()}`,
      email: `${role.toLowerCase()}@hospitality.example.com`,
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

describe("Phase 4: OTA & 3PD Delivery Payout Reconciliation API Routes", () => {
  beforeAll(() => {
    process.env["SESSION_SECRET"] = TEST_SECRET;
    process.env["DATABASE_URL"] = "postgres://stand-in";
    mockState.otaShaSeen.clear();
    mockState.deliveryShaSeen.clear();
  });

  it("enforces fail-closed auth (401) and location scope (403)", async () => {
    const unauth = await getMismatches(
      new NextRequest("http://cashcall.io/api/reconciliation/mismatches")
    );
    expect(unauth.status).toBe(401);

    const gmForbidden = await postOtaRecon(
      new NextRequest("http://cashcall.io/api/reconciliation/ota", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: await signedCookie("GM", ["loc_htl_1"])
        },
        body: JSON.stringify({
          locationId: "loc_htl_2",
          provider: "EXPEDIA",
          csvBase64: Buffer.from("a,b\n1,2").toString("base64")
        })
      })
    );
    expect(gmForbidden.status).toBe(403);
  });

  it("commits OTA statement idempotently (200 -> DUPLICATE_NOOP on replay) and rejects tampered totals (422)", async () => {
    const cookie = await signedCookie("OWNER");
    const rawCsv = fs.readFileSync(
      path.join(FIXTURES_DIR, "ota-payout-statement-2026-10.csv")
    );

    // 1. Tampered total -> 422, zero rows written
    const tamperedCsv = rawCsv.toString("utf8").replace("$737.00", "$701.00");
    const badRes = await postOtaRecon(
      new NextRequest("http://cashcall.io/api/reconciliation/ota", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({
          locationId: "loc_htl_oak",
          provider: "EXPEDIA",
          filename: "tampered.csv",
          csvBase64: Buffer.from(tamperedCsv, "utf8").toString("base64")
        })
      })
    );
    expect(badRes.status).toBe(422);

    // 2. Valid statement -> 200 COMMITTED with all mismatch classes surfaced
    const okRes = await postOtaRecon(
      new NextRequest("http://cashcall.io/api/reconciliation/ota", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({
          locationId: "loc_htl_oak",
          provider: "EXPEDIA",
          filename: "ota-payout-statement-2026-10.csv",
          csvBase64: rawCsv.toString("base64"),
          contractedCommissionBpsByProvider: { EXPEDIA: 1800, BOOKING_COM: 1500 }
        })
      })
    );
    expect(okRes.status).toBe(200);
    const okJson = (await okRes.json()) as {
      status: string;
      mismatchesFound: number;
      cleanMatchesCount: number;
      items: Array<{ classification: string; referenceId: string; varianceFormatted: string }>;
    };
    expect(okJson.status).toBe("COMMITTED");
    expect(okJson.cleanMatchesCount).toBe(1);
    expect(okJson.mismatchesFound).toBe(4);
    expect(okJson.items.some((i) => i.classification === "UNCHARGED_VCC" && i.varianceFormatted === "$136.00")).toBe(true);
    expect(okJson.items.some((i) => i.classification === "COMMISSION_CREEP" && i.varianceFormatted === "$14.00")).toBe(true);
    expect(okJson.items.some((i) => i.classification === "NOSHOW_DISPUTE" && i.varianceFormatted === "$119.00")).toBe(true);
    expect(okJson.items.some((i) => i.classification === "UNMATCHED_PAYOUT_LINE")).toBe(true);

    // 3. Re-importing exact same CSV -> DUPLICATE_NOOP (0 rows changed)
    const dupRes = await postOtaRecon(
      new NextRequest("http://cashcall.io/api/reconciliation/ota", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({
          locationId: "loc_htl_oak",
          provider: "EXPEDIA",
          filename: "ota-payout-statement-2026-10.csv",
          csvBase64: rawCsv.toString("base64")
        })
      })
    );
    expect(dupRes.status).toBe(200);
    const dupJson = (await dupRes.json()) as { status: string; changedRows: number };
    expect(dupJson.status).toBe("DUPLICATE_NOOP");
    expect(dupJson.changedRows).toBe(0);
  });

  it("reconciles DoorDash payout CSV against POS sales and serves GET /api/reconciliation/mismatches", async () => {
    const cookie = await signedCookie("OWNER");
    const rawCsv = fs.readFileSync(
      path.join(FIXTURES_DIR, "doordash-payout-2026-10.csv")
    );

    const res = await postDeliveryRecon(
      new NextRequest("http://cashcall.io/api/reconciliation/delivery", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({
          locationId: "loc_rest_atl",
          channel: "DOORDASH",
          filename: "doordash-payout-2026-10.csv",
          csvBase64: rawCsv.toString("base64"),
          contractedCommissionBps: 2500
        })
      })
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      status: string;
      cleanMatchesCount: number;
      unmatchedPosCount: number;
      unmatchedPayoutCount: number;
      items: Array<{ classification: string }>;
    };
    expect(json.status).toBe("COMMITTED");
    expect(json.cleanMatchesCount).toBe(1);
    expect(json.unmatchedPosCount).toBe(1);
    expect(json.unmatchedPayoutCount).toBe(1);
    expect(json.items.some((i) => i.classification === "COMMISSION_CREEP")).toBe(true);
    expect(json.items.some((i) => i.classification === "WITHHELD_REFUND")).toBe(true);
    expect(json.items.some((i) => i.classification === "TAX_DISCREPANCY")).toBe(true);
    expect(json.items.some((i) => i.classification === "GROSS_SALES_MISMATCH")).toBe(true);

    const listRes = await getMismatches(
      new NextRequest("http://cashcall.io/api/reconciliation/mismatches?vertical=HOTEL", {
        headers: { cookie }
      })
    );
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as {
      openMismatchCount: number;
      totalOpenLeakageFormatted: string;
    };
    expect(listJson.openMismatchCount).toBe(1);
    expect(listJson.totalOpenLeakageFormatted).toBe("$136.00");
  });
});
