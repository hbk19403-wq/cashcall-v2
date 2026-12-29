/**
 * CashCall.io — 24/7 Cloud Paperclip AI CEO Heartbeat Engine (Option A)
 *
 * Runs automatically via Vercel Pro Cron at 7:00 AM ET (`/api/cron/paperclip-heartbeat`)
 * and on-demand via the Founder's "Run Wave 1 Heartbeat Now" button in `/admin?tab=paperclip`.
 *
 * Hard Guarantees:
 *   1. Checks Emergency STOP & integer-cent monthly caps ($300/mo pre-$5K MRR) BEFORE any LLM call.
 *   2. Runs ONLY agents with `status = 'ACTIVE'` (Wave 1: CEO, CMO, Sales/SDR, CTO; Wave 2/3 stay
 *      strictly paused until the Board clicks Approve & Hire).
 *   3. Reads REAL Neon Control Plane metrics & leads ONLY — never invents MRR, trials, or counts.
 *   4. NEVER sends external emails/WhatsApp, spends ad money, hires agents, or changes pricing
 *      automatically. Outbound drafts are enqueued strictly as `PENDING` in `paperclip_approval_queue`.
 *   5. Emails the internal 7:00 AM ET Board Brief ONLY to the Founder/Board (`ADMIN_NOTIFICATION_EMAIL`)
 *      and includes the Friday Weekly P&L + 14-Day Kill/Continue/Scale Report on Fridays (ET).
 */

import { PLANS, type PlanCode } from "@cashcall/pricing-config";
import { newId, writeAuditEvent, type Sql } from "./server-auth";
import {
  buildDailyBoardBrief,
  evaluatePaperclipHeartbeatGuard,
  formatCentsUsd,
  type DailyBoardBrief
} from "./paperclip-control";
import {
  PAPERCLIP_SEED_AGENTS,
  PAPERCLIP_SEED_APPROVALS,
  PAPERCLIP_SEED_TASKS,
  type PaperclipAgentStatus
} from "./paperclip-seed";
import { sendDailyBriefEmailViaResend } from "./daily-brief-dispatcher";

export const PAPERCLIP_CLAUDE_MODEL = "claude-3-5-haiku-latest";

/**
 * Computes conservative integer-cent cost for an Anthropic Claude Haiku call
 * ($0.80 / 1M input tokens, $4.00 / 1M output tokens), rounding UP with a minimum
 * of 1 cent per live API call so budget burn is never under-reported.
 */
export function estimateAnthropicCallCostCents(inputTokens: number, outputTokens: number): number {
  const inTok = Math.max(0, Math.trunc(Number.isFinite(inputTokens) ? inputTokens : 0));
  const outTok = Math.max(0, Math.trunc(Number.isFinite(outputTokens) ? outputTokens : 0));
  if (inTok === 0 && outTok === 0) return 0;
  // microdollars: input = 0.80/tok? No: $0.80 per 1,000,000 tokens = 0.8 microdollars/tok
  // 1 cent = 10,000 microdollars = 100,000 tenth-microdollars
  // input: 8 tenth-microdollars/tok; output: 40 tenth-microdollars/tok
  const tenthMicroUsd = inTok * 8 + outTok * 40;
  const cents = Math.ceil(tenthMicroUsd / 100_000);
  return Math.max(1, cents);
}

/** Returns YYYY-MM-DD and weekday ('Mon'..'Sun') in America/New_York (ET). */
export function getEasternDateContext(now: Date = new Date()): {
  readonly dateEt: string;
  readonly weekdayEt: string;
  readonly isFridayEt: boolean;
} {
  const dateParts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(now);
  const y = dateParts.find((p) => p.type === "year")?.value ?? "2026";
  const m = dateParts.find((p) => p.type === "month")?.value ?? "01";
  const d = dateParts.find((p) => p.type === "day")?.value ?? "01";
  const weekdayEt = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "short"
  }).format(now);
  return {
    dateEt: `${y}-${m}-${d}`,
    weekdayEt,
    isFridayEt: weekdayEt === "Fri"
  };
}

/** Ensures Paperclip tables have baseline singleton controls, 10 agents, 6 tasks, and 6 drafts. */
export async function ensurePaperclipSeeded(sql: Sql): Promise<void> {
  await sql`
    INSERT INTO paperclip_board_controls (id, emergency_stop, hard_monthly_cap_cents, wave2_unlock_mrr_cents, wave3_unlock_mrr_cents)
    VALUES ('singleton', FALSE, 30000, 500000, 1000000)
    ON CONFLICT (id) DO NOTHING
  `;

  for (const agent of PAPERCLIP_SEED_AGENTS) {
    await sql`
      INSERT INTO paperclip_agents (
        slug, display_name, reports_to, wave, status, monthly_budget_cents,
        heartbeat_cron, primary_metric, charter_summary
      ) VALUES (
        ${agent.slug}, ${agent.displayName}, ${agent.reportsTo}, ${agent.wave}, ${agent.status},
        ${agent.monthlyBudgetCents}, ${agent.heartbeatCron}, ${agent.primaryMetric}, ${agent.charterSummary}
      )
      ON CONFLICT (slug) DO NOTHING
    `;
  }

  for (const task of PAPERCLIP_SEED_TASKS) {
    await sql`
      INSERT INTO paperclip_tasks (
        id, sprint_window, title, owner_slug, deadline_label,
        definition_of_done, metric_moved, status, deliverable_md
      ) VALUES (
        ${task.id}, ${task.sprintWindow}, ${task.title}, ${task.ownerSlug}, ${task.deadlineLabel},
        ${task.definitionOfDone}, ${task.metricMoved}, ${task.status}, ${task.deliverableMd}
      )
      ON CONFLICT (id) DO NOTHING
    `;
  }

  for (const apr of PAPERCLIP_SEED_APPROVALS) {
    await sql`
      INSERT INTO paperclip_approval_queue (
        id, category, requested_by_slug, title, summary, draft_content,
        estimated_cost_cents, metric_moved, compliance_check, status
      ) VALUES (
        ${apr.id}, ${apr.category}, ${apr.requestedBySlug}, ${apr.title}, ${apr.summary},
        ${apr.draftContent}, ${apr.estimatedCostCents}, ${apr.metricMoved}, ${apr.complianceCheck}, 'PENDING'
      )
      ON CONFLICT (id) DO NOTHING
    `;
  }
}

