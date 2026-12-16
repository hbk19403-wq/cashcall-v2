import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { PAID_PLAN_CODES, PLANS } from "@cashcall/pricing-config";
import { hashPassword } from "@cashcall/security-vault";
import {
  SESSION_TTL_SECONDS,
  buildOtpAuthUri,
  buildSessionCookie,
  generateTotpSecret,
  isReadOnlyRole,
  resolveRedeemedRole,
  signSession
} from "../../../../lib/auth-core";
import {
  clientIp,
  encryptTotpSecret,
  getControlDb,
  getSessionSecret,
  newId,
  sha256Hex,
  writeAuditEvent
} from "../../../../lib/server-auth";
import {
  createOrGetStripeCustomer,
  createStripeTrialCheckoutSession,
  isStripeConfigured,
  type PaidPlanCode
} from "../../../../lib/stripe";
import {
  provisionTenantSiloSchema,
  resolveTenantSchemaName,
  sealTenantEnvelope
} from "../../../../lib/tenant-silo";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const RedeemSchema = z.object({
  token: z.string().min(32).max(128),
  fullName: z.string().trim().min(2).max(120),
  restaurantName: z.string().trim().min(2).max(140).optional(),
  locationCount: z.coerce.number().int().min(1).max(500).default(1),
  totalRooms: z.coerce.number().int().min(1).max(2000).optional(),
  timezone: z.string().trim().min(3).max(64).default("America/New_York"),
  planCode: z.enum(PAID_PLAN_CODES).default("PRO_219_ANNUAL"),
  password: z.string().min(12).max(1024)
});

function toSlug(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  const suffix = crypto.randomBytes(3).toString("hex");
  const candidate = `${base.length >= 2 ? base : "group"}-${suffix}`;
  return candidate.replace(/[^a-z0-9-]/g, "");
}

function deny(status: number, error: string, message: string): NextResponse {
  const res = NextResponse.json({ error, message }, { status });
  res.headers.set("Cache-Control", "no-store");
  return res;
}

