import { NextResponse, type NextRequest } from "next/server";
import { clientIp, getControlDb, getSessionSecret, requireSession, writeAuditEvent } from "../../../../../lib/server-auth";
import {
  decryptIntegrationTokens,
  encryptIntegrationTokens,
  fetchQboChartOfAccountsSummary,
  refreshQboAccessToken
} from "../../../../../lib/live-integrations";
import { resolveTenantSchemaName, tenantSchemaExists } from "../../../../../lib/tenant-silo";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST /api/integrations/qbo/sync
 * Runs a live tenant-scoped QuickBooks Online sync:
 *  - Decrypts per-tenant AES-256-GCM tokens and silently refreshes if expiring within 5 minutes
 *  - Queries live QBO Chart of Accounts to map Food COGS, AP, and Sales accounts
 *  - Counts verified invoices inside the caller's isolated Neon schema ready for ±$0.02 Bill sync
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  const { session } = auth;

  const sql = getControlDb();
  const secret = getSessionSecret();
  if (!sql || !secret) {
    return NextResponse.json({ error: "SERVER_UNCONFIGURED" }, { status: 503 });
  }

  const rows = (await sql`
    SELECT external_account_id, external_account_name, environment,
           token_ct_hex, token_iv_hex, token_tag_hex, access_token_expires_at, status
    FROM tenant_integration_connections
    WHERE tenant_id = ${session.tenantId} AND provider = 'QBO'
    LIMIT 1
  `) as Array<{
    external_account_id: string | null;
    external_account_name: string | null;
    environment: string;
    token_ct_hex: string;
    token_iv_hex: string;
    token_tag_hex: string;
    access_token_expires_at: string | null;
    status: string;
  }>;

  const conn = rows[0];
  if (!conn || conn.status !== "CONNECTED" || !conn.external_account_id) {
    return NextResponse.json(
      { error: "QBO_NOT_CONNECTED", message: "Connect QuickBooks Online first." },
      { status: 400 }
    );
  }

  const bundle = decryptIntegrationTokens({
    tenantId: session.tenantId,
    provider: "QBO",
    ctHex: conn.token_ct_hex,
    ivHex: conn.token_iv_hex,
    tagHex: conn.token_tag_hex,
    masterSecret: secret
  });
  if (!bundle) {
    return NextResponse.json({ error: "TOKEN_DECRYPT_FAILED" }, { status: 500 });
  }

  try {
    let accessToken = bundle.accessToken;
    const expMs = conn.access_token_expires_at ? new Date(conn.access_token_expires_at).getTime() : 0;
    if (bundle.refreshToken && (!expMs || expMs < Date.now() + 5 * 60 * 1000)) {
      const refreshed = await refreshQboAccessToken(bundle.refreshToken);
      accessToken = refreshed.accessToken;
      const reEnc = encryptIntegrationTokens({
        tenantId: session.tenantId,
        provider: "QBO",
        bundle: {
          ...bundle,
          accessToken: refreshed.accessToken,
          refreshToken: refreshed.refreshToken
        },
        masterSecret: secret
      });
      const nextExp = new Date(Date.now() + refreshed.expiresInSeconds * 1000).toISOString();
      await sql`
        UPDATE tenant_integration_connections
        SET token_ct_hex = ${reEnc.ctHex}, token_iv_hex = ${reEnc.ivHex}, token_tag_hex = ${reEnc.tagHex},
            access_token_expires_at = ${nextExp}::timestamptz, updated_at = NOW()
        WHERE tenant_id = ${session.tenantId} AND provider = 'QBO'
      `;
    }

    const coa = await fetchQboChartOfAccountsSummary({
      accessToken,
      realmId: conn.external_account_id,
      env: conn.environment
    });

    // Count verified invoices in the caller's isolated Neon schema ready for Bill posting
    let verifiedInvoicesInSilo = 0;
    const schemaName = resolveTenantSchemaName(session.tenantId);
    if (await tenantSchemaExists(sql, schemaName)) {
      const invRes = (await sql.transaction([
        sql.query(`SET LOCAL app.role = 'SYSTEM_WORKER'`),
        sql.query(`SELECT count(*)::int AS cnt FROM "${schemaName}".invoices WHERE math_verified = TRUE`)
      ])) as [unknown, Array<{ cnt: number }>];
      verifiedInvoicesInSilo = invRes[1]?.[0]?.cnt ?? 0;
    }

    const summary = {
      companyName: conn.external_account_name,
      realmId: conn.external_account_id,
      accountsDiscovered: coa.totalAccounts,
      mappedFoodCogs: coa.foodCogsAccount?.name ?? "Default Food COGS",
      mappedAp: coa.apAccount?.name ?? "Accounts Payable",
      mappedSales: coa.salesAccount?.name ?? "Restaurant Sales",
      verifiedInvoicesReady: verifiedInvoicesInSilo,
      syncedAt: new Date().toISOString()
    };

    await sql`
      UPDATE tenant_integration_connections
      SET last_sync_at = NOW(),
          last_sync_status = 'SYNCED',
          last_sync_summary_json = ${JSON.stringify(summary)}::jsonb,
          updated_at = NOW()
      WHERE tenant_id = ${session.tenantId} AND provider = 'QBO'
    `;

    await writeAuditEvent(sql, {
      eventType: "INTEGRATION_QBO_SYNCED",
      severity: "INFO",
      tenantId: session.tenantId,
      actorUserId: session.uid,
      ip: clientIp(req.headers),
      metadata: summary
    });

    return NextResponse.json({ ok: true, provider: "QBO", summary });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "QBO_SYNC_FAILED";
    await sql`
      UPDATE tenant_integration_connections
      SET last_sync_status = 'ERROR', updated_at = NOW()
      WHERE tenant_id = ${session.tenantId} AND provider = 'QBO'
    `;
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
