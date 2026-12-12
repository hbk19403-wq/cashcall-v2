import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const committedShaSet = new Set<string>();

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
        ) => {
          const out: unknown[] = [];
          for (const q of queries) {
            const sqlText = q.sqlText ?? "";
            if (sqlText.includes("FROM") && sqlText.includes("pms_import_runs") && sqlText.includes("file_sha256 = $2")) {
              const loc = String(q.params?.[0] ?? "");
              const sha = String(q.params?.[1] ?? "");
              const key = `${loc}::${sha}`;
              if (committedShaSet.has(key)) {
                out.push([
                  {
                    id: "pmsrun_existing_1",
                    location_id: loc,
                    pms_provider: "OPERA",
                    source_format: "PDF",
                    source_filename: "opera.pdf",
                    file_sha256: sha,
                    status: "COMMITTED",
                    reported_mc: "1391870000",
                    computed_mc: "1391870000",
                    diff_mc: "0",
                    records_ingested: 1,
                    folios_ingested: 0,
                    rejection_code: null,
                    rejection_reason: null,
                    payload_shape_json: {},
                    imported_by_user_id: "usr_owner"
                  }
                ]);
              } else {
                out.push([]);
              }
            } else if (sqlText.includes("INSERT INTO") && sqlText.includes("pms_import_runs")) {
              const loc = String(q.params?.[1] ?? "");
              const sha = String(q.params?.[5] ?? "");
              committedShaSet.add(`${loc}::${sha}`);
              out.push([]);
            } else {
              out.push([]);
            }
          }
          return out;
        }
      }
    )
}));

import { POST as previewRoute } from "../../apps/web/src/app/api/hotel/night-audit/preview/route.js";
import { POST as commitRoute } from "../../apps/web/src/app/api/hotel/night-audit/commit/route.js";
import { GET as snapshotsRoute } from "../../apps/web/src/app/api/hotel/night-audit/snapshots/route.js";
import { SESSION_COOKIE, signSession, type SessionRole } from "../../apps/web/src/lib/auth-core.js";

const TEST_SECRET = "test-only-phase2-session-secret-0123456789abcdef";
const FIXTURES_DIR = path.resolve(__dirname, "../fixtures/pms");

