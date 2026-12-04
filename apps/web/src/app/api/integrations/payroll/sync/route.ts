import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { formatBpsPercent, formatMillicentsToUsd } from "@cashcall/domain-money";
import { clientIp, getControlDb, requireSession, writeAuditEvent } from "../../../../../lib/server-auth";
import {
  parsePayrollRegisterCsv,
  upsertTenantConnection,
  writeDailyLaborToTenantSilo
} from "../../../../../lib/live-integrations";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const PayrollSyncSchema = z.object({
  providerName: z.enum(["ADP Run / WFN", "Gusto", "QuickBooks Payroll", "Paychex", "Other"]).default("ADP Run / WFN"),
  csvText: z.string().trim().min(15).max(500_000)
});

/**
 * POST /api/integrations/payroll/sync
 * Day-1 Burdened Labor Register Ingestion (ADP / Gusto / Paychex / QBO Payroll CSV):
 *  - Parses regular wages, overtime, salary, employer FICA/FUTA/SUTA & benefits in exact bigint millicents
 *  - Prorates cleanly across pay-period days & writes into the caller's isolated Neon `daily_labor_ledgers`
 *  - Completes the Day-1 Prime Cost Triangle (POS Sales + Invoices + Burdened Labor) for the 6:00 AM Brief
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  const { session } = auth;

  const parsed = PayrollSyncSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "INVALID_PAYROLL_PAYLOAD", message: "Upload or paste a valid payroll register CSV." },
      { status: 400 }
    );
  }

  const sql = getControlDb();
  if (!sql) {
    return NextResponse.json({ error: "DATABASE_UNAVAILABLE" }, { status: 503 });
  }

  let payroll;
  try {
    payroll = parsePayrollRegisterCsv(parsed.data.csvText, parsed.data.providerName);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "PAYROLL_PARSE_FAILED";
    return NextResponse.json(
      { error: msg, message: "Could not detect wage columns (reg_pay, ot_pay, salary_pay) in CSV." },
      { status: 400 }
    );
  }

  const writeRes = await writeDailyLaborToTenantSilo({
    sql,
    tenantId: session.tenantId,
    businessDate: payroll.periodEnd,
    payroll,
    sourceSystem: `PAYROLL_CSV_${parsed.data.providerName.replace(/[^A-Z0-9]+/gi, "_").toUpperCase()}`
  });

  const summary = {
    providerName: parsed.data.providerName,
    periodStart: payroll.periodStart,
    periodEnd: payroll.periodEnd,
    periodDays: payroll.periodDays,
    employeeCount: payroll.employeeCount,
    totalBurdenedLaborFormatted: formatMillicentsToUsd(payroll.totalBurdenedLaborMillicents),
    overtimeFormatted: formatMillicentsToUsd(payroll.hourlyOvertimeMillicents),
    employerBurdenFormatted: formatMillicentsToUsd(payroll.employerBurdenMillicents),
    effectiveBurdenPct: formatBpsPercent(payroll.effectiveBurdenBps),
    dailyProratedLaborFormatted: formatMillicentsToUsd(payroll.dailyProratedTotalMc),
    persistedToSilo: writeRes.persisted,
    locationId: writeRes.locationId,
    syncedAt: new Date().toISOString()
  };

  await upsertTenantConnection({
    sql,
    tenantId: session.tenantId,
    provider: "PAYROLL",
    userId: session.uid,
    externalAccountId: writeRes.locationId || "payroll-day1-csv",
    externalAccountName: `${parsed.data.providerName} (${payroll.employeeCount} staff)`,
    environment: "PRODUCTION",
    scopes: "PAYROLL_BURDENED_LABOR_CSV",
    bundle: { accessToken: "payroll-day1-csv-mode" },
    accessTokenExpiresAt: null,
    refreshTokenExpiresAt: null,
    lastSyncSummary: summary
  });

  await writeAuditEvent(sql, {
    eventType: "INTEGRATION_PAYROLL_SYNCED",
    severity: "INFO",
    tenantId: session.tenantId,
    actorUserId: session.uid,
    ip: clientIp(req.headers),
    metadata: summary
  });

  return NextResponse.json({ ok: true, provider: "PAYROLL", summary });
}
