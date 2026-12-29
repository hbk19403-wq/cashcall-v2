/**
 * CashCall.io — Option A: 24/7 Cloud Paperclip AI CEO Heartbeat Engine Tests
 */

import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockDbState = {
  emergencyStop: false,
  hardMonthlyCapCents: 30_000,
  queries: [] as string[]
};

vi.mock("@neondatabase/serverless", () => ({
  neon: () => async (strings: TemplateStringsArray) => {
    const q = strings.join("?");
    mockDbState.queries.push(q);

    if (q.includes("FROM paperclip_board_controls")) {
      return [
        {
          emergency_stop: mockDbState.emergencyStop,
          hard_monthly_cap_cents: mockDbState.hardMonthlyCapCents
        }
      ];
    }
    if (q.includes("FROM paperclip_agents")) {
      return [
        { slug: "ceo", display_name: "CEO Agent", wave: 1, status: "ACTIVE", monthly_budget_cents: 5500, month_spend_cents: 100 },
        { slug: "cmo", display_name: "CMO Agent", wave: 1, status: "ACTIVE", monthly_budget_cents: 5000, month_spend_cents: 50 },
        { slug: "sales-sdr", display_name: "Head of Sales / SDR Agent", wave: 1, status: "ACTIVE", monthly_budget_cents: 7000, month_spend_cents: 75 },
        { slug: "cto", display_name: "CTO / Product Agent", wave: 1, status: "ACTIVE", monthly_budget_cents: 7000, month_spend_cents: 0 },
        { slug: "engineer", display_name: "Engineer Agent", wave: 3, status: "PAUSED_PENDING_APPROVAL", monthly_budget_cents: 10500, month_spend_cents: 0 }
      ];
    }
    if (q.includes("FROM paperclip_approval_queue")) {
      return [
        { id: "apr_pricing_trial_align", category: "PRICING_CHANGE", title: "Align 14d trial", estimated_cost_cents: 0, status: "PENDING" }
      ];
    }
    if (q.includes("FROM tenants t")) {
      return [
        { tenant_status: "ACTIVE", plan_code: "CORE_149_ANNUAL", licensed_locations: 4 },
        { tenant_status: "TRIAL", plan_code: "TRIAL_30D", licensed_locations: 2 }
      ];
    }
    if (q.includes("FROM trial_access_requests")) {
      return [
        {
          id: "treq_9911",
          full_name: "Raj Patel",
          work_email: "raj@spicegarden.example",
          restaurant_name: "Spice Garden Grill",
          location_count: 3,
          current_pos: "Toast",
          status: "PENDING",
          created_at: "2026-12-29T10:00:00.000Z"
        }
      ];
    }
    if (q.includes("FROM plg_overcharge_audit_leads")) return [];
    if (q.includes("FROM admin_sales_crm_accounts")) return [];
    return [];
  }
}));

import { NextRequest } from "next/server";
import { classifyPath } from "../../apps/web/src/lib/auth-core";
import {
  estimateAnthropicCallCostCents,
  getEasternDateContext,
  renderBoardBriefEmail
} from "../../apps/web/src/lib/paperclip-cloud-engine";
import { buildDailyBoardBrief } from "../../apps/web/src/lib/paperclip-control";
import { GET as getPaperclipCron } from "../../apps/web/src/app/api/cron/paperclip-heartbeat/route";

const REPO_ROOT = path.resolve(__dirname, "../..");
const TEST_CRON_SECRET = "cron_paperclip_test_secret_0123456789abcdef";

