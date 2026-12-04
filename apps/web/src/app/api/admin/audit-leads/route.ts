import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { formatMillicentsToUsd } from "@cashcall/domain-money";
import { requireSuperAdminApi } from "../../../../lib/admin-guard";
import { newId, sha256Hex, writeAuditEvent } from "../../../../lib/server-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const PatchLeadSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("SET_STATUS"),
    leadId: z.string().min(3).max(80),
    status: z.enum(["NEW", "CONTACTED", "CONVERTED_TRIAL", "ARCHIVED"])
  }),
  z.object({
    action: z.literal("MINT_TRIAL_INVITE"),
    leadId: z.string().min(3).max(80),
    trialDays: z.number().int().min(7).max(90).default(30),
    expiresHours: z.number().int().min(1).max(168).default(72)
  })
]);

async function sendAuditFollowUpInviteEmail(params: {
  to: string;
  restaurantName: string;
  recoverableAnnualFormatted: string;
  inviteUrl: string;
  trialDays: number;
  expiresHours: number;
}): Promise<{ sent: boolean }> {
  const apiKey = process.env["RESEND_API_KEY"];
  if (!apiKey) return { sent: false };
  const from = process.env["RESEND_FROM_EMAIL"] || "CashCall Onboarding <onboarding@cashcall.io>";
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        from,
        to: [params.to],
        reply_to: "founder@cashcall.io",
        subject: `Your CashCall ${params.trialDays}-Day Trial Invite (${params.recoverableAnnualFormatted}/yr Audit) — ${params.restaurantName}`,
        html: `
          <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#0f172a;">
            <div style="font-weight:800;font-size:20px;color:#059669;margin-bottom:12px;">⚡ CashCall</div>
            <h1 style="font-size:22px;margin:0 0 12px 0;">Start Recovering ${params.recoverableAnnualFormatted}/yr</h1>
            <p style="line-height:1.6;color:#334155;">
              Based on your Overcharge Audit for <strong>${params.restaurantName}</strong>, we spun up your private
              isolated CashCall workspace with <strong>${params.trialDays} days of full Pro access</strong>
              ($0.00 due today · cancel anytime in 1 click).
            </p>
            <p style="margin:24px 0;">
              <a href="${params.inviteUrl}" style="display:inline-block;background:#059669;color:#ffffff;font-weight:700;padding:12px 22px;border-radius:10px;text-decoration:none;">
                Activate My ${params.trialDays}-Day Free Trial →
              </a>
            </p>
            <p style="font-size:12px;color:#64748b;">
              Single-use invite link expires in ${params.expiresHours} hours.
            </p>
          </div>
        `
      })
    });
    return { sent: res.ok };
  } catch {
    return { sent: false };
  }
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  const guard = await requireSuperAdminApi(req);
  if (guard.denied) return guard.denied;
  const { sql } = guard.admin;

  try {
    const rawRows = (await sql`
      SELECT
        id, work_email, restaurant_name, phone_e164, location_count,
        source_mode, files_analyzed, extraction_mode, detected_vendors_json,
        total_spend_analyzed_millicents::text AS total_spend_mc,
        avoidable_surcharges_annual_mc::text AS surcharges_mc,
        price_creep_annual_mc::text AS creep_mc,
        gpo_rebate_annual_mc::text AS gpo_mc,
        total_recoverable_annual_mc::text AS recoverable_mc,
        status, created_at
      FROM plg_overcharge_audit_leads
      ORDER BY
        CASE status WHEN 'NEW' THEN 0 WHEN 'CONTACTED' THEN 1 WHEN 'CONVERTED_TRIAL' THEN 2 ELSE 3 END,
        created_at DESC
      LIMIT 150
    `) as Array<{
      id: string;
      work_email: string;
      restaurant_name: string | null;
      phone_e164: string | null;
      location_count: number;
      source_mode: string;
      files_analyzed: number;
      extraction_mode: string;
      detected_vendors_json: string[];
      total_spend_mc: string;
      surcharges_mc: string;
      creep_mc: string;
      gpo_mc: string;
      recoverable_mc: string;
      status: string;
      created_at: string;
    }>;

    const leads = rawRows.map((r) => ({
      id: r.id,
      work_email: r.work_email,
      restaurant_name: r.restaurant_name ?? "Restaurant Prospect",
      phone_e164: r.phone_e164,
      location_count: r.location_count,
      source_mode: r.source_mode,
      files_analyzed: r.files_analyzed,
      extraction_mode: r.extraction_mode,
      detected_vendors: Array.isArray(r.detected_vendors_json) ? r.detected_vendors_json : [],
      totalSpendFormatted: formatMillicentsToUsd(BigInt(r.total_spend_mc || "0")),
      surchargesAnnualFormatted: formatMillicentsToUsd(BigInt(r.surcharges_mc || "0")),
      priceCreepAnnualFormatted: formatMillicentsToUsd(BigInt(r.creep_mc || "0")),
      totalRecoverableAnnualFormatted: formatMillicentsToUsd(BigInt(r.recoverable_mc || "0")),
      status: r.status,
      created_at: r.created_at
    }));

    const res = NextResponse.json({ leads });
    res.headers.set("Cache-Control", "no-store");
    return res;
  } catch {
    return NextResponse.json({ leads: [] }, { headers: { "Cache-Control": "no-store" } });
  }
}

