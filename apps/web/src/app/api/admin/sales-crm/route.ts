import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireSuperAdminApi } from "../../../../lib/admin-guard";
import { newId, writeAuditEvent } from "../../../../lib/server-auth";
import {
  SALES_CRM_SEED_ACCOUNTS,
  VERIFIED_PUBLIC_CONTACTS,
  type SalesCrmStage
} from "../../../../lib/sales-crm-seed";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const VALID_STAGES = [
  "NOT_STARTED",
  "TOUCH_1_SENT",
  "TOUCH_2_SENT",
  "TOUCH_3_SENT",
  "REPLIED",
  "PILOT_TRIAL",
  "WON_PAYING",
  "CLOSED_LOST"
] as const;

const PatchCrmSchema = z.object({
  id: z.string().min(3).max(80),
  stage: z.enum(VALID_STAGES).optional(),
  notes: z.string().max(1000).optional(),
  nextFollowupAt: z.string().nullable().optional()
});

const CreateCrmSchema = z.object({
  batch: z.enum(["BATCH_1_CPA", "BATCH_1_GROUP", "BATCH_2_SOUTH_ASIAN"]).default("BATCH_1_GROUP"),
  segment: z.string().trim().min(2).max(80).default("Custom Prospect"),
  companyName: z.string().trim().min(2).max(140),
  websiteUrl: z.string().trim().url().max(240),
  geography: z.string().trim().min(2).max(120),
  stateCode: z.string().trim().min(2).max(4).default("US"),
  decisionMaker: z.string().trim().min(2).max(160),
  conceptsSummary: z.string().trim().max(240).default(""),
  estRooftops: z.coerce.number().int().min(1).max(500).default(3),
  notes: z.string().trim().max(1000).optional()
});

