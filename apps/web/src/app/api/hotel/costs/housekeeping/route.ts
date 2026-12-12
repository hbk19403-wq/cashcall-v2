import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  formatMillicentsToUsdOrNoData,
  parseDollarsToMillicents
} from "@cashcall/domain-money";
import { parseHousekeepingTimeclockCsv } from "@cashcall/integrations";
import { getControlDb, requireSession } from "../../../../../lib/server-auth";
import { canWriteHotelNightAudit } from "../../../../../lib/hotel-night-audit-repo";
import {
  formatTenthsMinutes,
  persistHousekeepingMetricsAndRecompute
} from "../../../../../lib/hotel-costs-repo";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const HousekeepingUploadSchema = z.object({
  locationId: z.string().trim().min(2).max(80),
  csvBase64: z.string().min(4),
  biWeeklyPayrollTotalUsd: z.string().optional(),
  payPeriodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  payPeriodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  employerBurdenBps: z.coerce.number().int().min(0).max(5000).default(1250),
  targetMinutesPerCheckout: z.coerce.number().int().min(15).max(60).default(30),
  targetMinutesPerStayover: z.coerce.number().int().min(0).max(45).default(15),
  alertThresholdMinutesPerCheckout: z.coerce.number().int().min(20).max(60).default(35)
});

/**
 * POST /api/hotel/costs/housekeeping
 * Parses a housekeeping timeclock / bi-weekly payroll CSV, allocates payroll strictly by
 * worked minutes across the pay period, evaluates minutes-per-room thresholds against
 * PMS check-outs/stayovers, and recomputes daily CPOR / Net RevPAR snapshots.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  const { session } = auth;

  const parsed = HousekeepingUploadSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_HOUSEKEEPING_PAYLOAD" }, { status: 400 });
  }

  if (!canWriteHotelNightAudit(session, parsed.data.locationId)) {
    return NextResponse.json({ error: "FORBIDDEN_LOCATION_SCOPE" }, { status: 403 });
  }

  const content = Buffer.from(parsed.data.csvBase64, "base64");
  if (content.length > 5 * 1024 * 1024) {
    return NextResponse.json({ error: "FILE_TOO_LARGE_MAX_5MB" }, { status: 413 });
  }

  let biWeeklyTotalMc: bigint | undefined;
  if (parsed.data.biWeeklyPayrollTotalUsd && parsed.data.biWeeklyPayrollTotalUsd.trim() !== "") {
    try {
      biWeeklyTotalMc = parseDollarsToMillicents(parsed.data.biWeeklyPayrollTotalUsd);
    } catch {
      return NextResponse.json({ error: "INVALID_PAYROLL_AMOUNT" }, { status: 400 });
    }
  }

  const payrollRunId = `hkpr_${crypto.randomBytes(6).toString("hex")}`;
  const csvResult = parseHousekeepingTimeclockCsv({
    locationId: parsed.data.locationId,
    payrollRunId,
    content,
    employerBurdenBps: parsed.data.employerBurdenBps,
    ...(biWeeklyTotalMc !== undefined
      ? { biWeeklyPayrollTotalMillicents: biWeeklyTotalMc }
      : {}),
    ...(parsed.data.payPeriodStart ? { payPeriodStart: parsed.data.payPeriodStart } : {}),
    ...(parsed.data.payPeriodEnd ? { payPeriodEnd: parsed.data.payPeriodEnd } : {})
  });

  if (!csvResult.ok) {
    return NextResponse.json(
      {
        ok: false,
        rejectionCode: csvResult.rejectionCode,
        rejectionReason: csvResult.rejectionReason,
        payloadShape: csvResult.payloadShape
      },
      { status: 422 }
    );
  }

  const sql = getControlDb();
  if (!sql) {
    return NextResponse.json({ error: "DATABASE_UNAVAILABLE" }, { status: 503 });
  }

  const persisted = await persistHousekeepingMetricsAndRecompute({
    sql,
    session,
    locationId: parsed.data.locationId,
    fileSha256: csvResult.fileSha256,
    payPeriodStart: csvResult.payPeriodStart,
    payPeriodEnd: csvResult.payPeriodEnd,
    dailyRows: csvResult.dailyRows,
    accrualEntries: csvResult.accrualEntries,
    targetMinutesPerCheckout: parsed.data.targetMinutesPerCheckout,
    targetMinutesPerStayover: parsed.data.targetMinutesPerStayover,
    alertThresholdMinutesPerCheckout: parsed.data.alertThresholdMinutesPerCheckout
  });

  return NextResponse.json({
    ok: true,
    payrollRunId,
    payPeriodStart: csvResult.payPeriodStart,
    payPeriodEnd: csvResult.payPeriodEnd,
    totalBurdenedPayrollFormatted: formatMillicentsToUsdOrNoData(
      csvResult.totalBurdenedPayrollMillicents
    ),
    daysProcessed: persisted.evaluations.length,
    flaggedDaysCount: persisted.evaluations.filter((e) => e.flagTriggered).length,
    snapshotsRecomputed: persisted.snapshotsRecomputed,
    evaluations: persisted.evaluations.map((e) => ({
      businessDate: e.businessDate,
      workedMinutes: e.workedMinutes,
      overtimeMinutes: e.overtimeMinutes,
      checkoutsCount: e.checkoutsCount,
      stayoversCount: e.stayoversCount,
      burdenedLaborFormatted: formatMillicentsToUsdOrNoData(e.burdenedLaborMillicents),
      minutesPerCheckoutEqFormatted: formatTenthsMinutes(
        e.minutesPerCheckoutEquivalentTenths
      ),
      flagTriggered: e.flagTriggered
    }))
  });
}