export async function PATCH(req: NextRequest): Promise<NextResponse> {
  const guard = await requireSuperAdminApi(req);
  if (guard.denied) return guard.denied;
  const { session, sql, ip } = guard.admin;

  const parsed = PatchLeadSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_PAYLOAD" }, { status: 400 });
  }

  const body = parsed.data;
  try {
    const rows = (await sql`
      SELECT id, work_email, restaurant_name, phone_e164, location_count,
             total_recoverable_annual_mc::text AS recoverable_mc
      FROM plg_overcharge_audit_leads
      WHERE id = ${body.leadId}
      LIMIT 1
    `) as Array<{
      id: string;
      work_email: string;
      restaurant_name: string | null;
      phone_e164: string | null;
      location_count: number;
      recoverable_mc: string;
    }>;

    const lead = rows[0];
    if (!lead) {
      return NextResponse.json({ error: "LEAD_NOT_FOUND" }, { status: 404 });
    }

    if (body.action === "SET_STATUS") {
      await sql`
        UPDATE plg_overcharge_audit_leads
        SET status = ${body.status}, updated_at = NOW()
        WHERE id = ${lead.id}
      `;
      await writeAuditEvent(sql, {
        eventType: "ADMIN_AUDIT_LEAD_UPDATED",
        severity: "INFO",
        actorUserId: session.uid,
        ip,
        metadata: { leadId: lead.id, email: lead.work_email, status: body.status }
      });
      return NextResponse.json({ ok: true, status: body.status });
    }

    // MINT_TRIAL_INVITE: create trial request record if helpful + mint single-use 256-bit invite token
    const plainToken = crypto.randomBytes(32).toString("base64url");
    const tokenHash = sha256Hex(plainToken);
    const inviteId = newId("inv");
    const expiresAt = new Date(Date.now() + body.expiresHours * 3600 * 1000).toISOString();
    const restName = lead.restaurant_name ?? "Restaurant Prospect";
    const recoverableFormatted = formatMillicentsToUsd(BigInt(lead.recoverable_mc || "0"));

    // Create a linked trial_access_requests row so /invite/[token] auto-provisions the restaurant name & location count!
    const trialReqId = newId("req");
    await sql`
      INSERT INTO trial_access_requests (
        id, full_name, work_email, phone_e164, restaurant_name,
        location_count, current_pos, current_payroll, status,
        invite_token_id, reviewed_by_user_id, reviewed_at
      ) VALUES (
        ${trialReqId}, ${restName}, ${lead.work_email.toLowerCase()}, ${lead.phone_e164},
        ${restName}, ${Math.max(1, lead.location_count)}, 'Toast', 'ADP', 'APPROVED',
        NULL, ${session.uid}, NOW()
      )
    `;

    await sql`
      INSERT INTO invite_tokens (
        id, tenant_id, email, intended_role, token_sha256, single_use,
        created_by_user_id, expires_at, trial_request_id, trial_days
      ) VALUES (
        ${inviteId}, NULL, ${lead.work_email.toLowerCase()}, 'OWNER', ${tokenHash}, TRUE,
        ${session.uid}, ${expiresAt}::timestamptz, ${trialReqId}, ${body.trialDays}
      )
    `;

    await sql`
      UPDATE trial_access_requests SET invite_token_id = ${inviteId} WHERE id = ${trialReqId}
    `;

    await sql`
      UPDATE plg_overcharge_audit_leads
      SET status = 'CONVERTED_TRIAL', updated_at = NOW()
      WHERE id = ${lead.id}
    `;

    const inviteUrl = `${req.nextUrl.origin}/invite/${plainToken}`;
    const emailDelivery = await sendAuditFollowUpInviteEmail({
      to: lead.work_email,
      restaurantName: restName,
      recoverableAnnualFormatted: recoverableFormatted,
      inviteUrl,
      trialDays: body.trialDays,
      expiresHours: body.expiresHours
    });

    await writeAuditEvent(sql, {
      eventType: "ADMIN_AUDIT_LEAD_INVITED",
      severity: "INFO",
      actorUserId: session.uid,
      ip,
      metadata: {
        leadId: lead.id,
        inviteId,
        email: lead.work_email,
        restaurantName: restName,
        emailSent: emailDelivery.sent
      }
    });

    return NextResponse.json(
      {
        ok: true,
        status: "CONVERTED_TRIAL",
        inviteId,
        inviteUrl,
        emailSent: emailDelivery.sent
      },
      { status: 201, headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json({ error: "AUDIT_LEAD_ACTION_FAILED" }, { status: 503 });
  }
}
