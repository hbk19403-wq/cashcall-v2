import { NextResponse, type NextRequest } from "next/server";
import { getControlDb, requireSession } from "../../../../lib/server-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/trial/status
 * Returns live 30-day trial countdown, Day 23/28/30 lifecycle state, and onboarding readiness
 * strictly scoped to the signed-in tenant.
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  const { session } = auth;
  const sql = getControlDb();
  if (!sql) {
    return NextResponse.json({ error: "DB_UNAVAILABLE" }, { status: 503 });
  }

  try {
    const rows = (await sql`
      SELECT
        t.id AS tenant_id,
        t.display_name,
        t.slug,
        t.status AS tenant_status,
        s.plan_code,
        s.licensed_locations,
        s.trial_starts_at,
        s.trial_ends_at,
        s.trial_locked_at
      FROM tenants t
      LEFT JOIN subscriptions s ON s.tenant_id = t.id
      WHERE t.id = ${session.tenantId}
      LIMIT 1
    `) as Array<{
      tenant_id: string;
      display_name: string;
      slug: string;
      tenant_status: string;
      plan_code: string | null;
      licensed_locations: number | null;
      trial_starts_at: string | null;
      trial_ends_at: string | null;
      trial_locked_at: string | null;
    }>;

    const row = rows[0];
    if (!row) {
      return NextResponse.json({ error: "TENANT_NOT_FOUND" }, { status: 404 });
    }

    const isTrial = row.plan_code === "TRIAL_30D" || row.tenant_status === "TRIAL";
    const nowMs = Date.now();
    const endMs = row.trial_ends_at ? new Date(row.trial_ends_at).getTime() : null;
    const daysRemaining =
      isTrial && endMs !== null ? Math.max(0, Math.ceil((endMs - nowMs) / (24 * 3600 * 1000))) : null;
    const isExpiredReadOnly = isTrial && daysRemaining !== null && daysRemaining <= 0;

    const reminderStage = !isTrial
      ? "PAID_ACTIVE"
      : isExpiredReadOnly
        ? "DAY_30_EXPIRED_READ_ONLY"
        : daysRemaining !== null && daysRemaining <= 2
          ? "DAY_28_2D_LEFT"
          : daysRemaining !== null && daysRemaining <= 7
            ? "DAY_23_7D_LEFT"
            : "ACTIVE_TRIAL";

    const isCanaryHbk = session.tenantId === "ten_hbk_canary";

    const res = NextResponse.json({
      tenantId: row.tenant_id,
      tenantName: row.display_name,
      tenantSlug: row.slug,
      planCode: row.plan_code ?? "TRIAL_30D",
      licensedLocations: row.licensed_locations ?? 1,
      isTrial,
      isCanaryHbk,
      daysRemaining,
      trialEndsAt: row.trial_ends_at,
      isExpiredReadOnly,
      reminderStage,
      onboarding: {
        posConnected: isCanaryHbk,
        payrollConnected: isCanaryHbk,
        firstInvoiceUploaded: isCanaryHbk,
        digestEnabled: isCanaryHbk
      }
    });
    res.headers.set("Cache-Control", "no-store");
    return res;
  } catch {
    return NextResponse.json({ error: "TRIAL_STATUS_FAILED" }, { status: 503 });
  }
}
