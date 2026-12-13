import fs from "node:fs";
import path from "node:path";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mockAlerts = new Map<string, Record<string, unknown>>();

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
            if (t.includes("INSERT INTO") && t.includes(".operational_anomaly_alerts")) {
              const key = `${p[1]}|${p[4]}|${p[6]}`;
              if (mockAlerts.has(key)) return [];
              mockAlerts.set(key, {
                id: String(p[0]),
                location_id: p[1],
                vertical: p[2],
                business_date: p[3],
                alert_category: p[4],
                severity: p[5],
                vendor_name: p[7],
                item_label: p[8],
                cur_mc: p[9],
                base_mc: p[10],
                variance_bps: p[11],
                imp_mc: p[12],
                threshold_bps: p[13],
                summary_text: p[14],
                evidence_json: JSON.parse(String(p[15] ?? "{}")),
                status: "OPEN"
              });
              return [{ id: String(p[0]) }];
            }
            if (t.includes("FROM") && t.includes(".operational_anomaly_alerts")) {
              return [...mockAlerts.values()];
            }
            if (t.includes("UPDATE") && t.includes(".operational_anomaly_alerts")) {
              const targetId = String(p[0]);
              for (const row of mockAlerts.values()) {
                if (row["id"] === targetId) {
                  row["status"] = p[1];
                  return [{ id: targetId }];
                }
              }
              return [];
            }
            return [];
          })
      }
    )
}));

import { GET as getAnomalies, PATCH as patchAnomaly } from "../../apps/web/src/app/api/anomalies/route.js";
import { POST as scanAnomaly } from "../../apps/web/src/app/api/anomalies/scan/route.js";
import { SESSION_COOKIE, signSession, type SessionRole } from "../../apps/web/src/lib/auth-core.js";

const TEST_SECRET = "test-only-phase6-session-secret-0123456789abcdef";

async function signedCookie(role: SessionRole, locations: string[] = []): Promise<string> {
  const token = await signSession(
    {
      sid: `sid-p6-${role}-0123456789abcdef`,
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

describe("Phase 6: Operational Anomaly API Routes & Live Price Guard Honesty", () => {
  beforeAll(() => {
    process.env["SESSION_SECRET"] = TEST_SECRET;
    process.env["DATABASE_URL"] = "postgres://stand-in";
  });

  beforeEach(() => {
    mockAlerts.clear();
  });

  it("enforces fail-closed auth (401) and out-of-scope GM writes (403)", async () => {
    const unauth = await getAnomalies(new NextRequest("http://cashcall.io/api/anomalies"));
    expect(unauth.status).toBe(401);

    const forbidden = await scanAnomaly(
      new NextRequest("http://cashcall.io/api/anomalies/scan", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: await signedCookie("GM", ["loc_1"])
        },
        body: JSON.stringify({
          scanType: "SHORT_SHIP",
          locationId: "loc_2",
          vertical: "RESTAURANT",
          businessDate: "2026-11-12",
          referenceKey: "inv:1",
          vendorName: "Sysco",
          itemLabel: "Tomatoes",
          billedQty: "5",
          receivedQty: "4",
          unitPriceUsd: "30.00"
        })
      })
    );
    expect(forbidden.status).toBe(403);
  });

  it("detects & persists PACK_SIZE_SHRINK, stays silent at 2.9% vs 3.0% and missing baseline, and supports status updates", async () => {
    const cookie = await signedCookie("OWNER");

    // 1. Pack-size shrink at identical $120 case price (40 LB -> 36 LB) -> alerts & persists
    const shrinkRes = await scanAnomaly(
      new NextRequest("http://cashcall.io/api/anomalies/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({
          scanType: "PACK_PRICE_CREEP",
          locationId: "loc_rest_1",
          vertical: "RESTAURANT",
          businessDate: "2026-11-12",
          referenceKey: "inv_sysco:l1",
          vendorName: "Sysco",
          itemLabel: "Chicken Breast",
          currentCasePriceUsd: "120.00",
          currentPackSpecRaw: "1/36 LB",
          historicalObservations: [{ casePriceUsd: "120.00", packSpecRaw: "1/40 LB" }],
          thresholdBps: 300
        })
      })
    );
    expect(shrinkRes.status).toBe(200);
    const shrinkJson = (await shrinkRes.json()) as {
      shouldAlert: boolean;
      persistedId: string;
      alert: { alertCategory: string; varianceFormatted: string };
    };
    expect(shrinkJson.shouldAlert).toBe(true);
    expect(shrinkJson.alert.alertCategory).toBe("PACK_SIZE_SHRINK");
    expect(shrinkJson.alert.varianceFormatted).toBe("11.11%");

    // 2. 2.9% increase at 3.0% threshold -> silent, zero DB writes!
    const belowRes = await scanAnomaly(
      new NextRequest("http://cashcall.io/api/anomalies/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({
          scanType: "PACK_PRICE_CREEP",
          locationId: "loc_rest_1",
          vertical: "RESTAURANT",
          businessDate: "2026-11-12",
          referenceKey: "inv_usf:l2",
          vendorName: "US Foods",
          itemLabel: "Olive Oil",
          currentCasePriceUsd: "102.90",
          currentPackSpecRaw: "1/1 GAL",
          historicalObservations: [{ casePriceUsd: "100.00", packSpecRaw: "1/1 GAL" }],
          thresholdBps: 300
        })
      })
    );
    expect(belowRes.status).toBe(200);
    const belowJson = (await belowRes.json()) as { shouldAlert: boolean; silenceReason: string };
    expect(belowJson.shouldAlert).toBe(false);
    expect(belowJson.silenceReason).toBe("BELOW_THRESHOLD");

    // 3. Missing baseline -> silent, zero DB writes!
    const noBaseRes = await scanAnomaly(
      new NextRequest("http://cashcall.io/api/anomalies/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({
          scanType: "UTILITY_SPIKE",
          locationId: "loc_htl_1",
          businessDate: "2026-11-12",
          referenceKey: "util:1",
          utilityLabel: "Water / Sewer",
          currentAccruedUtilityUsd: "220.00",
          currentOccupiedRooms: 60,
          trailingObservations: []
        })
      })
    );
    const noBaseJson = (await noBaseRes.json()) as { shouldAlert: boolean; silenceReason: string };
    expect(noBaseJson.shouldAlert).toBe(false);
    expect(noBaseJson.silenceReason).toBe("NO_VALID_BASELINE");

    // 4. GET /api/anomalies returns exactly the 1 persisted alert, then PATCH resolves it
    const listRes = await getAnomalies(
      new NextRequest("http://cashcall.io/api/anomalies", { headers: { cookie } })
    );
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as { openCount: number; alerts: Array<{ id: string }> };
    expect(listJson.openCount).toBe(1);
    expect(listJson.alerts[0]?.id).toBe(shrinkJson.persistedId);

    const patchRes = await patchAnomaly(
      new NextRequest("http://cashcall.io/api/anomalies", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({
          alertId: shrinkJson.persistedId,
          locationId: "loc_rest_1",
          status: "DISPUTED"
        })
      })
    );
    expect(patchRes.status).toBe(200);
  });

  it("removes hardcoded HBK demo rows from /dashboard/price-guard", () => {
    const pageSrc = fs.readFileSync(
      path.resolve(__dirname, "../../apps/web/src/app/dashboard/price-guard/page.tsx"),
      "utf8"
    );
    expect(pageSrc).not.toContain("HBK Atlanta");
    expect(pageSrc).not.toContain("tnt_hbk");
    expect(pageSrc).toContain("requirePageSession");
  });
});
