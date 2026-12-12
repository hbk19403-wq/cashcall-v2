import { NextResponse, type NextRequest } from "next/server";
import { getControlDb, getSessionSecret, secretsEqual, writeAuditEvent } from "../../../../lib/server-auth";
import { requireSuperAdminApi } from "../../../../lib/admin-guard";
import {
  computeTenantDailyDigest,
  sendDailyBriefEmailViaResend
} from "../../../../lib/daily-brief-dispatcher";
import {
  decryptIntegrationTokens,
  fetchSquareDailySales,
  writeDailySalesToTenantSilo
} from "../../../../lib/live-integrations";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/cron/daily-profit-brief
 * Scheduled daily at 11:00 UTC (6:00 AM EST / 7:00 AM EDT) via vercel.json.
 * Protected by Authorization: Bearer <CRON_SECRET> OR authenticated Super-Admin session.
 *
 * Pipeline:
 *  1. Pulls yesterday's completed Square POS sales for every CONNECTED Square tenant into its isolated Neon silo.
 *  2. Computes yesterday's Owner Earnings ($/day), Gross Margin % & Prime Cost % for every ACTIVE/TRIAL tenant.
 *  3. Dispatches the branded 6:00 AM Daily Profit Brief email via Resend & meters usage in Control Plane.
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const cronSecret = process.env["CRON_SECRET"] ?? "";
  const authHeader = req.headers.get("authorization") ?? "";
  const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  const authorizedByCron = Boolean(cronSecret && bearer && secretsEqual(bearer, cronSecret));

  if (!authorizedByCron) {
    const adminGuard = await requireSuperAdminApi(req);
    if (adminGuard.denied) {
      return NextResponse.json({ error: "UNAUTHORIZED_CRON" }, { status: 401 });
    }
  }

  const sql = getControlDb();
  const masterSecret = getSessionSecret();
  if (!sql) {
    return NextResponse.json({ error: "DATABASE_UNAVAILABLE" }, { status: 503 });
  }

  const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  const monthStart = new Date().toISOString().slice(0, 7) + "-01";

  let squareSyncedCount = 0;
  let briefsDispatched = 0;
  let briefsSkipped = 0;

  // 1. Nightly Square POS Sync for all CONNECTED Square tenants
  if (masterSecret) {
    try {
      const squareConns = (await sql`
        SELECT tenant_id, environment, token_ct_hex, token_iv_hex, token_tag_hex
        FROM tenant_integration_connections
        WHERE provider = 'SQUARE' AND status = 'CONNECTED'
        LIMIT 200
      `) as Array<{
        tenant_id: string;
        environment: string;
        token_ct_hex: string;
        token_iv_hex: string;
        token_tag_hex: string;
      }>;

      for (const c of squareConns) {
        const bundle = decryptIntegrationTokens({
          tenantId: c.tenant_id,
          provider: "SQUARE",
          ctHex: c.token_ct_hex,
          ivHex: c.token_iv_hex,
          tagHex: c.token_tag_hex,
          masterSecret
        });
        if (!bundle?.accessToken) continue;
        try {
          const sales = await fetchSquareDailySales({
            accessToken: bundle.accessToken,
            env: c.environment,
            businessDate: yesterday
          });
          if (sales.grossSalesMillicents > 0n) {
            await writeDailySalesToTenantSilo({
              sql,
              tenantId: c.tenant_id,
              businessDate: yesterday,
              grossPosMillicents: sales.grossSalesMillicents,
              sourceSystem: "SQUARE_NIGHTLY_CRON"
            });
            squareSyncedCount++;
          }
        } catch {
          // Never let one tenant's POS error block other tenants
        }
      }
    } catch {
      /* table may not exist in dev */
    }
  }

  // 2. Dispatch 6:00 AM Daily Profit Briefs to all ACTIVE & TRIAL tenant owners
  const targetTenants = (await sql`
    SELECT DISTINCT ON (t.id)
      t.id AS tenant_id,
      t.display_name,
      u.email AS owner_email
    FROM tenants t
    JOIN tenant_memberships m ON m.tenant_id = t.id AND m.role = 'OWNER' AND m.status = 'ACTIVE'
    JOIN users u ON u.id = m.user_id AND u.status = 'ACTIVE'
    WHERE t.status IN ('ACTIVE', 'TRIAL')
    ORDER BY t.id, m.created_at ASC
    LIMIT 200
  `) as Array<{ tenant_id: string; display_name: string; owner_email: string }>;

  for (const t of targetTenants) {
    // Skip synthetic smoke-test addresses
    if (t.owner_email.includes("+smoketest@")) {
      briefsSkipped++;
      continue;
    }
    try {
      const digest = await computeTenantDailyDigest({
        sql,
        tenantId: t.tenant_id,
        fallbackName: t.display_name
      });
      // Never send an email filled with fabricated numbers when a tenant has no synced data
      if (!digest.isReadyToSend) {
        briefsSkipped++;
        continue;
      }
      const statusSuffix = digest.dayState === "PARTIAL" ? " [Partial Data]" : "";
      const subject = `⚡ 6:00 AM Profit Brief${statusSuffix}: ${digest.formatted.ownerMadePerDay} · ${digest.formatted.grossMarginPct} Gross Margin — ${digest.restaurantName}`;
      const res = await sendDailyBriefEmailViaResend({
        to: t.owner_email,
        subject,
        html: digest.htmlEmail,
        text: digest.plainText
      });
      if (res.sent) {
        briefsDispatched++;
        await sql`
          INSERT INTO public.tenant_monthly_usage (
            tenant_id, usage_month, whatsapp_messages_sent
          ) VALUES (
            ${t.tenant_id}, ${monthStart}::date, 1
          )
          ON CONFLICT (tenant_id, usage_month) DO UPDATE SET
            whatsapp_messages_sent = public.tenant_monthly_usage.whatsapp_messages_sent + 1
        `;
      } else {
        briefsSkipped++;
      }
    } catch {
      briefsSkipped++;
    }
  }

  await writeAuditEvent(sql, {
    eventType: "CRON_DAILY_PROFIT_BRIEF_RUN",
    severity: "INFO",
    metadata: {
      businessDate: yesterday,
      squareSyncedCount,
      tenantsEvaluated: targetTenants.length,
      briefsDispatched,
      briefsSkipped
    }
  });

  return NextResponse.json({
    ok: true,
    businessDate: yesterday,
    squareSyncedCount,
    tenantsEvaluated: targetTenants.length,
    briefsDispatched,
    briefsSkipped
  });
}
