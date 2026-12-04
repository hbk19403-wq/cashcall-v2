import { NextResponse, type NextRequest } from "next/server";
import { formatMillicentsToUsd } from "@cashcall/domain-money";
import { clientIp, getControlDb, writeAuditEvent } from "../../../../../lib/server-auth";
import {
  consumeOAuthStateNonce,
  exchangeCloverAuthCode,
  fetchCloverDailySales,
  getProviderEnvStatus,
  upsertTenantConnection,
  writeDailySalesToTenantSilo
} from "../../../../../lib/live-integrations";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: NextRequest): Promise<NextResponse> {
  const origin = req.nextUrl.origin;
  const code = req.nextUrl.searchParams.get("code") ?? "";
  const state = req.nextUrl.searchParams.get("state") ?? "";
  const merchantId = req.nextUrl.searchParams.get("merchant_id") ?? "";
  if (!code || !state || !merchantId) {
    return NextResponse.redirect(new URL("/settings/integrations?error=CLOVER_MISSING_PARAMS", origin));
  }

  const sql = getControlDb();
  if (!sql) {
    return NextResponse.redirect(new URL("/settings/integrations?error=DB_UNAVAILABLE", origin));
  }
  const consumed = await consumeOAuthStateNonce({
    sql,
    plainState: state,
    expectedProvider: "CLOVER"
  });
  if (!consumed) {
    return NextResponse.redirect(new URL("/settings/integrations?error=INVALID_OR_EXPIRED_STATE", origin));
  }

  try {
    const env = getProviderEnvStatus().cloverEnv;
    const tokens = await exchangeCloverAuthCode({ code, env });
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const sales = await fetchCloverDailySales({
      accessToken: tokens.accessToken,
      merchantId,
      env,
      businessDate: yesterday
    });

    const persisted =
      sales.grossSalesMillicents > 0n
        ? await writeDailySalesToTenantSilo({
            sql,
            tenantId: consumed.tenantId,
            businessDate: yesterday,
            grossPosMillicents: sales.grossSalesMillicents,
            sourceSystem: "CLOVER_LIVE_OAUTH"
          })
        : { persisted: false, locationId: null };

    await upsertTenantConnection({
      sql,
      tenantId: consumed.tenantId,
      provider: "CLOVER",
      userId: consumed.userId,
      externalAccountId: merchantId,
      externalAccountName: sales.merchantName,
      environment: env,
      scopes: "MERCHANT_READ ORDERS_READ PAYMENTS_READ",
      bundle: {
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        merchantId
      },
      accessTokenExpiresAt: null,
      refreshTokenExpiresAt: null,
      lastSyncSummary: {
        merchantName: sales.merchantName,
        businessDate: yesterday,
        ordersCount: sales.ordersCount,
        grossSalesFormatted: formatMillicentsToUsd(sales.grossSalesMillicents),
        persistedToSilo: persisted.persisted
      }
    });

    await writeAuditEvent(sql, {
      eventType: "INTEGRATION_CLOVER_CONNECTED",
      severity: "INFO",
      tenantId: consumed.tenantId,
      actorUserId: consumed.userId,
      ip: clientIp(req.headers),
      metadata: { merchantId, merchantName: sales.merchantName, env }
    });

    return NextResponse.redirect(new URL(`${consumed.returnTo}?connected=CLOVER`, origin));
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "CLOVER_OAUTH_FAILED";
    return NextResponse.redirect(
      new URL(`/settings/integrations?error=${encodeURIComponent(msg)}`, origin)
    );
  }
}
