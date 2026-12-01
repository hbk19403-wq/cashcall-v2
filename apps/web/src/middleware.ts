import { NextResponse, type NextRequest } from "next/server";

/**
 * CashCall v2 — Edge Security & Subdomain Middleware (AUD-006, AUD-007, AUD-008, AUD-009)
 * Official Next.js 15 Nonce CSP pattern:
 * - Forwards `x-nonce` & `Content-Security-Policy` on incoming request headers so Next.js
 *   automatically stamps `nonce="<nonce>"` onto every hydrated `<script>` & RSC chunk.
 * - Production enforces strict `script-src 'self' 'nonce-...' 'strict-dynamic'` (zero 'unsafe-eval', zero 'unsafe-inline').
 * - Local `next dev` adds `'unsafe-eval'` strictly in development mode for Webpack HMR only.
 */
export function middleware(req: NextRequest): NextResponse {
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
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'"
  ].join("; ");

  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const res = NextResponse.next({
    request: { headers: requestHeaders }
  });
  res.headers.set("Content-Security-Policy", csp);
  res.headers.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
  res.headers.set("X-Content-Type-Options", "nosniff");
  res.headers.set("X-Frame-Options", "DENY");
  res.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  res.headers.set("X-Request-Nonce", nonce);
  return res;
}

export const config = {
  matcher: [
    {
      source: "/((?!api|_next/static|_next/image|favicon.ico).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" }
      ]
    },
    "/api/:path*"
  ]
};