function computeAutoNextFollowupIso(stage: SalesCrmStage): string | null {
  const now = Date.now();
  const dayMs = 86_400_000;
  if (stage === "TOUCH_1_SENT") return new Date(now + 3 * dayMs).toISOString();
  if (stage === "TOUCH_2_SENT") return new Date(now + 4 * dayMs).toISOString();
  if (stage === "TOUCH_3_SENT") return new Date(now + 5 * dayMs).toISOString();
  if (stage === "REPLIED") return new Date(now + 2 * dayMs).toISOString();
  return null;
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  const guard = await requireSuperAdminApi(req);
  if (guard.denied) return guard.denied;
  const { sql } = guard.admin;

  try {
    // Idempotently ensure all 40 verified targets are seeded on first load
    const countRows = (await sql`SELECT count(*)::int AS cnt FROM admin_sales_crm_accounts`) as Array<{
      cnt: number;
    }>;
    if ((countRows[0]?.cnt ?? 0) < SALES_CRM_SEED_ACCOUNTS.length) {
      for (const a of SALES_CRM_SEED_ACCOUNTS) {
        const contact = VERIFIED_PUBLIC_CONTACTS[a.id];
        await sql`
          INSERT INTO admin_sales_crm_accounts (
            id, batch, segment, company_name, website_url, geography, state_code,
            decision_maker, concepts_summary, est_rooftops, target_url,
            email_subject, email_body, dm_body, public_email, contact_page_url, stage
          ) VALUES (
            ${a.id}, ${a.batch}, ${a.segment}, ${a.companyName}, ${a.websiteUrl},
            ${a.geography}, ${a.stateCode}, ${a.decisionMaker}, ${a.conceptsSummary},
            ${a.estRooftops}, ${a.targetUrl}, ${a.emailSubject}, ${a.emailBody},
            ${a.dmBody}, ${contact?.publicEmail ?? null}, ${contact?.contactPageUrl ?? a.websiteUrl},
            'NOT_STARTED'
          )
          ON CONFLICT (id) DO NOTHING
        `;
      }
    }

    const rawAccounts = (await sql`
      SELECT
        id, batch, segment, company_name, website_url, geography, state_code,
        decision_maker, concepts_summary, est_rooftops, target_url,
        email_subject, email_body, dm_body, public_email, contact_page_url, stage,
        last_touched_at, next_followup_at, notes, created_at, updated_at
      FROM admin_sales_crm_accounts
      ORDER BY
        CASE stage
          WHEN 'REPLIED' THEN 0
          WHEN 'PILOT_TRIAL' THEN 1
          WHEN 'TOUCH_1_SENT' THEN 2
          WHEN 'TOUCH_2_SENT' THEN 3
          WHEN 'TOUCH_3_SENT' THEN 4
          WHEN 'NOT_STARTED' THEN 5
          WHEN 'WON_PAYING' THEN 6
          ELSE 7
        END,
        est_rooftops DESC,
        company_name ASC
      LIMIT 300
    `) as Array<{
      id: string;
      batch: string;
      segment: string;
      company_name: string;
      website_url: string;
      geography: string;
      state_code: string;
      decision_maker: string;
      concepts_summary: string;
      est_rooftops: number;
      target_url: string;
      email_subject: string;
      email_body: string;
      dm_body: string;
      public_email: string | null;
      contact_page_url: string | null;
      stage: SalesCrmStage;
      last_touched_at: string | null;
      next_followup_at: string | null;
      notes: string | null;
      created_at: string;
      updated_at: string;
    }>;

    // Enrich any previously seeded rows with verified public contacts & polished founder@cashcall.io signature
    const accounts = rawAccounts.map((a) => {
      const contact = VERIFIED_PUBLIC_CONTACTS[a.id];
      const polishedBody = a.email_body
        .replace(
          "Best,\nCashCall Founding Team · https://cashcall.io/partners",
          "Best regards,\nSyam Ameya\nFounder & CEO | CashCall\nfounder@cashcall.io · https://cashcall.io/partners"
        )
        .replace(
          "Best,\nCashCall Founding Team · https://cashcall.io/audit-free",
          "Best regards,\nSyam Ameya\nFounder & CEO | CashCall\nfounder@cashcall.io · https://cashcall.io/audit-free"
        );
      return {
        ...a,
        email_body: polishedBody,
        public_email: a.public_email ?? contact?.publicEmail ?? null,
        contact_page_url: a.contact_page_url ?? contact?.contactPageUrl ?? a.website_url
      };
    });

    const nowMs = Date.now();
    const summary = {
      totalAccounts: accounts.length,
      totalAddressableRooftops: accounts.reduce((acc, a) => acc + Number(a.est_rooftops || 0), 0),
      contactedAccounts: accounts.filter((a) => a.stage !== "NOT_STARTED" && a.stage !== "CLOSED_LOST").length,
      followupsDue: accounts.filter(
        (a) =>
          a.next_followup_at &&
          new Date(a.next_followup_at).getTime() <= nowMs &&
          a.stage !== "WON_PAYING" &&
          a.stage !== "CLOSED_LOST"
      ).length,
      repliedOrPilot: accounts.filter((a) => a.stage === "REPLIED" || a.stage === "PILOT_TRIAL").length,
      wonRooftops: accounts
        .filter((a) => a.stage === "WON_PAYING")
        .reduce((acc, a) => acc + Number(a.est_rooftops || 0), 0)
    };

    const res = NextResponse.json({ summary, accounts });
    res.headers.set("Cache-Control", "no-store");
    return res;
  } catch {
    return NextResponse.json({ error: "SALES_CRM_LOAD_FAILED" }, { status: 503 });
  }
}

