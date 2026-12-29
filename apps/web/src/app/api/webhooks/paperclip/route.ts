/**
 * POST /api/webhooks/paperclip
 *
 * Hardened HMAC-SHA256 bridge for a self-hosted Paperclip AI instance
 * (`github.com/paperclipai/paperclip`, `adapterType: "http"`).
 *
 * Security & Governance Guarantees:
 *   1. Raw-body HMAC-SHA256 verification (`x-paperclip-signature`) + ±5m replay guard
 *      (`x-paperclip-timestamp`) against `PAPERCLIP_WEBHOOK_SECRET` (fail-closed 503 if unset).
 *   2. Enforces Board Emergency STOP (423), agent ACTIVE status (403), per-agent budget cap (402),
 *      and company-wide monthly cap (402, default $300/mo pre-$5K MRR).
 *   3. NEVER sends external emails/WhatsApp, NEVER modifies pricing/billing, and NEVER reads
 *      customer tenant_* schemas. Agents may only log heartbeat status, update sprint tasks, or
 *      enqueue PENDING items into `paperclip_approval_queue` for Founder/Board review.
 */

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getControlDb, newId, writeAuditEvent } from "../../../../lib/server-auth";
import {
  evaluatePaperclipHeartbeatGuard,
  verifyPaperclipWebhookSignature
} from "../../../../lib/paperclip-control";
import type { PaperclipAgentStatus } from "../../../../lib/paperclip-seed";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const PaperclipHeartbeatPayloadSchema = z.object({
  agentSlug: z.string().trim().min(2).max(40),
  action: z.enum(["heartbeat", "enqueue_approval", "update_task"]),
  costCents: z.number().int().min(0).max(50_000).default(0),
  summary: z.string().trim().min(2).max(500),
  approval: z
    .object({
      category: z.enum([
        "EXTERNAL_EMAIL",
        "WHATSAPP_OUTREACH",
        "MARKETING_CONTENT",
        "BUDGET_SPEND",
        "HIRING_AGENT",
        "PRICING_CHANGE",
        "PRODUCT_RELEASE"
      ]),
      title: z.string().trim().min(4).max(160),
      summary: z.string().trim().min(4).max(600),
      draftContent: z.string().trim().min(4).max(8000),
      estimatedCostCents: z.number().int().min(0).max(500_000).default(0),
      metricMoved: z.string().trim().min(2).max(120),
      complianceCheck: z.string().trim().min(2).max(400).default("Pending QA review")
    })
    .optional(),
  taskUpdate: z
    .object({
      id: z.string().trim().min(3).max(80),
      status: z.enum(["PENDING", "IN_PROGRESS", "QUEUED_FOR_APPROVAL", "DONE"]),
      deliverableMd: z.string().trim().max(8000).optional()
    })
    .optional()
});

