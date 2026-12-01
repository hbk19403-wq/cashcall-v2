/**
 * CashCall v2 — Auth, MFA, Invite Tokens, Host-Pinned Session Cookies,
 * Strict Nonce CSP Headers & Consent-Gated Support Access Grants
 * Resolves: AUD-002, AUD-003, AUD-004, AUD-005, AUD-006, AUD-007, AUD-009, AUD-010, AUD-043
 */

import crypto from "node:crypto";
import {
  createVerifiedTenantContext,
  type TenantExecutionContext,
  type TenantRole
} from "@cashcall/tenant-db";

const BANNED_WEAK_PASSWORDS = new Set([
  "admin@123",
  "Admin@123",
  "password",
  "Password123!",
  "12345678",
  "Demo1234!"
]);

export function hashPassword(password: string): string {
  if (password.length < 12 || BANNED_WEAK_PASSWORDS.has(password)) {
    throw new Error(
      "WEAK_PASSWORD_REJECTED: Password must be at least 12 characters and not a known breached/weak password (AUD-003)"
    );
  }
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString("hex");
  return `scrypt$16384$8$1$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") {
    return false;
  }
  const salt = parts[4]!;
  const expectedHex = parts[5]!;
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  const expected = Buffer.from(expectedHex, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

/**
 * Mint 256-bit CSPRNG single-use invite token (AUD-004, AUD-005).
 * Only SHA-256 digest is stored in invite_tokens.token_sha256.
 */
export function mintInviteToken(): { rawToken: string; tokenSha256: string } {
  const rawToken = crypto.randomBytes(32).toString("base64url");
  const tokenSha256 = sha256Hex(rawToken);
  return { rawToken, tokenSha256 };
}

export function validateInviteTokenFormat(rawToken: string): boolean {
  // Base64url of >= 32 bytes is at least 43 chars
  return /^[A-Za-z0-9_-]{43,}$/.test(rawToken);
}

export function sha256Hex(input: string): string {
  return crypto.createHash("sha256").update(input, "utf8").digest("hex");
}

/**
 * Build __Host- prefixed HttpOnly cookie strictly pinned to exact tenant subdomain (AUD-006).
 * Never sets a wildcard Domain=.cashcall.io attribute.
 */
export function buildHostPinnedSessionCookie(rawSessionToken: string, maxAgeSeconds = 28800): string {
  return `__Host-cc_sid=${rawSessionToken}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAgeSeconds}`;
}

export interface SessionRecord {
  readonly sessionId: string;
  readonly userId: string;
  readonly tenantId: string;
  readonly tenantSlug: string;
  readonly boundHost: string;
  readonly role: TenantRole;
  readonly allowedLocationIds: readonly string[];
  readonly mfaRequired: boolean;
  readonly mfaVerified: boolean;
  readonly expiresAtMs: number;
  readonly revokedAtMs?: number;
}

export interface SecurityAuditRecord {
  readonly eventType: string;
  readonly severity: "INFO" | "WARN" | "CRITICAL";
  readonly tenantId?: string;
  readonly actorUserId?: string;
  readonly metadata: Record<string, unknown>;
  readonly timestampMs: number;
}

export class TenantContextMismatchError extends Error {
  readonly statusCode = 403;
  readonly code = "TENANT_CONTEXT_MISMATCH";
  constructor(message: string) {
    super(message);
    this.name = "TenantContextMismatchError";
  }
}

export class MfaRequiredError extends Error {
  readonly statusCode = 403;
  readonly code = "MFA_REQUIRED";
  constructor(message = "TOTP or Passkey MFA verification is mandatory for OWNER and SUPER_ADMIN roles") {
    super(message);
    this.name = "MfaRequiredError";
  }
}

/**
 * Double-Pinned Edge/BFF Middleware Guard (AUD-006, AUD-043):
 * Validates request Host header === session.boundHost === <tenantSlug>.app.cashcall.io
 * AND enforces MFA for OWNER/SUPER_ADMIN before minting a TenantExecutionContext.
 */
export function verifyRequestAndMintTenantContext(params: {
  requestHost: string;
  session: SessionRecord;
  auditSink: SecurityAuditRecord[];
  nowMs?: number;
}): TenantExecutionContext {
  const now = params.nowMs ?? Date.now();
  const normalizedHost = params.requestHost.toLowerCase().split(":")[0] ?? "";
  const expectedHost = `${params.session.tenantSlug}.app.cashcall.io`;

  if (params.session.revokedAtMs !== undefined || now > params.session.expiresAtMs) {
    throw new TenantContextMismatchError("Session expired or revoked");
  }

  if (normalizedHost !== params.session.boundHost || normalizedHost !== expectedHost) {
    params.auditSink.push({
      eventType: "TENANT_CONTEXT_MISMATCH",
      severity: "CRITICAL",
      tenantId: params.session.tenantId,
      actorUserId: params.session.userId,
      metadata: {
        attemptedHost: normalizedHost,
        boundHost: params.session.boundHost,
        expectedHost
      },
      timestampMs: now
    });
    throw new TenantContextMismatchError(
      `TENANT_CONTEXT_MISMATCH: Session bound to ${params.session.boundHost} replayed against ${normalizedHost}`
    );
  }

  if (
    (params.session.role === "OWNER" || params.session.mfaRequired) &&
    !params.session.mfaVerified
  ) {
    throw new MfaRequiredError();
  }

  return createVerifiedTenantContext({
    tenantId: params.session.tenantId,
    tenantSlug: params.session.tenantSlug,
    actorUserId: params.session.userId,
    role: params.session.role,
    allowedLocationIds: params.session.allowedLocationIds
  });
}

/**
 * Consent-Gated 2-Hour Support Access Grants (Replaces Unaudited v1 /admin/clients — AUD-002, AUD-010)
 */
export interface SupportAccessGrant {
  readonly id: string;
  readonly tenantId: string;
  readonly grantedByUserId: string;
  readonly scope: "READ_ONLY" | "HITL_INVOICE_ASSIST";
  readonly reason: string;
  readonly createdAtMs: number;
  readonly expiresAtMs: number;
  revokedAtMs?: number;
}

const MAX_SUPPORT_GRANT_MS = 2 * 60 * 60 * 1000; // Hard cap: 2 hours

export function issueSupportAccessGrant(params: {
  tenantId: string;
  grantedByUserId: string;
  scope: "READ_ONLY" | "HITL_INVOICE_ASSIST";
  reason: string;
  durationMinutes?: number;
  nowMs?: number;
}): SupportAccessGrant {
  const now = params.nowMs ?? Date.now();
  const requestedMs = (params.durationMinutes ?? 120) * 60 * 1000;
  if (requestedMs <= 0 || requestedMs > MAX_SUPPORT_GRANT_MS) {
    throw new RangeError("SUPPORT_GRANT_DURATION_INVALID: Must be between 1 and 120 minutes");
  }
  return {
    id: `sag_${crypto.randomBytes(10).toString("hex")}`,
    tenantId: params.tenantId,
    grantedByUserId: params.grantedByUserId,
    scope: params.scope,
    reason: params.reason,
    createdAtMs: now,
    expiresAtMs: now + requestedMs
  };
}

export function validateSupportGrantAccess(
  grant: SupportAccessGrant | undefined,
  tenantId: string,
  nowMs = Date.now()
): void {
  if (!grant || grant.tenantId !== tenantId) {
    throw new Error("SUPPORT_ACCESS_DENIED: Customer has not granted support access");
  }
  if (grant.revokedAtMs !== undefined) {
    throw new Error("SUPPORT_ACCESS_REVOKED: Support grant was revoked by tenant owner");
  }
  if (nowMs > grant.expiresAtMs) {
    throw new Error("SUPPORT_ACCESS_EXPIRED: 2-hour support access window has elapsed");
  }
}

/**
 * Strict Nonce-Based Security Headers (AUD-007, AUD-009)
 * Eliminates 'unsafe-inline' and 'unsafe-eval' from script-src and blocks direct *.supabase.co connections.
 */
export function buildSecurityHeaders(nonce?: string): Record<string, string> {
  const reqNonce = nonce ?? crypto.randomBytes(16).toString("base64");
  return {
    "Content-Security-Policy": [
      "default-src 'self'",
      `script-src 'self' 'nonce-${reqNonce}' 'strict-dynamic'`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' blob: data:",
      "connect-src 'self'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'"
    ].join("; "),
    "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Request-Nonce": reqNonce
  };
}