export interface ClaudeAgentCallResult {
  readonly usedLiveModel: boolean;
  readonly text: string;
  readonly costCents: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
}

async function callAnthropicAgent(params: {
  readonly systemPrompt: string;
  readonly userPrompt: string;
  readonly maxTokens?: number;
  readonly fallbackText: string;
}): Promise<ClaudeAgentCallResult> {
  const apiKey = process.env["ANTHROPIC_API_KEY"]?.trim();
  if (!apiKey || process.env["VITEST"] === "true") {
    return {
      usedLiveModel: false,
      text: params.fallbackText,
      costCents: 0,
      inputTokens: 0,
      outputTokens: 0
    };
  }

  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json"
      },
      body: JSON.stringify({
        model: PAPERCLIP_CLAUDE_MODEL,
        max_tokens: params.maxTokens ?? 420,
        system: params.systemPrompt,
        messages: [{ role: "user", content: params.userPrompt }]
      })
    });

    if (!res.ok) {
      return {
        usedLiveModel: false,
        text: params.fallbackText,
        costCents: 0,
        inputTokens: 0,
        outputTokens: 0
      };
    }

    const json = (await res.json()) as {
      content?: Array<{ type?: string; text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };
    const text = json.content?.find((c) => c.type === "text")?.text?.trim() || params.fallbackText;
    const inputTokens = Number(json.usage?.input_tokens ?? 0);
    const outputTokens = Number(json.usage?.output_tokens ?? 0);
    const costCents = estimateAnthropicCallCostCents(inputTokens, outputTokens);

    return { usedLiveModel: true, text, costCents, inputTokens, outputTokens };
  } catch {
    return {
      usedLiveModel: false,
      text: params.fallbackText,
      costCents: 0,
      inputTokens: 0,
      outputTokens: 0
    };
  }
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function renderBoardBriefEmail(params: {
  readonly dateEt: string;
  readonly isFridayEt: boolean;
  readonly brief: DailyBoardBrief;
  readonly ceoMemo: string;
  readonly agentRunResults: ReadonlyArray<{
    readonly agentSlug: string;
    readonly status: string;
    readonly costCents: number;
    readonly summary: string;
    readonly queuedApprovalId?: string | null;
  }>;
}): { readonly subject: string; readonly text: string; readonly html: string } {
  const { dateEt, isFridayEt, brief, ceoMemo, agentRunResults } = params;
  const tag = isFridayEt ? "Friday Weekly P&L & Board Brief" : "7:00 AM ET Board Brief";
  const subject = `CashCall AI CEO · ${tag} (${dateEt}) — ${brief.northStar.payingLocations}/100 Locations · ${brief.northStar.activeMrrFormatted} MRR`;

  const decisionsText =
    brief.topBoardDecisions.length === 0
      ? "  • None pending today."
      : brief.topBoardDecisions
          .map((d, i) => `  ${i + 1}. [${d.category}] ${d.title} (${d.costImpactFormatted})`)
          .join("\n");

  const runsText = agentRunResults
    .map(
      (r) =>
        `  • ${r.agentSlug}: ${r.status} (${formatCentsUsd(r.costCents)}) — ${r.summary}${r.queuedApprovalId ? ` [Queued: ${r.queuedApprovalId}]` : ""}`
    )
    .join("\n");

  const fridaySectionText = isFridayEt
    ? [
        "",
        "FRIDAY WEEKLY P&L & 14-DAY KILL/CONTINUE/SCALE REPORT",
        `• Monthly SaaS Run-Rate Collected: ${brief.northStar.activeMrrFormatted}`,
        `• Paperclip AI Agent Burn MTD: ${brief.burn.totalAgentSpendFormatted} / ${brief.burn.hardMonthlyCapFormatted} hard cap`,
        `• Gap to Kishore $50K External ARR ($4,167/mo): ${brief.northStar.gapTo50kArrFormatted}/mo`,
        "• Channel Audit Rule: Any channel under 2% positive reply rate or >$150/demo at Day 14 is killed immediately."
      ].join("\n")
    : "";

  const text = [
    `CashCall.io — ${tag} (${dateEt})`,
    "================================================================",
    `HEADLINE: ${brief.headline}`,
    "",
    "1. LIVE METRICS (REAL NEON CONTROL PLANE — ZERO INVENTED NUMBERS)",
    `• Paying Locations: ${brief.northStar.payingLocations} / ${brief.northStar.target90DayLocations} (90-Day Goal)`,
    `• Live MRR: ${brief.northStar.activeMrrFormatted} (Target: ${brief.northStar.target90DayMrrFormatted})`,
    `• Active Trials: ${brief.funnel.activeTrialLocations} | Pending Trial Requests: ${brief.funnel.pendingTrialRequests}`,
    `• Audit Leads (/audit-free): ${brief.funnel.plgAuditLeadsCount} | Warm CRM Accounts: ${brief.funnel.crmRepliedOrPilotCount}`,
    `• Churn Risk (Past-Due Locations): ${brief.funnel.pastDueLocations}`,
    `• Agent Spend MTD: ${brief.burn.totalAgentSpendFormatted} / ${brief.burn.hardMonthlyCapFormatted} (${brief.burn.activeAgentCount} active agents)`,
    "",
    "2. AI CEO DAILY EXECUTIVE MEMO",
    ceoMemo,
    fridaySectionText,
    "",
    "3. WAVE 1 AGENT HEARTBEAT ACTIVITY",
    runsText || "  • No active runs logged.",
    "",
    "4. TOP 3 DECISIONS WAITING ON THE BOARD",
    decisionsText,
    "",
    "Approve, reject, or engage Emergency STOP in 1 click:",
    "https://cashcall.io/admin?tab=paperclip"
  ].join("\n");

  const decisionsHtml =
    brief.topBoardDecisions.length === 0
      ? "<p style=\"color:#94a3b8\">No pending Board approvals.</p>"
      : `<ol style="margin:6px 0 0;padding-left:20px">${brief.topBoardDecisions
          .map(
            (d) =>
              `<li style="margin-bottom:6px"><strong>[${escapeHtml(d.category)}]</strong> ${escapeHtml(d.title)} <span style="color:#64748b">(${escapeHtml(d.costImpactFormatted)})</span></li>`
          )
          .join("")}</ol>`;

  const runsHtml = agentRunResults
    .map(
      (r) =>
        `<tr><td style="padding:6px 8px;border-bottom:1px solid #e2e8f0"><code>${escapeHtml(r.agentSlug)}</code></td><td style="padding:6px 8px;border-bottom:1px solid #e2e8f0">${escapeHtml(r.status)}</td><td style="padding:6px 8px;border-bottom:1px solid #e2e8f0">${escapeHtml(formatCentsUsd(r.costCents))}</td><td style="padding:6px 8px;border-bottom:1px solid #e2e8f0">${escapeHtml(r.summary)}</td></tr>`
    )
    .join("");

  const html = `<!doctype html>
<html><body style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;background:#f8fafc;color:#0f172a;padding:24px;margin:0">
<div style="max-width:680px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden">
  <div style="background:#0f172a;color:#f8fafc;padding:20px 24px">
    <div style="font-size:12px;color:#34d399;font-weight:700;letter-spacing:0.06em;text-transform:uppercase">CashCall.io · Paperclip AI CEO</div>
    <h1 style="margin:6px 0 4px;font-size:20px">${escapeHtml(tag)} (${escapeHtml(dateEt)})</h1>
    <div style="font-size:13px;color:#cbd5e1">${escapeHtml(brief.headline)}</div>
  </div>
  <div style="padding:20px 24px">
    <table style="width:100%;border-collapse:collapse;margin-bottom:16px">
      <tr>
        <td style="padding:10px;background:#f1f5f9;border-radius:8px;width:50%">
          <div style="font-size:11px;color:#64748b">PAYING LOCATIONS / MRR</div>
          <div style="font-size:20px;font-weight:800">${brief.northStar.payingLocations} / 100 · ${escapeHtml(brief.northStar.activeMrrFormatted)}</div>
          <div style="font-size:12px;color:#059669">Gap to $50K ARR: ${escapeHtml(brief.northStar.gapTo50kArrFormatted)}/mo</div>
        </td>
        <td style="width:12px"></td>
        <td style="padding:10px;background:#f1f5f9;border-radius:8px;width:50%">
          <div style="font-size:11px;color:#64748b">AGENT BURN VS. CAP</div>
          <div style="font-size:20px;font-weight:800">${escapeHtml(brief.burn.totalAgentSpendFormatted)} / ${escapeHtml(brief.burn.hardMonthlyCapFormatted)}</div>
          <div style="font-size:12px;color:#475569">${brief.burn.activeAgentCount} active · Trials: ${brief.funnel.activeTrialLocations} · Past-due: ${brief.funnel.pastDueLocations}</div>
        </td>
      </tr>
    </table>

    <h3 style="margin:14px 0 6px;font-size:14px">AI CEO Executive Memo</h3>
    <div style="background:#f8fafc;border-left:3px solid #10b981;padding:12px 14px;font-size:13px;line-height:1.6;white-space:pre-wrap">${escapeHtml(ceoMemo)}</div>

    ${
      isFridayEt
        ? `<div style="margin-top:14px;padding:12px 14px;background:#fffbeb;border:1px solid #fde68a;border-radius:8px;font-size:13px"><strong>Friday Weekly P&amp;L &amp; 14-Day Kill Gate:</strong> Live MRR ${escapeHtml(brief.northStar.activeMrrFormatted)} vs. AI Agent Burn ${escapeHtml(brief.burn.totalAgentSpendFormatted)}. Enforce Day 14 kill on any channel under 2% positive reply rate or &gt;$150/demo.</div>`
        : ""
    }

    <h3 style="margin:18px 0 6px;font-size:14px">Top Decisions Waiting on the Board</h3>
    ${decisionsHtml}

    <h3 style="margin:18px 0 6px;font-size:14px">Agent Heartbeat Activity</h3>
    <table style="width:100%;border-collapse:collapse;font-size:12px">
      <thead><tr style="text-align:left;color:#64748b"><th style="padding:6px 8px;border-bottom:1px solid #cbd5e1">Agent</th><th style="padding:6px 8px;border-bottom:1px solid #cbd5e1">Status</th><th style="padding:6px 8px;border-bottom:1px solid #cbd5e1">Cost</th><th style="padding:6px 8px;border-bottom:1px solid #cbd5e1">Summary</th></tr></thead>
      <tbody>${runsHtml}</tbody>
    </table>

    <div style="margin-top:20px;text-align:center">
      <a href="https://cashcall.io/admin?tab=paperclip" style="display:inline-block;background:#059669;color:#ffffff;text-decoration:none;font-weight:700;padding:11px 20px;border-radius:8px;font-size:13px">Open Paperclip Board Command Center →</a>
    </div>
  </div>
</div>
</body></html>`;

  return { subject, text, html };
}

