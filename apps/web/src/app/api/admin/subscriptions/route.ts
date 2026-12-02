import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { PLANS, type PlanCode } from "@cashcall/pricing-config";
import { requireSuperAdminApi } from "../../../../lib/admin-guard";
import { writeAuditEvent } from "../../../../lib/server-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const VALID_PLANS = [
  "TRIAL_30D",
  "CORE_149_ANNUAL",
  "CORE_169_M2M",
  "PRO_219_ANNUAL",
  "PRO_249_M2M",
  "CPA_119_ANNUAL",
  "CPA_139_M2M",
  "INTERNAL_CANARY"
] as const;

const PatchSubscriptionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("EXTEND_TRIAL"),
    tenantId: z.string().min(3).max(80),
    addDays: z.number().int().min(1).max(90),
    reason: z.string().min(3).max(240)
  }),
  z.object({
    action: z.literal("SWITCH_PLAN"),
    tenantId: z.string().min(3).max(80),
    planCode: z.enum(VALID_PLANS),
    licensedLocations: z.number().int().min(1).max(500).optional(),
    reason: z.string().min(3).max(240)
  }),
  z.object({
    action: z.literal("APPLY_COMP_MONTH"),
    tenantId: z.string().min(3).max(80),
    months: z.number().int().min(1).max(12),
    reason: z.string().min(3).max(240)
  }),
  z.object({
    action: z.literal("TOGGLE_CANCEL"),
    tenantId: z.string().min(3).max(80),
    cancelAtPeriodEnd: z.boolean(),
    reason: z.string().min(3).max(240)
  })
]);

export async function GET(req: NextRequest): Promise<NextResponse> {
  const guard = await requireSuperAdminApi(req);
  if (guard.denied) return guard.denied;
  const { sql } = guard.admin;

  try {
    const rows = (await sql`
      SELECT
        t.id AS tenant_id,
        t.slug,
        t.display_name,
        t.status AS tenant_status,
        t.region_code,
        t.created_at,
        s.plan_code,
        s.billing_interval,
        s.licensed_locations,
        s.stripe_customer_id,
        s.stripe_subscription_id,
        s.trial_ends_at,
        s.current_period_end,
        s.cancel_at_period_end,
        s.ocr_monthly_cap_per_loc,
        (
          SELECT u.email
          FROM tenant_memberships m
          JOIN users u ON u.id = m.user_id
          WHERE m.tenant_id = t.id AND m.role = 'OWNER' AND m.status = 'ACTIVE'
          ORDER BY m.created_at ASC
          LIMIT 1
        ) AS owner_email
      FROM tenants t
      LEFT JOIN subscriptions s ON s.tenant_id = t.id
      ORDER BY t.created_at DESC
      LIMIT 250
    `) as Array<{
      tenant_id: string;
      slug: string;
      display_name: string;
      tenant_status: string;
      region_code: string;
      created_at: string;
      plan_code: PlanCode | null;
      billing_interval: string | null;
      licensed_locations: number | null;
      stripe_customer_id: string | null;
      stripe_subscription_id: string | null;
      trial_ends_at: string | null;
      current_period_end: string | null;
      cancel_at_period_end: boolean | null;
      ocr_monthly_cap_per_loc: number | null;
      owner_email: string | null;
    }>;

    const enriched = rows.map((r) => {
      const plan = r.plan_code ? PLANS[r.plan_code] : undefined;
      const locs = r.licensed_locations ?? 1;
      const monthlyUsd = (plan?.monthlyPriceUsd ?? 0) * locs;
      const monthsActive = Math.max(
        1,
        Math.round((Date.now() - new Date(r.created_at).getTime()) / (30 * 24 * 3600 * 1000))
      );
      return {
        ...r,
        monthlyRevenueUsd: monthlyUsd,
        estimatedLtvUsd: monthlyUsd * monthsActive
      };
    });

    const res = NextResponse.json({ subscriptions: enriched });
    res.headers.set("Cache-Control", "no-store");
    return res;
  } catch {
    return NextResponse.json({ error: "SUBSCRIPTIONS_QUERY_FAILED" }, { status: 503 });
  }
}

export async function PATCH(req: NextRequest): Promise<NextResponse> {
  const guard = await requireSuperAdminApi(req);
  if (guard.denied) return guard.denied;
  const { session, sql, ip } = guard.admin;

  const parsed = PatchSubscriptionSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_PAYLOAD" }, { status: 400 });
  }

  const body = parsed.data;
  try {
    const beforeRows = (await sql`
      SELECT tenant_id, plan_code, billing_interval, licensed_locations, trial_ends_at, current_period_end, cancel_at_period_end
      FROM subscriptions WHERE tenant_id = ${body.tenantId} LIMIT 1
    `) as Array<Record<string, unknown>>;
    const before = beforeRows[0] ?? null;
    if (!before) {
      return NextResponse.json({ error: "SUBSCRIPTION_NOT_FOUND" }, { status: 404 });
    }

    if (body.action === "EXTEND_TRIAL") {
      await sql`
        UPDATE subscriptions
        SET trial_ends_at = COALESCE(GREATEST(trial_ends_at, NOW()), NOW()) + (${body.addDays} * INTERVAL '1 day'),
            updated_at = NOW()
        WHERE tenant_id = ${body.tenantId}
      `;
    } else if (body.action === "SWITCH_PLAN") {
      const plan = PLANS[body.planCode];
      await sql`
        UPDATE subscriptions
        SET plan_code = ${body.planCode},
            billing_interval = ${plan.billingInterval},
            licensed_locations = COALESCE(${body.licensedLocations ?? null}, licensed_locations),
            updated_at = NOW()
        WHERE tenant_id = ${body.tenantId}
      `;
    } else if (body.action === "APPLY_COMP_MONTH") {
      await sql`
        UPDATE subscriptions
        SET current_period_end = COALESCE(GREATEST(current_period_end, NOW()), NOW()) + (${body.months} * INTERVAL '30 days'),
            updated_at = NOW()
        WHERE tenant_id = ${body.tenantId}
      `;
    } else if (body.action === "TOGGLE_CANCEL") {
      await sql`
        UPDATE subscriptions
        SET cancel_at_period_end = ${body.cancelAtPeriodEnd}, updated_at = NOW()
        WHERE tenant_id = ${body.tenantId}
      `;
    }

    const afterRows = (await sql`
      SELECT tenant_id, plan_code, billing_interval, licensed_locations, trial_ends_at, current_period_end, cancel_at_period_end
      FROM subscriptions WHERE tenant_id = ${body.tenantId} LIMIT 1
    `) as Array<Record<string, unknown>>;

    await writeAuditEvent(sql, {
      eventType: `ADMIN_SUBSCRIPTION_${body.action}`,
      severity: "CRITICAL",
      tenantId: body.tenantId,
      actorUserId: session.uid,
      ip,
      metadata: {
        actorEmail: session.email,
        reason: body.reason,
        before,
        after: afterRows[0] ?? null
      }
    });

    const res = NextResponse.json({ ok: true, subscription: afterRows[0] ?? null });
    res.headers.set("Cache-Control", "no-store");
    return res;
  } catch {
    return NextResponse.json({ error: "SUBSCRIPTION_UPDATE_FAILED" }, { status: 503 });
  }
}
