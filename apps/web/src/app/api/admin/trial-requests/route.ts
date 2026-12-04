import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireSuperAdminApi } from "../../../../lib/admin-guard";
import { newId, sha256Hex, writeAuditEvent } from "../../../../lib/server-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const ActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("APPROVE"),
    requestId: z.string().min(3).max(80),
    trialDays: z.number().int().min(7).max(90).default(30),
    expiresHours: z.number().int().min(1).max(168).default(72)
  }),
  z.object({
    action: z.literal("RESEND_INVITE"),
    requestId: z.string().min(3).max(80),
    trialDays: z.number().int().min(7).max(90).default(30),
    expiresHours: z.number().int().min(1).max(168).default(72)
  }),
  z.object({
    action: z.literal("REJECT"),
    requestId: z.string().min(3).max(80),
    reason: z.string().min(2).max(240).default("Not eligible for current beta cohort")
  })
]);

async function sendBrandedInviteEmail(params: {
  to: string;
  fullName: string;
  restaurantName: string;
  inviteUrl: string;
  trialDays: number;
  expiresHours: number;
}): Promise<{ sent: boolean; providerId?: string }> {
  const apiKey = process.env["RESEND_API_KEY"];
  if (!apiKey) return { sent: false };
  const from = process.env["RESEND_FROM_EMAIL"] || "CashCall Onboarding <onboarding@cashcall.io>";
  const html = `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#0f172a;">
      <div style="font-weight:800;font-size:20px;color:#059669;margin-bottom:12px;">⚡ CashCall</div>
      <h1 style="font-size:22px;margin:0 0 12px 0;">Your ${params.trialDays}-Day Full Access Trial Is Approved</h1>
      <p style="line-height:1.6;color:#334155;">Hi ${params.fullName},</p>
      <p style="line-height:1.6;color:#334155;">
        Your isolated CashCall workspace for <strong>${params.restaurantName}</strong> is ready.
        Activate your account below to unlock 100% of Pro features for <strong>${params.trialDays} days</strong>
        (POS &amp; Payroll sync, invoice OCR, price-creep alerts, and 6:00 AM daily profit briefs—no credit card required).
      </p>
      <p style="margin:24px 0;">
        <a href="${params.inviteUrl}" style="display:inline-block;background:#059669;color:#ffffff;font-weight:700;padding:12px 22px;border-radius:10px;text-decoration:none;">
          Activate My ${params.trialDays}-Day Trial →
        </a>
      </p>
      <p style="font-size:12px;color:#64748b;">
        This single-use invite link expires in ${params.expiresHours} hours. If you did not request CashCall access, ignore this email.
      </p>
    </div>
  `;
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
        reply_to: "support@cashcall.io",
        subject: `Your CashCall ${params.trialDays}-Day Full Trial Invite — ${params.restaurantName}`,
        html
      })
    });
    if (!res.ok) return { sent: false };
    const json = (await res.json().catch(() => ({}))) as { id?: string };
    return json.id ? { sent: true, providerId: json.id } : { sent: true };
  } catch {
    return { sent: false };
  }
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  const guard = await requireSuperAdminApi(req);
  if (guard.denied) return guard.denied;
  const { sql } = guard.admin;

  try {
    const rows = (await sql`
      SELECT
        r.id,
        r.full_name,
        r.work_email,
        r.phone_e164,
        r.restaurant_name,
        r.location_count,
        r.current_pos,
        r.current_payroll,
        r.status,
        r.invite_token_id,
        r.reviewed_at,
        r.rejection_reason,
        r.created_at,
        i.expires_at AS invite_expires_at,
        i.consumed_at AS invite_consumed_at,
        u.email AS reviewed_by_email
      FROM trial_access_requests r
      LEFT JOIN invite_tokens i ON i.id = r.invite_token_id
      LEFT JOIN users u ON u.id = r.reviewed_by_user_id
      ORDER BY
        CASE r.status WHEN 'PENDING' THEN 0 WHEN 'APPROVED' THEN 1 WHEN 'REDEEMED' THEN 2 ELSE 3 END,
        r.created_at DESC
      LIMIT 250
    `) as Array<Record<string, unknown>>;

    const res = NextResponse.json({ requests: rows });
    res.headers.set("Cache-Control", "no-store");
    return res;
  } catch {
    return NextResponse.json({ error: "TRIAL_REQUESTS_QUERY_FAILED" }, { status: 503 });
  }
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const guard = await requireSuperAdminApi(req);
  if (guard.denied) return guard.denied;
  const { session, sql, ip } = guard.admin;

  const parsed = ActionSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_PAYLOAD" }, { status: 400 });
  }

  const body = parsed.data;
  try {
    const reqRows = (await sql`
      SELECT id, full_name, work_email, phone_e164, restaurant_name, location_count,
             current_pos, current_payroll, status, invite_token_id
      FROM trial_access_requests
      WHERE id = ${body.requestId}
      LIMIT 1
    `) as Array<{
      id: string;
      full_name: string;
      work_email: string;
      phone_e164: string | null;
      restaurant_name: string;
      location_count: number;
      current_pos: string;
      current_payroll: string;
      status: string;
      invite_token_id: string | null;
    }>;

    const target = reqRows[0];
    if (!target) {
      return NextResponse.json({ error: "REQUEST_NOT_FOUND" }, { status: 404 });
    }

    if (body.action === "REJECT") {
      await sql`
        UPDATE trial_access_requests
        SET status = 'REJECTED',
            reviewed_by_user_id = ${session.uid},
            reviewed_at = NOW(),
            rejection_reason = ${body.reason},
            updated_at = NOW()
        WHERE id = ${target.id}
      `;
      await writeAuditEvent(sql, {
        eventType: "ADMIN_TRIAL_REJECTED",
        severity: "WARN",
        actorUserId: session.uid,
        ip,
        metadata: { actorEmail: session.email, requestId: target.id, workEmail: target.work_email, reason: body.reason }
      });
      return NextResponse.json({ ok: true, status: "REJECTED" }, { headers: { "Cache-Control": "no-store" } });
    }

    // APPROVE or RESEND_INVITE: revoke previous unconsumed token if any, then mint fresh 256-bit single-use token
    if (target.invite_token_id) {
      await sql`
        UPDATE invite_tokens
        SET expires_at = NOW() - INTERVAL '1 second'
        WHERE id = ${target.invite_token_id} AND consumed_at IS NULL
      `;
    }

    const plainToken = crypto.randomBytes(32).toString("base64url");
    const tokenHash = sha256Hex(plainToken);
    const inviteId = newId("inv");
    const expiresAt = new Date(Date.now() + body.expiresHours * 3600 * 1000).toISOString();

    await sql`
      INSERT INTO invite_tokens (
        id, tenant_id, email, intended_role, token_sha256, single_use,
        created_by_user_id, expires_at, trial_request_id, trial_days
      ) VALUES (
        ${inviteId}, NULL, ${target.work_email.toLowerCase()}, 'OWNER', ${tokenHash}, TRUE,
        ${session.uid}, ${expiresAt}::timestamptz, ${target.id}, ${body.trialDays}
      )
    `;

    await sql`
      UPDATE trial_access_requests
      SET status = 'APPROVED',
          invite_token_id = ${inviteId},
          reviewed_by_user_id = ${session.uid},
          reviewed_at = NOW(),
          rejection_reason = NULL,
          updated_at = NOW()
      WHERE id = ${target.id}
    `;

    const inviteUrl = `${req.nextUrl.origin}/invite/${plainToken}`;
    const emailDelivery = await sendBrandedInviteEmail({
      to: target.work_email,
      fullName: target.full_name,
      restaurantName: target.restaurant_name,
      inviteUrl,
      trialDays: body.trialDays,
      expiresHours: body.expiresHours
    });

    await writeAuditEvent(sql, {
      eventType: body.action === "APPROVE" ? "ADMIN_TRIAL_APPROVED" : "ADMIN_TRIAL_INVITE_RESENT",
      severity: "INFO",
      actorUserId: session.uid,
      ip,
      metadata: {
        actorEmail: session.email,
        requestId: target.id,
        inviteId,
        workEmail: target.work_email,
        restaurantName: target.restaurant_name,
        trialDays: body.trialDays,
        emailSent: emailDelivery.sent
      }
    });

    return NextResponse.json(
      {
        ok: true,
        status: "APPROVED",
        inviteId,
        inviteUrl,
        expiresAt,
        emailSent: emailDelivery.sent
      },
      { status: 201, headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json({ error: "TRIAL_ACTION_FAILED" }, { status: 503 });
  }
}
