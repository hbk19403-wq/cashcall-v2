import { NextResponse, type NextRequest } from "next/server";
import { clientIp, getControlDb, writeAuditEvent } from "../../../../../lib/server-auth";
import {
  consumeOAuthStateNonce,
  exchangeQboAuthCode,
  fetchQboCompanyInfo,
  getProviderEnvStatus,
  upsertTenantConnection
} from "../../../../../lib/live-integrations";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/integrations/qbo/callback
 * Verifies single-use CSRF state nonce, exchanges Intuit OAuth code for tokens, fetches real
 * QuickBooks CompanyInfo, encrypts tokens with per-tenant AES-256-GCM, and saves to Control Plane.
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const origin = req.nextUrl.origin;
  const errorParam = req.nextUrl.searchParams.get("error");
  if (errorParam) {
    return NextResponse.redirect(
      new URL(`/settings/integrations?error=${encodeURIComponent(errorParam)}`, origin)
    );
  }

  const code = req.nextUrl.searchParams.get("code") ?? "";
  const state = req.nextUrl.searchParams.get("state") ?? "";
  const realmId = req.nextUrl.searchParams.get("realmId") ?? "";

  if (!code || !state || !realmId) {
    return NextResponse.redirect(new URL("/settings/integrations?error=QBO_MISSING_PARAMS", origin));
  }

  const sql = getControlDb();
  if (!sql) {
    return NextResponse.redirect(new URL("/settings/integrations?error=DB_UNAVAILABLE", origin));
  }

  const consumed = await consumeOAuthStateNonce({
    sql,
    plainState: state,
    expectedProvider: "QBO"
  });
  if (!consumed) {
    return NextResponse.redirect(new URL("/settings/integrations?error=INVALID_OR_EXPIRED_STATE", origin));
  }

  try {
    const env = getProviderEnvStatus().qboEnv;
    const tokens = await exchangeQboAuthCode({ code, origin });
    const company = await fetchQboCompanyInfo({
      accessToken: tokens.accessToken,
      realmId,
      env
    });

    const accessExp = new Date(Date.now() + tokens.expiresInSeconds * 1000).toISOString();
    const refreshExp = new Date(Date.now() + tokens.refreshExpiresInSeconds * 1000).toISOString();

    await upsertTenantConnection({
      sql,
      tenantId: consumed.tenantId,
      provider: "QBO",
      userId: consumed.userId,
      externalAccountId: realmId,
      externalAccountName: company.companyName,
      environment: env,
      scopes: "com.intuit.quickbooks.accounting",
      bundle: {
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        tokenType: "Bearer",
        realmId
      },
      accessTokenExpiresAt: accessExp,
      refreshTokenExpiresAt: refreshExp,
      lastSyncSummary: {
        companyName: company.companyName,
        country: company.country,
        realmId,
        connectedAt: new Date().toISOString()
      }
    });

    await writeAuditEvent(sql, {
      eventType: "INTEGRATION_QBO_CONNECTED",
      severity: "INFO",
      tenantId: consumed.tenantId,
      actorUserId: consumed.userId,
      ip: clientIp(req.headers),
      metadata: { realmId, companyName: company.companyName, env }
    });

    return NextResponse.redirect(new URL(`${consumed.returnTo}?connected=QBO`, origin));
  } catch (err: unknown) {
    const codeMsg = err instanceof Error ? err.message : "QBO_OAUTH_FAILED";
    return NextResponse.redirect(
      new URL(`/settings/integrations?error=${encodeURIComponent(codeMsg)}`, origin)
    );
  }
}
