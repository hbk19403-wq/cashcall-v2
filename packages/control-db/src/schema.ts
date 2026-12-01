/**
 * CashCall v2 — Control Plane Drizzle Schema (packages/control-db)
 * 15 Tables. Strictly metadata, auth, MFA, wrapped DEKs, billing, HITL pointers,
 * fleet migrations, usage metering, and k>=5 regional benchmarks.
 * Contains ZERO customer P&L, POS, payroll, or invoice line-item data.
 */

import {
  bigint,
  boolean,
  customType,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex
} from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return "bytea";
  }
});

export const tenants = pgTable("tenants", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  legalName: text("legal_name").notNull(),
  displayName: text("display_name").notNull(),
  isolationTier: text("isolation_tier").notNull().default("SILO_SERVERLESS"),
  status: text("status").notNull().default("PROVISIONING"),
  regionCode: text("region_code").notNull(),
  inboundEmailToken: text("inbound_email_token").notNull().unique(),
  s3BucketName: text("s3_bucket_name").notNull().default("cashcall-vault-prod"),
  s3Prefix: text("s3_prefix").notNull().unique(),
  isCpaPartnerFirm: boolean("is_cpa_partner_firm").notNull().default(false),
  managingCpaTenantId: text("managing_cpa_tenant_id"),
  offboardGraceEndsAt: timestamp("offboard_grace_ends_at", { withTimezone: true }),
  shreddedAt: timestamp("shredded_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
});

export const tenantDatabases = pgTable("tenant_databases", {
  tenantId: text("tenant_id")
    .primaryKey()
    .references(() => tenants.id, { onDelete: "restrict" }),
  neonProjectId: text("neon_project_id").notNull().unique(),
  neonBranchId: text("neon_branch_id").notNull(),
  neonRegion: text("neon_region").notNull().default("aws-us-east-1"),
  encryptedConnUrl: bytea("encrypted_conn_url").notNull(),
  connUrlIv: bytea("conn_url_iv").notNull(),
  connUrlAuthTag: bytea("conn_url_auth_tag").notNull(),
  wrappedDek: bytea("wrapped_dek").notNull(),
  kmsKeyArn: text("kms_key_arn").notNull(),
  dekVersion: integer("dek_version").notNull().default(1),
  schemaVersion: integer("schema_version").notNull().default(0),
  migrationRing: smallint("migration_ring").notNull().default(2),
  suspendTimeoutSeconds: integer("suspend_timeout_seconds").notNull().default(300),
  lastMigratedAt: timestamp("last_migrated_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});

export const subscriptions = pgTable("subscriptions", {
  tenantId: text("tenant_id")
    .primaryKey()
    .references(() => tenants.id, { onDelete: "restrict" }),
  stripeCustomerId: text("stripe_customer_id").unique(),
  stripeSubscriptionId: text("stripe_subscription_id").unique(),
  planCode: text("plan_code").notNull(),
  billingInterval: text("billing_interval").notNull().default("ANNUAL"),
  licensedLocations: integer("licensed_locations").notNull().default(1),
  onboardingFeeWaived: boolean("onboarding_fee_waived").notNull().default(false),
  ocrMonthlyCapPerLoc: integer("ocr_monthly_cap_per_loc").notNull().default(500),
  trialEndsAt: timestamp("trial_ends_at", { withTimezone: true }),
  currentPeriodStart: timestamp("current_period_start", { withTimezone: true }),
  currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
  cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
});

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true }),
  passwordHash: text("password_hash").notNull(),
  fullName: text("full_name").notNull(),
  phoneE164: text("phone_e164"),
  isSuperAdmin: boolean("is_super_admin").notNull().default(false),
  mfaRequired: boolean("mfa_required").notNull().default(false),
  mfaEnrolledAt: timestamp("mfa_enrolled_at", { withTimezone: true }),
  passwordRotatedAt: timestamp("password_rotated_at", { withTimezone: true }).notNull().defaultNow(),
  status: text("status").notNull().default("ACTIVE"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});

export const userMfaFactors = pgTable("user_mfa_factors", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  factorType: text("factor_type").notNull(),
  encryptedSecret: bytea("encrypted_secret").notNull(),
  secretIv: bytea("secret_iv").notNull(),
  secretAuthTag: bytea("secret_auth_tag").notNull(),
  credentialId: text("credential_id").unique(),
  friendlyName: text("friendly_name").notNull(),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});

export const tenantMemberships = pgTable(
  "tenant_memberships",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    allowedLocationIds: text("allowed_location_ids").array().notNull().default([]),
    status: text("status").notNull().default("ACTIVE"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    uniqueIndex("uq_memberships_tenant_user").on(t.tenantId, t.userId),
    index("idx_memberships_user").on(t.userId)
  ]
);

export const authSessions = pgTable(
  "auth_sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tenantId: text("tenant_id").references(() => tenants.id, { onDelete: "cascade" }),
    boundHost: text("bound_host").notNull(),
    tokenSha256: text("token_sha256").notNull().unique(),
    mfaVerified: boolean("mfa_verified").notNull().default(false),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [index("idx_sessions_user_host").on(t.userId, t.boundHost)]
);

