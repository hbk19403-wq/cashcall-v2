import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { verifyPassword } from "@cashcall/security-vault";
import {
  SESSION_TTL_SECONDS,
  buildSessionCookie,
  isEmailAllowlistedForAdmin,
  signSession,
  verifyTotp,
  type SessionRole
} from "../../../../lib/auth-core";
import {
  clientIp,
  decryptTotpSecret,
  getControlDb,
  getSessionSecret,
  newId,
  sha256Hex,
  writeAuditEvent
} from "../../../../lib/server-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const LoginSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(1).max(1024),
  totpCode: z.string().max(12).optional()
});

const MAX_FAILURES_PER_15_MIN = 8;
// A real scrypt hash of a random value: verifying against it costs the same as a real check,
// so "no such user" and "wrong password" take the same time.
const DUMMY_HASH = `scrypt$16384$8$1$${"00".repeat(16)}$${"00".repeat(64)}`;

function deny(status: number, error: string, message?: string): NextResponse {
  const res = NextResponse.json(message ? { error, message } : { error }, { status });
  res.headers.set("Cache-Control", "no-store");
  return res;
}

/**
 * POST /api/auth/login
 * Password (scrypt) + per-user TOTP against the control-plane database. On success a session row
 * is stored and a signed, expiring, HttpOnly __Host- cookie is issued.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const secret = getSessionSecret();
  const sql = getControlDb();
  if (!secret || !sql) return deny(503, "AUTH_NOT_CONFIGURED", "Sign-in is not configured on this server");

  const parsed = LoginSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return deny(400, "INVALID_PAYLOAD");
  const email = parsed.data.email.trim().toLowerCase();
  const ip = clientIp(req.headers);

  try {
    const recent = (await sql`
      SELECT count(*)::int AS n FROM control_audit_events
      WHERE event_type = 'LOGIN_FAILED' AND metadata_json->>'email' = ${email}
        AND created_at > NOW() - INTERVAL '15 minutes'
    `) as Array<{ n: number }>;
    if ((recent[0]?.n ?? 0) >= MAX_FAILURES_PER_15_MIN) {
      return deny(429, "TOO_MANY_ATTEMPTS", "Too many failed sign-in attempts. Try again in 15 minutes.");
    }

    const users = (await sql`
      SELECT id, email, password_hash, mfa_required, is_super_admin
      FROM users WHERE lower(email) = ${email} AND status = 'ACTIVE' LIMIT 1
    `) as Array<{ id: string; email: string; password_hash: string; mfa_required: boolean; is_super_admin: boolean }>;
    const user = users[0];
    const passwordOk = verifyPassword(parsed.data.password, user?.password_hash ?? DUMMY_HASH);
    if (!user || !passwordOk) {
      await writeAuditEvent(sql, { eventType: "LOGIN_FAILED", severity: "WARN", ip, metadata: { email, reason: "credentials" } });
      return deny(401, "INVALID_CREDENTIALS");
    }

    const memberships = (await sql`
      SELECT m.role, m.allowed_location_ids, t.id AS tenant_id, t.slug
      FROM tenant_memberships m JOIN tenants t ON t.id = m.tenant_id
      WHERE m.user_id = ${user.id} AND m.status = 'ACTIVE' AND t.status IN ('ACTIVE', 'TRIAL')
      ORDER BY m.created_at ASC LIMIT 1
    `) as Array<{ role: SessionRole; allowed_location_ids: string[] | null; tenant_id: string; slug: string }>;
    const membership = memberships[0];
    if (!membership) {
      await writeAuditEvent(sql, { eventType: "LOGIN_FAILED", severity: "WARN", actorUserId: user.id, ip, metadata: { email, reason: "no_active_tenant" } });
      return deny(403, "NO_ACTIVE_TENANT", "This account is not an active member of any restaurant group");
    }

    // Second factor: always for owners, super-admins, and anyone flagged mfa_required.
    let mfaVerified = false;
    if (user.mfa_required || user.is_super_admin || membership.role === "OWNER") {
      const factors = (await sql`
        SELECT id, encode(encrypted_secret, 'hex') AS ct, encode(secret_iv, 'hex') AS iv,
               encode(secret_auth_tag, 'hex') AS tag,
               (last_used_at IS NOT NULL AND last_used_at > NOW() - INTERVAL '30 seconds') AS just_used
        FROM user_mfa_factors WHERE user_id = ${user.id} AND factor_type = 'TOTP'
        ORDER BY created_at DESC LIMIT 1
      `) as Array<{ id: string; ct: string; iv: string; tag: string; just_used: boolean }>;
      const factor = factors[0];
      const totpSecret = factor ? decryptTotpSecret(factor.ct, factor.iv, factor.tag, secret) : null;
      if (!factor || !totpSecret) {
        return deny(403, "MFA_NOT_ENROLLED", "This account has no authenticator set up. Contact the account owner.");
      }
      if (!parsed.data.totpCode) return deny(401, "MFA_REQUIRED", "Enter the 6-digit code from your authenticator app");
      const codeOk = !factor.just_used && (await verifyTotp(parsed.data.totpCode.trim(), totpSecret));
      if (!codeOk) {
        await writeAuditEvent(sql, { eventType: "LOGIN_FAILED", severity: "WARN", tenantId: membership.tenant_id, actorUserId: user.id, ip, metadata: { email, reason: "mfa" } });
        return deny(401, "INVALID_MFA_CODE", "That code is not valid. Wait for a new code and try again.");
      }
      await sql`
        UPDATE user_mfa_factors SET last_used_at = NOW(), verified_at = COALESCE(verified_at, NOW()) WHERE id = ${factor.id}
      `;
      mfaVerified = true;
    }

    const sid = crypto.randomBytes(32).toString("base64url");
    const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
    await sql`
      INSERT INTO auth_sessions (id, user_id, tenant_id, bound_host, token_sha256, mfa_verified, ip_address, user_agent, expires_at)
      VALUES (${newId("ses")}, ${user.id}, ${membership.tenant_id}, ${(req.headers.get("host") ?? "").toLowerCase().slice(0, 255)},
              ${sha256Hex(sid)}, ${mfaVerified}, ${ip}::inet, ${(req.headers.get("user-agent") ?? "").slice(0, 400)},
              to_timestamp(${exp}))
    `;
    const grantSuperAdmin =
      user.is_super_admin === true &&
      mfaVerified === true &&
      isEmailAllowlistedForAdmin(user.email, process.env["ADMIN_EMAIL_ALLOWLIST"]);

    const token = await signSession(
      {
        sid,
        uid: user.id,
        email: user.email,
        role: membership.role,
        tenantId: membership.tenant_id,
        tenantSlug: membership.slug,
        locations: membership.allowed_location_ids ?? [],
        ...(grantSuperAdmin ? { isSuperAdmin: true } : {}),
        exp
      },
      secret
    );
    await writeAuditEvent(sql, { eventType: "LOGIN_SUCCEEDED", severity: "INFO", tenantId: membership.tenant_id, actorUserId: user.id, ip, metadata: { email, isSuperAdmin: grantSuperAdmin } });

    const isMobileClient = req.headers.get("x-cc-client") === "mobile";
    const body = isMobileClient
      ? {
          authenticated: true,
          userId: user.id,
          email: user.email,
          tenantSlug: membership.slug,
          role: membership.role,
          locations: membership.allowed_location_ids ?? [],
          isSuperAdmin: grantSuperAdmin,
          sessionToken: token,
          expiresAt: exp
        }
      : {
          authenticated: true,
          tenantSlug: membership.slug,
          role: membership.role,
          isSuperAdmin: grantSuperAdmin
        };

    const res = NextResponse.json(body);
    res.headers.set("Set-Cookie", buildSessionCookie(token));
    res.headers.set("Cache-Control", "no-store");
    return res;
  } catch {
    return deny(503, "AUTH_UNAVAILABLE", "Sign-in is temporarily unavailable");
  }
}
