import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { PLANS, type PlanCode } from "@cashcall/pricing-config";
import { requireSuperAdminApi } from "../../../../lib/admin-guard";
import { newId, writeAuditEvent } from "../../../../lib/server-auth";
import {
  type PaperclipAgentStatus
} from "../../../../lib/paperclip-seed";
import { buildDailyBoardBrief } from "../../../../lib/paperclip-control";
import {
  ensurePaperclipSeeded,
  runCloudPaperclipHeartbeat
} from "../../../../lib/paperclip-cloud-engine";
import { sendDailyBriefEmailViaResend } from "../../../../lib/daily-brief-dispatcher";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const BoardActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("toggle_emergency_stop"),
    emergencyStop: z.boolean()
  }),
  z.object({
    action: z.literal("decide_approval"),
    id: z.string().min(3).max(80),
    decision: z.enum(["APPROVED", "REJECTED"]),
    decisionNote: z.string().max(600).optional()
  }),
  z.object({
    action: z.literal("set_agent_status"),
    slug: z.string().min(2).max(40),
    status: z.enum(["ACTIVE", "PAUSED_PENDING_APPROVAL", "PAUSED_BY_BOARD"])
  }),
  z.object({
    action: z.literal("update_agent_budget"),
    slug: z.string().min(2).max(40),
    monthlyBudgetCents: z.number().int().min(0).max(500_000)
  }),
  z.object({
    action: z.literal("update_company_cap"),
    hardMonthlyCapCents: z.number().int().min(0).max(500_000)
  }),
  z.object({
    action: z.literal("update_task_status"),
    id: z.string().min(3).max(80),
    status: z.enum(["PENDING", "IN_PROGRESS", "QUEUED_FOR_APPROVAL", "DONE", "KILLED"])
  }),
  z.object({
    action: z.literal("run_heartbeat_now"),
    sendBoardEmail: z.boolean().default(true)
  }),
  z.object({
    action: z.literal("send_approved_email"),
    id: z.string().min(3).max(80),
    toEmail: z.string().trim().email().max(180),
    subject: z.string().trim().min(3).max(180)
  }),
  z.object({
    action: z.literal("enqueue_approval"),
    category: z.enum([
      "EXTERNAL_EMAIL",
      "WHATSAPP_OUTREACH",
      "MARKETING_CONTENT",
      "BUDGET_SPEND",
      "HIRING_AGENT",
      "PRICING_CHANGE",
      "PRODUCT_RELEASE"
    ]),
    requestedBySlug: z.string().min(2).max(40).default("ceo"),
    title: z.string().trim().min(4).max(160),
    summary: z.string().trim().min(4).max(600),
    draftContent: z.string().trim().min(4).max(8000),
    estimatedCostCents: z.number().int().min(0).max(500_000).default(0),
    metricMoved: z.string().trim().min(2).max(120).default("Paying Locations"),
    complianceCheck: z.string().trim().min(2).max(400).default("Queued by Board")
  })
]);

