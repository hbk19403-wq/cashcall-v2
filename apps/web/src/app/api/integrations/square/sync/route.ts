import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { formatMillicentsToUsd } from "@cashcall/domain-money";
import { clientIp, getControlDb, getSessionSecret, requireSession, writeAuditEvent } from "../../../../../lib/server-auth";
import {
  decryptIntegrationTokens,
  fetchSquareDailySales,
  writeDailySalesToTenantSilo
} from "../../../../../lib/live-integrations";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const SyncSquareSchema = z.object({
  businessDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
});

/**
 * POST /api/integrations/square/sync
 * Pulls live Square POS daily completed payments and writes exact bigint millicent totals
 * strictly into the caller's isolated Neon tenant schema (`daily_sales_ledgers`).
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  const { session } = auth;

  const parsed = SyncSquareSchema.safeParse(await req.json().catch(() => ({})));
  const businessDate =
    (parsed.success ? parsed.data.businessDate : undefined) ??
    new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

  const sql = getControlDb();
  const secret = getSessionSecret();
  if (!sql || !secret) {
    return NextResponse.json({ error: "SERVER_UNCONFIGURED" }, { status: 503 });
  }

  const rows = (await sql`
    SELECT external_account_id, external_account_name, environment,
           token_ct_hex, token_iv_hex, token_tag_hex, status
    FROM tenant_integration_connections
    WHERE tenant_id = ${session.tenantId} AND provider = 'SQUARE'
    LIMIT 1
  `) as Array<{
    external_account_id: string | null;
    external_account_name: string | null;
    environment: string;
    token_ct_hex: string;
    token_iv_hex: string;
    token_tag_hex: string;
    status: string;
  }>;

  const conn = rows[0];
  if (!conn || conn.status !== "CONNECTED") {
    return NextResponse.json(
      { error: "SQUARE_NOT_CONNECTED", message: "Connect Square POS first." },
      { status: 400 }
    );
  }

  const bundle = decryptIntegrationTokens({
    tenantId: session.tenantId,
    provider: "SQUARE",
    ctHex: conn.token_ct_hex,
    ivHex: conn.token_iv_hex,
    tagHex: conn.token_tag_hex,
    masterSecret: secret
  });
  if (!bundle) {
    return NextResponse.json({ error: "TOKEN_DECRYPT_FAILED" }, { status: 500 });
  }

  try {
    const sales = await fetchSquareDailySales({
      accessToken: bundle.accessToken,
      env: conn.environment,
      businessDate
    });

    const persisted = await writeDailySalesToTenantSilo({
      sql,
      tenantId: session.tenantId,
      businessDate,
      grossPosMillicents: sales.grossSalesMillicents,
      sourceSystem: "SQUARE_LIVE_OAUTH"
    });

    const summary = {
      merchantName: sales.merchantName,
      businessDate,
      locationsCount: sales.locationsCount,
      paymentsCount: sales.paymentsCount,
      grossSalesFormatted: formatMillicentsToUsd(sales.grossSalesMillicents),
      tipsFormatted: formatMillicentsToUsd(sales.tipsMillicents),
      persistedToSilo: persisted.persisted,
      locationId: persisted.locationId,
      syncedAt: new Date().toISOString()
    };

    await sql`
      UPDATE tenant_integration_connections
      SET last_sync_at = NOW(),
          last_sync_status = 'SYNCED',
          last_sync_summary_json = ${JSON.stringify(summary)}::jsonb,
          updated_at = NOW()
      WHERE tenant_id = ${session.tenantId} AND provider = 'SQUARE'
    `;

    await writeAuditEvent(sql, {
      eventType: "INTEGRATION_SQUARE_SYNCED",
      severity: "INFO",
      tenantId: session.tenantId,
      actorUserId: session.uid,
      ip: clientIp(req.headers),
      metadata: summary
    });

    return NextResponse.json({ ok: true, provider: "SQUARE", summary });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "SQUARE_SYNC_FAILED";
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
