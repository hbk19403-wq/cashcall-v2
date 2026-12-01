import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getServerRuntime } from "../../../../lib/runtime";

const LockPeriodSchema = z.object({
  locationId: z.string().min(1),
  periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
});

/**
 * POST /api/accounting/lock-period (AUD-050)
 * Computes a tamper-evident SHA-256 checksum and locks the accounting period against further edits.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const parsed = LockPeriodSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_PERIOD" }, { status: 400 });
  }
  const rt = getServerRuntime();
  const tb = rt.qboClient.getTrialBalance();
  const checksum = crypto
    .createHash("sha256")
    .update(
      `${parsed.data.locationId}|${parsed.data.periodStart}|${parsed.data.periodEnd}|${tb.totalDebitsMillicents}|${tb.totalCreditsMillicents}`
    )
    .digest("hex");

  const key = `${parsed.data.locationId}:${parsed.data.periodStart}:${parsed.data.periodEnd}`;
  rt.lockedPeriods.set(key, { ...parsed.data, checksum });
  return NextResponse.json({ locked: true, ...parsed.data, ledgerSha256Checksum: checksum });
}
