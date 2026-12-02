import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireSuperAdminApi } from "../../../../lib/admin-guard";
import { writeAuditEvent } from "../../../../lib/server-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const PatchUserSchema = z.object({
  userId: z.string().min(3).max(80),
  action: z.enum(["SUSPEND", "REACTIVATE", "REVOKE_SESSIONS", "RESET_MFA"]),
  reason: z.string().min(3).max(240)
});

export async function GET(req: NextRequest): Promise<NextResponse> {
  const guard = await requireSuperAdminApi(req);
  if (guard.denied) return guard.denied;
  const { sql } = guard.admin;

  try {
    const rows = (await sql`
      SELECT
        u.id,
        u.email,
        u.full_name,
        u.is_super_admin,
        u.mfa_required,
        u.mfa_enrolled_at,
        u.status,
        u.created_at,
        COALESCE(
          (
            SELECT json_agg(json_build_object(
              'tenantId', m.tenant_id,
              'tenantName', t.display_name,
              'role', m.role,
              'status', m.status,
              'locations', m.allowed_location_ids
            ))
            FROM tenant_memberships m
            JOIN tenants t ON t.id = m.tenant_id
            WHERE m.user_id = u.id
          ),
          '[]'::json
        ) AS memberships,
        (
          SELECT count(*)::int FROM auth_sessions s
          WHERE s.user_id = u.id AND s.revoked_at IS NULL AND s.expires_at > NOW()
        ) AS active_sessions
      FROM users u
      ORDER BY u.created_at DESC
      LIMIT 250
    `) as Array<Record<string, unknown>>;

    const res = NextResponse.json({ users: rows });
    res.headers.set("Cache-Control", "no-store");
    return res;
  } catch {
    return NextResponse.json({ error: "USERS_QUERY_FAILED" }, { status: 503 });
  }
}

export async function PATCH(req: NextRequest): Promise<NextResponse> {
  const guard = await requireSuperAdminApi(req);
  if (guard.denied) return guard.denied;
  const { session, sql, ip } = guard.admin;

  const parsed = PatchUserSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_PAYLOAD" }, { status: 400 });
  }

  const { userId, action, reason } = parsed.data;
  if (userId === session.uid && (action === "SUSPEND" || action === "RESET_MFA")) {
    return NextResponse.json({ error: "CANNOT_LOCK_OUT_SELF" }, { status: 400 });
  }

  try {
    const targetRows = (await sql`
      SELECT id, email, status, is_super_admin FROM users WHERE id = ${userId} LIMIT 1
    `) as Array<{ id: string; email: string; status: string; is_super_admin: boolean }>;
    const target = targetRows[0];
    if (!target) return NextResponse.json({ error: "USER_NOT_FOUND" }, { status: 404 });

    if (action === "SUSPEND") {
      await sql`UPDATE users SET status = 'LOCKED' WHERE id = ${userId}`;
      await sql`UPDATE auth_sessions SET revoked_at = NOW() WHERE user_id = ${userId} AND revoked_at IS NULL`;
    } else if (action === "REACTIVATE") {
      await sql`UPDATE users SET status = 'ACTIVE' WHERE id = ${userId}`;
    } else if (action === "REVOKE_SESSIONS") {
      await sql`UPDATE auth_sessions SET revoked_at = NOW() WHERE user_id = ${userId} AND revoked_at IS NULL`;
    } else if (action === "RESET_MFA") {
      await sql`DELETE FROM user_mfa_factors WHERE user_id = ${userId}`;
      await sql`UPDATE users SET mfa_enrolled_at = NULL WHERE id = ${userId}`;
      await sql`UPDATE auth_sessions SET revoked_at = NOW() WHERE user_id = ${userId} AND revoked_at IS NULL`;
    }

    await writeAuditEvent(sql, {
      eventType: `ADMIN_USER_${action}`,
      severity: "CRITICAL",
      actorUserId: session.uid,
      ip,
      metadata: {
        actorEmail: session.email,
        targetUserId: userId,
        targetEmail: target.email,
        beforeStatus: target.status,
        reason
      }
    });

    const res = NextResponse.json({ ok: true, userId, action });
    res.headers.set("Cache-Control", "no-store");
    return res;
  } catch {
    return NextResponse.json({ error: "USER_ACTION_FAILED" }, { status: 503 });
  }
}
