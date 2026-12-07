/**
 * Server-only authentication helpers (Node runtime route handlers and server components).
 * Users, memberships, TOTP factors and sessions live in the control-plane database.
 */
import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { neon } from "@neondatabase/serverless";
import {
  SESSION_COOKIE,
  isSecretUsable,
  readBearerToken,
  readCookie,
  verifySession,
  type SessionClaims
} from "./auth-core";

export type Sql = ReturnType<typeof neon>;

export function getSessionSecret(): string | null {
  const s = process.env["SESSION_SECRET"];
  return isSecretUsable(s) ? s : null;
}

export function getControlDb(): Sql | null {
  const url =
    process.env["CONTROL_PLANE_DATABASE_URL"] ||
    process.env["DATABASE_URL"] ||
    process.env["POSTGRES_URL"];
  return url ? neon(url) : null;
}

export function sha256Hex(input: string): string {
  return crypto.createHash("sha256").update(input, "utf8").digest("hex");
}

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(12).toString("hex")}`;
}

/** Compares two secrets without leaking where they differ or how long they are. */
export function secretsEqual(a: string, b: string): boolean {
  const ha = crypto.createHash("sha256").update(a, "utf8").digest();
  const hb = crypto.createHash("sha256").update(b, "utf8").digest();
  return crypto.timingSafeEqual(ha, hb);
}

// ── TOTP secret at rest: AES-256-GCM under a key derived from SESSION_SECRET ──

function mfaKey(secret: string): Buffer {
  return Buffer.from(crypto.hkdfSync("sha256", Buffer.from(secret, "utf8"), Buffer.from("cashcall-v2-mfa", "utf8"), Buffer.from("totp-secret-v1", "utf8"), 32));
}

export function encryptTotpSecret(totpSecretBase32: string, sessionSecret: string): { ctHex: string; ivHex: string; tagHex: string } {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", mfaKey(sessionSecret), iv);
  const ct = Buffer.concat([cipher.update(totpSecretBase32, "utf8"), cipher.final()]);
  return { ctHex: ct.toString("hex"), ivHex: iv.toString("hex"), tagHex: cipher.getAuthTag().toString("hex") };
}

export function decryptTotpSecret(ctHex: string, ivHex: string, tagHex: string, sessionSecret: string): string | null {
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", mfaKey(sessionSecret), Buffer.from(ivHex, "hex"));
    decipher.setAuthTag(Buffer.from(tagHex, "hex"));
    return Buffer.concat([decipher.update(Buffer.from(ctHex, "hex")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

// ── request → session ─────────────────────────────────────────────────────────

/** The caller's IP if it is a plain IPv4/IPv6 literal, else null (the column is INET). */
export function clientIp(headers: Headers): string | null {
  const first = (headers.get("x-forwarded-for") ?? "").split(",")[0]?.trim() ?? "";
  return /^(\d{1,3}\.){3}\d{1,3}$/.test(first) || /^[0-9a-fA-F:]{3,45}$/.test(first) ? first : null;
}

/**
 * Verifies the session cookie itself (it does not rely on middleware headers) and then checks
 * that the session row still exists, is not revoked and has not expired.
 * Returns null on any failure, including a database error: never "allow because we could not check".
 */
export async function getVerifiedSession(
  cookieHeader: string | null,
  authorizationHeader?: string | null
): Promise<SessionClaims | null> {
  const secret = getSessionSecret();
  if (!secret) return null;
  const rawToken = readCookie(cookieHeader, SESSION_COOKIE) ?? readBearerToken(authorizationHeader);
  const claims = await verifySession(rawToken, secret);
  if (!claims) return null;
  const sql = getControlDb();
  if (!sql) return null;
  try {
    const rows = (await sql`
      SELECT 1 AS ok FROM auth_sessions
      WHERE token_sha256 = ${sha256Hex(claims.sid)} AND user_id = ${claims.uid}
        AND revoked_at IS NULL AND expires_at > NOW()
      LIMIT 1
    `) as Array<{ ok: number }>;
    return rows.length === 1 ? claims : null;
  } catch {
    return null;
  }
}

export async function requireSession(
  req: NextRequest
): Promise<{ session: SessionClaims; denied?: undefined } | { session?: undefined; denied: NextResponse }> {
  const session = await getVerifiedSession(req.headers.get("cookie"), req.headers.get("authorization"));
  if (session) return { session };
  const denied = NextResponse.json({ error: "UNAUTHENTICATED", message: "Sign in required" }, { status: 401 });
  denied.headers.set("Cache-Control", "no-store");
  return { denied };
}

export async function writeAuditEvent(
  sql: Sql,
  e: { eventType: string; severity: "INFO" | "WARN" | "CRITICAL"; tenantId?: string | null; actorUserId?: string | null; ip?: string | null; metadata?: Record<string, unknown> }
): Promise<void> {
  try {
    await sql`
      INSERT INTO control_audit_events (id, tenant_id, actor_user_id, event_type, severity, ip_address, metadata_json)
      VALUES (${newId("evt")}, ${e.tenantId ?? null}, ${e.actorUserId ?? null}, ${e.eventType}, ${e.severity},
              ${e.ip ?? null}::inet, ${JSON.stringify(e.metadata ?? {})}::jsonb)
    `;
  } catch {
    /* an audit write must not turn a correct auth decision into a 500 */
  }
}