export const inviteTokens = pgTable(
  "invite_tokens",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").references(() => tenants.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    intendedRole: text("intended_role").notNull(),
    allowedLocationIds: text("allowed_location_ids").array().notNull().default([]),
    tokenSha256: text("token_sha256").notNull().unique(),
    singleUse: boolean("single_use").notNull().default(true),
    createdByUserId: text("created_by_user_id")
      .notNull()
      .references(() => users.id),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    consumedByUserId: text("consumed_by_user_id").references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [index("idx_invites_email").on(t.email)]
);

export const supportAccessGrants = pgTable("support_access_grants", {
  id: text("id").primaryKey(),
  tenantId: text("tenant_id")
    .notNull()
    .references(() => tenants.id, { onDelete: "cascade" }),
  grantedByUserId: text("granted_by_user_id")
    .notNull()
    .references(() => users.id),
  grantedToAdminId: text("granted_to_admin_id").references(() => users.id),
  scope: text("scope").notNull().default("READ_ONLY"),
  reason: text("reason").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});

export const canonicalSkus = pgTable("canonical_skus", {
  id: text("id").primaryKey(),
  name: text("name").notNull().unique(),
  category: text("category").notNull(),
  defaultGlBucket: text("default_gl_bucket").notNull(),
  baseUom: text("base_uom").notNull(),
  isKeyInventoryItem: boolean("is_key_inventory_item").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});

export const regionalCommodityBenchmarks = pgTable(
  "regional_commodity_benchmarks",
  {
    regionCode: text("region_code").notNull(),
    canonicalSkuId: text("canonical_sku_id")
      .notNull()
      .references(() => canonicalSkus.id),
    weekStart: date("week_start").notNull(),
    baseUom: text("base_uom").notNull(),
    contributingTenants: integer("contributing_tenants").notNull(),
    p25UnitMillicents: bigint("p25_unit_millicents", { mode: "bigint" }).notNull(),
    p50UnitMillicents: bigint("p50_unit_millicents", { mode: "bigint" }).notNull(),
    p75UnitMillicents: bigint("p75_unit_millicents", { mode: "bigint" }).notNull(),
    computedAt: timestamp("computed_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    primaryKey({ columns: [t.regionCode, t.canonicalSkuId, t.weekStart] }),
    index("idx_benchmarks_sku_week").on(t.canonicalSkuId, t.weekStart)
  ]
);

export const hitlReviewQueue = pgTable(
  "hitl_review_queue",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    tenantInvoiceId: text("tenant_invoice_id").notNull(),
    failureReasons: text("failure_reasons").array().notNull(),
    ocrConfidenceBps: integer("ocr_confidence_bps").notNull(),
    priority: smallint("priority").notNull().default(5),
    status: text("status").notNull().default("OPEN"),
    assignedReviewerId: text("assigned_reviewer_id").references(() => users.id),
    slaDueAt: timestamp("sla_due_at", { withTimezone: true }).notNull(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    uniqueIndex("uq_hitl_tenant_invoice").on(t.tenantId, t.tenantInvoiceId),
    index("idx_hitl_status_sla").on(t.status, t.priority, t.slaDueAt)
  ]
);

export const fleetMigrationRuns = pgTable("fleet_migration_runs", {
  id: text("id").primaryKey(),
  targetSchemaVersion: integer("target_schema_version").notNull(),
  ring: smallint("ring").notNull(),
  tenantId: text("tenant_id")
    .notNull()
    .references(() => tenants.id),
  preMigrationBranchId: text("pre_migration_branch_id").notNull(),
  status: text("status").notNull(),
  invariantCheckPassed: boolean("invariant_check_passed"),
  errorDetail: text("error_detail"),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp("completed_at", { withTimezone: true })
});

export const controlAuditEvents = pgTable(
  "control_audit_events",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id").references(() => tenants.id),
    actorUserId: text("actor_user_id").references(() => users.id),
    eventType: text("event_type").notNull(),
    severity: text("severity").notNull(),
    ipAddress: text("ip_address"),
    metadataJson: jsonb("metadata_json").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [index("idx_audit_tenant_time").on(t.tenantId, t.createdAt)]
);

export const tenantMonthlyUsage = pgTable(
  "tenant_monthly_usage",
  {
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    usageMonth: date("usage_month").notNull(),
    ocrInvoicesProcessed: integer("ocr_invoices_processed").notNull().default(0),
    ediInvoicesProcessed: integer("edi_invoices_processed").notNull().default(0),
    llmTokensCostMillicents: bigint("llm_tokens_cost_millicents", { mode: "bigint" })
      .notNull()
      .default(0n),
    whatsappMessagesSent: integer("whatsapp_messages_sent").notNull().default(0)
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.usageMonth] })]
);

export const CONTROL_PLANE_TABLE_NAMES = [
  "tenants",
  "tenant_databases",
  "subscriptions",
  "users",
  "user_mfa_factors",
  "tenant_memberships",
  "auth_sessions",
  "invite_tokens",
  "support_access_grants",
  "canonical_skus",
  "regional_commodity_benchmarks",
  "hitl_review_queue",
  "fleet_migration_runs",
  "control_audit_events",
  "tenant_monthly_usage"
] as const;
