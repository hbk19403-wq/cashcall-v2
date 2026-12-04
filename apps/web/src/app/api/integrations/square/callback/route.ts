import { NextResponse, type NextRequest } from "next/server";
import { formatMillicentsToUsd } from "@cashcall/domain-money";
import { clientIp, getControlDb, writeAuditEvent } from "../../../../../lib/server-auth";
import {
  consumeOAuthStateNonce,
  exchangeSquareAuthCode,
  fetchSquareDailySales,
  getProviderEnvStatus,
  upsertTenantConnection,
  writeDailySalesToTenantSilo
} from "../../../../../lib/live-integrations";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/integrations/square/callback
 * Verifies CSRF state nonce, exchanges Square OAuth code for encrypted tokens, pulls yesterday's
 * live Square POS sales into the tenant's isolated Neon silo, and redirects cleanly back to UI.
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
  if (!code || !state) {
    return NextResponse.redirect(new URL("/settings/integrations?error=SQUARE_MISSING_PARAMS", origin));
  }

  const sql = getControlDb();
  if (!sql) {
    return NextResponse.redirect(new URL("/settings/integrations?error=DB_UNAVAILABLE", origin));
  }

  const consumed = await consumeOAuthStateNonce({
    sql,
    plainState: state,
    expectedProvider: "SQUARE"
  });
  if (!consumed) {
    return NextResponse.redirect(new URL("/settings/integrations?error=INVALID_OR_EXPIRED_STATE", origin));
  }

  try {
    const env = getProviderEnvStatus().squareEnv;
    const tokens = await exchangeSquareAuthCode({ code, origin, env });
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const sales = await fetchSquareDailySales({
      accessToken: tokens.accessToken,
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
            sourceSystem: "SQUARE_LIVE_OAUTH"
          })
        : { persisted: false, locationId: null };

    await upsertTenantConnection({
      sql,
      tenantId: consumed.tenantId,
      provider: "SQUARE",
      userId: consumed.userId,
      externalAccountId: tokens.merchantId,
      externalAccountName: sales.merchantName,
      environment: env,
      scopes: "MERCHANT_PROFILE_READ ITEMS_READ ORDERS_READ PAYMENTS_READ",
      bundle: {
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        tokenType: "Bearer",
        merchantId: tokens.merchantId
      },
      accessTokenExpiresAt: tokens.expiresAtIso,
      refreshTokenExpiresAt: null,
      lastSyncSummary: {
        merchantName: sales.merchantName,
        locationsCount: sales.locationsCount,
        businessDate: yesterday,
        paymentsCount: sales.paymentsCount,
        grossSalesFormatted: formatMillicentsToUsd(sales.grossSalesMillicents),
        persistedToSilo: persisted.persisted
      }
    });

    await writeAuditEvent(sql, {
      eventType: "INTEGRATION_SQUARE_CONNECTED",
      severity: "INFO",
      tenantId: consumed.tenantId,
      actorUserId: consumed.userId,
      ip: clientIp(req.headers),
      metadata: {
        merchantId: tokens.merchantId,
        merchantName: sales.merchantName,
        locationsCount: sales.locationsCount
      }
    });

    return NextResponse.redirect(new URL(`${consumed.returnTo}?connected=SQUARE`, origin));
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "SQUARE_OAUTH_FAILED";
    return NextResponse.redirect(
      new URL(`/settings/integrations?error=${encodeURIComponent(msg)}`, origin)
    );
  }
}
