import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { clientIp, getControlDb, requireSession, writeAuditEvent } from "../../../../lib/server-auth";
import {
  getCloverRedirectUri,
  getProviderEnvStatus,
  getQboRedirectUri,
  getSquareRedirectUri,
  getXeroRedirectUri
} from "../../../../lib/live-integrations";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const DisconnectSchema = z.object({
  provider: z.enum(["QBO", "SQUARE", "TOAST", "CLOVER", "XERO", "PAYROLL"])
});

export async function GET(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  const { session } = auth;
  const sql = getControlDb();
  const envStatus = getProviderEnvStatus();
  const origin = req.nextUrl.origin;

  let inboundEmail = `${session.tenantId.replace(/[^a-z0-9-]/gi, "").toLowerCase()}@ap.cashcall.io`;
  let connections: Array<{
    provider: string;
    status: string;
    external_account_id: string | null;
    external_account_name: string | null;
    environment: string;
    last_sync_at: string | null;
    last_sync_status: string | null;
    last_sync_summary_json: Record<string, unknown>;
  }> = [];

  if (sql) {
    try {
      const [tenantRows, connRows] = await Promise.all([
        sql`SELECT inbound_email_token FROM tenants WHERE id = ${session.tenantId} LIMIT 1`,
        sql`
          SELECT provider, status, external_account_id, external_account_name,
                 environment, last_sync_at, last_sync_status, last_sync_summary_json
          FROM tenant_integration_connections
          WHERE tenant_id = ${session.tenantId}
          ORDER BY provider ASC
        `
      ]);
      const tok = (tenantRows as Array<{ inbound_email_token?: string }>)[0]?.inbound_email_token;
      if (tok) inboundEmail = `${tok}@ap.cashcall.io`;
      connections = connRows as typeof connections;
    } catch {
      // Resilient before migration runs locally
    }
  }

  const res = NextResponse.json({
    tenantId: session.tenantId,
    envStatus,
    redirectUris: {
      qbo: getQboRedirectUri(origin),
      xero: getXeroRedirectUri(origin),
      square: getSquareRedirectUri(origin),
      clover: getCloverRedirectUri(origin)
    },
    toastInboundEmail: inboundEmail,
    connections
  });
  res.headers.set("Cache-Control", "no-store");
  return res;
}

export async function DELETE(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  const { session } = auth;

  if (session.role !== "OWNER" && session.role !== "CPA_ADVISOR" && session.role !== "MULTI_UNIT_DIRECTOR") {
    return NextResponse.json({ error: "FORBIDDEN" }, { status: 403 });
  }

  const parsed = DisconnectSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_PROVIDER" }, { status: 400 });
  }

  const sql = getControlDb();
  if (!sql) return NextResponse.json({ error: "DATABASE_UNAVAILABLE" }, { status: 503 });

  await sql`
    UPDATE tenant_integration_connections
    SET status = 'DISCONNECTED',
        token_ct_hex = '',
        token_iv_hex = '',
        token_tag_hex = '',
        updated_at = NOW()
    WHERE tenant_id = ${session.tenantId}
      AND provider = ${parsed.data.provider}
  `;

  await writeAuditEvent(sql, {
    eventType: `INTEGRATION_${parsed.data.provider}_DISCONNECTED`,
    severity: "WARN",
    tenantId: session.tenantId,
    actorUserId: session.uid,
    ip: clientIp(req.headers),
    metadata: { provider: parsed.data.provider }
  });

  return NextResponse.json({ ok: true, provider: parsed.data.provider, status: "DISCONNECTED" });
}
