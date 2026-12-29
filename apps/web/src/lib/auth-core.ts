/**
 * CashCall v2 authentication core.
 *
 * Dependency-free and Web-Crypto only, so the same code runs in Edge middleware and in
 * Node route handlers, and can be unit-tested without a build.
 *
 *  - Session token: HMAC-SHA256 signed, expiring, carries who the user is and what they may see.
 *  - TOTP: RFC 6238 (SHA-1, 6 digits, 30-second step), per-user secret.
 *  - Access policy: one list that says which paths are public. Everything else needs a session.
 */

export const SESSION_COOKIE = "__Host-cc_sid";
export const SESSION_TTL_SECONDS = 8 * 60 * 60;
export const MIN_SECRET_LENGTH = 32;

export type SessionRole =
  | "OWNER"
  | "CPA_ADVISOR"
  | "CPA_READONLY"
  | "LENDER_VIEWER"
  | "MULTI_UNIT_DIRECTOR"
  | "GM"
  | "CHEF"
  | "AP_CLERK"
  | "VIEWER";

const ROLES: readonly string[] = [
  "OWNER",
  "CPA_ADVISOR",
  "CPA_READONLY",
  "LENDER_VIEWER",
  "MULTI_UNIT_DIRECTOR",
  "GM",
  "CHEF",
  "AP_CLERK",
  "VIEWER"
];

/** Strictly read-only roles blocked from ALL mutating API methods and DB writes. */
export function isReadOnlyRole(role: SessionRole | string | null | undefined): boolean {
  return role === "CPA_READONLY" || role === "LENDER_VIEWER" || role === "VIEWER";
}

/**
 * Resolves an invite's intended_role into a valid SessionRole, failing safe to least-privilege
 * VIEWER (never escalating unknown or read-only roles to OWNER).
 */
export function resolveRedeemedRole(intendedRole: string | null | undefined): SessionRole {
  if (intendedRole && ROLES.includes(intendedRole)) {
    return intendedRole as SessionRole;
  }
  return "VIEWER";
}

export interface SessionClaims {
  /** Session id (row in auth_sessions is keyed by its SHA-256). */
  readonly sid: string;
  readonly uid: string;
  readonly email: string;
  readonly role: SessionRole;
  readonly tenantId: string;
  readonly tenantSlug: string;
  /** Location ids this member may see. Empty means "all locations of the tenant" for tenant-wide roles. */
  readonly locations: readonly string[];
  /** True only when user.is_super_admin = true AND email is in ADMIN_EMAIL_ALLOWLIST AND MFA verified. */
  readonly isSuperAdmin?: boolean;
  /** Expiry, epoch seconds. */
  readonly exp: number;
}

/** Parses comma-separated ADMIN_EMAIL_ALLOWLIST and checks exact lowercase email membership. */
export function isEmailAllowlistedForAdmin(
  email: string | null | undefined,
  allowlistCsv: string | null | undefined
): boolean {
  if (!email || !allowlistCsv) return false;
  const target = email.trim().toLowerCase();
  if (!target.includes("@")) return false;
  const allowed = allowlistCsv
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.length > 3 && e.includes("@"));
  return allowed.includes(target);
}

// ── encoding helpers ──────────────────────────────────────────────────────────

const enc = new TextEncoder();
const dec = new TextDecoder();

function toBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const B64URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

function fromBase64Url(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) return null;
  const out: number[] = [];
  let bits = 0, value = 0;
  for (const ch of text) {
    value = ((value << 6) | B64URL.indexOf(ch)) & 0xffff;
    bits += 6;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

/** Constant-time comparison of two byte arrays. */
export function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

async function hmac(hash: "SHA-256" | "SHA-1", key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  // Copies give plain ArrayBuffers, which is what Web Crypto's types ask for.
  const keyBuf: ArrayBuffer = new Uint8Array(key).buffer;
  const dataBuf: ArrayBuffer = new Uint8Array(data).buffer;
  const k = await crypto.subtle.importKey("raw", keyBuf, { name: "HMAC", hash }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, dataBuf));
}

// ── session token ─────────────────────────────────────────────────────────────

/** True when the server has a usable signing secret. Without one, nothing protected is served. */
export function isSecretUsable(secret: string | undefined | null): secret is string {
  return typeof secret === "string" && secret.length >= MIN_SECRET_LENGTH;
}

export async function signSession(claims: SessionClaims, secret: string): Promise<string> {
  if (!isSecretUsable(secret)) throw new Error("SESSION_SECRET_NOT_CONFIGURED");
  const body = toBase64Url(enc.encode(JSON.stringify(claims)));
  const sig = await hmac("SHA-256", enc.encode(secret), enc.encode(`v1.${body}`));
  return `v1.${body}.${toBase64Url(sig)}`;
}

function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === "string");
}

/**
 * Returns the claims only if the token is well-formed, correctly signed, not expired, and every
 * field has the expected type. Anything else returns null: never throws, never partially trusts.
 */