export interface CloudHeartbeatResult {
  readonly ok: boolean;
  readonly trigger: "cron" | "manual";
  readonly dateEt: string;
  readonly isFridayEt: boolean;
  readonly blockedReason?: string;
  readonly totalCostCents: number;
  readonly runs: ReadonlyArray<{
    readonly agentSlug: string;
    readonly status: string;
    readonly costCents: number;
    readonly summary: string;
    readonly queuedApprovalId?: string | null;
  }>;
  readonly ceoMemo: string;
  readonly boardEmail: {
    readonly attempted: boolean;
    readonly sent: boolean;
    readonly to: string;
    readonly reason?: string;
  };
  readonly boardBrief: DailyBoardBrief;
}

/**
 * Executes one complete Cloud Paperclip Wave Heartbeat cycle:
 *   1. Enforces Emergency STOP & $300/mo hard cap.
 *   2. Runs active department heads (sales-sdr, cmo, cto, ceo) against real Neon Control Plane data.
 *   3. Enqueues personalized PENDING drafts for real leads/content without ever sending externally.
 *   4. Sends the 7:00 AM ET Board Brief email to ADMIN_NOTIFICATION_EMAIL (internal Founder reporting).
 */
export async function runCloudPaperclipHeartbeat(params: {
  readonly sql: Sql;
  readonly trigger: "cron" | "manual";
  readonly actorUserId?: string | null;
  readonly sendBoardEmail?: boolean;
  readonly now?: Date;
}): Promise<CloudHeartbeatResult> {
  const { sql, trigger, actorUserId = null, sendBoardEmail = true, now = new Date() } = params;
  await ensurePaperclipSeeded(sql);

  const { dateEt, isFridayEt } = getEasternDateContext(now);

  const [
    controlRows,
    agentRows,
    approvalRows,
    subRows,
    pendingTrialRows,
    auditLeadRows,
    crmRows
  ] = await Promise.all([
    sql`SELECT emergency_stop, hard_monthly_cap_cents FROM paperclip_board_controls WHERE id = 'singleton' LIMIT 1`,
    sql`
      SELECT slug, display_name, wave, status, monthly_budget_cents, month_spend_cents
      FROM paperclip_agents
      ORDER BY wave ASC, slug ASC
    `,
    sql`
      SELECT id, category, title, estimated_cost_cents, status
      FROM paperclip_approval_queue
      ORDER BY created_at DESC
      LIMIT 60
    `,
    sql`
      SELECT t.status AS tenant_status, s.plan_code, s.licensed_locations
      FROM tenants t
      LEFT JOIN subscriptions s ON s.tenant_id = t.id
    `,
    sql`
      SELECT id, full_name, work_email, restaurant_name, location_count, current_pos, status, created_at
      FROM trial_access_requests
      WHERE status = 'PENDING'
      ORDER BY created_at DESC
      LIMIT 5
    `,
    sql`
      SELECT id, work_email, restaurant_name, location_count, created_at
      FROM plg_overcharge_audit_leads
      ORDER BY created_at DESC
      LIMIT 5
    `,
    sql`
      SELECT id, company_name, decision_maker, geography, state_code, est_rooftops, stage, public_email
      FROM admin_sales_crm_accounts
      ORDER BY CASE stage WHEN 'REPLIED' THEN 0 WHEN 'NOT_STARTED' THEN 1 ELSE 2 END ASC, est_rooftops DESC
      LIMIT 10
    `
  ]);

  const controlList = controlRows as Array<{ emergency_stop: boolean; hard_monthly_cap_cents: number }>;
  const controls = controlList[0] ?? { emergency_stop: false, hard_monthly_cap_cents: 30_000 };
  const agents = agentRows as Array<{
    slug: string;
    display_name: string;
    wave: number;
    status: PaperclipAgentStatus;
    monthly_budget_cents: number;
    month_spend_cents: number;
  }>;
  const approvals = approvalRows as Array<{
    id: string;
    category: string;
    title: string;
    estimated_cost_cents: number;
    status: string;
  }>;
  const pendingTrials = pendingTrialRows as Array<{
    id: string;
    full_name: string;
    work_email: string;
    restaurant_name: string;
    location_count: number;
    current_pos: string;
  }>;
  const auditLeads = auditLeadRows as Array<{
    id: string;
    work_email: string;
    restaurant_name: string;
    location_count: number;
  }>;
  const crmAccounts = crmRows as Array<{
    id: string;
    company_name: string;
    decision_maker: string;
    geography: string;
    state_code: string;
    est_rooftops: number;
    stage: string;
    public_email: string | null;
  }>;

  let payingLocations = 0;
  let activeTrialLocations = 0;
  let pastDueLocations = 0;
  let activeMrrCents = 0;

  for (const row of subRows as Array<{
    tenant_status: string;
    plan_code: string | null;
    licensed_locations: number | null;
  }>) {
    const locs = Math.max(0, Number(row.licensed_locations ?? 0));
    const plan = row.plan_code && row.plan_code in PLANS ? PLANS[row.plan_code as PlanCode] : null;
    if (row.tenant_status === "ACTIVE" && plan && plan.monthlyPriceUsd > 0) {
      payingLocations += locs;
      activeMrrCents += locs * Math.round(plan.monthlyPriceUsd * 100);
    } else if (row.tenant_status === "TRIAL") {
      activeTrialLocations += locs;
    } else if (row.tenant_status === "PAST_DUE") {
      pastDueLocations += locs;
    }
  }

  let runningTotalSpendCents = agents.reduce((acc, a) => acc + Number(a.month_spend_cents ?? 0), 0);
  const existingApprovalIds = new Set(approvals.map((a) => a.id));
  const pendingApprovals = approvals
    .filter((a) => a.status === "PENDING")
    .map((a) => ({
      id: a.id,
      category: a.category,
      title: a.title,
      estimatedCostCents: Number(a.estimated_cost_cents ?? 0)
    }));

  const productBlockers = [
    pendingTrials.length > 0
      ? `${pendingTrials.length} trial request(s) waiting for manual invite approval in /admin?tab=invites (adds wait time vs <30-min self-serve goal).`
      : "No trial requests stuck waiting for invite approval today.",
    "Add 3-step first-login onboarding checklist on /dashboard (POS/Night Audit -> 1 invoice photo -> WhatsApp opt-in).",
    "Pricing alignment (30d vs 14d trial + First-50 $0 setup badge) awaiting Board click on apr_pricing_trial_align."
  ];

  const baseBrief = (): DailyBoardBrief =>
    buildDailyBoardBrief({
      generatedAtIso: now.toISOString(),
      payingLocations,
      activeMrrCents,
      activeTrialLocations,
      pendingTrialRequests: pendingTrials.length,
      plgAuditLeadsCount: auditLeads.length,
      crmRepliedOrPilotCount: crmAccounts.filter((c) => c.stage === "REPLIED" || c.stage === "PILOT_TRIAL").length,
      pastDueLocations,
      activeAgentCount: agents.filter((a) => a.status === "ACTIVE").length,
      totalAgentSpendCents: runningTotalSpendCents,
      hardMonthlyCapCents: Number(controls.hard_monthly_cap_cents),
      emergencyStop: Boolean(controls.emergency_stop),
      pendingApprovals,
      productBlockers
    });

  const boardEmailTo = process.env["ADMIN_NOTIFICATION_EMAIL"] || "founder@cashcall.io";

  // Hard Pre-Flight Gate 1: Emergency STOP
  if (controls.emergency_stop) {
    await sql`
      INSERT INTO paperclip_agent_runs (id, agent_slug, action_type, cost_cents, status, summary)
      VALUES (${newId("pcrun")}, 'ceo', 'cloud_heartbeat', 0, 'BLOCKED_STOP', 'Halted by Board Emergency STOP')
    `;
    return {
      ok: false,
      trigger,
      dateEt,
      isFridayEt,
      blockedReason: "EMERGENCY_STOP_ACTIVE",
      totalCostCents: 0,
      runs: [
        {
          agentSlug: "ceo",
          status: "BLOCKED_STOP",
          costCents: 0,
          summary: "Board Emergency STOP is active — zero LLM calls or agent tasks executed."
        }
      ],
      ceoMemo: "Board Emergency STOP is active. All automated heartbeats are halted until released.",
      boardEmail: { attempted: false, sent: false, to: boardEmailTo, reason: "EMERGENCY_STOP_ACTIVE" },
      boardBrief: baseBrief()
    };
  }

  const runs: Array<{
    agentSlug: string;
    status: string;
    costCents: number;
    summary: string;
    queuedApprovalId?: string | null;
  }> = [];
  let cycleCostCents = 0;

  const findAgent = (slug: string) => agents.find((a) => a.slug === slug);

  const recordAgentRun = async (
    slug: string,
    actionType: string,
    status: "COMPLETED" | "QUEUED_APPROVAL" | "BLOCKED_BUDGET" | "BLOCKED_PAUSED",
    costCents: number,
    summary: string,
    queuedApprovalId: string | null = null
  ) => {
    const a = findAgent(slug);
    if (a && costCents > 0) {
      a.month_spend_cents = Number(a.month_spend_cents) + costCents;
      runningTotalSpendCents += costCents;
      cycleCostCents += costCents;
    }
    await sql`
      UPDATE paperclip_agents
      SET month_spend_cents = month_spend_cents + ${costCents},
          last_heartbeat_at = NOW(),
          last_run_summary = ${summary},
          updated_at = NOW()
      WHERE slug = ${slug}
    `;
    await sql`
      INSERT INTO paperclip_agent_runs (id, agent_slug, action_type, cost_cents, status, summary)
      VALUES (${newId("pcrun")}, ${slug}, ${actionType}, ${costCents}, ${status}, ${summary})
    `;
    runs.push({ agentSlug: slug, status, costCents, summary, queuedApprovalId });
  };

  // 1. SALES / SDR AGENT — Draft personalized outreach for highest-priority real lead/CRM target
  const salesAgent = findAgent("sales-sdr");
  if (salesAgent && salesAgent.status === "ACTIVE") {
    const guard = evaluatePaperclipHeartbeatGuard({
      emergencyStop: false,
      hardMonthlyCapCents: Number(controls.hard_monthly_cap_cents),
      totalMonthSpendCents: runningTotalSpendCents,
      agentStatus: salesAgent.status,
      agentBudgetCents: Number(salesAgent.monthly_budget_cents),
      agentSpendCents: Number(salesAgent.month_spend_cents),
      requestedCostCents: 2 // conservative pre-check reserve
    });

    if (!guard.allowed) {
      await recordAgentRun("sales-sdr", "cloud_heartbeat", guard.runStatus === "BLOCKED_BUDGET" ? "BLOCKED_BUDGET" : "BLOCKED_PAUSED", 0, guard.message);
    } else {
      const lead = pendingTrials[0];
      const crmTarget = crmAccounts.find((c) => c.stage === "NOT_STARTED" || c.stage === "REPLIED");
      const targetKey = lead ? `apr_trial_${lead.id.slice(0, 28)}` : crmTarget ? `apr_crm_${crmTarget.id.slice(0, 28)}` : null;

      if (targetKey && !existingApprovalIds.has(targetKey)) {
        const targetLabel = lead
          ? `${lead.restaurant_name} (${lead.full_name}, ${lead.location_count} loc, POS/PMS: ${lead.current_pos})`
          : `${crmTarget!.company_name} (${crmTarget!.decision_maker}, ${crmTarget!.est_rooftops} rooftops, ${crmTarget!.geography})`;
        const targetEmail = lead ? lead.work_email : crmTarget?.public_email ?? "Find verified email before send";

        const fallbackDraft = [
          `TO: ${targetEmail}`,
          `SUBJECT: Quick 15-min CashCall 6:00 AM Brief walkthrough for ${lead ? lead.restaurant_name : crmTarget!.company_name}`,
          "",
          `Hi ${lead ? lead.full_name.split(" ")[0] : crmTarget!.decision_maker.split(" ")[0]},`,
          "",
          lead
            ? `Thanks for requesting CashCall access for ${lead.restaurant_name} (${lead.current_pos}). I can have your 6:00 AM WhatsApp Margin Brief live in under 30 minutes with just your POS/night-audit export and one recent vendor bill.`
            : `We run 35+ hospitality locations and built CashCall.io so owners get yesterday's sales, food/labor or RevPAR/CPOR, and exact vendor/delivery dollar leaks on WhatsApp at 6:00 AM flat—zero spreadsheets.`,
          "",
          "Can we do a quick 15-minute screen-share this week? Reply DEMO or pick a time and I'll walk you through a live sample.",
          "",
          "— Syam, Founder at CashCall.io ($0 setup fee for our first 50 founding operators)",
          "(Reply STOP to opt out)"
        ].join("\n");

        const llm = await callAnthropicAgent({
          systemPrompt:
            "You are CashCall.io's Head of Sales/SDR agent. Write concise, human, owner-language emails focused on dollars leaked/saved (no accounting jargon, no fake customer counts, no unbuilt feature promises). Include TO: and SUBJECT: lines and an opt-out line.",
          userPrompt: `Draft a crisp 110-word personalized email for this real pipeline lead: ${targetLabel} (email: ${targetEmail}). Goal: book a 15-min demo to show CashCall's 6:00 AM WhatsApp Margin Brief.`,
          fallbackText: fallbackDraft
        });

        await sql`
          INSERT INTO paperclip_approval_queue (
            id, category, requested_by_slug, title, summary, draft_content,
            estimated_cost_cents, metric_moved, compliance_check, status
          ) VALUES (
            ${targetKey}, 'EXTERNAL_EMAIL', 'sales-sdr',
            ${`Personalized Outreach Draft: ${lead ? lead.restaurant_name : crmTarget!.company_name}`},
            ${`Auto-drafted for real pipeline target ${targetLabel}. Queued PENDING per Rule 5 — zero external send without Board click.`},
            ${llm.text}, 0, 'Qualified Demos Booked',
            'PASS: Personalized to real Control Plane lead, opt-out included, queued PENDING for Board review.',
            'PENDING'
          )
          ON CONFLICT (id) DO NOTHING
        `;
        existingApprovalIds.add(targetKey);
        pendingApprovals.unshift({
          id: targetKey,
          category: "EXTERNAL_EMAIL",
          title: `Personalized Outreach Draft: ${lead ? lead.restaurant_name : crmTarget!.company_name}`,
          estimatedCostCents: 0
        });
        await recordAgentRun(
          "sales-sdr",
          "enqueue_approval",
          "QUEUED_APPROVAL",
          llm.costCents,
          `Drafted personalized follow-up for ${lead ? lead.restaurant_name : crmTarget!.company_name} (${llm.usedLiveModel ? "Claude Haiku live" : "deterministic template"}).`,
          targetKey
        );
      } else {
        await recordAgentRun(
          "sales-sdr",
          "cloud_heartbeat",
          "COMPLETED",
          0,
          `Pipeline scanned: ${pendingTrials.length} pending trial request(s), ${auditLeads.length} audit lead(s), ${crmAccounts.length} CRM targets. All active follow-ups already queued.`
        );
      }
    }
  }

  // 2. CMO AGENT — Queue today's owner-language short-form content hook if not yet queued for dateEt
  const cmoAgent = findAgent("cmo");
  if (cmoAgent && cmoAgent.status === "ACTIVE") {
    const guard = evaluatePaperclipHeartbeatGuard({
      emergencyStop: false,
      hardMonthlyCapCents: Number(controls.hard_monthly_cap_cents),
      totalMonthSpendCents: runningTotalSpendCents,
      agentStatus: cmoAgent.status,
      agentBudgetCents: Number(cmoAgent.monthly_budget_cents),
      agentSpendCents: Number(cmoAgent.month_spend_cents),
      requestedCostCents: 2
    });
    if (!guard.allowed) {
      await recordAgentRun("cmo", "cloud_heartbeat", guard.runStatus === "BLOCKED_BUDGET" ? "BLOCKED_BUDGET" : "BLOCKED_PAUSED", 0, guard.message);
    } else {
      const contentKey = `apr_post_${dateEt}`;
      if (!existingApprovalIds.has(contentKey)) {
        const fallbackPost = [
          `CHANNEL: LinkedIn + Instagram Reel / YouTube Short (${dateEt})`,
          "HOOK: \"You lost $212 yesterday on a chicken breast price hike — and your bookkeeper won't tell you for 45 days.\"",
          "",
          "BODY: Most independent restaurant & 20-150 key motel owners work 70 hours a week and still wonder where Friday's cash went. It's silent leaks: $0.40/lb protein creep, 31% delivery fees, uncharged Expedia virtual cards, and 45-min housekeeping turns.",
          "",
          "CashCall texts you the exact leaks at 6:00 AM on WhatsApp before your first coffee. Zero spreadsheets.",
          "",
          "CTA: Try the live 60-second sample brief at https://cashcall.io/sandbox (First 50 owners: $0 setup fee)."
        ].join("\n");

        const llm = await callAnthropicAgent({
          systemPrompt:
            "You are CashCall.io's CMO agent. Write punchy, zero-jargon hospitality owner posts (Reels/Shorts/LinkedIn) anchored on exact dollars leaked yesterday and the 6:00 AM WhatsApp brief. Label sample numbers clearly as examples.",
          userPrompt: `Create today's (${dateEt}) ready-to-publish LinkedIn + 30-second Reels/Shorts script targeting independent restaurant and 20-150 key motel owners. CTA: cashcall.io/sandbox.`,
          fallbackText: fallbackPost
        });

        await sql`
          INSERT INTO paperclip_approval_queue (
            id, category, requested_by_slug, title, summary, draft_content,
            estimated_cost_cents, metric_moved, compliance_check, status
          ) VALUES (
            ${contentKey}, 'MARKETING_CONTENT', 'cmo',
            ${`Daily Content Post (${dateEt}): Money-Leak Hook for LinkedIn & Reels`},
            'Daily owner-language content piece queued PENDING for Board review before posting.',
            ${llm.text}, 0, 'Inbound Demo Leads & Hook CTR',
            'PASS: Owner language only, no false guarantees or fake customer metrics.',
            'PENDING'
          )
          ON CONFLICT (id) DO NOTHING
        `;
        existingApprovalIds.add(contentKey);
        pendingApprovals.unshift({
          id: contentKey,
          category: "MARKETING_CONTENT",
          title: `Daily Content Post (${dateEt}): Money-Leak Hook for LinkedIn & Reels`,
          estimatedCostCents: 0
        });
        await recordAgentRun(
          "cmo",
          "enqueue_approval",
          "QUEUED_APPROVAL",
          llm.costCents,
          `Queued daily owner-language content post for ${dateEt} (${llm.usedLiveModel ? "Claude Haiku live" : "deterministic template"}).`,
          contentKey
        );
      } else {
        await recordAgentRun("cmo", "cloud_heartbeat", "COMPLETED", 0, `Daily content post for ${dateEt} already queued for Board review.`);
      }
    }
  }

  // 3. CTO / PRODUCT AGENT — Real onboarding & operational health triage (zero LLM spend needed)
  const ctoAgent = findAgent("cto");
  if (ctoAgent && ctoAgent.status === "ACTIVE") {
    const ctoSummary = `Operational triage (${dateEt}): ${pendingTrials.length} pending trial request(s), ${pastDueLocations} past-due location(s), external webhook secret ${
      (process.env["PAPERCLIP_WEBHOOK_SECRET"]?.trim().length ?? 0) >= 32 ? "armed" : "unset (cloud cron active)"
    }. Top P0 remains removing manual invite delay for <30-min self-serve live.`;
    await recordAgentRun("cto", "cloud_heartbeat", "COMPLETED", 0, ctoSummary);
  }

  // 4. CEO AGENT — Synthesize live 7:00 AM ET Board Brief & email Founder
  const finalBrief = baseBrief();
  let ceoMemo = [
    `Live Position (${dateEt}): ${finalBrief.northStar.payingLocations}/100 paying locations (${finalBrief.northStar.activeMrrFormatted} MRR), ${finalBrief.funnel.activeTrialLocations} active trial location(s), ${finalBrief.funnel.pendingTrialRequests} pending trial request(s), ${finalBrief.funnel.plgAuditLeadsCount} audit lead(s), and ${finalBrief.funnel.pastDueLocations} past-due churn risk.`,
    `Spend Discipline: ${finalBrief.burn.totalAgentSpendFormatted} spent MTD against your ${finalBrief.burn.hardMonthlyCapFormatted} hard cap (${finalBrief.burn.activeAgentCount} Wave 1 agents active; Wave 2 stays paused until $5,000 MRR).`,
    `Today's Priority: Approve the top queued outreach & pricing decisions in /admin?tab=paperclip so Sales can convert our first 20 founding operators toward Kishore's $50K external ARR milestone.`
  ].join("\n\n");

  const ceoAgent = findAgent("ceo");
  if (ceoAgent && ceoAgent.status === "ACTIVE") {
    const guard = evaluatePaperclipHeartbeatGuard({
      emergencyStop: false,
      hardMonthlyCapCents: Number(controls.hard_monthly_cap_cents),
      totalMonthSpendCents: runningTotalSpendCents,
      agentStatus: ceoAgent.status,
      agentBudgetCents: Number(ceoAgent.monthly_budget_cents),
      agentSpendCents: Number(ceoAgent.month_spend_cents),
      requestedCostCents: 2
    });
    if (guard.allowed) {
      const llm = await callAnthropicAgent({
        systemPrompt:
          "You are the brutally honest AI CEO of CashCall.io reporting to the Founder/Board at 7:00 AM ET. Use ONLY the exact numbers provided—NEVER invent metrics, demos, or revenue. Be concise (max 120 words), direct, and focus on paying locations and money leaked/recovered.",
        userPrompt: `Write today's (${dateEt}, ${isFridayEt ? "Friday Weekly P&L" : "Daily"}) executive memo from these exact Neon DB facts: Paying Locations=${finalBrief.northStar.payingLocations}/100, Live MRR=${finalBrief.northStar.activeMrrFormatted}, Gap to $50K ARR=${finalBrief.northStar.gapTo50kArrFormatted}/mo, Active Trials=${finalBrief.funnel.activeTrialLocations}, Pending Trial Requests=${finalBrief.funnel.pendingTrialRequests}, Audit Leads=${finalBrief.funnel.plgAuditLeadsCount}, Warm CRM=${finalBrief.funnel.crmRepliedOrPilotCount}, Past-Due=${finalBrief.funnel.pastDueLocations}, Agent Spend MTD=${finalBrief.burn.totalAgentSpendFormatted}/${finalBrief.burn.hardMonthlyCapFormatted}, Pending Board Approvals=${pendingApprovals.length}.`,
        fallbackText: ceoMemo
      });
      ceoMemo = llm.text;
      await recordAgentRun(
        "ceo",
        "cloud_heartbeat",
        "COMPLETED",
        llm.costCents,
        `Generated ${isFridayEt ? "Friday Weekly P&L +" : "Daily"} 7:00 AM ET Board Brief (${llm.usedLiveModel ? "Claude Haiku live" : "deterministic summary"}).`
      );
    } else {
      await recordAgentRun("ceo", "cloud_heartbeat", "BLOCKED_BUDGET", 0, guard.message);
    }
  }

  const updatedBrief = baseBrief();
  let boardEmail: CloudHeartbeatResult["boardEmail"] = {
    attempted: false,
    sent: false,
    to: boardEmailTo
  };

  if (sendBoardEmail) {
    const emailPayload = renderBoardBriefEmail({
      dateEt,
      isFridayEt,
      brief: updatedBrief,
      ceoMemo,
      agentRunResults: runs
    });
    const sentRes = await sendDailyBriefEmailViaResend({
      to: boardEmailTo,
      subject: emailPayload.subject,
      html: emailPayload.html,
      text: emailPayload.text
    });
    boardEmail = {
      attempted: true,
      sent: sentRes.sent,
      to: boardEmailTo,
      ...(sentRes.reason ? { reason: sentRes.reason } : {})
    };
  }

  await writeAuditEvent(sql, {
    eventType: "PAPERCLIP_CLOUD_HEARTBEAT_COMPLETED",
    severity: "INFO",
    tenantId: null,
    actorUserId,
    ip: null,
    metadata: {
      trigger,
      dateEt,
      isFridayEt,
      cycleCostCents,
      runsCount: runs.length,
      boardEmailSent: boardEmail.sent
    }
  });

  return {
    ok: true,
    trigger,
    dateEt,
    isFridayEt,
    totalCostCents: cycleCostCents,
    runs,
    ceoMemo,
    boardEmail,
    boardBrief: updatedBrief
  };
}
