import { NextResponse, type NextRequest } from "next/server";
import { getControlDb, requireSession } from "../../../../../lib/server-auth";
import {
  buildQboAuthorizeUrl,
  getProviderEnvStatus,
  mintOAuthStateNonce
} from "../../../../../lib/live-integrations";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/integrations/qbo/connect
 * Initiates live Intuit QuickBooks Online OAuth 2.0 flow with a single-use 256-bit CSRF state nonce.
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) {
    return NextResponse.redirect(new URL("/login?next=/settings/integrations", req.nextUrl.origin));
  }
  const { session } = auth;
  const envStatus = getProviderEnvStatus();

  if (!envStatus.qboConfigured) {
    return NextResponse.redirect(
      new URL("/settings/integrations?setup=QBO_ENV_REQUIRED", req.nextUrl.origin)
    );
  }

  const sql = getControlDb();
  if (!sql) {
    return NextResponse.redirect(new URL("/settings/integrations?error=DB_UNAVAILABLE", req.nextUrl.origin));
  }

  const state = await mintOAuthStateNonce({
    sql,
    tenantId: session.tenantId,
    userId: session.uid,
    provider: "QBO",
    returnTo: "/settings/integrations"
  });

  const authorizeUrl = buildQboAuthorizeUrl({ state, origin: req.nextUrl.origin });
  return NextResponse.redirect(authorizeUrl);
}
