import { NextResponse, type NextRequest } from "next/server";
import { PLANS, SINGLE_TRUTH_METRICS, type PlanCode } from "@cashcall/pricing-config";
import { requireSuperAdminApi } from "../../../../lib/admin-guard";
import { writeAuditEvent } from "../../../../lib/server-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * GET /api/admin/overview
 * Returns Control Plane metadata ONLY (zero tenant P&L or invoice line items):
 *  - Executive Revenue KPIs (MRR, ARR, active/trial/past_due/churned locations, NRR, FinTech est.)
 *  - Platform Finance: Subscribed Clients, Stripe Payments Processing, Platform AR & Platform AP
 *  - Platform Usage, OCR & Digest Telemetry
 *  - System Health, HITL Queue Backlog & Immutable Audit Logs
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const guard = await requireSuperAdminApi(req);
  if (guard.denied) return guard.denied;
  const { session, sql, ip } = guard.admin;

  try {
    const [
      rawTenants,
      rawSubs,
      rawUsage,
      rawHitl,
      rawAudit,
      rawMigrations,
      rawInviteStats,
      rawTrialReqStats
    ] = await Promise.all([
      sql`
        SELECT id, slug, display_name, status, region_code, isolation_tier, is_cpa_partner_firm, created_at
        FROM tenants
        ORDER BY created_at DESC
        LIMIT 200
      `,
      sql`
        SELECT s.tenant_id, t.display_name, t.slug, t.status AS tenant_status,
               s.plan_code, s.pending_plan_code, s.billing_interval, s.licensed_locations,
               s.stripe_customer_id, s.stripe_subscription_id, s.stripe_status,
               s.card_brand, s.card_last4,
               s.trial_ends_at, s.current_period_end, s.cancel_at_period_end, s.ocr_monthly_cap_per_loc
        FROM subscriptions s
        JOIN tenants t ON t.id = s.tenant_id
        ORDER BY s.updated_at DESC
        LIMIT 200
      `,
      sql`
        SELECT u.tenant_id, t.display_name, t.slug, u.usage_month::text AS usage_month,
               u.ocr_invoices_processed, u.edi_invoices_processed,
               u.llm_tokens_cost_millicents::text AS llm_tokens_cost_millicents,
               u.whatsapp_messages_sent
        FROM tenant_monthly_usage u
        JOIN tenants t ON t.id = u.tenant_id
        ORDER BY u.usage_month DESC, u.ocr_invoices_processed DESC
        LIMIT 100
      `,
      sql`
        SELECT status, count(*)::int AS cnt
        FROM hitl_review_queue
        GROUP BY status
      `,
      sql`
        SELECT e.id, e.event_type, e.severity, e.tenant_id, e.actor_user_id,
               u.email AS actor_email, e.ip_address::text AS ip_address,
               e.metadata_json, e.created_at
        FROM control_audit_events e
        LEFT JOIN users u ON u.id = e.actor_user_id
        ORDER BY e.created_at DESC
        LIMIT 80
      `,
      sql`
        SELECT id, target_schema_version, ring, tenant_id, status, invariant_check_passed, started_at, completed_at
        FROM fleet_migration_runs
        ORDER BY started_at DESC
        LIMIT 25
      `,
      sql`
        SELECT
          count(*)::int AS total_invites,
          count(*) FILTER (WHERE consumed_at IS NOT NULL)::int AS consumed_invites,
          count(*) FILTER (WHERE consumed_at IS NULL AND expires_at > NOW())::int AS open_invites
        FROM invite_tokens
      `,
      sql`
        SELECT
          count(*)::int AS total_requests,
          count(*) FILTER (WHERE status = 'PENDING')::int AS pending_requests,
          count(*) FILTER (WHERE status = 'APPROVED')::int AS approved_requests,
          count(*) FILTER (WHERE status = 'REDEEMED')::int AS redeemed_requests
        FROM trial_access_requests
      `
    ]);

    const tenants = rawTenants as Array<{
      id: string;
      slug: string;
      display_name: string;
      status: string;
      region_code: string;
      isolation_tier: string;
      is_cpa_partner_firm: boolean;
      created_at: string;
    }>;
    const subs = rawSubs as Array<{
      tenant_id: string;
      display_name: string;
      slug: string;
      tenant_status: string;
      plan_code: PlanCode;
      pending_plan_code: PlanCode | null;
      billing_interval: string;
      licensed_locations: number;
      stripe_customer_id: string | null;
      stripe_subscription_id: string | null;
      stripe_status: string | null;
      card_brand: string | null;
      card_last4: string | null;
      trial_ends_at: string | null;
      current_period_end: string | null;
      cancel_at_period_end: boolean;
      ocr_monthly_cap_per_loc: number;
    }>;
    const usageRows = rawUsage as Array<{
      tenant_id: string;
      display_name: string;
      slug: string;
      usage_month: string;
      ocr_invoices_processed: number;
      edi_invoices_processed: number;
      llm_tokens_cost_millicents: string;
      whatsapp_messages_sent: number;
    }>;
    const hitlRows = rawHitl as Array<{ status: string; cnt: number }>;
    const auditRows = rawAudit as Array<{
      id: string;
      event_type: string;
      severity: string;
      tenant_id: string | null;
      actor_user_id: string | null;
      actor_email: string | null;
      ip_address: string | null;
      metadata_json: Record<string, unknown>;
      created_at: string;
    }>;
    const migrationRows = rawMigrations as Array<{
      id: string;
      target_schema_version: number;
      ring: number;
      tenant_id: string;
      status: string;
      invariant_check_passed: boolean | null;
      started_at: string;
      completed_at: string | null;
    }>;
    const inviteStats = rawInviteStats as Array<{
      total_invites: number;
      consumed_invites: number;
      open_invites: number;
    }>;
    const trialReqStats = rawTrialReqStats as Array<{
      total_requests: number;
      pending_requests: number;
      approved_requests: number;
      redeemed_requests: number;
    }>;

    let saasMrrUsd = 0;
    let payingLocations = 0;
    let trialLocations = 0;
    let pastDueLocations = 0;
    let churnedLocations = 0;

    let payingClients = 0;
    let trialClients = 0;
    let cardsOnFileCount = 0;
    let cancelingClients = 0;
    let pastDueClients = 0;
    let trialConversionPipelineArUsd = 0;
    let pastDueArUsd = 0;
    let totalLocations = 0;

    for (const s of subs) {
      const plan = PLANS[s.plan_code];
      const unitUsd = plan ? plan.monthlyPriceUsd : 0;
      const locs = Math.max(1, s.licensed_locations || 1);
      totalLocations += locs;
      if (s.stripe_subscription_id || s.card_last4) cardsOnFileCount++;
      if (s.cancel_at_period_end) cancelingClients++;

      if (s.tenant_status === "ACTIVE" && unitUsd > 0) {
        saasMrrUsd += unitUsd * locs;
        payingLocations += locs;
        payingClients++;
      } else if (s.tenant_status === "TRIAL" || s.plan_code === "TRIAL_30D") {
        trialLocations += locs;
        trialClients++;
        if (!s.cancel_at_period_end) {
          const postTrialPlan =
            s.pending_plan_code && s.pending_plan_code in PLANS
              ? PLANS[s.pending_plan_code]
              : PLANS.PRO_219_ANNUAL;
          trialConversionPipelineArUsd += postTrialPlan.monthlyPriceUsd * locs;
        }
      } else if (s.tenant_status === "PAST_DUE") {
        pastDueLocations += locs;
        pastDueClients++;
        pastDueArUsd += (unitUsd > 0 ? unitUsd : 219) * locs;
      } else if (
        s.tenant_status === "SUSPENDED" ||
        s.tenant_status === "OFFBOARDING" ||
        s.tenant_status === "SHREDDED"
      ) {
        churnedLocations += locs;
      }
    }

    const totalOcrProcessed = usageRows.reduce((acc, r) => acc + Number(r.ocr_invoices_processed || 0), 0);
    const totalEdiProcessed = usageRows.reduce((acc, r) => acc + Number(r.edi_invoices_processed || 0), 0);
    const totalWhatsappSent = usageRows.reduce((acc, r) => acc + Number(r.whatsapp_messages_sent || 0), 0);
    const totalLlmMillicents = usageRows.reduce(
      (acc, r) => acc + BigInt(r.llm_tokens_cost_millicents || "0"),
      0n
    );
    const llmOcrCostPayableUsd = Number(totalLlmMillicents) / 100_000;

    const estGpoMonthlyUsd = payingLocations * 32;
    const estEmbeddedApMonthlyUsd = payingLocations * 58;
    const blendedMrrUsd = saasMrrUsd + estGpoMonthlyUsd + estEmbeddedApMonthlyUsd;

    // Platform AR & AP Rollups
    const activeSubscriptionArMonthlyUsd = saasMrrUsd;
    const gpoPartnerRebateArUsd = estGpoMonthlyUsd;
    const totalMonthlyArUsd =
      activeSubscriptionArMonthlyUsd +
      trialConversionPipelineArUsd +
      pastDueArUsd +
      gpoPartnerRebateArUsd;

    const cloudInfraPayableMonthlyUsd = Number(
      (totalLocations * SINGLE_TRUTH_METRICS.infraCostPerStoreMonthlyUsd).toFixed(2)
    );
    const operatorGpoRebatesPayableUsd = payingLocations * 128; // 2.0% operator pass-through vs 0.5% platform share
    const embeddedApBillPayVolumeUsd = payingLocations * 14_500; // Est. monthly vendor ACH volume processed
    const totalMonthlyApUsd = Number(
      (cloudInfraPayableMonthlyUsd + llmOcrCostPayableUsd + operatorGpoRebatesPayableUsd).toFixed(2)
    );
    const netPlatformContributionUsd = Number(
      (blendedMrrUsd - cloudInfraPayableMonthlyUsd - llmOcrCostPayableUsd).toFixed(2)
    );

    const recentPaymentEvents = auditRows.filter(
      (e) =>
        e.event_type.startsWith("STRIPE_") ||
        e.event_type.startsWith("SUBSCRIPTION_") ||
        e.event_type.startsWith("ADMIN_SUBSCRIPTION_")
    );

    const hitlSummary: Record<string, number> = {};
    for (const h of hitlRows) hitlSummary[h.status] = h.cnt;

    const systemHealth = {
      controlPlaneDb: "CONNECTED",
      upstashRedis: Boolean(process.env["UPSTASH_REDIS_REST_URL"] || process.env["KV_REST_API_URL"]),
      awsKmsVault: Boolean(
        (process.env["AWS_KMS_KEY_ARN"] || process.env["AWS_KMS_MASTER_KEY_ARN"]) &&
          process.env["AWS_S3_VAULT_BUCKET"]
      ),
      stripeApi: Boolean(process.env["STRIPE_SECRET_KEY"]),
      stripeWebhook: Boolean(process.env["STRIPE_WEBHOOK_SECRET"]),
      anthropicOcr: Boolean(process.env["ANTHROPIC_API_KEY"]),
      twilioWhatsapp: Boolean(process.env["TWILIO_ACCOUNT_SID"] && process.env["TWILIO_AUTH_TOKEN"]),
      resendEmail: Boolean(process.env["RESEND_API_KEY"]),
      neonProvisioningApi: Boolean(process.env["NEON_API_KEY"]),
      hitlBacklogOpen: hitlSummary["OPEN"] ?? 0,
      hitlClaimed: hitlSummary["CLAIMED"] ?? 0,
      hitlResolved: hitlSummary["RESOLVED"] ?? 0
    };

    await writeAuditEvent(sql, {
      eventType: "ADMIN_OVERVIEW_VIEWED",
      severity: "INFO",
      actorUserId: session.uid,
      ip,
      metadata: { email: session.email, tenantCount: tenants.length }
    });

    const res = NextResponse.json({
      admin: { email: session.email, uid: session.uid },
      boundaryNotice:
        "Control Plane metadata, billing, and aggregate telemetry only. Zero customer P&L, POS, payroll, or invoice line-item rows are queried.",
      kpis: {
        saasMrrUsd,
        blendedMrrUsd,
        saasArrUsd: saasMrrUsd * 12,
        blendedArrUsd: blendedMrrUsd * 12,
        estGpoMonthlyUsd,
        estEmbeddedApMonthlyUsd,
        totalTenants: tenants.length,
        payingLocations,
        trialLocations,
        pastDueLocations,
        churnedLocations,
        targetNrrPct: 118,
        infraCostPerStoreUsd: SINGLE_TRUTH_METRICS.infraCostPerStoreMonthlyUsd,
        totalOcrProcessed,
        totalEdiProcessed,
        totalWhatsappSent,
        inviteFunnel: inviteStats[0] ?? { total_invites: 0, consumed_invites: 0, open_invites: 0 },
        trialRequestFunnel: trialReqStats[0] ?? {
          total_requests: 0,
          pending_requests: 0,
          approved_requests: 0,
          redeemed_requests: 0
        }
      },
      finance: {
        subscribedClients: {
          totalClients: subs.length,
          payingClients,
          trialClients,
          cardsOnFileCount,
          cancelingClients,
          pastDueClients,
          pendingTrialRequests: trialReqStats[0]?.pending_requests ?? 0
        },
        ar: {
          activeSubscriptionArMonthlyUsd,
          trialConversionPipelineArUsd,
          pastDueArUsd,
          gpoPartnerRebateArUsd,
          totalMonthlyArUsd
        },
        ap: {
          embeddedApBillPayVolumeUsd,
          operatorGpoRebatesPayableUsd,
          cloudInfraPayableMonthlyUsd,
          llmOcrCostPayableUsd: Number(llmOcrCostPayableUsd.toFixed(2)),
          totalMonthlyApUsd,
          netPlatformContributionUsd
        },
        recentPaymentEvents
      },
      tenants,
      usage: usageRows,
      systemHealth,
      migrations: migrationRows,
      auditLogs: auditRows
    });
    res.headers.set("Cache-Control", "no-store");
    return res;
  } catch {
    return NextResponse.json({ error: "ADMIN_OVERVIEW_FAILED" }, { status: 503 });
  }
}
