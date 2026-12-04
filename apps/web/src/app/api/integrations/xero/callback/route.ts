import { NextResponse, type NextRequest } from "next/server";
import { clientIp, getControlDb, writeAuditEvent } from "../../../../../lib/server-auth";
import {
  consumeOAuthStateNonce,
  exchangeXeroAuthCode,
  fetchXeroOrgAndAccounts,
  upsertTenantConnection
} from "../../../../../lib/live-integrations";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: NextRequest): Promise<NextResponse> {
  const origin = req.nextUrl.origin;
  const errParam = req.nextUrl.searchParams.get("error");
  if (errParam) {
    return NextResponse.redirect(
      new URL(`/settings/integrations?error=${encodeURIComponent(errParam)}`, origin)
    );
  }

  const code = req.nextUrl.searchParams.get("code") ?? "";
  const state = req.nextUrl.searchParams.get("state") ?? "";
  if (!code || !state) {
    return NextResponse.redirect(new URL("/settings/integrations?error=XERO_MISSING_PARAMS", origin));
  }

  const sql = getControlDb();
  if (!sql) return NextResponse.redirect(new URL("/settings/integrations?error=DB_UNAVAILABLE", origin));

  const consumed = await consumeOAuthStateNonce({
    sql,
    plainState: state,
    expectedProvider: "XERO"
  });
  if (!consumed) {
    return NextResponse.redirect(new URL("/settings/integrations?error=INVALID_OR_EXPIRED_STATE", origin));
  }

  try {
    const tokens = await exchangeXeroAuthCode({ code, origin });
    const org = await fetchXeroOrgAndAccounts(tokens.accessToken);
    const accessExp = new Date(Date.now() + tokens.expiresInSeconds * 1000).toISOString();

    await upsertTenantConnection({
      sql,
      tenantId: consumed.tenantId,
      provider: "XERO",
      userId: consumed.userId,
      externalAccountId: org.xeroTenantId,
      externalAccountName: org.orgName,
      environment: "PRODUCTION",
      scopes: "offline_access accounting.transactions accounting.contacts accounting.settings",
      bundle: {
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        xeroTenantId: org.xeroTenantId
      },
      accessTokenExpiresAt: accessExp,
      refreshTokenExpiresAt: null,
      lastSyncSummary: {
        orgName: org.orgName,
        xeroTenantId: org.xeroTenantId,
        accountsDiscovered: org.accountsDiscovered,
        mappedFoodCogs: org.mappedFoodCogs,
        connectedAt: new Date().toISOString()
      }
    });

    await writeAuditEvent(sql, {
      eventType: "INTEGRATION_XERO_CONNECTED",
      severity: "INFO",
      tenantId: consumed.tenantId,
      actorUserId: consumed.userId,
      ip: clientIp(req.headers),
      metadata: { xeroTenantId: org.xeroTenantId, orgName: org.orgName }
    });

    return NextResponse.redirect(new URL(`${consumed.returnTo}?connected=XERO`, origin));
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "XERO_OAUTH_FAILED";
    return NextResponse.redirect(
      new URL(`/settings/integrations?error=${encodeURIComponent(msg)}`, origin)
    );
  }
}
