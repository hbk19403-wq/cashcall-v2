import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, buildClearSessionCookie, readCookie, verifySession } from "../../../../lib/auth-core";
import { getControlDb, getSessionSecret, sha256Hex } from "../../../../lib/server-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** POST /api/auth/logout — revokes the session row and clears the cookie. Always clears the cookie. */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const claims = await verifySession(readCookie(req.headers.get("cookie"), SESSION_COOKIE), getSessionSecret());
  const sql = getControlDb();
  if (claims && sql) {
    try {
      await sql`UPDATE auth_sessions SET revoked_at = NOW() WHERE token_sha256 = ${sha256Hex(claims.sid)} AND revoked_at IS NULL`;
    } catch {
      /* the cookie is cleared regardless */
    }
  }
  const res = NextResponse.json({ signedOut: true });
  res.headers.set("Set-Cookie", buildClearSessionCookie());
  res.headers.set("Cache-Control", "no-store");
  return res;
}