export async function verifySession(
  token: string | undefined | null,
  secret: string | undefined | null,
  nowMs: number = Date.now()
): Promise<SessionClaims | null> {
  if (!token || !isSecretUsable(secret)) return null;
  if (token.length > 4096) return null;
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return null;
  const body = parts[1] ?? "";
  const given = fromBase64Url(parts[2] ?? "");
  if (!given || given.length !== 32) return null;
  const expected = await hmac("SHA-256", enc.encode(secret), enc.encode(`v1.${body}`));
  if (!timingSafeEqualBytes(given, expected)) return null;

  const raw = fromBase64Url(body);
  if (!raw) return null;
  let c: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(dec.decode(raw));
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    c = parsed as Record<string, unknown>;
  } catch {
    return null;
  }
  const sid = c["sid"], uid = c["uid"], email = c["email"], role = c["role"];
  const tenantId = c["tenantId"], tenantSlug = c["tenantSlug"], locations = c["locations"], exp = c["exp"];
  if (
    typeof sid !== "string" || sid.length < 16 ||
    typeof uid !== "string" || uid.length === 0 ||
    typeof email !== "string" ||
    typeof role !== "string" || !ROLES.includes(role) ||
    typeof tenantId !== "string" || tenantId.length === 0 ||
    typeof tenantSlug !== "string" ||
    !isStringArray(locations) ||
    typeof exp !== "number" || !Number.isFinite(exp)
  ) {
    return null;
  }
  if (exp * 1000 <= nowMs) return null;
  const isSuperAdmin = c["isSuperAdmin"] === true;
  return {
    sid,
    uid,
    email,
    role: role as SessionRole,
    tenantId,
    tenantSlug,
    locations,
    ...(isSuperAdmin ? { isSuperAdmin: true } : {}),
    exp
  };
}

export function buildSessionCookie(token: string, maxAgeSeconds: number = SESSION_TTL_SECONDS): string {
  return `${SESSION_COOKIE}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAgeSeconds}`;
}

export function buildClearSessionCookie(): string {
  return `${SESSION_COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`;
}

/** Reads one cookie from a Cookie header. The first occurrence wins. */
export function readCookie(cookieHeader: string | null | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}

/** Reads an RFC 6750 Bearer session token sent by native mobile clients (stored in Keychain/Keystore). */
export function readBearerToken(authorizationHeader: string | null | undefined): string | null {
  if (!authorizationHeader) return null;
  const trimmed = authorizationHeader.trim();
  if (trimmed.length < 10 || trimmed.length > 4096) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(trimmed);
  return match?.[1] ?? null;
}

