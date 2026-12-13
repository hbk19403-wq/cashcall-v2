import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mockDb = {
  claimedDispatchKeys: new Set<string>(),
  savedPrefs: null as Record<string, unknown> | null,
  sentEmails: [] as Array<{ to: string; subject: string; text: string }>
};

vi.mock("@neondatabase/serverless", () => ({
  neon: () =>
    Object.assign(
      async (strings: TemplateStringsArray) => {
        const text = strings.join("?");
        if (text.includes("FROM auth_sessions")) return [{ ok: 1 }];
        if (text.includes("information_schema.schemata")) return [{ ok: 1 }];
        if (text.includes("FROM tenant_integration_connections")) return [];
        if (text.includes("FROM tenants") && text.includes("ACTIVE")) {
          return [{ tenant_id: "ten_oakridge_hotels" }];
        }
        if (text.includes("FROM tenant_memberships m")) {
          return [
            {
              user_id: "usr_owner",
              role: "OWNER",
              location_ids: [],
              email: "owner@oakridge.example.com"
            }
          ];
        }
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
            if (t.includes("FROM") && t.includes(".notification_preferences") && t.includes("SELECT id")) {
              return mockDb.savedPrefs ? [{ id: "npf_1" }] : [];
            }
            if (t.includes("INSERT INTO") && t.includes(".notification_preferences")) {
              mockDb.savedPrefs = {
                location_id: p[2],
                whatsapp_enabled: p[3],
                whatsapp_phone_e164: p[4],
                sms_fallback_enabled: p[5],
                sms_phone_e164: p[6],
                email_enabled: p[7],
                brief_hhmm: String(p[8] ?? "06:00:00").slice(0, 5),
                skip_when_partial: p[9],
                timezone_override: p[10],
                alert_on_price_spike: p[11],
                alert_on_overtime: p[12]
              };
              return [];
            }
            if (t.includes("FROM") && t.includes(".notification_preferences") && t.includes("brief_hhmm")) {
              if (t.includes("WHERE user_id = $1")) {
                return mockDb.savedPrefs ? [mockDb.savedPrefs] : [];
              }
              return [
                {
                  user_id: "usr_owner",
                  location_id: null,
                  whatsapp_enabled: false,
                  whatsapp_phone_e164: null,
                  sms_fallback_enabled: false,
                  sms_phone_e164: null,
                  email_enabled: true,
                  brief_hhmm: "06:00",
                  skip_when_partial: false,
                  timezone_override: null
                }
              ];
            }
            if (t.includes("FROM") && t.includes(".locations") && t.includes("cutoff_hhmm")) {
              return [
                {
                  id: "loc_htl_et",
                  name: "Oakridge Inn Atlanta",
                  vertical: "HOTEL",
                  timezone: "America/New_York",
                  cutoff_hhmm: "04:00",
                  audit_hhmm: "03:00"
                },
                {
                  id: "loc_rest_pt",
                  name: "Pacific Bistro LA",
                  vertical: "RESTAURANT",
                  timezone: "America/Los_Angeles",
                  cutoff_hhmm: "04:00",
                  audit_hhmm: "03:00"
                }
              ];
            }
            if (t.includes("FROM") && t.includes(".daily_kpi_snapshots")) {
              const locId = String(p[0] ?? "");
              if (locId === "loc_rest_pt") {
                return [
                  {
                    location_id: "loc_rest_pt",
                    location_name: "Pacific Bistro LA",
                    vertical: "RESTAURANT",
                    business_date: "2026-03-07",
                    day_state: "SYNCED",
                    missing_inputs: [],
                    available_rooms: null,
                    occupied_rooms: null,
                    occupancy_bps: null,
                    adr_mc: null,
                    revpar_mc: null,
                    cpor_mc: null,
                    net_revpar_op_mc: null,
                    net_revpar_ota_mc: null,
                    net_sales_mc: "1250000000",
                    food_cost_bps: 2740,
                    labor_cost_bps: 2680,
                    prime_cost_bps: 5420,
                    burdened_labor_mc: "335000000",
                    op_profit_mc: "241500000",
                    op_margin_bps: 1932
                  }
                ];
              }
              return [
                {
                  location_id: "loc_htl_et",
                  location_name: "Oakridge Inn Atlanta",
                  vertical: "HOTEL",
                  business_date: "2026-03-07",
                  day_state: "SYNCED",
                  missing_inputs: [],
                  available_rooms: 80,
                  occupied_rooms: 64,
                  occupancy_bps: 8000,
                  adr_mc: "14500000",
                  revpar_mc: "11600000",
                  cpor_mc: "3125000",
                  net_revpar_op_mc: "9100000",
                  net_revpar_ota_mc: "8450000",
                  net_sales_mc: null,
                  food_cost_bps: null,
                  labor_cost_bps: null,
                  prime_cost_bps: null,
                  burdened_labor_mc: null,
                  op_profit_mc: null,
                  op_margin_bps: null
                }
              ];
            }
            if (t.includes("INSERT INTO") && t.includes(".digest_dispatch_log")) {
              const key = `${p[2]}|${p[1]}|${p[5]}|${p[6]}`;
              if (mockDb.claimedDispatchKeys.has(key)) return [];
              mockDb.claimedDispatchKeys.add(key);
              return [{ id: String(p[0]) }];
            }
            return [];
          })
      }
    )
}));

