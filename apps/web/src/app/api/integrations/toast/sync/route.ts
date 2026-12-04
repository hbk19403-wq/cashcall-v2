import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { formatMillicentsToUsd } from "@cashcall/domain-money";
import { clientIp, getControlDb, requireSession, writeAuditEvent } from "../../../../../lib/server-auth";
import {
  parseToastDailySalesInput,
  upsertTenantConnection,
  writeDailySalesToTenantSilo
} from "../../../../../lib/live-integrations";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const ToastSyncSchema = z.object({
  restaurantGuid: z.string().trim().max(120).optional(),
  storeName: z.string().trim().max(120).optional(),
  rawText: z.string().trim().min(10).max(500_000),
  businessDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
});

/**
 * POST /api/integrations/toast/sync
 * Day-1 Zero-Wait Toast POS Sales Sync:
 *  - Accepts real Toast Daily Sales Summary CSV exports OR Toast automated daily summary email text
 *  - Normalizes gross/net sales, discounts, tax, tips & 3PD commissions in exact bigint millicents
 *  - Writes live daily sales directly into the caller's isolated Neon tenant schema (`daily_sales_ledgers`)
 *  - Marks TOAST as CONNECTED in `tenant_integration_connections` so the 6:00 AM daily profit digest updates immediately
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  const { session } = auth;

  const parsed = ToastSyncSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "INVALID_TOAST_PAYLOAD", message: "Paste a Toast Daily Summary email or CSV export." },
      { status: 400 }
    );
  }

  const sql = getControlDb();
  if (!sql) {
    return NextResponse.json({ error: "DATABASE_UNAVAILABLE" }, { status: 503 });
  }

  const d = parsed.data;
  const toastSales = parseToastDailySalesInput(d.rawText, d.businessDate);
  if (toastSales.netSalesMillicents <= 0n && toastSales.grossPosMillicents <= 0n) {
    return NextResponse.json(
      {
        error: "NO_SALES_TOTAL_FOUND",
        message: "Could not detect Net Sales or Gross Sales dollar amounts in that Toast export."
      },
      { status: 400 }
    );
  }

  const writeResult = await writeDailySalesToTenantSilo({
    sql,
    tenantId: session.tenantId,
    businessDate: toastSales.businessDate,
    grossPosMillicents: toastSales.netSalesMillicents > 0n ? toastSales.netSalesMillicents : toastSales.grossPosMillicents,
    sourceSystem: toastSales.sourceMode
  });

  const summary = {
    sourceMode: toastSales.sourceMode,
    businessDate: toastSales.businessDate,
    grossSalesFormatted: formatMillicentsToUsd(toastSales.grossPosMillicents),
    netSalesFormatted: formatMillicentsToUsd(toastSales.netSalesMillicents),
    discountsFormatted: formatMillicentsToUsd(toastSales.discountsMillicents),
    tipsFormatted: formatMillicentsToUsd(toastSales.tipsMillicents),
    thirdPartyCommFormatted: formatMillicentsToUsd(toastSales.thirdPartyCommMillicents),
    persistedToSilo: writeResult.persisted,
    locationId: writeResult.locationId,
    syncedAt: new Date().toISOString()
  };

  await upsertTenantConnection({
    sql,
    tenantId: session.tenantId,
    provider: "TOAST",
    userId: session.uid,
    externalAccountId: d.restaurantGuid || writeResult.locationId || "toast-day1-sync",
    externalAccountName: d.storeName || "Toast POS (Day-1 Automated Sync)",
    environment: "PRODUCTION",
    scopes: "TOAST_DAILY_CSV_AND_EMAIL_INGEST",
    bundle: {
      accessToken: "toast-day1-email-csv-mode",
      toastRestaurantGuid: d.restaurantGuid || undefined
    },
    accessTokenExpiresAt: null,
    refreshTokenExpiresAt: null,
    lastSyncSummary: summary
  });

  await writeAuditEvent(sql, {
    eventType: "INTEGRATION_TOAST_SYNCED",
    severity: "INFO",
    tenantId: session.tenantId,
    actorUserId: session.uid,
    ip: clientIp(req.headers),
    metadata: summary
  });

  return NextResponse.json({ ok: true, provider: "TOAST", summary });
}