// ── TOTP (RFC 6238) ───────────────────────────────────────────────────────────

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0, value = 0, out = "";
  for (const b of bytes) {
    value = ((value << 8) | b) & 0xffff;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text: string): Uint8Array | null {
  const clean = text.replace(/[\s=-]/g, "").toUpperCase();
  if (clean.length === 0) return null;
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = B32.indexOf(ch);
    if (idx < 0) return null;
    value = ((value << 5) | idx) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

/** A new 160-bit TOTP secret, base32. */
export function generateTotpSecret(): string {
  const bytes = new Uint8Array(20);
  crypto.getRandomValues(bytes);
  return base32Encode(bytes);
}

export async function totpAt(secretBase32: string, timeMs: number, stepSeconds = 30, digits = 6): Promise<string | null> {
  const key = base32Decode(secretBase32);
  if (!key || key.length < 10) return null;
  const counter = Math.floor(timeMs / 1000 / stepSeconds);
  const msg = new Uint8Array(8);
  let c = counter;
  for (let i = 7; i >= 0; i--) {
    msg[i] = c % 256;
    c = Math.floor(c / 256);
  }
  const mac = await hmac("SHA-1", key, msg);
  const offset = (mac[mac.length - 1] ?? 0) & 0x0f;
  const bin =
    (((mac[offset] ?? 0) & 0x7f) * 0x1000000) +
    ((mac[offset + 1] ?? 0) << 16) +
    ((mac[offset + 2] ?? 0) << 8) +
    (mac[offset + 3] ?? 0);
  return String(bin % 10 ** digits).padStart(digits, "0");
}

/** Accepts the current code and one step either side (clock drift). */
export async function verifyTotp(code: string | undefined | null, secretBase32: string, nowMs: number = Date.now()): Promise<boolean> {
  if (typeof code !== "string" || !/^\d{6}$/.test(code)) return false;
  let ok = false;
  for (const drift of [-1, 0, 1]) {
    const expected = await totpAt(secretBase32, nowMs + drift * 30_000);
    if (expected && timingSafeEqualBytes(enc.encode(expected), enc.encode(code))) ok = true;
  }
  return ok;
}

export function buildOtpAuthUri(email: string, secretBase32: string, issuer = "CashCall"): string {
  return `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(email)}?secret=${secretBase32}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
}

// ── access policy ─────────────────────────────────────────────────────────────

/** Marketing and legal pages anyone may read. Exact matches only. */
const PUBLIC_PAGES: readonly string[] = [
  "/", "/login", "/signup", "/setup", "/pricing", "/partners", "/security", "/privacy", "/terms", "/dpa",
  "/investors", "/investors/nda", "/audit-free", "/sandbox"
];

/** API routes that work without a session. Each one authenticates in its own way or serves no tenant data. */
const PUBLIC_API: readonly string[] = [
  "/api/auth/login",            // checks password + TOTP
  "/api/auth/logout",
  "/api/auth/setup",            // checks SETUP_TOKEN, only while no user exists
  "/api/auth/signup-invite",    // refuses uninvited signups
  "/api/trial-requests",        // public "Request 30-Day Trial" submission (rate-limited)
  "/api/invites/redeem",        // validates single-use 256-bit CSPRNG invite token
  "/api/health",
  "/api/sandbox",               // deterministic sample data, no tenant
  "/api/plg/overcharge-audit",  // public calculator on /audit-free
  "/api/investors/srs-access",  // confidentiality gate (Zod + per-IP rate limit) issuing 15m HMAC PDF token
  "/api/investors/srs-pdf"      // self-authenticated: requires verified session OR valid HMAC doc token
];

/** Single-use invite redemption page: strictly requires 32-128 char URL-safe token segment. */
const PUBLIC_INVITE_PAGE = /^\/invite\/[A-Za-z0-9_-]{32,128}$/;

/** Called by other companies' servers or Vercel Cron. No session; each verifies a signature or CRON_SECRET itself. */
const WEBHOOK_API: readonly string[] = [
  "/api/webhooks/stripe",
  "/api/webhooks/twilio-whatsapp",
  "/api/webhooks/inbound-email",
  "/api/webhooks/paperclip",
  "/api/cron/daily-profit-brief",
  "/api/cron/paperclip-heartbeat"
];

const PUBLIC_FILES = /^\/(manifest\.json|favicon\.ico|robots\.txt|sitemap\.xml|CashCall_Mutual_NDA\.pdf|\.well-known\/apple-app-site-association|\.well-known\/assetlinks\.json|icons\/[A-Za-z0-9._-]+|[A-Za-z0-9_-]+\.(png|svg|jpg|jpeg|webp|ico|txt|m4a|mp3|mp4))$/;

export type AccessClass =
  | "public"
  | "webhook"
  | "protected-page"
  | "protected-api"
  | "admin-page"
  | "admin-api";

/**
 * Classifies a request path. Default is protected: a new page or route is private until it is
 * added to a list above. Only an exact, already-normal path can match a public entry, so
 * "/dashboard/", "//login/../dashboard" or "/API/x" can never be mistaken for a public one.
 */
export function classifyPath(rawPathname: string): AccessClass {
  let p = rawPathname;
  try { p = decodeURIComponent(rawPathname); } catch { /* keep raw: it will not match a public entry */ }
  const lower = p.toLowerCase();
  const isApi = lower === "/api" || lower.startsWith("/api/") || lower.startsWith("//api") || lower.includes("/api/");
  const isAdminApi = lower === "/api/admin" || lower.startsWith("/api/admin/") || lower.includes("/api/admin");
  const isAdminPage = lower === "/admin" || lower.startsWith("/admin/") || lower.includes("/admin");
  const hostile = p.includes("..") || p.includes("\\") || p.includes("\0") || p.includes("//") || p.includes("%");
  if (hostile) {
    if (isAdminApi) return "admin-api";
    if (isApi) return "protected-api";
    if (isAdminPage) return "admin-page";
    return "protected-page";
  }
  if (p.length > 1 && p.endsWith("/")) p = p.slice(0, -1);

  if (isAdminApi) return "admin-api";
  if (p === "/api" || p.startsWith("/api/")) {
    if (WEBHOOK_API.includes(p)) return "webhook";
    if (PUBLIC_API.includes(p)) return "public";
    return "protected-api";
  }
  if (isAdminPage) return "admin-page";
  if (PUBLIC_PAGES.includes(p)) return "public";
  if (PUBLIC_INVITE_PAGE.test(p)) return "public";
  if (PUBLIC_FILES.test(p)) return "public";
  return isApi ? "protected-api" : "protected-page";
}

/** Only same-site relative paths are accepted as a post-login destination (no open redirect). */
export function safeNextPath(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.includes("\\") || next.includes("://")) return "/dashboard";
  const path = next.split(/[?#]/)[0] ?? "";
  const cls = classifyPath(path);
  if (cls !== "protected-page" && cls !== "admin-page") return "/dashboard";
  return next;
}

/** Headers the middleware sets for downstream code. Any copy sent by the client is deleted first. */
export const IDENTITY_HEADERS = ["x-cc-user-id", "x-cc-user-email", "x-cc-role", "x-cc-tenant-id", "x-cc-tenant-slug", "x-cc-locations", "x-cc-session-id"] as const;
