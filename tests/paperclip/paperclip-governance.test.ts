/**
 * CashCall.io — Paperclip AI Governance, HMAC Webhook Bridge & Company Blueprint Tests
 */

import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const sqlState = {
  emergencyStop: false,
  hardMonthlyCapCents: 30_000,
  agentStatus: "ACTIVE" as "ACTIVE" | "PAUSED_PENDING_APPROVAL" | "PAUSED_BY_BOARD",
  agentBudgetCents: 7_000,
  agentSpendCents: 500,
  totalSpendCents: 1_500,
  queries: [] as string[]
};

vi.mock("@neondatabase/serverless", () => ({
  neon: () => async (strings: TemplateStringsArray) => {
    const q = strings.join("?");
    sqlState.queries.push(q);
    if (q.includes("FROM paperclip_board_controls")) {
      return [
        {
          emergency_stop: sqlState.emergencyStop,
          hard_monthly_cap_cents: sqlState.hardMonthlyCapCents
        }
      ];
    }
    if (q.includes("FROM paperclip_agents WHERE slug")) {
      return [
        {
          slug: "sales-sdr",
          status: sqlState.agentStatus,
          monthly_budget_cents: sqlState.agentBudgetCents,
          month_spend_cents: sqlState.agentSpendCents
        }
      ];
    }
    if (q.includes("SUM(month_spend_cents)")) {
      return [{ total_spend: sqlState.totalSpendCents }];
    }
    return [];
  }
}));

import { NextRequest } from "next/server";
import {
  buildDailyBoardBrief,
  computePaperclipSignature,
  evaluatePaperclipHeartbeatGuard,
  formatCentsUsd,
  verifyPaperclipWebhookSignature
} from "../../apps/web/src/lib/paperclip-control";
import {
  PAPERCLIP_SEED_AGENTS,
  PAPERCLIP_SEED_APPROVALS,
  PAPERCLIP_SEED_TASKS
} from "../../apps/web/src/lib/paperclip-seed";
import { POST as postPaperclipWebhook } from "../../apps/web/src/app/api/webhooks/paperclip/route";
import { GET as getAdminPaperclip } from "../../apps/web/src/app/api/admin/paperclip/route";

const REPO_ROOT = path.resolve(__dirname, "../..");
const WEBHOOK_SECRET = "pc_test_secret_0123456789abcdef0123456789abcdef";

function buildSignedWebhookRequest(bodyObj: unknown, opts?: { secret?: string; ts?: number; sig?: string }): NextRequest {
  const rawBody = JSON.stringify(bodyObj);
  const ts = opts?.ts ?? Math.floor(Date.now() / 1000);
  const secret = opts?.secret ?? WEBHOOK_SECRET;
  const sig = opts?.sig ?? computePaperclipSignature(rawBody, ts, secret);
  return new NextRequest("https://cashcall.io/api/webhooks/paperclip", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-paperclip-timestamp": String(ts),
      "x-paperclip-signature": `sha256=${sig}`
    },
    body: rawBody
  });
}

