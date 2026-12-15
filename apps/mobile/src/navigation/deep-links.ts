/**
 * CashCall v2.0 — Verified Deep-Link Parser & Allowlist Validator
 *
 * Pure TypeScript (zero React Native runtime imports) so both Expo Router and
 * Vitest acceptance suites execute the exact same verification logic.
 *
 * Security invariants:
 *   - Only accepts `https://` on explicit allowlisted hosts (`cashcall.io`,
 *     `www.cashcall.io`, `app.cashcall.io`, `portal.hbk-usa.net`) or custom
 *     scheme `cashcall://`.
 *   - Rejects path traversal (`..`, `\`, NUL), private web-only paths (`/api/*`,
 *     `/admin*`, `/investors*`), and untrusted hosts/schemes.
 */

export type MobileTabPathname =
  | "/(tabs)"
  | "/(tabs)/costs"
  | "/(tabs)/scan"
  | "/(tabs)/labor"
  | "/(tabs)/fintech"
  | "/sandbox";

export interface VerifiedDeepLinkResult {
  readonly ok: true;
  readonly pathname: MobileTabPathname;
  readonly params: Record<string, string>;
  readonly originalHost: string;
}

export interface RejectedDeepLinkResult {
  readonly ok: false;
  readonly reason:
    | "INVALID_URL"
    | "UNTRUSTED_SCHEME"
    | "UNTRUSTED_HOST"
    | "HOSTILE_PATH"
    | "EXCLUDED_WEB_ONLY_PATH"
    | "UNSUPPORTED_PATH";
}

export type DeepLinkParseResult = VerifiedDeepLinkResult | RejectedDeepLinkResult;

const ALLOWED_HTTPS_HOSTS = new Set([
  "cashcall.io",
  "www.cashcall.io",
  "app.cashcall.io",
  "portal.hbk-usa.net"
]);

const SAFE_PARAM_RE = /^[A-Za-z0-9_.:-]{1,80}$/;

function sanitizeParam(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  return SAFE_PARAM_RE.test(trimmed) ? trimmed : null;
}

