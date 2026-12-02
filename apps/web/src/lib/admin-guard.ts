/**
 * CashCall v2 — Layer 2 & Layer 3 Super-Admin Authorization Guard
 *
 * Enforces defense-in-depth beyond Edge Middleware:
 *  1. Cryptographically verifies the __Host-cc_sid cookie directly.
 *  2. Confirms the email is in process.env.ADMIN_EMAIL_ALLOWLIST.
 *  3. Queries Neon Control Plane (public.auth_sessions + public.users) to assert:
 *     - Session row is active, unexpired, unrevoked, AND mfa_verified = TRUE.
 *     - User row is ACTIVE AND is_super_admin = TRUE.
 *  4. Fails closed (401/403) on any missing config, DB error, or claim mismatch,
 *     and writes an immutable control_audit_events entry on every unauthorized probe.
 *
 * Strictly Control Plane metadata ONLY: never touches tenant_* customer P&L/invoice silos.
 */
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { NextResponse, type NextRequest } from "next/server";
import {
  SESSION_COOKIE,
  isEmailAllowlistedForAdmin,
  readCookie,
  verifySession,
  type SessionClaims
} from "./auth-core";
import {
  clientIp,
  getControlDb,
  getSessionSecret,
  sha256Hex,
  writeAuditEvent,
  type Sql
} from "./server-auth";

export interface VerifiedSuperAdmin {
  readonly session: SessionClaims;
  readonly sql: Sql;
  readonly ip: string | null;
}

async function verifySuperAdminCore(
  cookieHeader: string | null,
  ip: string | null
): Promise<
  | { ok: true; admin: VerifiedSuperAdmin }
  | { ok: false; status: 401 | 403 | 503; error: string; message: string }
> {
  const secret = getSessionSecret();
  const sql = getControlDb();
  if (!secret || !sql) {
    return {
      ok: false,
      status: 503,
      error: "AUTH_NOT_CONFIGURED",
      message: "Super-admin authentication is not configured on this server"
    };
  }

  const claims = await verifySession(readCookie(cookieHeader, SESSION_COOKIE), secret);
  if (!claims) {
    return { ok: false, status: 401, error: "UNAUTHENTICATED", message: "Sign in required" };
  }

  const allowlisted = isEmailAllowlistedForAdmin(claims.email, process.env["ADMIN_EMAIL_ALLOWLIST"]);
  if (!claims.isSuperAdmin || !allowlisted) {
    await writeAuditEvent(sql, {
      eventType: "ADMIN_ACCESS_DENIED",
      severity: "CRITICAL",
      tenantId: claims.tenantId,
      actorUserId: claims.uid,
      ip,
      metadata: {
        email: claims.email,
        reason: !allowlisted ? "email_not_allowlisted" : "missing_super_admin_claim"
      }
    });
    return {
      ok: false,
      status: 403,
      error: "SUPER_ADMIN_REQUIRED",
      message: "Super-admin authorization required"
    };
  }

  try {
    const rows = (await sql`
      SELECT s.mfa_verified, u.is_super_admin, u.status AS user_status
      FROM auth_sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_sha256 = ${sha256Hex(claims.sid)}
        AND s.user_id = ${claims.uid}
        AND s.revoked_at IS NULL
        AND s.expires_at > NOW()
      LIMIT 1
    `) as Array<{ mfa_verified: boolean; is_super_admin: boolean; user_status: string }>;

    const row = rows[0];
    if (!row || row.user_status !== "ACTIVE" || !row.is_super_admin || !row.mfa_verified) {
      await writeAuditEvent(sql, {
        eventType: "ADMIN_ACCESS_DENIED",
        severity: "CRITICAL",
        tenantId: claims.tenantId,
        actorUserId: claims.uid,
        ip,
        metadata: {
          email: claims.email,
          reason: !row
            ? "session_revoked_or_missing"
            : !row.mfa_verified
              ? "mfa_not_verified"
              : "db_is_super_admin_false"
        }
      });
      return {
        ok: false,
        status: 403,
        error: "SUPER_ADMIN_MFA_REQUIRED",
        message: "Verified super-admin session with TOTP MFA is required"
      };
    }

    return { ok: true, admin: { session: claims, sql, ip } };
  } catch {
    return {
      ok: false,
      status: 503,
      error: "ADMIN_AUTH_UNAVAILABLE",
      message: "Could not verify super-admin authorization"
    };
  }
}

export async function requireSuperAdminApi(
  req: NextRequest
): Promise<
  | { admin: VerifiedSuperAdmin; denied?: undefined }
  | { admin?: undefined; denied: NextResponse }
> {
  const ip = clientIp(req.headers);
  const res = await verifySuperAdminCore(req.headers.get("cookie"), ip);
  if (res.ok) return { admin: res.admin };
  const denied = NextResponse.json({ error: res.error, message: res.message }, { status: res.status });
  denied.headers.set("Cache-Control", "no-store");
  return { denied };
}

export async function requireSuperAdminPage(): Promise<VerifiedSuperAdmin> {
  const hdrs = await headers();
  const res = await verifySuperAdminCore(hdrs.get("cookie"), clientIp(hdrs));
  if (!res.ok) {
    redirect(res.status === 401 ? "/login?next=%2Fadmin" : "/dashboard");
  }
  return res.admin;
}