vi.mock("../../apps/web/src/lib/daily-brief-dispatcher.js", async (orig) => {
  const actual = await orig<typeof import("../../apps/web/src/lib/daily-brief-dispatcher.js")>();
  return {
    ...actual,
    sendDailyBriefEmailViaResend: async (p: { to: string; subject: string; text: string }) => {
      mockDb.sentEmails.push(p);
      return { sent: true, providerId: `re_mock_${mockDb.sentEmails.length}` };
    }
  };
});

import { GET as getPrefs, POST as postPrefs } from "../../apps/web/src/app/api/settings/notifications/route.js";
import { GET as getPreview } from "../../apps/web/src/app/api/notifications/digest-preview/route.js";
import { GET as runCron } from "../../apps/web/src/app/api/cron/daily-profit-brief/route.js";
import { SESSION_COOKIE, signSession, type SessionRole } from "../../apps/web/src/lib/auth-core.js";

const TEST_SECRET = "test-only-phase5-session-secret-0123456789abcdef";
const TEST_CRON = "test-only-phase5-cron-secret-0123456789abcdef";

async function signedCookie(role: SessionRole): Promise<string> {
  const token = await signSession(
    {
      sid: `sid-p5-${role}-0123456789abcdef`,
      uid: `usr_${role.toLowerCase()}`,
      email: `${role.toLowerCase()}@oakridge.example.com`,
      role,
      tenantId: "ten_oakridge_hotels",
      tenantSlug: "oakridge-hotels",
      locations: [],
      exp: Math.floor(Date.now() / 1000) + 600
    },
    TEST_SECRET
  );
  return `${SESSION_COOKIE}=${token}`;
}

