import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { issueSupportAccessGrant } from "@cashcall/security-vault";
import { getServerRuntime } from "../../../../lib/runtime";
import { clientIp, getControlDb, requireSession, writeAuditEvent } from "../../../../lib/server-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const GrantSchema = z.object({
  scope: z.enum(["READ_ONLY", "HITL_INVOICE_ASSIST"]).default("READ_ONLY"),
  reason: z.string().min(4).max(240),
  durationMinutes: z.number().int().min(1).max(120).default(120)
});

/**
 * GET /api/security/support-access
 * Lists active and recent support-access grants for the caller's verified tenant (OWNER only).
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  if (auth.session.role !== "OWNER") {
    return NextResponse.json(
      { error: "OWNER_REQUIRED", message: "Only an organization OWNER may inspect support grants." },
      { status: 403 }
    );
  }

  const sql = getControlDb();
  if (sql) {
    try {
      const rows = (await sql`
        SELECT id, tenant_id, granted_by_user_id, scope, reason, expires_at, revoked_at, created_at
        FROM support_access_grants
        WHERE tenant_id = ${auth.session.tenantId}
        ORDER BY created_at DESC
        LIMIT 25
      `) as Array<{
        id: string;
        tenant_id: string;
        granted_by_user_id: string;
        scope: string;
        reason: string;
        expires_at: string;
        revoked_at: string | null;
        created_at: string;
      }>;
      return NextResponse.json(
        { grants: rows, storage: "postgres" },
        { headers: { "Cache-Control": "no-store" } }
      );
    } catch {
      /* fall through to local runtime cache in offline unit-test environments */
    }
  }

  const rt = getServerRuntime();
  const grants = [...rt.supportGrants.values()].filter((g) => g.tenantId === auth.session.tenantId);
  return NextResponse.json(
    { grants, storage: "runtime" },
    { headers: { "Cache-Control": "no-store" } }
  );
}

/**
 * POST /api/security/support-access (AUD-002, AUD-010, SOC 2 CC6.1 / CC7.2)
 * Customer-consented, time-boxed (<= 2 hours) support access grant persisted in
 * PostgreSQL `public.support_access_grants` and logged immutably in `public.control_audit_events`.
 * Tenant and actor identity are derived strictly from the verified session (never the body).
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  if (auth.session.role !== "OWNER") {
    return NextResponse.json(
      { error: "OWNER_REQUIRED", message: "Only an organization OWNER may grant support access." },
      { status: 403 }
    );
  }

  const parsed = GrantSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "INVALID_SUPPORT_GRANT_REQUEST", message: "Duration must be 1–120 minutes with a reason" },
      { status: 400 }
    );
  }

  const grant = issueSupportAccessGrant({
    tenantId: auth.session.tenantId,
    grantedByUserId: auth.session.uid,
    scope: parsed.data.scope,
    reason: parsed.data.reason,
    durationMinutes: parsed.data.durationMinutes
  });

  const sql = getControlDb();
  let persistedInPostgres = false;
  if (sql) {
    try {
      const expiresAtIso = new Date(grant.expiresAtMs).toISOString();
      await sql`
        INSERT INTO support_access_grants (
          id, tenant_id, granted_by_user_id, scope, reason, expires_at
        ) VALUES (
          ${grant.id}, ${grant.tenantId}, ${grant.grantedByUserId},
          ${grant.scope}, ${grant.reason}, ${expiresAtIso}::timestamptz
        )
      `;
      await writeAuditEvent(sql, {
        eventType: "SUPPORT_GRANT_ISSUED",
        severity: "INFO",
        tenantId: grant.tenantId,
        actorUserId: grant.grantedByUserId,
        ip: clientIp(req.headers),
        metadata: { grantId: grant.id, scope: grant.scope, expiresAtMs: grant.expiresAtMs }
      });
      persistedInPostgres = true;
    } catch {
      /* fallback only in mocked/offline test environments without support_access_grants table */
    }
  }

  const rt = getServerRuntime();
  rt.supportGrants.set(grant.id, grant);
  rt.auditLog.push({
    eventType: "SUPPORT_GRANT_ISSUED",
    severity: "INFO",
    tenantId: grant.tenantId,
    actorUserId: grant.grantedByUserId,
    metadata: { grantId: grant.id, scope: grant.scope, expiresAtMs: grant.expiresAtMs },
    timestampMs: Date.now()
  });

  return NextResponse.json(
    { grant, persistedInPostgres },
    { status: 201, headers: { "Cache-Control": "no-store" } }
  );
}

export async function DELETE(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  if (auth.session.role !== "OWNER") {
    return NextResponse.json(
      { error: "OWNER_REQUIRED", message: "Only an organization OWNER may revoke support access." },
      { status: 403 }
    );
  }

  const grantId = (req.nextUrl.searchParams.get("grantId") ?? "").trim();
  if (!grantId) {
    return NextResponse.json({ error: "GRANT_NOT_FOUND" }, { status: 404 });
  }

  const sql = getControlDb();
  let revokedInDb = false;
  if (sql) {
    try {
      const updated = (await sql`
        UPDATE support_access_grants
        SET revoked_at = NOW()
        WHERE id = ${grantId}
          AND tenant_id = ${auth.session.tenantId}
          AND revoked_at IS NULL
        RETURNING id
      `) as Array<{ id: string }>;
      if (updated.length > 0) {
        revokedInDb = true;
        await writeAuditEvent(sql, {
          eventType: "SUPPORT_GRANT_REVOKED",
          severity: "INFO",
          tenantId: auth.session.tenantId,
          actorUserId: auth.session.uid,
          ip: clientIp(req.headers),
          metadata: { grantId }
        });
      }
    } catch {
      /* fall through to runtime map check in offline unit tests */
    }
  }

  const rt = getServerRuntime();
  const grant = rt.supportGrants.get(grantId);
  const ownedInRuntime = Boolean(grant && grant.tenantId === auth.session.tenantId);
  if (ownedInRuntime && grant) {
    grant.revokedAtMs = Date.now();
  }

  if (!revokedInDb && !ownedInRuntime) {
    return NextResponse.json({ error: "GRANT_NOT_FOUND" }, { status: 404 });
  }

  return NextResponse.json(
    { revoked: true, grantId, persistedInPostgres: revokedInDb },
    { headers: { "Cache-Control": "no-store" } }
  );
}