export async function POST(req: NextRequest): Promise<NextResponse> {
  const rawBody = await req.text();
  const sigCheck = verifyPaperclipWebhookSignature({
    rawBody,
    signatureHeader: req.headers.get("x-paperclip-signature"),
    timestampHeader: req.headers.get("x-paperclip-timestamp"),
    secret: process.env["PAPERCLIP_WEBHOOK_SECRET"]
  });

  if (!sigCheck.ok) {
    return NextResponse.json(
      { error: sigCheck.error, message: sigCheck.message },
      { status: sigCheck.status, headers: { "Cache-Control": "no-store" } }
    );
  }

  let rawJson: unknown;
  try {
    rawJson = JSON.parse(rawBody);
  } catch {
    return NextResponse.json(
      { error: "INVALID_JSON", message: "Webhook payload must be valid JSON" },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const parsed = PaperclipHeartbeatPayloadSchema.safeParse(rawJson);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "INVALID_PAYLOAD", details: parsed.error.flatten() },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const sql = getControlDb();
  if (!sql) {
    return NextResponse.json(
      { error: "CONTROL_DB_UNAVAILABLE", message: "Control plane database is not configured" },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  const payload = parsed.data;
  const [controlRows, agentRows, spendRows] = await Promise.all([
    sql`SELECT emergency_stop, hard_monthly_cap_cents FROM paperclip_board_controls WHERE id = 'singleton' LIMIT 1`,
    sql`SELECT slug, status, monthly_budget_cents, month_spend_cents FROM paperclip_agents WHERE slug = ${payload.agentSlug} LIMIT 1`,
    sql`SELECT COALESCE(SUM(month_spend_cents), 0)::int AS total_spend FROM paperclip_agents`
  ]);

  const agentList = agentRows as Array<{
    slug: string;
    status: PaperclipAgentStatus;
    monthly_budget_cents: number;
    month_spend_cents: number;
  }>;
  const agent = agentList[0];
  if (!agent) {
    return NextResponse.json(
      { error: "UNKNOWN_AGENT", message: `Unknown Paperclip agent slug: ${payload.agentSlug}` },
      { status: 404, headers: { "Cache-Control": "no-store" } }
    );
  }

  const controlList = controlRows as Array<{ emergency_stop: boolean; hard_monthly_cap_cents: number }>;
  const controls = controlList[0] ?? {
    emergency_stop: false,
    hard_monthly_cap_cents: 30000
  };
  const spendList = spendRows as Array<{ total_spend?: number }>;
  const totalMonthSpendCents = Number(spendList[0]?.total_spend ?? 0);

  const guard = evaluatePaperclipHeartbeatGuard({
    emergencyStop: Boolean(controls.emergency_stop),
    hardMonthlyCapCents: Number(controls.hard_monthly_cap_cents),
    totalMonthSpendCents,
    agentStatus: agent.status,
    agentBudgetCents: Number(agent.monthly_budget_cents),
    agentSpendCents: Number(agent.month_spend_cents),
    requestedCostCents: payload.costCents
  });

  if (!guard.allowed) {
    await sql`
      INSERT INTO paperclip_agent_runs (id, agent_slug, action_type, cost_cents, status, summary)
      VALUES (${newId("pcrun")}, ${agent.slug}, ${payload.action}, 0, ${guard.runStatus}, ${guard.message})
    `;
    return NextResponse.json(
      { error: guard.error, message: guard.message },
      { status: guard.status, headers: { "Cache-Control": "no-store" } }
    );
  }

  let queuedApprovalId: string | null = null;
  let runStatus: "COMPLETED" | "QUEUED_APPROVAL" = "COMPLETED";

  if (payload.action === "enqueue_approval") {
    if (!payload.approval) {
      return NextResponse.json(
        { error: "MISSING_APPROVAL_BODY", message: "approval object is required when action is enqueue_approval" },
        { status: 400 }
      );
    }
    queuedApprovalId = newId("apr");
    runStatus = "QUEUED_APPROVAL";
    await sql`
      INSERT INTO paperclip_approval_queue (
        id, category, requested_by_slug, title, summary, draft_content,
        estimated_cost_cents, metric_moved, compliance_check, status
      ) VALUES (
        ${queuedApprovalId}, ${payload.approval.category}, ${agent.slug}, ${payload.approval.title},
        ${payload.approval.summary}, ${payload.approval.draftContent}, ${payload.approval.estimatedCostCents},
        ${payload.approval.metricMoved}, ${payload.approval.complianceCheck}, 'PENDING'
      )
    `;
  } else if (payload.action === "update_task" && payload.taskUpdate) {
    await sql`
      UPDATE paperclip_tasks
      SET status = ${payload.taskUpdate.status},
          deliverable_md = COALESCE(${payload.taskUpdate.deliverableMd ?? null}, deliverable_md),
          updated_at = NOW()
      WHERE id = ${payload.taskUpdate.id}
    `;
  }

  await sql`
    UPDATE paperclip_agents
    SET month_spend_cents = month_spend_cents + ${payload.costCents},
        last_heartbeat_at = NOW(),
        last_run_summary = ${payload.summary},
        updated_at = NOW()
    WHERE slug = ${agent.slug}
  `;

  const runId = newId("pcrun");
  await sql`
    INSERT INTO paperclip_agent_runs (id, agent_slug, action_type, cost_cents, status, summary)
    VALUES (${runId}, ${agent.slug}, ${payload.action}, ${payload.costCents}, ${runStatus}, ${payload.summary})
  `;

  await writeAuditEvent(sql, {
    eventType: "PAPERCLIP_WEBHOOK_ACCEPTED",
    severity: "INFO",
    tenantId: null,
    actorUserId: null,
    ip: null,
    metadata: {
      runId,
      agentSlug: agent.slug,
      action: payload.action,
      costCents: payload.costCents,
      queuedApprovalId
    }
  });

  return NextResponse.json(
    {
      ok: true,
      runId,
      agentSlug: agent.slug,
      action: payload.action,
      queuedApprovalId,
      remainingAgentBudgetCents: Number(agent.monthly_budget_cents) - (Number(agent.month_spend_cents) + payload.costCents),
      remainingCompanyCapCents: Number(controls.hard_monthly_cap_cents) - (totalMonthSpendCents + payload.costCents)
    },
    { status: queuedApprovalId ? 201 : 200, headers: { "Cache-Control": "no-store" } }
  );
}
