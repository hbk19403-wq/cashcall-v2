import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { SessionClaims } from "./auth-core";
import { getVerifiedSession } from "./server-auth";

/**
 * For server layouts of private areas. Re-checks the session cookie against the database, so a
 * revoked or expired session is turned away even if a request somehow got past the middleware.
 */
export async function requirePageSession(): Promise<SessionClaims> {
  const hdrs = await headers();
  const session = await getVerifiedSession(hdrs.get("cookie"));
  if (!session) redirect("/login");
  return session;
}
