import { NextResponse, type NextRequest } from "next/server";
import { getControlDb, requireSession } from "../../../../lib/server-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/trial/status
 * Returns live 30-day trial countdown, Stripe card-on-file & cancel-anytime status,
 * Day 23/28/30 lifecycle state, and onboarding readiness strictly scoped to the signed-in tenant.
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
        s.pending_plan_code,
        s.licensed_locations,
        s.stripe_subscription_id,
        s.stripe_status,
        s.card_brand,
        s.card_last4,
        s.cancel_at_period_end,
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
      pending_plan_code: string | null;
      licensed_locations: number | null;
      stripe_subscription_id: string | null;
      stripe_status: string | null;
      card_brand: string | null;
      card_last4: string | null;
      cancel_at_period_end: boolean | null;
      trial_starts_at: string | null;
      trial_ends_at: string | null;
      trial_locked_at: string | null;
    }>;

    const row = rows[0];
    if (!row) {
      return NextResponse.json({ error: "TENANT_NOT_FOUND" }, { status: 404 });
    }

    const isTrial =
      row.stripe_status === "trialing" ||
      row.plan_code === "TRIAL_30D" ||
      row.tenant_status === "TRIAL";
    const nowMs = Date.now();
    const endMs = row.trial_ends_at ? new Date(row.trial_ends_at).getTime() : null;
    const daysRemaining =
      isTrial && endMs !== null ? Math.max(0, Math.ceil((endMs - nowMs) / (24 * 3600 * 1000))) : null;
    const isExpiredReadOnly =
      row.stripe_status === "canceled" || (isTrial && daysRemaining !== null && daysRemaining <= 0);

    const reminderStage = !isTrial
      ? "PAID_ACTIVE"
      : isExpiredReadOnly
        ? "DAY_30_EXPIRED_READ_ONLY"
        : daysRemaining !== null && daysRemaining <= 2
          ? "DAY_28_2D_LEFT"
          : daysRemaining !== null && daysRemaining <= 7
            ? "DAY_23_7D_LEFT"
            : "ACTIVE_TRIAL";

    // Query actual connected integrations for this tenant — zero hardcoded tenant special cases
    const connRows = (await sql`
      SELECT DISTINCT provider
      FROM tenant_integration_connections
      WHERE tenant_id = ${session.tenantId} AND status = 'CONNECTED'
    `.catch(() => [])) as Array<{ provider: string }>;
    const connectedProviders = new Set(connRows.map((c) => c.provider));
    const posConnected =
      connectedProviders.has("SQUARE") ||
      connectedProviders.has("CLOVER") ||
      connectedProviders.has("TOAST");
    const payrollConnected = connectedProviders.has("ADP") || connectedProviders.has("GUSTO");

    const res = NextResponse.json({
      tenantId: row.tenant_id,
      tenantName: row.display_name,
      tenantSlug: row.slug,
      planCode: row.plan_code ?? "TRIAL_30D",
      pendingPlanCode: row.pending_plan_code ?? "PRO_219_ANNUAL",
      licensedLocations: row.licensed_locations ?? 1,
      isTrial,
      isCanaryHbk: false,
      daysRemaining,
      trialEndsAt: row.trial_ends_at,
      isExpiredReadOnly,
      reminderStage,
      stripeStatus: row.stripe_status ?? (isTrial ? "trialing" : "active"),
      hasPaymentMethod: Boolean(row.stripe_subscription_id || row.card_last4),
      cardBrand: row.card_brand,
      cardLast4: row.card_last4,
      cancelAtPeriodEnd: Boolean(row.cancel_at_period_end),
      onboarding: {
        posConnected,
        payrollConnected,
        firstInvoiceUploaded: false,
        digestEnabled: !isTrial
      }
    });
    res.headers.set("Cache-Control", "no-store");
    return res;
  } catch {
    return NextResponse.json({ error: "TRIAL_STATUS_FAILED" }, { status: 503 });
  }
}
