import { NextResponse, type NextRequest } from "next/server";
import {
  IDENTITY_HEADERS,
  SESSION_COOKIE,
  classifyPath,
  isEmailAllowlistedForAdmin,
  isReadOnlyRole,
  isSecretUsable,
  readBearerToken,
  verifySession
} from "./lib/auth-core";

/**
 * CashCall v2 — authentication gate + security headers.
 *
 * 1. Authentication. Every page and API route is private unless lib/auth-core.ts lists it as
 *    public or as a webhook. A private request needs a valid signed session cookie; without one a
 *    page redirects to /login and an API call gets 401. If SESSION_SECRET is missing the gate
 *    fails closed: nothing private is served.
 * 2. Identity. The verified user, role, tenant and locations are passed to route handlers in
 *    x-cc-* request headers. Copies of those headers sent by the client are always removed first.
 * 3. Nonce CSP and the other security headers, as before.
 */
export async function middleware(req: NextRequest): Promise<NextResponse> {
  const nonceBytes = new Uint8Array(16);
  crypto.getRandomValues(nonceBytes);
  const nonce = btoa(String.fromCharCode(...nonceBytes));
  const isDev = process.env.NODE_ENV === "development";

  const scriptSrc = isDev
    ? `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' 'unsafe-eval'`
    : `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`;

  const csp = [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "media-src 'self' blob:",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'"
  ].join("; ");

  const applySecurityHeaders = (res: NextResponse): NextResponse => {
    res.headers.set("Content-Security-Policy", csp);
    res.headers.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
    res.headers.set("X-Content-Type-Options", "nosniff");
    res.headers.set("X-Frame-Options", "DENY");
    res.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
    res.headers.set("Permissions-Policy", "camera=(self), microphone=(), geolocation=(), payment=(), usb=()");
    res.headers.set("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
    res.headers.set("X-Request-Nonce", nonce);
    return res;
  };

  const requestHeaders = new Headers(req.headers);
  // Never trust identity headers from the outside.
  for (const h of IDENTITY_HEADERS) requestHeaders.delete(h);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const access = classifyPath(req.nextUrl.pathname);
  const secret = process.env.SESSION_SECRET;
  const rawToken =
    req.cookies.get(SESSION_COOKIE)?.value ?? readBearerToken(req.headers.get("authorization"));
  const session = await verifySession(rawToken, secret);
  const needsAuth =
    access === "protected-api" ||
    access === "protected-page" ||
    access === "admin-api" ||
    access === "admin-page";

  if (needsAuth && !session) {
    if (access === "protected-api" || access === "admin-api") {
      const configured = isSecretUsable(secret);
      const res = NextResponse.json(
        configured
          ? { error: "UNAUTHENTICATED", message: "Sign in required" }
          : { error: "AUTH_NOT_CONFIGURED", message: "Sign-in is not configured on this server" },
        { status: configured ? 401 : 503 }
      );
      res.headers.set("Cache-Control", "no-store");
      return applySecurityHeaders(res);
    }
    const login = new URL("/login", req.url);
    login.searchParams.set("next", req.nextUrl.pathname + req.nextUrl.search);
    return applySecurityHeaders(NextResponse.redirect(login, 307));
  }

  // Layer 1 Super-Admin Gate: block non-admins before admin UI bundle or admin API handlers execute
  if (access === "admin-api" || access === "admin-page") {
    const allowlisted = isEmailAllowlistedForAdmin(session?.email, process.env.ADMIN_EMAIL_ALLOWLIST);
    if (!session?.isSuperAdmin || !allowlisted) {
      if (access === "admin-api") {
        const res = NextResponse.json(
          { error: "SUPER_ADMIN_REQUIRED", message: "Super-admin authorization required" },
          { status: 403 }
        );
        res.headers.set("Cache-Control", "no-store");
        return applySecurityHeaders(res);
      }
      return applySecurityHeaders(NextResponse.redirect(new URL("/dashboard", req.url), 307));
    }
  }

  // Layer 2 Read-Only Role Barrier: CPA_READONLY, LENDER_VIEWER & VIEWER may NEVER mutate state via API
  if (
    session &&
    access === "protected-api" &&
    isReadOnlyRole(session.role) &&
    req.method !== "GET" &&
    req.method !== "HEAD" &&
    req.method !== "OPTIONS"
  ) {
    const res = NextResponse.json(
      {
        error: "READ_ONLY_ROLE_FORBIDDEN",
        message: `Role ${session.role} is strictly read-only and cannot perform ${req.method} requests.`
      },
      { status: 403 }
    );
    res.headers.set("Cache-Control", "no-store");
    return applySecurityHeaders(res);
  }

  if (session) {
    requestHeaders.set("x-cc-user-id", session.uid);
    requestHeaders.set("x-cc-user-email", session.email);
    requestHeaders.set("x-cc-role", session.role);
    requestHeaders.set("x-cc-tenant-id", session.tenantId);
    requestHeaders.set("x-cc-tenant-slug", session.tenantSlug);
    requestHeaders.set("x-cc-locations", session.locations.join(","));
    requestHeaders.set("x-cc-session-id", session.sid);
  }

  const res = NextResponse.next({ request: { headers: requestHeaders } });
  if (needsAuth) {
    // Signed-in pages and data must never sit in a shared cache.
    res.headers.set("Cache-Control", "no-store");
  }
  return applySecurityHeaders(res);
}

export const config = {
  // Every request except Next's own static assets. There is deliberately no "skip when the request
  // looks like a prefetch" condition: a caller can set those headers, and that would skip the gate.
  matcher: ["/((?!_next/static|_next/image).*)"]
};