describe("Paperclip AI Cryptographic Verification & Governance Guardrails", () => {
  beforeEach(() => {
    process.env["DATABASE_URL"] = "postgres://unit-test:unit-test@localhost:5432/control";
    process.env["SESSION_SECRET"] = "0123456789abcdef0123456789abcdef0123456789abcdef";
    process.env["PAPERCLIP_WEBHOOK_SECRET"] = WEBHOOK_SECRET;
    sqlState.emergencyStop = false;
    sqlState.hardMonthlyCapCents = 30_000;
    sqlState.agentStatus = "ACTIVE";
    sqlState.agentBudgetCents = 7_000;
    sqlState.agentSpendCents = 500;
    sqlState.totalSpendCents = 1_500;
    sqlState.queries = [];
  });

  it("verifies valid HMAC-SHA256 webhook signatures and rejects missing secret, tampered body, or stale timestamps", () => {
    const raw = JSON.stringify({ agentSlug: "ceo", action: "heartbeat", summary: "ok" });
    const nowMs = 1_798_000_000_000;
    const ts = Math.floor(nowMs / 1000);
    const sig = computePaperclipSignature(raw, ts, WEBHOOK_SECRET);

    expect(
      verifyPaperclipWebhookSignature({
        rawBody: raw,
        signatureHeader: `sha256=${sig}`,
        timestampHeader: String(ts),
        secret: WEBHOOK_SECRET,
        nowMs
      })
    ).toEqual({ ok: true, timestampSeconds: ts });

    // Missing / short secret fails closed with 503
    expect(
      verifyPaperclipWebhookSignature({
        rawBody: raw,
        signatureHeader: `sha256=${sig}`,
        timestampHeader: String(ts),
        secret: "short",
        nowMs
      }).ok
    ).toBe(false);

    // Tampered body fails closed with 401
    const tampered = verifyPaperclipWebhookSignature({
      rawBody: raw + " ",
      signatureHeader: `sha256=${sig}`,
      timestampHeader: String(ts),
      secret: WEBHOOK_SECRET,
      nowMs
    });
    expect(tampered.ok).toBe(false);
    if (!tampered.ok) expect(tampered.status).toBe(401);

    // Replay > 5 min old fails closed with 401
    const staleTs = ts - 301;
    const staleSig = computePaperclipSignature(raw, staleTs, WEBHOOK_SECRET);
    const stale = verifyPaperclipWebhookSignature({
      rawBody: raw,
      signatureHeader: `sha256=${staleSig}`,
      timestampHeader: String(staleTs),
      secret: WEBHOOK_SECRET,
      nowMs
    });
    expect(stale.ok).toBe(false);
    if (!stale.ok) expect(stale.error).toBe("STALE_TIMESTAMP");
  });

  it("enforces Emergency STOP, paused Wave 2/3 gating, per-agent cap, and $300/mo company cap in integer cents", () => {
    // 1. Emergency STOP wins first (423)
    const stopped = evaluatePaperclipHeartbeatGuard({
      emergencyStop: true,
      hardMonthlyCapCents: 30_000,
      totalMonthSpendCents: 0,
      agentStatus: "ACTIVE",
      agentBudgetCents: 5_500,
      agentSpendCents: 0,
      requestedCostCents: 10
    });
    expect(stopped.allowed).toBe(false);
    if (!stopped.allowed) expect(stopped.status).toBe(423);

    // 2. Paused Wave 2 agent blocked (403)
    const paused = evaluatePaperclipHeartbeatGuard({
      emergencyStop: false,
      hardMonthlyCapCents: 30_000,
      totalMonthSpendCents: 0,
      agentStatus: "PAUSED_PENDING_APPROVAL",
      agentBudgetCents: 5_500,
      agentSpendCents: 0,
      requestedCostCents: 10
    });
    expect(paused.allowed).toBe(false);
    if (!paused.allowed) expect(paused.status).toBe(403);

    // 3. Per-agent budget exceeded (402)
    const overAgent = evaluatePaperclipHeartbeatGuard({
      emergencyStop: false,
      hardMonthlyCapCents: 30_000,
      totalMonthSpendCents: 5_000,
      agentStatus: "ACTIVE",
      agentBudgetCents: 5_000,
      agentSpendCents: 4_950,
      requestedCostCents: 51
    });
    expect(overAgent.allowed).toBe(false);
    if (!overAgent.allowed) expect(overAgent.error).toBe("AGENT_BUDGET_EXCEEDED");

    // 4. Company-wide $300/mo cap exceeded (402)
    const overCap = evaluatePaperclipHeartbeatGuard({
      emergencyStop: false,
      hardMonthlyCapCents: 30_000,
      totalMonthSpendCents: 29_900,
      agentStatus: "ACTIVE",
      agentBudgetCents: 7_000,
      agentSpendCents: 100,
      requestedCostCents: 101
    });
    expect(overCap.allowed).toBe(false);
    if (!overCap.allowed) expect(overCap.error).toBe("COMPANY_MONTHLY_CAP_EXCEEDED");

    // 5. Exactly on the penny is allowed
    const exact = evaluatePaperclipHeartbeatGuard({
      emergencyStop: false,
      hardMonthlyCapCents: 30_000,
      totalMonthSpendCents: 29_900,
      agentStatus: "ACTIVE",
      agentBudgetCents: 7_000,
      agentSpendCents: 6_900,
      requestedCostCents: 100
    });
    expect(exact).toEqual({ allowed: true });
  });

  it("enforces fail-closed auth on /api/admin/paperclip and signed approval queueing + Emergency STOP on /api/webhooks/paperclip", async () => {
    // Unauthenticated call to admin endpoint fails closed (401)
    const adminUnauth = await getAdminPaperclip(new NextRequest("https://cashcall.io/api/admin/paperclip"));
    expect(adminUnauth.status).toBe(401);

    // Signed enqueue_approval succeeds with 201 and writes to paperclip_approval_queue + control_audit_events
    const okRes = await postPaperclipWebhook(
      buildSignedWebhookRequest({
        agentSlug: "sales-sdr",
        action: "enqueue_approval",
        costCents: 120,
        summary: "Queued PA/NJ diner cold email draft for Board approval",
        approval: {
          category: "EXTERNAL_EMAIL",
          title: "PA/NJ Diner Touch 1 Draft",
          summary: "Draft for 250 family diners in PA & NJ",
          draftContent: "Hi {{first_name}} — did Sysco raise your egg & oil prices this month?",
          estimatedCostCents: 0,
          metricMoved: "Qualified Demos Booked",
          complianceCheck: "PASS: Zero invented claims"
        }
      })
    );
    expect(okRes.status).toBe(201);
    const okJson = (await okRes.json()) as { ok: boolean; queuedApprovalId: string };
    expect(okJson.ok).toBe(true);
    expect(okJson.queuedApprovalId.startsWith("apr_")).toBe(true);
    expect(sqlState.queries.some((q) => q.includes("INSERT INTO paperclip_approval_queue"))).toBe(true);
    expect(sqlState.queries.some((q) => q.includes("INSERT INTO control_audit_events"))).toBe(true);

    // Engaging Emergency STOP blocks the very next signed webhook immediately with 423
    sqlState.emergencyStop = true;
    const stopRes = await postPaperclipWebhook(
      buildSignedWebhookRequest({
        agentSlug: "sales-sdr",
        action: "heartbeat",
        costCents: 25,
        summary: "Checking follow-up replies"
      })
    );
    expect(stopRes.status).toBe(423);
  });

  it("builds the Daily 7:00 AM ET Board Brief strictly from integer cents and real counts", () => {
    const brief = buildDailyBoardBrief({
      generatedAtIso: "2026-12-29T12:00:00.000Z",
      payingLocations: 12,
      activeMrrCents: 196_800, // $1,968.00
      activeTrialLocations: 5,
      pendingTrialRequests: 3,
      plgAuditLeadsCount: 9,
      crmRepliedOrPilotCount: 4,
      pastDueLocations: 0,
      activeAgentCount: 4,
      totalAgentSpendCents: 4_250,
      hardMonthlyCapCents: 30_000,
      emergencyStop: false,
      pendingApprovals: [
        { id: "apr_1", category: "EXTERNAL_EMAIL", title: "Send Touch 1", estimatedCostCents: 0 },
        { id: "apr_2", category: "BUDGET_SPEND", title: "Enrichment Credits", estimatedCostCents: 4_900 }
      ],
      productBlockers: ["Manual invite approval"]
    });

    expect(brief.northStar.activeMrrFormatted).toBe("$1,968.00");
    expect(brief.northStar.gapTo50kArrFormatted).toBe("$2,199.00");
    expect(brief.northStar.wave2UnlockReady).toBe(false);
    expect(brief.burn.totalAgentSpendFormatted).toBe("$42.50");
    expect(brief.burn.remainingCapFormatted).toBe("$257.50");
    expect(brief.topBoardDecisions.length).toBe(2);
    expect(formatCentsUsd(30_000)).toBe("$300.00");
  });

  it("validates the repo paperclip/ (agentcompanies/v1) package, Wave 1 <= $300 cap, and all Day 1-7 deliverables", () => {
    const cfgPath = path.join(REPO_ROOT, "paperclip/paperclip.config.json");
    expect(fs.existsSync(cfgPath)).toBe(true);
    const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8")) as {
      schema: string;
      company: { hardMonthlyCapCents: number };
      agents: Array<{ slug: string; wave: number; status: string; monthlyBudgetCents: number }>;
    };

    expect(cfg.schema).toBe("agentcompanies/v1");
    expect(cfg.company.hardMonthlyCapCents).toBe(30_000);
    expect(cfg.agents.length).toBe(10);
    expect(PAPERCLIP_SEED_AGENTS.length).toBe(10);
    expect(PAPERCLIP_SEED_TASKS.length).toBe(6);
    expect(PAPERCLIP_SEED_APPROVALS.length).toBe(7);
    expect(PAPERCLIP_SEED_APPROVALS[0]?.id).toBe("apr_ag_fintax_close");

    // Wave 1 active agents strictly limited to CEO, CMO, Sales/SDR, CTO and <= $300/mo
    const activeWave1 = cfg.agents.filter((a) => a.status === "ACTIVE");
    expect(activeWave1.map((a) => a.slug).sort()).toEqual(["ceo", "cmo", "cto", "sales-sdr"]);
    const wave1BudgetCents = activeWave1.reduce((sum, a) => sum + a.monthlyBudgetCents, 0);
    expect(wave1BudgetCents).toBe(24_500);
    expect(wave1BudgetCents).toBeLessThanOrEqual(30_000);

    // Every agent, skill, and Day 1-7 task file exists on disk
    for (const a of cfg.agents) {
      expect(fs.existsSync(path.join(REPO_ROOT, `paperclip/agents/${a.slug}/AGENTS.md`))).toBe(true);
    }
    for (const sk of ["owner-language-copy", "board-approval-gate", "daily-board-brief"]) {
      expect(fs.existsSync(path.join(REPO_ROOT, `paperclip/skills/${sk}/SKILL.md`))).toBe(true);
    }
    const expectedTasks = [
      "day-1-2-icp-lead-lists",
      "day-1-3-ten-money-leak-hooks",
      "day-2-ag-fintax-and-top-10-outreach",
      "day-3-5-three-touch-outreach-sequence",
      "day-3-7-cto-onboarding-friction-audit",
      "day-5-7-six-am-brief-demo-samples",
      "day-7-ceo-board-packet"
    ];
    for (const t of expectedTasks) {
      const tp = path.join(REPO_ROOT, `paperclip/projects/90-day-100-locations/tasks/${t}/TASK.md`);
      expect(fs.existsSync(tp)).toBe(true);
      const md = fs.readFileSync(tp, "utf8");
      expect(md).toContain("owner:");
      expect(md).toContain("deadline:");
      expect(md).toContain("metric_moved:");
    }
  });
});