export async function GET(req: NextRequest): Promise<NextResponse> {
  const guard = await requireSuperAdminApi(req);
  if (guard.denied) return guard.denied;
  const { sql } = guard.admin;

  try {
    await ensurePaperclipSeeded(sql);

    const [
      controlRows,
      agentRows,
      taskRows,
      approvalRows,
      runRows,
      subRows,
      trialReqRows,
      auditLeadRows,
      crmRows
    ] = await Promise.all([
      sql`
        SELECT id, emergency_stop, hard_monthly_cap_cents, wave2_unlock_mrr_cents,
               wave3_unlock_mrr_cents, updated_by_email, updated_at
        FROM paperclip_board_controls
        WHERE id = 'singleton'
        LIMIT 1
      `,
      sql`
        SELECT slug, display_name, reports_to, wave, status, monthly_budget_cents,
               month_spend_cents, heartbeat_cron, primary_metric, charter_summary,
               last_heartbeat_at, last_run_summary, updated_at
        FROM paperclip_agents
        ORDER BY wave ASC, slug ASC
      `,
      sql`
        SELECT id, sprint_window, title, owner_slug, deadline_label,
               definition_of_done, metric_moved, status, deliverable_md, updated_at
        FROM paperclip_tasks
        ORDER BY id ASC
      `,
      sql`
        SELECT id, category, requested_by_slug, title, summary, draft_content,
               estimated_cost_cents, metric_moved, compliance_check, status,
               decided_by_email, decided_at, decision_note, created_at
        FROM paperclip_approval_queue
        ORDER BY
          CASE status WHEN 'PENDING' THEN 0 WHEN 'APPROVED' THEN 1 ELSE 2 END ASC,
          created_at DESC
        LIMIT 60
      `,
      sql`
        SELECT id, agent_slug, action_type, cost_cents, status, summary, created_at
        FROM paperclip_agent_runs
        ORDER BY created_at DESC
        LIMIT 30
      `,
      sql`
        SELECT t.status AS tenant_status, s.plan_code, s.licensed_locations
        FROM tenants t
        LEFT JOIN subscriptions s ON s.tenant_id = t.id
      `,
      sql`SELECT count(*) FILTER (WHERE status = 'PENDING')::int AS pending_requests FROM trial_access_requests`,
      sql`SELECT count(*)::int AS total_leads FROM plg_overcharge_audit_leads`,
      sql`SELECT count(*) FILTER (WHERE stage IN ('REPLIED', 'PILOT_TRIAL'))::int AS warm_cnt FROM admin_sales_crm_accounts`
    ]);

    const controlList = controlRows as Array<{
      emergency_stop: boolean;
      hard_monthly_cap_cents: number;
      wave2_unlock_mrr_cents: number;
      wave3_unlock_mrr_cents: number;
      updated_by_email: string | null;
      updated_at: string;
    }>;
    const controls = controlList[0] ?? {
      emergency_stop: false,
      hard_monthly_cap_cents: 30000,
      wave2_unlock_mrr_cents: 500000,
      wave3_unlock_mrr_cents: 1000000,
      updated_by_email: null,
      updated_at: new Date().toISOString()
    };

    const agents = agentRows as Array<{
      slug: string;
      display_name: string;
      reports_to: string;
      wave: number;
      status: PaperclipAgentStatus;
      monthly_budget_cents: number;
      month_spend_cents: number;
      heartbeat_cron: string;
      primary_metric: string;
      charter_summary: string;
      last_heartbeat_at: string | null;
      last_run_summary: string | null;
      updated_at: string;
    }>;

    const approvals = approvalRows as Array<{
      id: string;
      category: string;
      requested_by_slug: string;
      title: string;
      summary: string;
      draft_content: string;
      estimated_cost_cents: number;
      metric_moved: string;
      compliance_check: string;
      status: string;
      decided_by_email: string | null;
      decided_at: string | null;
      decision_note: string | null;
      created_at: string;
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

    const activeAgentCount = agents.filter((a) => a.status === "ACTIVE").length;
    const totalAgentSpendCents = agents.reduce((acc, a) => acc + Number(a.month_spend_cents ?? 0), 0);
    const activeAllocatedBudgetCents = agents
      .filter((a) => a.status === "ACTIVE")
      .reduce((acc, a) => acc + Number(a.monthly_budget_cents ?? 0), 0);

    const pendingApprovals = approvals
      .filter((a) => a.status === "PENDING")
      .map((a) => ({
        id: a.id,
        category: a.category,
        title: a.title,
        estimatedCostCents: Number(a.estimated_cost_cents ?? 0)
      }));

    const productBlockers = [
      "Manual admin invite approval between /signup and workspace login adds wait time against the <30 min self-serve goal.",
      "Need a single guided 3-step first-login checklist (/dashboard -> POS/PMS upload -> 1 invoice photo -> WhatsApp opt-in).",
      "Live pricing displays 30-day trial (TRIAL_30D); awaiting Board decision on 14-day trial + First-50 $0 setup fee badge."
    ];

    const trialReqList = trialReqRows as Array<{ pending_requests?: number }>;
    const auditLeadList = auditLeadRows as Array<{ total_leads?: number }>;
    const crmList = crmRows as Array<{ warm_cnt?: number }>;

    const boardBrief = buildDailyBoardBrief({
      generatedAtIso: new Date().toISOString(),
      payingLocations,
      activeMrrCents,
      activeTrialLocations,
      pendingTrialRequests: Number(trialReqList[0]?.pending_requests ?? 0),
      plgAuditLeadsCount: Number(auditLeadList[0]?.total_leads ?? 0),
      crmRepliedOrPilotCount: Number(crmList[0]?.warm_cnt ?? 0),
      pastDueLocations,
      activeAgentCount,
      totalAgentSpendCents,
      hardMonthlyCapCents: Number(controls.hard_monthly_cap_cents),
      emergencyStop: Boolean(controls.emergency_stop),
      pendingApprovals,
      productBlockers
    });

    return NextResponse.json(
      {
        controls,
        activeAllocatedBudgetCents,
        bridgeConfigured: (process.env["PAPERCLIP_WEBHOOK_SECRET"]?.trim().length ?? 0) >= 32,
        bridgeWebhookUrl: "https://cashcall.io/api/webhooks/paperclip",
        cloudEngine: {
          cronPath: "/api/cron/paperclip-heartbeat",
          cronScheduleLabel: "Daily 7:00 AM ET (Vercel Pro Cron · 0 12 * * * UTC)",
          anthropicConfigured: Boolean(process.env["ANTHROPIC_API_KEY"]?.trim()),
          resendConfigured: Boolean(process.env["RESEND_API_KEY"]?.trim()),
          cronSecretConfigured: (process.env["CRON_SECRET"]?.trim().length ?? 0) >= 16,
          boardEmailTarget: process.env["ADMIN_NOTIFICATION_EMAIL"] || "founder@cashcall.io"
        },
        boardBrief,
        agents,
        tasks: taskRows,
        approvals,
        recentRuns: runRows
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to load Paperclip Board state";
    console.error("[api/admin/paperclip GET]", message);
    return NextResponse.json(
      { error: "PAPERCLIP_LOAD_FAILED", message },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const guard = await requireSuperAdminApi(req);
  if (guard.denied) return guard.denied;
  const { sql, session, ip } = guard.admin;

  const body = await req.json().catch(() => null);
  const parsed = BoardActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "INVALID_PAYLOAD", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    await ensurePaperclipSeeded(sql);
    const input = parsed.data;

    if (input.action === "toggle_emergency_stop") {
      await sql`
        UPDATE paperclip_board_controls
        SET emergency_stop = ${input.emergencyStop},
            updated_by_email = ${session.email},
            updated_at = NOW()
        WHERE id = 'singleton'
      `;
      await writeAuditEvent(sql, {
        eventType: input.emergencyStop ? "PAPERCLIP_EMERGENCY_STOP_ENGAGED" : "PAPERCLIP_EMERGENCY_STOP_RELEASED",
        severity: input.emergencyStop ? "CRITICAL" : "INFO",
        tenantId: null,
        actorUserId: session.uid,
        ip,
        metadata: { email: session.email, emergencyStop: input.emergencyStop }
      });
      return NextResponse.json({ ok: true, emergencyStop: input.emergencyStop });
    }

    if (input.action === "decide_approval") {
      const updated = (await sql`
        UPDATE paperclip_approval_queue
        SET status = ${input.decision},
            decided_by_email = ${session.email},
            decided_at = NOW(),
            decision_note = ${input.decisionNote?.trim() || null}
        WHERE id = ${input.id}
        RETURNING id, category, title, status
      `) as Array<{ id: string; category: string; title: string; status: string }>;

      if (updated.length === 0) {
        return NextResponse.json({ error: "NOT_FOUND", message: "Approval item not found" }, { status: 404 });
      }
      await writeAuditEvent(sql, {
        eventType: `PAPERCLIP_APPROVAL_${input.decision}`,
        severity: "INFO",
        tenantId: null,
        actorUserId: session.uid,
        ip,
        metadata: {
          approvalId: input.id,
          category: updated[0]?.category,
          title: updated[0]?.title,
          decisionNote: input.decisionNote ?? null
        }
      });
      return NextResponse.json({ ok: true, item: updated[0] });
    }

    if (input.action === "set_agent_status") {
      const updated = (await sql`
        UPDATE paperclip_agents
        SET status = ${input.status}, updated_at = NOW()
        WHERE slug = ${input.slug}
        RETURNING slug, display_name, status, monthly_budget_cents
      `) as Array<{ slug: string; display_name: string; status: string; monthly_budget_cents: number }>;

      if (updated.length === 0) {
        return NextResponse.json({ error: "NOT_FOUND", message: "Agent not found" }, { status: 404 });
      }
      await writeAuditEvent(sql, {
        eventType: "PAPERCLIP_AGENT_STATUS_UPDATED",
        severity: "INFO",
        tenantId: null,
        actorUserId: session.uid,
        ip,
        metadata: { slug: input.slug, status: input.status }
      });
      return NextResponse.json({ ok: true, agent: updated[0] });
    }

    if (input.action === "update_agent_budget") {
      const updated = (await sql`
        UPDATE paperclip_agents
        SET monthly_budget_cents = ${input.monthlyBudgetCents}, updated_at = NOW()
        WHERE slug = ${input.slug}
        RETURNING slug, monthly_budget_cents
      `) as Array<{ slug: string; monthly_budget_cents: number }>;

      if (updated.length === 0) {
        return NextResponse.json({ error: "NOT_FOUND", message: "Agent not found" }, { status: 404 });
      }
      await writeAuditEvent(sql, {
        eventType: "PAPERCLIP_AGENT_BUDGET_UPDATED",
        severity: "INFO",
        tenantId: null,
        actorUserId: session.uid,
        ip,
        metadata: { slug: input.slug, monthlyBudgetCents: input.monthlyBudgetCents }
      });
      return NextResponse.json({ ok: true, agent: updated[0] });
    }

    if (input.action === "update_company_cap") {
      await sql`
        UPDATE paperclip_board_controls
        SET hard_monthly_cap_cents = ${input.hardMonthlyCapCents},
            updated_by_email = ${session.email},
            updated_at = NOW()
        WHERE id = 'singleton'
      `;
      await writeAuditEvent(sql, {
        eventType: "PAPERCLIP_COMPANY_CAP_UPDATED",
        severity: "INFO",
        tenantId: null,
        actorUserId: session.uid,
        ip,
        metadata: { hardMonthlyCapCents: input.hardMonthlyCapCents }
      });
      return NextResponse.json({ ok: true, hardMonthlyCapCents: input.hardMonthlyCapCents });
    }

    if (input.action === "update_task_status") {
      const updated = (await sql`
        UPDATE paperclip_tasks
        SET status = ${input.status}, updated_at = NOW()
        WHERE id = ${input.id}
        RETURNING id, title, status
      `) as Array<{ id: string; title: string; status: string }>;

      if (updated.length === 0) {
        return NextResponse.json({ error: "NOT_FOUND", message: "Task not found" }, { status: 404 });
      }
      return NextResponse.json({ ok: true, task: updated[0] });
    }

    if (input.action === "run_heartbeat_now") {
      const result = await runCloudPaperclipHeartbeat({
        sql,
        trigger: "manual",
        actorUserId: session.uid,
        sendBoardEmail: input.sendBoardEmail
      });
      return NextResponse.json(result, { status: result.ok ? 200 : 423 });
    }

    if (input.action === "send_approved_email") {
      const rows = (await sql`
        SELECT id, category, title, draft_content, status
        FROM paperclip_approval_queue
        WHERE id = ${input.id}
        LIMIT 1
      `) as Array<{ id: string; category: string; title: string; draft_content: string; status: string }>;
      const item = rows[0];
      if (!item) {
        return NextResponse.json({ error: "NOT_FOUND", message: "Approval item not found" }, { status: 404 });
      }
      if (item.status !== "APPROVED") {
        return NextResponse.json(
          { error: "BOARD_APPROVAL_REQUIRED", message: "Item must be APPROVED by the Board before sending" },
          { status: 403 }
        );
      }
      if (item.category !== "EXTERNAL_EMAIL") {
        return NextResponse.json(
          { error: "NOT_EMAIL_CATEGORY", message: "Only EXTERNAL_EMAIL items can be dispatched via email" },
          { status: 400 }
        );
      }
      const escapedBody = item.draft_content
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/\n/g, "<br/>");
      const sent = await sendDailyBriefEmailViaResend({
        to: input.toEmail,
        subject: input.subject,
        html: `<div style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;font-size:14px;line-height:1.6;color:#0f172a">${escapedBody}</div>`,
        text: item.draft_content
      });
      if (!sent.sent) {
        return NextResponse.json(
          { error: "EMAIL_SEND_FAILED", message: sent.reason ?? "Resend email delivery failed" },
          { status: 502 }
        );
      }
      await writeAuditEvent(sql, {
        eventType: "PAPERCLIP_APPROVED_EMAIL_SENT",
        severity: "INFO",
        tenantId: null,
        actorUserId: session.uid,
        ip,
        metadata: {
          approvalId: item.id,
          toEmail: input.toEmail,
          subject: input.subject,
          providerId: sent.providerId ?? null
        }
      });
      return NextResponse.json({ ok: true, providerId: sent.providerId ?? null, toEmail: input.toEmail });
    }

    // enqueue_approval
    const approvalId = newId("apr");
    await sql`
      INSERT INTO paperclip_approval_queue (
        id, category, requested_by_slug, title, summary, draft_content,
        estimated_cost_cents, metric_moved, compliance_check, status
      ) VALUES (
        ${approvalId}, ${input.category}, ${input.requestedBySlug}, ${input.title},
        ${input.summary}, ${input.draftContent}, ${input.estimatedCostCents},
        ${input.metricMoved}, ${input.complianceCheck}, 'PENDING'
      )
    `;
    await writeAuditEvent(sql, {
      eventType: "PAPERCLIP_APPROVAL_QUEUED",
      severity: "INFO",
      tenantId: null,
      actorUserId: session.uid,
      ip,
      metadata: { approvalId, category: input.category, requestedBySlug: input.requestedBySlug }
    });
    return NextResponse.json({ ok: true, id: approvalId }, { status: 201 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to update Paperclip control plane";
    console.error("[api/admin/paperclip POST]", message);
    return NextResponse.json({ error: "PAPERCLIP_MUTATION_FAILED", message }, { status: 500 });
  }
}
