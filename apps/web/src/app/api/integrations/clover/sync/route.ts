import { NextResponse, type NextRequest } from "next/server";
import { formatMillicentsToUsd } from "@cashcall/domain-money";
import { clientIp, getControlDb, getSessionSecret, requireSession, writeAuditEvent } from "../../../../../lib/server-auth";
import {
  decryptIntegrationTokens,
  fetchCloverDailySales,
  writeDailySalesToTenantSilo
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
    SELECT external_account_id, environment, token_ct_hex, token_iv_hex, token_tag_hex, status
    FROM tenant_integration_connections
    WHERE tenant_id = ${session.tenantId} AND provider = 'CLOVER'
    LIMIT 1
  `) as Array<{
    external_account_id: string | null;
    environment: string;
    token_ct_hex: string;
    token_iv_hex: string;
    token_tag_hex: string;
    status: string;
  }>;
  const conn = rows[0];
  if (!conn || conn.status !== "CONNECTED" || !conn.external_account_id) {
    return NextResponse.json({ error: "CLOVER_NOT_CONNECTED" }, { status: 400 });
  }

  const bundle = decryptIntegrationTokens({
    tenantId: session.tenantId,
    provider: "CLOVER",
    ctHex: conn.token_ct_hex,
    ivHex: conn.token_iv_hex,
    tagHex: conn.token_tag_hex,
    masterSecret: secret
  });
  if (!bundle) return NextResponse.json({ error: "TOKEN_DECRYPT_FAILED" }, { status: 500 });

  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  try {
    const sales = await fetchCloverDailySales({
      accessToken: bundle.accessToken,
      merchantId: conn.external_account_id,
      env: conn.environment,
      businessDate: yesterday
    });
    const persisted = await writeDailySalesToTenantSilo({
      sql,
      tenantId: session.tenantId,
      businessDate: yesterday,
      grossPosMillicents: sales.grossSalesMillicents,
      sourceSystem: "CLOVER_LIVE_OAUTH"
    });
    const summary = {
      merchantName: sales.merchantName,
      businessDate: yesterday,
      ordersCount: sales.ordersCount,
      grossSalesFormatted: formatMillicentsToUsd(sales.grossSalesMillicents),
      persistedToSilo: persisted.persisted,
      syncedAt: new Date().toISOString()
    };
    await sql`
      UPDATE tenant_integration_connections
      SET last_sync_at = NOW(), last_sync_status = 'SYNCED',
          last_sync_summary_json = ${JSON.stringify(summary)}::jsonb, updated_at = NOW()
      WHERE tenant_id = ${session.tenantId} AND provider = 'CLOVER'
    `;
    await writeAuditEvent(sql, {
      eventType: "INTEGRATION_CLOVER_SYNCED",
      severity: "INFO",
      tenantId: session.tenantId,
      actorUserId: session.uid,
      ip: clientIp(req.headers),
      metadata: summary
    });
    return NextResponse.json({ ok: true, provider: "CLOVER", summary });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "CLOVER_SYNC_FAILED" },
      { status: 502 }
    );
  }
}