describe("Option A: 24/7 Cloud Paperclip AI Heartbeat Engine", () => {
  beforeEach(() => {
    process.env["DATABASE_URL"] = "postgres://unit-test:unit-test@localhost:5432/control";
    process.env["SESSION_SECRET"] = "0123456789abcdef0123456789abcdef0123456789abcdef";
    process.env["CRON_SECRET"] = TEST_CRON_SECRET;
    delete process.env["RESEND_API_KEY"];
    mockDbState.emergencyStop = false;
    mockDbState.hardMonthlyCapCents = 30_000;
    mockDbState.queries = [];
  });

  it("computes conservative integer-cent Claude Haiku costs without floating point drift", () => {
    expect(estimateAnthropicCallCostCents(0, 0)).toBe(0);
    expect(estimateAnthropicCallCostCents(500, 200)).toBe(1); // minimum 1 cent per live API call
    // 100,000 input ($0.08) + 50,000 output ($0.20) = 28 cents exact
    expect(estimateAnthropicCallCostCents(100_000, 50_000)).toBe(28);
    // 100,001 input rounds UP to 29 cents
    expect(estimateAnthropicCallCostCents(100_001, 50_000)).toBe(29);
  });

  it("detects ET dates and includes Friday Weekly P&L + escaped HTML in Board Brief emails", () => {
    const tuesday = getEasternDateContext(new Date("2026-12-29T12:00:00.000Z"));
    expect(tuesday.dateEt).toBe("2026-12-29");
    expect(tuesday.isFridayEt).toBe(false);

    const friday = getEasternDateContext(new Date("2027-01-01T12:00:00.000Z"));
    expect(friday.dateEt).toBe("2027-01-01");
    expect(friday.isFridayEt).toBe(true);

    const brief = buildDailyBoardBrief({
      generatedAtIso: "2027-01-01T12:00:00.000Z",
      payingLocations: 4,
      activeMrrCents: 59_600,
      activeTrialLocations: 2,
      pendingTrialRequests: 1,
      plgAuditLeadsCount: 0,
      crmRepliedOrPilotCount: 0,
      pastDueLocations: 0,
      activeAgentCount: 4,
      totalAgentSpendCents: 225,
      hardMonthlyCapCents: 30_000,
      emergencyStop: false,
      pendingApprovals: [],
      productBlockers: []
    });

    const email = renderBoardBriefEmail({
      dateEt: friday.dateEt,
      isFridayEt: true,
      brief,
      ceoMemo: "Memo with <script>alert(1)</script> safely escaped.",
      agentRunResults: [{ agentSlug: "ceo", status: "COMPLETED", costCents: 1, summary: "Done" }]
    });

    expect(email.subject).toContain("Friday Weekly P&L");
    expect(email.text).toContain("FRIDAY WEEKLY P&L & 14-DAY KILL/CONTINUE/SCALE REPORT");
    expect(email.html).not.toContain("<script>alert(1)</script>");
    expect(email.html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });

  it("enforces fail-closed CRON_SECRET auth, runs Wave 1 agents only, queues real lead drafts, and honors Emergency STOP", async () => {
    // 1. Missing or invalid bearer token fails closed (401)
    const unauth = await getPaperclipCron(
      new NextRequest("https://cashcall.io/api/cron/paperclip-heartbeat")
    );
    expect(unauth.status).toBe(401);

    // 2. Valid CRON_SECRET executes all 4 active Wave 1 agents (never paused engineer) and queues lead draft
    const res = await getPaperclipCron(
      new NextRequest("https://cashcall.io/api/cron/paperclip-heartbeat?sendEmail=false", {
        headers: { authorization: `Bearer ${TEST_CRON_SECRET}` }
      })
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      trigger: string;
      runs: Array<{ agentSlug: string; status: string; queuedApprovalId?: string | null }>;
      boardBrief: { northStar: { payingLocations: number; activeMrrFormatted: string } };
    };
    expect(json.ok).toBe(true);
    expect(json.trigger).toBe("cron");
    expect(json.boardBrief.northStar.payingLocations).toBe(4);
    expect(json.boardBrief.northStar.activeMrrFormatted).toBe("$596.00");

    const ranSlugs = json.runs.map((r) => r.agentSlug).sort();
    expect(ranSlugs).toEqual(["ceo", "cmo", "cto", "sales-sdr"]);
    expect(ranSlugs).not.toContain("engineer");
    expect(mockDbState.queries.some((q) => q.includes("INSERT INTO paperclip_approval_queue"))).toBe(true);
    expect(mockDbState.queries.some((q) => q.includes("INSERT INTO control_audit_events"))).toBe(true);

    // 3. Emergency STOP immediately halts cron with 423 Locked
    mockDbState.emergencyStop = true;
    const stopped = await getPaperclipCron(
      new NextRequest("https://cashcall.io/api/cron/paperclip-heartbeat", {
        headers: { authorization: `Bearer ${TEST_CRON_SECRET}` }
      })
    );
    expect(stopped.status).toBe(423);
  });

  it("wires /api/cron/paperclip-heartbeat cleanly in vercel.json and auth-core webhook classification", () => {
    expect(classifyPath("/api/cron/paperclip-heartbeat")).toBe("webhook");
    expect(classifyPath("/api/cron/daily-profit-brief")).toBe("webhook");
    const vercelCfg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "vercel.json"), "utf8")) as {
      crons: Array<{ path: string; schedule: string }>;
    };
    expect(vercelCfg.crons).toContainEqual({
      path: "/api/cron/paperclip-heartbeat",
      schedule: "0 12 * * *"
    });
  });

  it("queries ONLY real Control Plane tables defined in packages/control-db/sql/*.sql (prevents table-name typos)", () => {
    const sqlDir = path.join(REPO_ROOT, "packages/control-db/sql");
    const definedTables = new Set<string>();
    for (const file of fs.readdirSync(sqlDir)) {
      if (!file.endsWith(".sql")) continue;
      const ddl = fs.readFileSync(path.join(sqlDir, file), "utf8");
      for (const m of ddl.matchAll(/CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+([a-z_][a-z0-9_]*)/gi)) {
        if (m[1]) definedTables.add(m[1].toLowerCase());
      }
    }

    const targets = [
      "apps/web/src/app/api/admin/paperclip/route.ts",
      "apps/web/src/app/api/webhooks/paperclip/route.ts",
      "apps/web/src/lib/paperclip-cloud-engine.ts"
    ];
    const missing: string[] = [];
    for (const rel of targets) {
      const src = fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
      for (const m of src.matchAll(/\b(?:FROM|INTO|UPDATE|JOIN)\s+([a-z_][a-z0-9_]*)\b/g)) {
        const tbl = (m[1] ?? "").toLowerCase();
        if (!definedTables.has(tbl)) {
          missing.push(`${rel}: ${tbl}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });
});