async function signedCookieHeader(role: SessionRole, locations: string[] = []): Promise<string> {
  const token = await signSession(
    {
      sid: `sid-p2-${role}-0123456789abcdef`,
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

describe("Phase 2: Hotel Night-Audit API Routes (Auth, Preview, Commit & Idempotency)", () => {
  beforeAll(() => {
    process.env["SESSION_SECRET"] = TEST_SECRET;
    process.env["DATABASE_URL"] = "postgres://stand-in";
    committedShaSet.clear();
  });

  it("enforces private-by-default auth (401 unauthenticated) and location-scoped RBAC (403)", async () => {
    const unauthSnap = await snapshotsRoute(
      new NextRequest("http://cashcall.io/api/hotel/night-audit/snapshots")
    );
    expect(unauthSnap.status).toBe(401);

    const unauthPrev = await previewRoute(
      new NextRequest("http://cashcall.io/api/hotel/night-audit/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({})
      })
    );
    expect(unauthPrev.status).toBe(401);

    // GM restricted to loc_htl_1 cannot preview loc_htl_2
    const pdfBase64 = fs
      .readFileSync(path.join(FIXTURES_DIR, "opera-managers-report-2026-10-15.pdf"))
      .toString("base64");
    const gmForbidden = await previewRoute(
      new NextRequest("http://cashcall.io/api/hotel/night-audit/preview", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: await signedCookieHeader("GM", ["loc_htl_1"])
        },
        body: JSON.stringify({
          locationId: "loc_htl_2",
          provider: "OPERA",
          format: "PDF",
          filename: "opera.pdf",
          fileBase64: pdfBase64
        })
      })
    );
    expect(gmForbidden.status).toBe(403);
  });

  it("previews real Oracle OPERA PDF returning exact server-computed Occupancy/ADR/RevPAR and 422 on unreconciled CSV", async () => {
    const cookie = await signedCookieHeader("OWNER");
    const pdfBase64 = fs
      .readFileSync(path.join(FIXTURES_DIR, "opera-managers-report-2026-10-15.pdf"))
      .toString("base64");

    const okRes = await previewRoute(
      new NextRequest("http://cashcall.io/api/hotel/night-audit/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({
          locationId: "loc_htl_oakridge",
          provider: "OPERA",
          format: "PDF",
          filename: "opera-managers-report-2026-10-15.pdf",
          fileBase64: pdfBase64
        })
      })
    );
    expect(okRes.status).toBe(200);
    const okData = (await okRes.json()) as {
      ok: boolean;
      reconciledExact: boolean;
      providerReportedTotalFormatted: string;
      dailySnapshots: Array<{
        occupancyFormatted: string;
        adrFormatted: string;
        revparFormatted: string;
        cporFormatted: string;
        dayState: string;
      }>;
    };
    expect(okData.ok).toBe(true);
    expect(okData.reconciledExact).toBe(true);
    expect(okData.providerReportedTotalFormatted).toBe("$13,918.70");
    expect(okData.dailySnapshots[0]!.occupancyFormatted).toBe("79.25%");
    expect(okData.dailySnapshots[0]!.adrFormatted).toBe("$135.00");
    expect(okData.dailySnapshots[0]!.revparFormatted).toBe("$106.98");
    expect(okData.dailySnapshots[0]!.cporFormatted).toBe("No data");
    expect(okData.dailySnapshots[0]!.dayState).toBe("PARTIAL");

    // Bad total CSV -> 422 with clear rejection reason
    const badCsv = Buffer.from(
      "Business Date,Total Rooms,Out of Order,Rooms Occupied,Room Revenue,Total Revenue\n2026-10-15,80,0,50,$5000.00,$5005.00",
      "utf8"
    ).toString("base64");
    const badRes = await previewRoute(
      new NextRequest("http://cashcall.io/api/hotel/night-audit/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({
          locationId: "loc_htl_oakridge",
          provider: "CLOUDBEDS",
          format: "CSV",
          filename: "bad.csv",
          fileBase64: badCsv
        })
      })
    );
    expect(badRes.status).toBe(422);
    const badData = (await badRes.json()) as { ok: boolean; rejectionCode: string };
    expect(badData.ok).toBe(false);
    expect(badData.rejectionCode).toBe("TOTAL_RECONCILIATION_MISMATCH");
  });

  it("commits once and returns DUPLICATE_NOOP with changedRows=0 on re-import", async () => {
    const cookie = await signedCookieHeader("OWNER");
    const pdfBase64 = fs
      .readFileSync(path.join(FIXTURES_DIR, "opera-managers-report-2026-10-15.pdf"))
      .toString("base64");
    const payload = JSON.stringify({
      locationId: "loc_htl_oakridge",
      provider: "OPERA",
      format: "PDF",
      filename: "opera-managers-report-2026-10-15.pdf",
      fileBase64: pdfBase64
    });

    const first = await commitRoute(
      new NextRequest("http://cashcall.io/api/hotel/night-audit/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: payload
      })
    );
    expect(first.status).toBe(200);
    const firstJson = (await first.json()) as { status: string; changedRows: number };
    expect(firstJson.status).toBe("COMMITTED");
    expect(firstJson.changedRows).toBeGreaterThan(0);

    const second = await commitRoute(
      new NextRequest("http://cashcall.io/api/hotel/night-audit/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: payload
      })
    );
    expect(second.status).toBe(200);
    const secondJson = (await second.json()) as { status: string; changedRows: number };
    expect(secondJson.status).toBe("DUPLICATE_NOOP");
    expect(secondJson.changedRows).toBe(0);
  });
});
