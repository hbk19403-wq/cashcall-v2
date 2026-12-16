import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireSuperAdminApi } from "../../../../lib/admin-guard";
import { newId, sha256Hex, writeAuditEvent } from "../../../../lib/server-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const CreateInvitesSchema = z.object({
  emails: z.array(z.string().email().max(254)).min(1).max(50),
  intendedRole: z
    .enum([
      "OWNER",
      "CPA_ADVISOR",
      "CPA_READONLY",
      "LENDER_VIEWER",
      "MULTI_UNIT_DIRECTOR",
      "GM",
      "CHEF",
      "AP_CLERK",
      "VIEWER"
    ])
    .default("OWNER"),
  tenantId: z.string().min(3).max(80).nullable().optional(),
  expiresHours: z.number().int().min(1).max(720).default(72)
});

const RevokeInviteSchema = z.object({
  inviteId: z.string().min(3).max(80)
});

export async function GET(req: NextRequest): Promise<NextResponse> {
  const guard = await requireSuperAdminApi(req);
  if (guard.denied) return guard.denied;
  const { sql } = guard.admin;

  try {
    const rows = (await sql`
      SELECT
        i.id,
        i.email,
        i.intended_role,
        i.tenant_id,
        t.display_name AS tenant_name,
        i.single_use,
        i.expires_at,
        i.consumed_at,
        i.created_at,
        u.email AS created_by_email
      FROM invite_tokens i
      LEFT JOIN tenants t ON t.id = i.tenant_id
      LEFT JOIN users u ON u.id = i.created_by_user_id
      ORDER BY i.created_at DESC
      LIMIT 200
    `) as Array<{
      id: string;
      email: string;
      intended_role: string;
      tenant_id: string | null;
      tenant_name: string | null;
      single_use: boolean;
      expires_at: string;
      consumed_at: string | null;
      created_at: string;
      created_by_email: string | null;
    }>;

    const now = Date.now();
    const invites = rows.map((r) => {
      const status = r.consumed_at
        ? "SIGNED_UP"
        : new Date(r.expires_at).getTime() <= now
          ? "EXPIRED_OR_REVOKED"
          : "INVITED";
      return { ...r, funnelStatus: status };
    });

    const res = NextResponse.json({ invites });
    res.headers.set("Cache-Control", "no-store");
    return res;
  } catch {
    return NextResponse.json({ error: "INVITES_QUERY_FAILED" }, { status: 503 });
  }
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const guard = await requireSuperAdminApi(req);
  if (guard.denied) return guard.denied;
  const { session, sql, ip } = guard.admin;

  const parsed = CreateInvitesSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_INVITE_PAYLOAD" }, { status: 400 });
  }

  const origin = req.nextUrl.origin;
  const minted: Array<{ id: string; email: string; magicLink: string; expiresAt: string }> = [];

  try {
    for (const rawEmail of parsed.data.emails) {
      const email = rawEmail.trim().toLowerCase();
      // 256-bit CSPRNG opaque token (AUD-005); only SHA-256 hash stored in Postgres
      const plainToken = crypto.randomBytes(32).toString("base64url");
      const tokenHash = sha256Hex(plainToken);
      const id = newId("inv");
      const expiresAt = new Date(Date.now() + parsed.data.expiresHours * 3600 * 1000).toISOString();

      await sql`
        INSERT INTO invite_tokens (
          id, tenant_id, email, intended_role, token_sha256, single_use, created_by_user_id, expires_at
        )
        VALUES (
          ${id}, ${parsed.data.tenantId ?? null}, ${email}, ${parsed.data.intendedRole},
          ${tokenHash}, TRUE, ${session.uid}, ${expiresAt}::timestamptz
        )
      `;

      minted.push({
        id,
        email,
        magicLink: `${origin}/invite/${plainToken}`,
        expiresAt
      });
    }

    await writeAuditEvent(sql, {
      eventType: "ADMIN_INVITES_MINTED",
      severity: "INFO",
      tenantId: parsed.data.tenantId ?? null,
      actorUserId: session.uid,
      ip,
      metadata: {
        actorEmail: session.email,
        count: minted.length,
        intendedRole: parsed.data.intendedRole,
        emails: minted.map((m) => m.email)
      }
    });

    const res = NextResponse.json({ created: minted }, { status: 201 });
    res.headers.set("Cache-Control", "no-store");
    return res;
  } catch {
    return NextResponse.json({ error: "INVITE_CREATION_FAILED" }, { status: 503 });
  }
}

export async function DELETE(req: NextRequest): Promise<NextResponse> {
  const guard = await requireSuperAdminApi(req);
  if (guard.denied) return guard.denied;
  const { session, sql, ip } = guard.admin;

  const parsed = RevokeInviteSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_PAYLOAD" }, { status: 400 });
  }

  try {
    const updated = (await sql`
      UPDATE invite_tokens
      SET expires_at = NOW() - INTERVAL '1 second'
      WHERE id = ${parsed.data.inviteId} AND consumed_at IS NULL
      RETURNING id, email
    `) as Array<{ id: string; email: string }>;

    if (updated.length === 0) {
      return NextResponse.json({ error: "INVITE_NOT_FOUND_OR_USED" }, { status: 404 });
    }

    await writeAuditEvent(sql, {
      eventType: "ADMIN_INVITE_REVOKED",
      severity: "WARN",
      actorUserId: session.uid,
      ip,
      metadata: { actorEmail: session.email, inviteId: parsed.data.inviteId, email: updated[0]?.email }
    });

    const res = NextResponse.json({ revoked: true, inviteId: parsed.data.inviteId });
    res.headers.set("Cache-Control", "no-store");
    return res;
  } catch {
    return NextResponse.json({ error: "INVITE_REVOKE_FAILED" }, { status: 503 });
  }
}
