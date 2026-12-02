import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { hashPassword } from "@cashcall/security-vault";
import { buildOtpAuthUri, generateTotpSecret, isEmailAllowlistedForAdmin } from "../../../../lib/auth-core";
import {
  clientIp,
  encryptTotpSecret,
  getControlDb,
  getSessionSecret,
  newId,
  secretsEqual,
  writeAuditEvent
} from "../../../../lib/server-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const SetupSchema = z.object({
  setupToken: z.string().min(1).max(512),
  email: z.string().email().max(254),
  fullName: z.string().min(2).max(120),
  password: z.string().min(1).max(1024)
});

function deny(status: number, error: string, message?: string): NextResponse {
  const res = NextResponse.json(message ? { error, message } : { error }, { status });
  res.headers.set("Cache-Control", "no-store");
  return res;
}

/**
 * POST /api/auth/setup — creates the FIRST owner account, once.
 * Works only when (a) SETUP_TOKEN is set on the server and matches, and (b) no user exists yet.
 * The owner chooses their own password here; the response shows the authenticator secret one time.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const secret = getSessionSecret();
  const sql = getControlDb();
  const setupToken = process.env["SETUP_TOKEN"];
  if (!secret || !sql || !setupToken || setupToken.length < 24) {
    return deny(503, "SETUP_NOT_ENABLED", "First-time setup is not enabled on this server");
  }
  const parsed = SetupSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return deny(400, "INVALID_PAYLOAD");
  const ip = clientIp(req.headers);
  if (!secretsEqual(parsed.data.setupToken, setupToken)) {
    await writeAuditEvent(sql, { eventType: "SETUP_REJECTED", severity: "CRITICAL", ip, metadata: { reason: "bad_token" } });
    return deny(403, "INVALID_SETUP_TOKEN");
  }

  try {
    const existing = (await sql`SELECT count(*)::int AS n FROM users`) as Array<{ n: number }>;
    if ((existing[0]?.n ?? 1) > 0) return deny(409, "SETUP_ALREADY_COMPLETED", "An account already exists. Sign in instead.");

    const tenants = (await sql`
      SELECT id, slug FROM tenants WHERE status IN ('ACTIVE', 'TRIAL') ORDER BY created_at ASC LIMIT 1
    `) as Array<{ id: string; slug: string }>;
    const tenant = tenants[0];
    if (!tenant) return deny(409, "NO_TENANT", "No restaurant group exists to attach the owner to");

    let passwordHash: string;
    try {
      passwordHash = hashPassword(parsed.data.password);
    } catch {
      return deny(400, "WEAK_PASSWORD_REJECTED", "Use at least 12 characters and avoid common passwords");
    }

    const email = parsed.data.email.trim().toLowerCase();
    const isSuperAdmin = isEmailAllowlistedForAdmin(email, process.env["ADMIN_EMAIL_ALLOWLIST"]);
    const userId = newId("usr");
    const totpSecret = generateTotpSecret();
    const sealed = encryptTotpSecret(totpSecret, secret);

    await sql`
      INSERT INTO users (id, email, password_hash, full_name, is_super_admin, mfa_required)
      VALUES (${userId}, ${email}, ${passwordHash}, ${parsed.data.fullName.trim()}, ${isSuperAdmin}, TRUE)
    `;
    await sql`
      INSERT INTO tenant_memberships (id, tenant_id, user_id, role, status)
      VALUES (${newId("mem")}, ${tenant.id}, ${userId}, 'OWNER', 'ACTIVE')
    `;
    await sql`
      INSERT INTO user_mfa_factors (id, user_id, factor_type, encrypted_secret, secret_iv, secret_auth_tag, friendly_name)
      VALUES (${newId("mfa")}, ${userId}, 'TOTP', decode(${sealed.ctHex}, 'hex'), decode(${sealed.ivHex}, 'hex'),
              decode(${sealed.tagHex}, 'hex'), 'Authenticator app')
    `;
    await writeAuditEvent(sql, { eventType: "OWNER_ACCOUNT_CREATED", severity: "CRITICAL", tenantId: tenant.id, actorUserId: userId, ip, metadata: { email } });

    return NextResponse.json(
      { created: true, email, tenantSlug: tenant.slug, totpSecret, otpauthUri: buildOtpAuthUri(email, totpSecret) },
      { status: 201, headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return deny(503, "SETUP_FAILED", "Setup could not be completed. Nothing was signed in.");
  }
}