/**
 * GET /api/invites/redeem?token=...
 * Validates single-use invite token integrity, expiry, and returns pre-populated metadata.
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const sql = getControlDb();
  if (!sql) return deny(503, "SERVICE_UNAVAILABLE", "Invite service temporarily unavailable.");
  const token = (req.nextUrl.searchParams.get("token") ?? "").trim();
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(token)) {
    return deny(404, "INVITE_INVALID", "This invite link is not valid.");
  }

  try {
    const rows = (await sql`
      SELECT
        i.id,
        i.email,
        i.intended_role,
        i.tenant_id,
        t.display_name AS existing_tenant_name,
        i.expires_at,
        i.consumed_at,
        COALESCE(i.trial_days, 30) AS trial_days,
        r.id AS request_id,
        r.full_name,
        r.restaurant_name,
        r.location_count,
        r.current_pos,
        r.current_payroll
      FROM invite_tokens i
      LEFT JOIN tenants t ON t.id = i.tenant_id
      LEFT JOIN trial_access_requests r ON r.id = i.trial_request_id
      WHERE i.token_sha256 = ${sha256Hex(token)}
      LIMIT 1
    `) as Array<{
      id: string;
      email: string;
      intended_role: string;
      tenant_id: string | null;
      existing_tenant_name: string | null;
      expires_at: string;
      consumed_at: string | null;
      trial_days: number;
      request_id: string | null;
      full_name: string | null;
      restaurant_name: string | null;
      location_count: number | null;
      current_pos: string | null;
      current_payroll: string | null;
    }>;

    const inv = rows[0];
    if (!inv) return deny(404, "INVITE_INVALID", "This invite link does not exist.");
    if (inv.consumed_at) {
      return deny(410, "INVITE_ALREADY_USED", "This single-use invite link has already been redeemed. Please sign in instead.");
    }
    if (new Date(inv.expires_at).getTime() <= Date.now()) {
      return deny(410, "INVITE_EXPIRED", "This invite link has expired. Ask your CashCall admin to resend a fresh link.");
    }

    return NextResponse.json(
      {
        valid: true,
        email: inv.email,
        intendedRole: inv.intended_role,
        tenantId: inv.tenant_id,
        existingTenantName: inv.existing_tenant_name,
        trialDays: inv.trial_days,
        expiresAt: inv.expires_at,
        fullName: inv.full_name ?? "",
        restaurantName: inv.existing_tenant_name ?? inv.restaurant_name ?? "",
        locationCount: inv.location_count ?? 1,
        currentPos: inv.current_pos ?? "Toast",
        currentPayroll: inv.current_payroll ?? "ADP"
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return deny(503, "INVITE_LOOKUP_FAILED", "Could not verify invite token.");
  }
}

/**
 * POST /api/invites/redeem
 * Atomically consumes the single-use invite token, provisions an isolated tenant + 30-day
 * full-access TRIAL_30D subscription + per-tenant KMS DEK metadata + scrypt user + TOTP MFA,
 * and signs the user in with an HttpOnly __Host-cc_sid cookie.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const secret = getSessionSecret();
  const sql = getControlDb();
  if (!secret || !sql) {
    return deny(503, "AUTH_NOT_CONFIGURED", "Account activation is temporarily unavailable.");
  }

  const parsed = RedeemSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return deny(400, "INVALID_PAYLOAD", "Please enter your name, restaurant name, and a password of at least 12 characters.");
  }

  let passwordHash: string;
  try {
    passwordHash = hashPassword(parsed.data.password);
  } catch {
    return deny(400, "WEAK_PASSWORD_REJECTED", "Use at least 12 characters and avoid common passwords.");
  }

  const ip = clientIp(req.headers);
  const tokenHash = sha256Hex(parsed.data.token);

  try {
    // 1. Atomic single-use claim: prevents double-redemption race conditions
    const claimed = (await sql`
      UPDATE invite_tokens
      SET consumed_at = NOW()
      WHERE token_sha256 = ${tokenHash}
        AND consumed_at IS NULL
        AND expires_at > NOW()
      RETURNING id, email, intended_role, tenant_id, trial_request_id, COALESCE(trial_days, 30) AS trial_days
    `) as Array<{
      id: string;
      email: string;
      intended_role: string;
      tenant_id: string | null;
      trial_request_id: string | null;
      trial_days: number;
    }>;

    const inv = claimed[0];
    if (!inv) {
      return deny(410, "INVITE_EXPIRED_OR_USED", "This invite link is invalid, expired, or has already been used.");
    }

    const email = inv.email.trim().toLowerCase();
    const existingUsers = (await sql`
      SELECT id FROM users WHERE lower(email) = ${email} LIMIT 1
    `) as Array<{ id: string }>;
    if (existingUsers.length > 0) {
      return deny(409, "ACCOUNT_EXISTS", "An account with this email already exists. Please sign in.");
    }

    const userId = newId("usr");
    const tenantId = inv.tenant_id ?? newId("ten");
    const orgName = (parsed.data.restaurantName ?? "").trim() || "Hospitality Group";
    let slug = toSlug(orgName);
    const trialDays = Math.max(7, Math.min(90, Number(inv.trial_days || 30)));
    const trialEndsAt = new Date(Date.now() + trialDays * 24 * 3600 * 1000).toISOString();
    const selectedPlan = PLANS[parsed.data.planCode];
    const selectedVertical: "RESTAURANT" | "HOTEL" =
      selectedPlan.vertical === "HOTEL" ? "HOTEL" : "RESTAURANT";

    if (inv.tenant_id) {
      const existingTenants = (await sql`
        SELECT slug FROM tenants WHERE id = ${inv.tenant_id} LIMIT 1
      `) as Array<{ slug: string }>;
      if (existingTenants[0]?.slug) {
        slug = existingTenants[0].slug;
      }
    }

    // 2. Provision isolated tenant + real AES-256-GCM DEK envelope + 55-table Neon silo + 30-day trial subscription
    let provisionedSchemaName = resolveTenantSchemaName(tenantId);
    let seededLocations = 0;
    if (!inv.tenant_id) {
      const inboundToken = crypto.randomBytes(10).toString("hex");
      const s3Bucket = process.env["AWS_S3_VAULT_BUCKET"] || "cashcall-vault-prod-005235464521";
      const envelope = sealTenantEnvelope({
        tenantId,
        schemaName: provisionedSchemaName,
        masterSecret: secret
      });

      await sql`
        INSERT INTO tenants (
          id, slug, legal_name, display_name, isolation_tier, status,
          region_code, inbound_email_token, s3_bucket_name, s3_prefix
        ) VALUES (
          ${tenantId}, ${slug}, ${orgName}, ${orgName},
          'SILO_SERVERLESS', 'TRIAL', 'us-east-2', ${inboundToken}, ${s3Bucket}, ${`tenants/${tenantId}/`}
        )
      `;

      // Record per-tenant AES-256-GCM wrapped DEK + encrypted silo routing envelope in tenant_databases
      await sql`
        INSERT INTO tenant_databases (
          tenant_id, neon_project_id, neon_branch_id, neon_region,
          encrypted_conn_url, conn_url_iv, conn_url_auth_tag,
          wrapped_dek, kms_key_arn, schema_version, migration_ring
        ) VALUES (
          ${tenantId}, ${`cc-silo-${provisionedSchemaName}`}, 'br-main', 'aws-us-east-2',
          decode(${envelope.encryptedConnHex}, 'hex'), decode(${envelope.connIvHex}, 'hex'), decode(${envelope.connTagHex}, 'hex'),
          decode(${envelope.wrappedDekHex}, 'hex'), ${envelope.kmsKeyArn}, 10, 2
        )
      `;

      // Provision isolated 55-table Neon schema + 100% FORCE RLS policies + starter restaurant/hotel locations
      const silo = await provisionTenantSiloSchema({
        sql,
        tenantId,
        restaurantName: orgName,
        locationCount: parsed.data.locationCount,
        timezone: parsed.data.timezone,
        vertical: selectedVertical,
        totalRooms: parsed.data.totalRooms ?? null
      });
      provisionedSchemaName = silo.schemaName;
      seededLocations = silo.seededLocations;

      await sql`
        INSERT INTO subscriptions (
          tenant_id, plan_code, pending_plan_code, billing_interval, licensed_locations,
          onboarding_fee_waived, ocr_monthly_cap_per_loc,
          stripe_status, trial_starts_at, trial_ends_at, current_period_start, current_period_end
        ) VALUES (
          ${tenantId}, 'TRIAL_30D', ${parsed.data.planCode}, 'MONTHLY', ${parsed.data.locationCount},
          TRUE, ${selectedPlan.ocrMonthlyCapPerLocation}, 'incomplete', NOW(), ${trialEndsAt}::timestamptz, NOW(), ${trialEndsAt}::timestamptz
        )
      `;
    }

    // 2b. Create Stripe Checkout Session only for newly provisioned tenant subscriptions (not invited team/CPA seats)
    let stripeCheckoutUrl: string | null = null;
    let stripeCheckoutSessionId: string | null = null;
    if (!inv.tenant_id && isStripeConfigured()) {
      try {
        const customerId = await createOrGetStripeCustomer({
          email,
          name: orgName,
          tenantId,
          tenantSlug: slug
        });
        const appUrl = (process.env["NEXT_PUBLIC_APP_URL"] || req.nextUrl.origin).replace(/\/$/, "");
        const checkout = await createStripeTrialCheckoutSession({
          customerId,
          tenantId,
          tenantSlug: slug,
          legalName: orgName,
          planCode: parsed.data.planCode as PaidPlanCode,
          locationCount: parsed.data.locationCount,
          trialDays,
          successUrl: `${appUrl}/settings/billing?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
          cancelUrl: `${appUrl}/settings/billing?checkout=canceled`
        });
        stripeCheckoutUrl = checkout.url;
        stripeCheckoutSessionId = checkout.sessionId;

        await sql`
          UPDATE subscriptions
          SET stripe_customer_id = ${customerId},
              stripe_checkout_session_id = ${checkout.sessionId},
              pending_plan_code = ${parsed.data.planCode},
              updated_at = NOW()
          WHERE tenant_id = ${tenantId}
        `;
      } catch {
        /* non-blocking: client can always attach card from /settings/billing */
      }
    }

    // 3. Create User + Encrypted TOTP MFA factor + Strictly Scoped Membership (never escalates unknown roles to OWNER)
    const totpSecret = generateTotpSecret();
    const sealed = encryptTotpSecret(totpSecret, secret);
    const role = resolveRedeemedRole(inv.intended_role);

    await sql`
      INSERT INTO users (id, email, email_verified_at, password_hash, full_name, mfa_required)
      VALUES (${userId}, ${email}, NOW(), ${passwordHash}, ${parsed.data.fullName}, TRUE)
    `;
    await sql`
      INSERT INTO user_mfa_factors (id, user_id, factor_type, encrypted_secret, secret_iv, secret_auth_tag, friendly_name)
      VALUES (
        ${newId("mfa")}, ${userId}, 'TOTP',
        decode(${sealed.ctHex}, 'hex'), decode(${sealed.ivHex}, 'hex'), decode(${sealed.tagHex}, 'hex'),
        'Authenticator app'
      )
    `;
    await sql`
      INSERT INTO tenant_memberships (id, tenant_id, user_id, role, status)
      VALUES (${newId("mem")}, ${tenantId}, ${userId}, ${role}, 'ACTIVE')
    `;

    await sql`
      UPDATE invite_tokens SET consumed_by_user_id = ${userId} WHERE id = ${inv.id}
    `;
    if (inv.trial_request_id) {
      await sql`
        UPDATE trial_access_requests SET status = 'REDEEMED', updated_at = NOW() WHERE id = ${inv.trial_request_id}
      `;
    }

    // 4. Sign initial verified onboarding session cookie so client lands straight in /dashboard
    const sid = crypto.randomBytes(32).toString("base64url");
    const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
    await sql`
      INSERT INTO auth_sessions (id, user_id, tenant_id, bound_host, token_sha256, mfa_verified, ip_address, user_agent, expires_at)
      VALUES (
        ${newId("ses")}, ${userId}, ${tenantId}, ${(req.headers.get("host") ?? "").toLowerCase().slice(0, 255)},
        ${sha256Hex(sid)}, TRUE, ${ip}::inet, ${(req.headers.get("user-agent") ?? "").slice(0, 400)},
        to_timestamp(${exp})
      )
    `;

    const sessionToken = await signSession(
      {
        sid,
        uid: userId,
        email,
        role,
        tenantId,
        tenantSlug: slug,
        locations: [],
        exp
      },
      secret
    );

    await writeAuditEvent(sql, {
      eventType: "TRIAL_INVITE_REDEEMED",
      severity: "INFO",
      tenantId,
      actorUserId: userId,
      ip,
      metadata: {
        email,
        restaurantName: orgName,
        vertical: selectedVertical,
        role,
        locationCount: parsed.data.locationCount,
        seededLocations,
        siloSchema: provisionedSchemaName,
        timezone: parsed.data.timezone,
        trialDays,
        trialEndsAt
      }
    });

    const nextRoute = isReadOnlyRole(role)
      ? "/dashboard/cpa"
      : selectedVertical === "HOTEL"
        ? "/dashboard/hotel"
        : "/dashboard";

    const res = NextResponse.json(
      {
        provisioned: true,
        email,
        role,
        tenantId,
        tenantSlug: slug,
        vertical: selectedVertical,
        attachedExistingTenant: Boolean(inv.tenant_id),
        nextRoute,
        trialDays,
        trialEndsAt,
        planCode: parsed.data.planCode,
        stripeCheckoutUrl,
        stripeCheckoutSessionId,
        totpSecret,
        otpauthUri: buildOtpAuthUri(email, totpSecret)
      },
      { status: 201 }
    );
    res.headers.set("Set-Cookie", buildSessionCookie(sessionToken));
    res.headers.set("Cache-Control", "no-store");
    return res;
  } catch {
    return deny(503, "PROVISIONING_FAILED", "Could not provision your 30-day trial workspace. Please try again.");
  }
}
