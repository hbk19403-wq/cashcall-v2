import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { isReadOnlyRole } from "../../../../lib/auth-core";
import { getControlDb, requireSession } from "../../../../lib/server-auth";
import {
  canCloseAccountingPeriod,
  canReadCpaExports,
  loadCpaPortalOverview,
  lockAccountingPeriodInDb
} from "../../../../lib/cpa-exports-repo";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const LockPeriodSchema = z.object({
  locationId: z.string().trim().min(2).max(80),
  periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
});

/**
 * GET /api/accounting/lock-period
 * Returns persisted closed accounting periods & SHA-256 control hashes from PostgreSQL.
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  const { session } = auth;

  if (!canReadCpaExports(session)) {
    return NextResponse.json({ error: "FORBIDDEN_CPA_EXPORT_ROLE" }, { status: 403 });
  }

  const sql = getControlDb();
  const overview = await loadCpaPortalOverview({ sql, session });
  const res = NextResponse.json(overview);
  res.headers.set("Cache-Control", "no-store");
  return res;
}

/**
 * POST /api/accounting/lock-period
 * Persists a period close lock + deterministic 64-char SHA-256 control hash in PostgreSQL
 * `accounting_periods` (removing legacy server-memory storage).
 * Strictly blocks read-only roles (`CPA_READONLY`, `LENDER_VIEWER`, `VIEWER`) with HTTP 403.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  const { session } = auth;

  if (isReadOnlyRole(session.role)) {
    return NextResponse.json(
      {
        error: "READ_ONLY_ROLE_FORBIDDEN",
        message: `Role ${session.role} cannot lock or mutate accounting periods.`
      },
      { status: 403 }
    );
  }

  if (!canCloseAccountingPeriod(session)) {
    return NextResponse.json({ error: "FORBIDDEN_PERIOD_CLOSE_ROLE" }, { status: 403 });
  }

  const parsed = LockPeriodSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success || parsed.data.periodEnd < parsed.data.periodStart) {
    return NextResponse.json({ error: "INVALID_PERIOD" }, { status: 400 });
  }

  const sql = getControlDb();
  if (!sql) {
    return NextResponse.json({ error: "DATABASE_UNAVAILABLE" }, { status: 503 });
  }

  const locked = await lockAccountingPeriodInDb({
    sql,
    session,
    locationId: parsed.data.locationId,
    periodStart: parsed.data.periodStart,
    periodEnd: parsed.data.periodEnd
  });

  if (!locked.ok) {
    if (locked.code === "ALREADY_LOCKED") {
      return NextResponse.json(
        {
          error: "ACCOUNTING_PERIOD_ALREADY_LOCKED",
          existingChecksum: locked.existingChecksum ?? null
        },
        { status: 409 }
      );
    }
    return NextResponse.json({ error: "LOCATION_NOT_FOUND_OR_FORBIDDEN" }, { status: 404 });
  }

  return NextResponse.json({
    locked: true,
    periodId: locked.periodId,
    locationId: parsed.data.locationId,
    periodStart: parsed.data.periodStart,
    periodEnd: parsed.data.periodEnd,
    vertical: locked.bundle.pnl.vertical,
    ledgerSha256Checksum: locked.ledgerSha256Checksum
  });
}