describe("Phase 5: Dual-Vertical Digest API, Persistent Preferences & Idempotent Cron", () => {
  beforeAll(() => {
    process.env["SESSION_SECRET"] = TEST_SECRET;
    process.env["CRON_SECRET"] = TEST_CRON;
    process.env["DATABASE_URL"] = "postgres://stand-in";
  });

  beforeEach(() => {
    mockDb.claimedDispatchKeys.clear();
    mockDb.savedPrefs = null;
    mockDb.sentEmails = [];
  });

  it("enforces fail-closed auth (401) on cron and notification preference endpoints", async () => {
    const cronDenied = await runCron(
      new NextRequest("http://cashcall.io/api/cron/daily-profit-brief")
    );
    expect(cronDenied.status).toBe(401);

    const prefsDenied = await getPrefs(
      new NextRequest("http://cashcall.io/api/settings/notifications")
    );
    expect(prefsDenied.status).toBe(401);
  });

  it("persists per-user notification preferences in PostgreSQL and rejects invalid IANA timezone (400)", async () => {
    const cookie = await signedCookie("OWNER");

    const badTz = await postPrefs(
      new NextRequest("http://cashcall.io/api/settings/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({
          whatsappEnabled: true,
          whatsappPhoneE164: "+14045550199",
          smsFallbackEnabled: false,
          emailEnabled: true,
          dailyBriefLocalTime: "06:00",
          timezoneOverride: "Mars/Olympus_Mons"
        })
      })
    );
    expect(badTz.status).toBe(400);

    const saveRes = await postPrefs(
      new NextRequest("http://cashcall.io/api/settings/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({
          whatsappEnabled: true,
          whatsappPhoneE164: "+14045550199",
          smsFallbackEnabled: true,
          emailEnabled: true,
          dailyBriefLocalTime: "06:15",
          skipWhenPartial: true,
          timezoneOverride: "America/Chicago"
        })
      })
    );
    expect(saveRes.status).toBe(200);

    const readRes = await getPrefs(
      new NextRequest("http://cashcall.io/api/settings/notifications", {
        headers: { cookie }
      })
    );
    expect(readRes.status).toBe(200);
    const readJson = (await readRes.json()) as {
      dailyBriefLocalTime: string;
      skipWhenPartial: boolean;
      timezoneOverride: string;
    };
    expect(readJson.dailyBriefLocalTime).toBe("06:15");
    expect(readJson.skipWhenPartial).toBe(true);
    expect(readJson.timezoneOverride).toBe("America/Chicago");
  });

  it("redacts Net RevPAR from Hotel digest preview for CHEF while exposing full KPIs for OWNER", async () => {
    const ownerRes = await getPreview(
      new NextRequest("http://cashcall.io/api/notifications/digest-preview?locationId=loc_htl_et", {
        headers: { cookie: await signedCookie("OWNER") }
      })
    );
    expect(ownerRes.status).toBe(200);
    const ownerJson = (await ownerRes.json()) as {
      vertical: string;
      messageText: string;
      redactedFields: string[];
    };
    expect(ownerJson.vertical).toBe("HOTEL");
    expect(ownerJson.redactedFields).toEqual([]);
    expect(ownerJson.messageText).toContain("Occupancy: 80.00%");
    expect(ownerJson.messageText).toContain("Net RevPAR: $91.00");
    expect(ownerJson.messageText).toContain("Post-OTA Net RevPAR: $84.50");

    const chefRes = await getPreview(
      new NextRequest("http://cashcall.io/api/notifications/digest-preview?locationId=loc_htl_et", {
        headers: { cookie: await signedCookie("CHEF") }
      })
    );
    expect(chefRes.status).toBe(200);
    const chefJson = (await chefRes.json()) as {
      messageText: string;
      redactedFields: string[];
    };
    expect(chefJson.redactedFields).toContain("netRevparOperating");
    expect(chefJson.messageText).not.toContain("$91.00");
    expect(chefJson.messageText).not.toContain("$84.50");
  });

  it("dispatches ET Hotel at 06:00 EDT (10:00Z) idempotently and PT Restaurant at 06:00 PDT (13:00Z)", async () => {
    const headers = { authorization: `Bearer ${TEST_CRON}` };

    // 10:00Z on 2026-03-08 (Spring Forward morning) -> 06:00 EDT in Atlanta, 03:00 PDT in LA
    const r1 = await runCron(
      new NextRequest(
        "http://cashcall.io/api/cron/daily-profit-brief?nowUtc=2026-03-08T10:00:00Z&windowMinutes=15",
        { headers }
      )
    );
    expect(r1.status).toBe(200);
    const j1 = (await r1.json()) as {
      sentCount: number;
      outsideWindowCount: number;
      duplicateSkippedCount: number;
    };
    expect(j1.sentCount).toBe(1); // ET Hotel sent
    expect(j1.outsideWindowCount).toBe(1); // PT Restaurant waiting for 13:00Z

    // Replay at 10:05Z -> MUST send 0 duplicates!
    const r2 = await runCron(
      new NextRequest(
        "http://cashcall.io/api/cron/daily-profit-brief?nowUtc=2026-03-08T10:05:00Z&windowMinutes=15",
        { headers }
      )
    );
    const j2 = (await r2.json()) as { sentCount: number; duplicateSkippedCount: number };
    expect(j2.sentCount).toBe(0);
    expect(j2.duplicateSkippedCount).toBe(1);

    // 13:00Z -> 06:00 PDT in LA -> PT Restaurant fires!
    const r3 = await runCron(
      new NextRequest(
        "http://cashcall.io/api/cron/daily-profit-brief?nowUtc=2026-03-08T13:00:00Z&windowMinutes=15",
        { headers }
      )
    );
    const j3 = (await r3.json()) as { sentCount: number; outsideWindowCount: number };
    expect(j3.sentCount).toBe(1);
    expect(j3.outsideWindowCount).toBe(1);
    expect(mockDb.sentEmails).toHaveLength(2);
    expect(mockDb.sentEmails[0]!.text).toContain("Oakridge Inn Atlanta");
    expect(mockDb.sentEmails[1]!.text).toContain("Pacific Bistro LA");
  });
});