export async function PATCH(req: NextRequest): Promise<NextResponse> {
  const guard = await requireSuperAdminApi(req);
  if (guard.denied) return guard.denied;
  const { session, sql, ip } = guard.admin;

  const parsed = PatchCrmSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_CRM_UPDATE" }, { status: 400 });
  }

  const d = parsed.data;
  try {
    const existing = (await sql`
      SELECT id, company_name, stage, notes, next_followup_at
      FROM admin_sales_crm_accounts
      WHERE id = ${d.id}
      LIMIT 1
    `) as Array<{
      id: string;
      company_name: string;
      stage: SalesCrmStage;
      notes: string | null;
      next_followup_at: string | null;
    }>;
    const row = existing[0];
    if (!row) {
      return NextResponse.json({ error: "ACCOUNT_NOT_FOUND" }, { status: 404 });
    }

    const nextStage = d.stage ?? row.stage;
    const nextNotes = d.notes !== undefined ? d.notes : row.notes;
    const stageChanged = d.stage !== undefined && d.stage !== row.stage;
    const nextFollowup =
      d.nextFollowupAt !== undefined
        ? d.nextFollowupAt
        : stageChanged
          ? computeAutoNextFollowupIso(nextStage)
          : row.next_followup_at;

    await sql`
      UPDATE admin_sales_crm_accounts
      SET stage = ${nextStage},
          notes = ${nextNotes},
          last_touched_at = CASE WHEN ${stageChanged} THEN NOW() ELSE last_touched_at END,
          next_followup_at = ${nextFollowup}::timestamptz,
          updated_at = NOW()
      WHERE id = ${d.id}
    `;

    await writeAuditEvent(sql, {
      eventType: "ADMIN_SALES_CRM_UPDATED",
      severity: "INFO",
      actorUserId: session.uid,
      ip,
      metadata: {
        accountId: d.id,
        companyName: row.company_name,
        prevStage: row.stage,
        nextStage
      }
    });

    return NextResponse.json({ ok: true, id: d.id, stage: nextStage, nextFollowupAt: nextFollowup });
  } catch {
    return NextResponse.json({ error: "SALES_CRM_UPDATE_FAILED" }, { status: 503 });
  }
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const guard = await requireSuperAdminApi(req);
  if (guard.denied) return guard.denied;
  const { session, sql, ip } = guard.admin;

  const parsed = CreateCrmSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_PROSPECT_PAYLOAD" }, { status: 400 });
  }

  const d = parsed.data;
  const id = newId("crm");
  const isCpa = d.batch === "BATCH_1_CPA";
  const targetUrl = isCpa ? "https://cashcall.io/partners" : "https://cashcall.io/audit-free";
  const emailSubject = isCpa
    ? `$119/loc wholesale AP + ±$0.02 QBO sync for ${d.companyName}`
    : `Peer operator note — free 30-day vendor overcharge check for ${d.companyName}`;
  const emailBody = isCpa
    ? `Hi ${d.decisionMaker},\n\nWe operate 35+ restaurants and built CashCall (${targetUrl}) for automated broadliner invoice capture, price-creep alerts, and ±$0.02 QBO sync at $119/loc/mo CPA wholesale (isolated DB per client).\n\nOpen to a free 30-day pilot on 1–2 client stores?\n\nBest,\nCashCall Founding Team`
    : `Hi ${d.decisionMaker},\n\nFellow 35+ unit restaurant operator here — built CashCall (https://cashcall.io) to catch silent vendor price creep, post clean AP to QuickBooks (±$0.02), and text a 6:00 AM daily profit ($/day) brief.\n\nPreview the 30-sec sandbox (no login): https://cashcall.io/sandbox or run a free invoice audit: https://cashcall.io/audit-free\n\nBest,\nCashCall Founding Team`;
  const dmBody = `Hi ${d.decisionMaker} — fellow 35+ unit operator! Built CashCall for automated vendor overcharge alerts, ±$0.02 QBO sync & 6:00 AM daily profit briefs. Quick 30-sec sandbox: https://cashcall.io/sandbox (${targetUrl})`;

  try {
    await sql`
      INSERT INTO admin_sales_crm_accounts (
        id, batch, segment, company_name, website_url, geography, state_code,
        decision_maker, concepts_summary, est_rooftops, target_url,
        email_subject, email_body, dm_body, stage, notes
      ) VALUES (
        ${id}, ${d.batch}, ${d.segment}, ${d.companyName}, ${d.websiteUrl},
        ${d.geography}, ${d.stateCode.toUpperCase()}, ${d.decisionMaker},
        ${d.conceptsSummary}, ${d.estRooftops}, ${targetUrl},
        ${emailSubject}, ${emailBody}, ${dmBody}, 'NOT_STARTED', ${d.notes ?? null}
      )
    `;

    await writeAuditEvent(sql, {
      eventType: "ADMIN_SALES_CRM_CREATED",
      severity: "INFO",
      actorUserId: session.uid,
      ip,
      metadata: { accountId: id, companyName: d.companyName, estRooftops: d.estRooftops }
    });

    return NextResponse.json({ ok: true, id }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "SALES_CRM_CREATE_FAILED" }, { status: 503 });
  }
}
