import { NextResponse, type NextRequest } from "next/server";
import { clientIp, getControlDb, getSessionSecret, requireSession, writeAuditEvent } from "../../../../../lib/server-auth";
import {
  decryptIntegrationTokens,
  encryptIntegrationTokens,
  fetchXeroOrgAndAccounts,
  refreshXeroAccessToken
} from "../../../../../lib/live-integrations";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  const { session } = auth;

  const sql = getControlDb();
  const secret = getSessionSecret();
  if (!sql || !secret) return NextResponse.json({ error: "SERVER_UNCONFIGURED" }, { status: 503 });

  const rows = (await sql`
    SELECT external_account_id, token_ct_hex, token_iv_hex, token_tag_hex, access_token_expires_at, status
    FROM tenant_integration_connections
    WHERE tenant_id = ${session.tenantId} AND provider = 'XERO'
    LIMIT 1
  `) as Array<{
    external_account_id: string | null;
    token_ct_hex: string;
    token_iv_hex: string;
    token_tag_hex: string;
    access_token_expires_at: string | null;
    status: string;
  }>;
  const conn = rows[0];
  if (!conn || conn.status !== "CONNECTED") {
    return NextResponse.json({ error: "XERO_NOT_CONNECTED" }, { status: 400 });
  }

  const bundle = decryptIntegrationTokens({
    tenantId: session.tenantId,
    provider: "XERO",
    ctHex: conn.token_ct_hex,
    ivHex: conn.token_iv_hex,
    tagHex: conn.token_tag_hex,
    masterSecret: secret
  });
  if (!bundle) return NextResponse.json({ error: "TOKEN_DECRYPT_FAILED" }, { status: 500 });

  try {
    let accessToken = bundle.accessToken;
    const expMs = conn.access_token_expires_at ? new Date(conn.access_token_expires_at).getTime() : 0;
    if (bundle.refreshToken && (!expMs || expMs < Date.now() + 5 * 60 * 1000)) {
      const refreshed = await refreshXeroAccessToken(bundle.refreshToken);
      accessToken = refreshed.accessToken;
      const reEnc = encryptIntegrationTokens({
        tenantId: session.tenantId,
        provider: "XERO",
        bundle: { ...bundle, accessToken: refreshed.accessToken, refreshToken: refreshed.refreshToken },
        masterSecret: secret
      });
      const nextExp = new Date(Date.now() + refreshed.expiresInSeconds * 1000).toISOString();
      await sql`
        UPDATE tenant_integration_connections
        SET token_ct_hex = ${reEnc.ctHex}, token_iv_hex = ${reEnc.ivHex}, token_tag_hex = ${reEnc.tagHex},
            access_token_expires_at = ${nextExp}::timestamptz, updated_at = NOW()
        WHERE tenant_id = ${session.tenantId} AND provider = 'XERO'
      `;
    }

    const org = await fetchXeroOrgAndAccounts(accessToken);
    const summary = {
      orgName: org.orgName,
      xeroTenantId: org.xeroTenantId,
      accountsDiscovered: org.accountsDiscovered,
      mappedFoodCogs: org.mappedFoodCogs,
      syncedAt: new Date().toISOString()
    };

    await sql`
      UPDATE tenant_integration_connections
      SET last_sync_at = NOW(), last_sync_status = 'SYNCED',
          last_sync_summary_json = ${JSON.stringify(summary)}::jsonb, updated_at = NOW()
      WHERE tenant_id = ${session.tenantId} AND provider = 'XERO'
    `;

    await writeAuditEvent(sql, {
      eventType: "INTEGRATION_XERO_SYNCED",
      severity: "INFO",
      tenantId: session.tenantId,
      actorUserId: session.uid,
      ip: clientIp(req.headers),
      metadata: summary
    });

    return NextResponse.json({ ok: true, provider: "XERO", summary });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "XERO_SYNC_FAILED" },
      { status: 502 }
    );
  }
}