export function parseVerifiedDeepLink(rawUrl: string | null | undefined): DeepLinkParseResult {
  if (!rawUrl || typeof rawUrl !== "string") {
    return { ok: false, reason: "INVALID_URL" };
  }
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0 || trimmed.length > 2048) {
    return { ok: false, reason: "INVALID_URL" };
  }

  // Reject raw or percent-encoded path traversal BEFORE WHATWG URL normalizes dot-segments
  const rawLower = trimmed.toLowerCase();
  if (
    rawLower.includes("..") ||
    rawLower.includes("%2e%2e") ||
    rawLower.includes("%2e.") ||
    rawLower.includes(".%2e") ||
    rawLower.includes("\\") ||
    rawLower.includes("%5c") ||
    rawLower.includes("%00") ||
    rawLower.includes("\0")
  ) {
    return { ok: false, reason: "HOSTILE_PATH" };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: "INVALID_URL" };
  }

  const scheme = parsed.protocol.toLowerCase();
  const host = parsed.hostname.toLowerCase();

  let normalizedPath = parsed.pathname;

  if (scheme === "https:") {
    if (!ALLOWED_HTTPS_HOSTS.has(host)) {
      return { ok: false, reason: "UNTRUSTED_HOST" };
    }
  } else if (scheme === "cashcall:") {
    // e.g. cashcall://dashboard/hotel?locationId=loc_1 -> host="dashboard", pathname="/hotel"
    normalizedPath = host ? `/${host}${parsed.pathname === "/" ? "" : parsed.pathname}` : parsed.pathname;
  } else {
    return { ok: false, reason: "UNTRUSTED_SCHEME" };
  }

  let decodedPath = normalizedPath;
  try {
    decodedPath = decodeURIComponent(normalizedPath);
  } catch {
    return { ok: false, reason: "HOSTILE_PATH" };
  }

  if (
    decodedPath.includes("..") ||
    decodedPath.includes("\\") ||
    decodedPath.includes("\0") ||
    decodedPath.includes("//")
  ) {
    return { ok: false, reason: "HOSTILE_PATH" };
  }

  const cleanPath =
    decodedPath.length > 1 && decodedPath.endsWith("/")
      ? decodedPath.slice(0, -1)
      : decodedPath;
  const lower = cleanPath.toLowerCase();

  if (
    lower === "/api" ||
    lower.startsWith("/api/") ||
    lower === "/admin" ||
    lower.startsWith("/admin/") ||
    lower === "/investors" ||
    lower.startsWith("/investors/")
  ) {
    return { ok: false, reason: "EXCLUDED_WEB_ONLY_PATH" };
  }

  const params: Record<string, string> = {};
  const locationId = sanitizeParam(parsed.searchParams.get("locationId"));
  const date = sanitizeParam(parsed.searchParams.get("date"));
  const vertical = sanitizeParam(parsed.searchParams.get("vertical"));
  const alertId = sanitizeParam(parsed.searchParams.get("alertId"));

  if (locationId) params.locationId = locationId;
  if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) params.date = date;
  if (vertical === "HOTEL" || vertical === "RESTAURANT") params.vertical = vertical;
  if (alertId) params.alertId = alertId;

  const originalHost = scheme === "cashcall:" ? "cashcall://" : host;

  if (lower === "/dashboard/hotel" || lower.startsWith("/dashboard/hotel/")) {
    return {
      ok: true,
      pathname: "/(tabs)",
      params: { ...params, vertical: "HOTEL" },
      originalHost
    };
  }

  if (lower === "/dashboard/reconciliation" || lower.startsWith("/dashboard/reconciliation/")) {
    return {
      ok: true,
      pathname: "/(tabs)/costs",
      params: { ...params, section: "reconciliation" },
      originalHost
    };
  }

  if (
    lower === "/dashboard/price-guard" ||
    lower.startsWith("/dashboard/price-guard/") ||
    lower === "/dispute" ||
    lower.startsWith("/dispute/") ||
    lower === "/audit-free"
  ) {
    const seg = cleanPath.split("/").filter(Boolean);
    if (lower.startsWith("/dispute/") && seg[1] && SAFE_PARAM_RE.test(seg[1])) {
      params.alertId = seg[1];
    }
    return {
      ok: true,
      pathname: "/(tabs)/costs",
      params: { ...params, section: "anomalies" },
      originalHost
    };
  }

  if (
    lower === "/dashboard/cpa" ||
    lower.startsWith("/dashboard/cpa/") ||
    lower === "/dashboard/tax-docs" ||
    lower.startsWith("/dashboard/tax-docs/") ||
    lower === "/fintech"
  ) {
    return {
      ok: true,
      pathname: "/(tabs)/fintech",
      params: { ...params, section: lower.includes("tax") ? "tax" : "cpa" },
      originalHost
    };
  }

  if (
    lower === "/invoices" ||
    lower.startsWith("/invoices/") ||
    lower === "/dashboard/invoices" ||
    lower === "/scan"
  ) {
    const seg = cleanPath.split("/").filter(Boolean);
    if (lower.startsWith("/invoices/") && seg[1] && SAFE_PARAM_RE.test(seg[1])) {
      params.invoiceId = seg[1];
    }
    return {
      ok: true,
      pathname: "/(tabs)/scan",
      params,
      originalHost
    };
  }

  if (lower === "/labor" || lower.startsWith("/labor/") || lower === "/housekeeping") {
    return {
      ok: true,
      pathname: "/(tabs)/labor",
      params: lower === "/housekeeping" ? { ...params, vertical: "HOTEL" } : params,
      originalHost
    };
  }

  if (lower === "/sandbox") {
    return {
      ok: true,
      pathname: "/sandbox",
      params,
      originalHost
    };
  }

  if (lower === "/dashboard" || lower.startsWith("/dashboard/")) {
    return {
      ok: true,
      pathname: "/(tabs)",
      params,
      originalHost
    };
  }

  return { ok: false, reason: "UNSUPPORTED_PATH" };
}
