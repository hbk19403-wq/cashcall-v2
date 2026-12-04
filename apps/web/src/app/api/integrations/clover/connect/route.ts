import { NextResponse, type NextRequest } from "next/server";
import { getControlDb, requireSession } from "../../../../../lib/server-auth";
import {
  buildCloverAuthorizeUrl,
  getProviderEnvStatus,
  mintOAuthStateNonce
} from "../../../../../lib/live-integrations";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) {
    return NextResponse.redirect(new URL("/login?next=/settings/integrations", req.nextUrl.origin));
  }
  const { session } = auth;
  if (!getProviderEnvStatus().cloverConfigured) {
    return NextResponse.redirect(
      new URL("/settings/integrations?setup=CLOVER_ENV_REQUIRED", req.nextUrl.origin)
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
    provider: "CLOVER",
    returnTo: "/settings/integrations"
  });
  return NextResponse.redirect(buildCloverAuthorizeUrl({ state, origin: req.nextUrl.origin }));
}
