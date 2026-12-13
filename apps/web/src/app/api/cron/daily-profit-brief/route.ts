import { NextResponse, type NextRequest } from "next/server";
import {
  dispatchDualVerticalDigests,
  resolveTargetBusinessDateForDigest,
  type DigestTransport
} from "@cashcall/integrations";
import {
  getControlDb,
  getSessionSecret,
  secretsEqual,
  writeAuditEvent
} from "../../../../lib/server-auth";
import { requireSuperAdminApi } from "../../../../lib/admin-guard";
import {
  sendDailyBriefEmailViaResend,
  sendDailyBriefViaTwilio
} from "../../../../lib/daily-brief-dispatcher";
import {
  createPostgresDigestDispatchStore,
  loadTenantDigestTargets
} from "../../../../lib/digest-repo";
import {
  decryptIntegrationTokens,
  fetchSquareDailySales,
  writeDailySalesToTenantSilo
} from "../../../../lib/live-integrations";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function buildMultiChannelTransport(): DigestTransport {
  return {
    async send(msg) {
      if (msg.channel === "EMAIL") {
        const res = await sendDailyBriefEmailViaResend({
          to: msg.recipientAddress,
          subject: msg.subject,
          html: msg.htmlEmail,
          text: msg.plainText
        });
        return {
          sent: res.sent,
          providerMessageId: res.providerId ?? null,
          ...(res.reason ? { reason: res.reason } : {})
        };
      }
      // WHATSAPP or SMS via Twilio
      const res = await sendDailyBriefViaTwilio({
        toE164: msg.recipientAddress,
        bodyText: msg.plainText
      });
      return {
        sent: res.sent,
        providerMessageId: res.sid ?? null,
        ...(res.reason ? { reason: res.reason } : {})
      };
    }
  };
}

/**
 * GET /api/cron/daily-profit-brief
 * Dual-Vertical 6:00 AM Local-Time Digest Dispatcher (Restaurants + Hotels & Motels).
 *
 * Protected by `Authorization: Bearer <CRON_SECRET>` OR authenticated Super-Admin session.
 *
 * Pipeline:
 *  1. Syncs yesterday's completed Square POS sales for CONNECTED Square tenants (in ET/local date).
 *  2. Evaluates every active member × location across BOTH `HOTEL` and `RESTAURANT` verticals in
 *     each location's own IANA timezone + per-user `daily_brief_local_time`.
 *  3. Reads EXCLUSIVELY from stored `daily_kpi_snapshots` (zero invented defaults), applies
 *     role-based redaction, enforces strict PostgreSQL idempotency per `(user_id, location_id,
 *     business_date, channel)`, and dispatches via Email / WhatsApp / SMS.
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

  const nowParam = req.nextUrl.searchParams.get("nowUtc");
  const utcInstantMs = nowParam && !Number.isNaN(Date.parse(nowParam))
    ? Date.parse(nowParam)
    : Date.now();
  const ignoreSendWindow = req.nextUrl.searchParams.get("ignoreWindow") === "true";
  const windowMinRaw = Number(req.nextUrl.searchParams.get("windowMinutes") ?? "60");
  const windowMinutes =
    Number.isFinite(windowMinRaw) && windowMinRaw >= 5 && windowMinRaw <= 120
      ? Math.trunc(windowMinRaw)
      : 60;

  const posTargetDate = resolveTargetBusinessDateForDigest({
    utcInstantMs,
    timeZone: "America/New_York",
    vertical: "RESTAURANT"
  });
  const monthStart = `${posTargetDate.slice(0, 7)}-01`;

  let squareSyncedCount = 0;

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
            businessDate: posTargetDate
          });
          if (sales.grossSalesMillicents > 0n) {
            await writeDailySalesToTenantSilo({
              sql,
              tenantId: c.tenant_id,
              businessDate: posTargetDate,
              grossPosMillicents: sales.grossSalesMillicents,
              sourceSystem: "SQUARE_NIGHTLY_CRON"
            });
            squareSyncedCount++;
          }
        } catch {
          // Isolate per-tenant POS errors
        }
      }
    } catch {
      /* integration table may not exist in dev */
    }
  }

  // 2. Dispatch Dual-Vertical Snapshot-Only Digests across all ACTIVE & TRIAL tenants
  const activeTenants = (await sql`
    SELECT id AS tenant_id
    FROM tenants
    WHERE status IN ('ACTIVE', 'TRIAL')
    ORDER BY created_at ASC
    LIMIT 200
  `) as Array<{ tenant_id: string }>;

  const transport = buildMultiChannelTransport();
  let evaluatedTargets = 0;
  let sentCount = 0;
  let duplicateSkippedCount = 0;
  let outsideWindowCount = 0;
  let missingDataSkippedCount = 0;
  let failedCount = 0;

  for (const t of activeTenants) {
    try {
      const targets = await loadTenantDigestTargets({ sql, tenantId: t.tenant_id });
      if (targets.length === 0) continue;

      const store = createPostgresDigestDispatchStore({ sql, tenantId: t.tenant_id });
      const res = await dispatchDualVerticalDigests({
        utcInstantMs,
        targets,
        store,
        transport,
        windowMinutes,
        ignoreSendWindow
      });

      evaluatedTargets += res.evaluatedTargets;
      sentCount += res.sentCount;
      duplicateSkippedCount += res.duplicateSkippedCount;
      outsideWindowCount += res.outsideWindowCount;
      missingDataSkippedCount += res.missingDataSkippedCount;
      failedCount += res.failedCount;

      if (res.sentCount > 0) {
        await sql`
          INSERT INTO public.tenant_monthly_usage (
            tenant_id, usage_month, whatsapp_messages_sent
          ) VALUES (
            ${t.tenant_id}, ${monthStart}::date, ${res.sentCount}
          )
          ON CONFLICT (tenant_id, usage_month) DO UPDATE SET
            whatsapp_messages_sent = public.tenant_monthly_usage.whatsapp_messages_sent + ${res.sentCount}
        `;
      }
    } catch {
      failedCount++;
    }
  }

  await writeAuditEvent(sql, {
    eventType: "CRON_DAILY_PROFIT_BRIEF_RUN",
    severity: "INFO",
    metadata: {
      utcInstantIso: new Date(utcInstantMs).toISOString(),
      squareSyncedCount,
      tenantsEvaluated: activeTenants.length,
      evaluatedTargets,
      sentCount,
      duplicateSkippedCount,
      outsideWindowCount,
      missingDataSkippedCount,
      failedCount
    }
  });

  return NextResponse.json({
    ok: true,
    utcInstantIso: new Date(utcInstantMs).toISOString(),
    squareSyncedCount,
    tenantsEvaluated: activeTenants.length,
    evaluatedTargets,
    sentCount,
    duplicateSkippedCount,
    outsideWindowCount,
    missingDataSkippedCount,
    failedCount
  });
}
