/**
 * CashCall v2.0 — Phase 5 Neon PostgreSQL Tenant-Silo Repository for Dual-Vertical
 * 6:00 AM Local-Time Digests, Persistent Notification Preferences & Idempotent Dispatch Log.
 *
 * Every tenant query executes inside an explicit transaction setting `app.role`,
 * `app.tenant_schema`, and `app.allowed_locations` (52/52 FORCE RLS).
 * Zero server-memory state: preferences and idempotency keys live strictly in PostgreSQL.
 */

import crypto from "node:crypto";
import type { DayDataState } from "@cashcall/domain-accounting";
import {
  buildDualVerticalDigestFromSnapshot,
  isValidIanaTimeZone,
  type DigestChannel,
  type DigestDispatchStore,
  type DigestRecipientTarget,
  type DigestTopMismatch,
  type DigestTopSpike,
  type DigestUserRole,
  type RenderedDualVerticalDigest,
  type StoredSnapshotForDigest
} from "@cashcall/integrations";
import type { SessionClaims } from "./auth-core";
import type { Sql } from "./server-auth";
import { resolveTenantSchemaName, tenantSchemaExists } from "./tenant-silo";

function rlsSessionQueries(sql: Sql, schemaName: string, session: SessionClaims) {
  return [
    sql.query(`SELECT set_config('app.role', $1, true)`, [session.role]),
    sql.query(`SELECT set_config('app.tenant_schema', $1, true)`, [schemaName]),
    sql.query(`SELECT set_config('app.allowed_locations', $1, true)`, [
      session.locations.join(",")
    ])
  ];
}

function rlsWorkerQueries(sql: Sql, schemaName: string) {
  return [
    sql.query(`SELECT set_config('app.role', 'SYSTEM_WORKER', true)`),
    sql.query(`SELECT set_config('app.tenant_schema', $1, true)`, [schemaName])
  ];
}

export interface PersistedNotificationPrefs {
  readonly locationId: string | null;
  readonly whatsappEnabled: boolean;
  readonly whatsappPhoneE164: string;
  readonly smsFallbackEnabled: boolean;
  readonly smsPhoneE164: string;
  readonly emailEnabled: boolean;
  readonly dailyBriefLocalTime: string; // HH:MM
  readonly skipWhenPartial: boolean;
  readonly timezoneOverride: string | null;
  readonly alertOnPriceSpike: boolean;
  readonly alertOnOvertime: boolean;
}

const DEFAULT_PREFS: PersistedNotificationPrefs = {
  locationId: null,
  whatsappEnabled: false,
  whatsappPhoneE164: "",
  smsFallbackEnabled: false,
  smsPhoneE164: "",
  emailEnabled: true,
  dailyBriefLocalTime: "06:00",
  skipWhenPartial: false,
  timezoneOverride: null,
  alertOnPriceSpike: true,
  alertOnOvertime: true
};

/** Loads a user's persistent notification preferences from their tenant silo. */
export async function loadUserNotificationPreferences(params: {
  readonly sql: Sql | null;
  readonly session: SessionClaims;
  readonly locationId?: string | null;
}): Promise<PersistedNotificationPrefs> {
  const schemaName = resolveTenantSchemaName(params.session.tenantId);
  if (!params.sql || !(await tenantSchemaExists(params.sql, schemaName))) {
    return DEFAULT_PREFS;
  }

  const tx = await params.sql.transaction([
    ...rlsSessionQueries(params.sql, schemaName, params.session),
    params.sql.query(
      `SELECT location_id, whatsapp_enabled, whatsapp_phone_e164,
              sms_fallback_enabled, sms_phone_e164, email_enabled,
              to_char(daily_brief_local_time, 'HH24:MI') AS brief_hhmm,
              skip_when_partial, timezone_override,
              alert_on_price_spike, alert_on_overtime
       FROM "${schemaName}".notification_preferences
       WHERE user_id = $1
         AND (($2::text IS NULL AND location_id IS NULL) OR location_id = $2)
       ORDER BY location_id NULLS LAST
       LIMIT 1`,
      [params.session.uid, params.locationId ?? null]
    )
  ]);

  const row = ((tx[3] ?? []) as Array<{
    location_id: string | null;
    whatsapp_enabled: boolean;
    whatsapp_phone_e164: string | null;
    sms_fallback_enabled: boolean;
    sms_phone_e164: string | null;
    email_enabled: boolean;
    brief_hhmm: string | null;
    skip_when_partial: boolean;
    timezone_override: string | null;
    alert_on_price_spike: boolean;
    alert_on_overtime: boolean;
  }>)[0];

  if (!row) return DEFAULT_PREFS;

  return {
    locationId: row.location_id,
    whatsappEnabled: row.whatsapp_enabled,
    whatsappPhoneE164: row.whatsapp_phone_e164 ?? "",
    smsFallbackEnabled: row.sms_fallback_enabled,
    smsPhoneE164: row.sms_phone_e164 ?? row.whatsapp_phone_e164 ?? "",
    emailEnabled: row.email_enabled,
    dailyBriefLocalTime: row.brief_hhmm ?? "06:00",
    skipWhenPartial: row.skip_when_partial,
    timezoneOverride: row.timezone_override,
    alertOnPriceSpike: row.alert_on_price_spike,
    alertOnOvertime: row.alert_on_overtime
  };
}

/** Upserts a user's persistent notification preferences in PostgreSQL (zero memory state). */
export async function saveUserNotificationPreferences(params: {
  readonly sql: Sql;
  readonly session: SessionClaims;
  readonly prefs: PersistedNotificationPrefs;
}): Promise<PersistedNotificationPrefs> {
  const schemaName = resolveTenantSchemaName(params.session.tenantId);
  const id = `npf_${crypto.randomBytes(8).toString("hex")}`;
  const timeSec =
    params.prefs.dailyBriefLocalTime.length === 5
      ? `${params.prefs.dailyBriefLocalTime}:00`
      : params.prefs.dailyBriefLocalTime;

  const existingTx = await params.sql.transaction([
    ...rlsSessionQueries(params.sql, schemaName, params.session),
    params.sql.query(
      `SELECT id FROM "${schemaName}".notification_preferences
       WHERE user_id = $1 AND location_id IS NOT DISTINCT FROM $2
       LIMIT 1`,
      [params.session.uid, params.prefs.locationId]
    )
  ]);

  const existingId = ((existingTx[3] ?? []) as Array<{ id: string }>)[0]?.id;

  if (existingId) {
    await params.sql.transaction([
      ...rlsSessionQueries(params.sql, schemaName, params.session),
      params.sql.query(
        `UPDATE "${schemaName}".notification_preferences
         SET whatsapp_enabled = $2,
             whatsapp_phone_e164 = $3,
             sms_fallback_enabled = $4,
             sms_phone_e164 = $5,
             email_enabled = $6,
             daily_brief_local_time = $7::time,
             skip_when_partial = $8,
             timezone_override = $9,
             alert_on_price_spike = $10,
             alert_on_overtime = $11
         WHERE id = $1`,
        [
          existingId,
          params.prefs.whatsappEnabled,
          params.prefs.whatsappPhoneE164 || null,
          params.prefs.smsFallbackEnabled,
          params.prefs.smsPhoneE164 || params.prefs.whatsappPhoneE164 || null,
          params.prefs.emailEnabled,
          timeSec,
          params.prefs.skipWhenPartial,
          params.prefs.timezoneOverride || null,
          params.prefs.alertOnPriceSpike,
          params.prefs.alertOnOvertime
        ]
      )
    ]);
  } else {
    await params.sql.transaction([
      ...rlsSessionQueries(params.sql, schemaName, params.session),
      params.sql.query(
        `INSERT INTO "${schemaName}".notification_preferences (
           id, user_id, location_id, whatsapp_enabled, whatsapp_phone_e164,
           sms_fallback_enabled, sms_phone_e164, email_enabled,
           daily_brief_local_time, skip_when_partial, timezone_override,
           alert_on_price_spike, alert_on_overtime
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7, $8, $9::time, $10, $11, $12, $13
         )`,
        [
          id,
          params.session.uid,
          params.prefs.locationId,
          params.prefs.whatsappEnabled,
          params.prefs.whatsappPhoneE164 || null,
          params.prefs.smsFallbackEnabled,
          params.prefs.smsPhoneE164 || params.prefs.whatsappPhoneE164 || null,
          params.prefs.emailEnabled,
          timeSec,
          params.prefs.skipWhenPartial,
          params.prefs.timezoneOverride || null,
          params.prefs.alertOnPriceSpike,
          params.prefs.alertOnOvertime
        ]
      )
    ]);
  }

  return params.prefs;
}

interface SnapshotDbRow {
  location_id: string;
  location_name: string;
  vertical: "HOTEL" | "RESTAURANT";
  business_date: string;
  day_state: DayDataState;
  missing_inputs: string[] | null;
  available_rooms: number | null;
  occupied_rooms: number | null;
  occupancy_bps: number | null;
  adr_mc: string | null;
  revpar_mc: string | null;
  cpor_mc: string | null;
  net_revpar_op_mc: string | null;
  net_revpar_ota_mc: string | null;
  net_sales_mc: string | null;
  food_cost_bps: number | null;
  labor_cost_bps: number | null;
  prime_cost_bps: number | null;
  burdened_labor_mc: string | null;
  op_profit_mc: string | null;
  op_margin_bps: number | null;
}

function mapSnapshotRow(r: SnapshotDbRow): StoredSnapshotForDigest {
  if (r.vertical === "HOTEL") {
    return {
      vertical: "HOTEL",
      locationId: r.location_id,
      locationName: r.location_name,
      businessDate: r.business_date,
      dayState: r.day_state,
      missingInputs: r.missing_inputs ?? [],
      availableRooms: r.available_rooms,
      occupiedRooms: r.occupied_rooms,
      occupancyBps: r.occupancy_bps,
      adrMillicents: r.adr_mc !== null ? BigInt(r.adr_mc) : null,
      revparMillicents: r.revpar_mc !== null ? BigInt(r.revpar_mc) : null,
      cporMillicents: r.cpor_mc !== null ? BigInt(r.cpor_mc) : null,
      netRevparOperatingMillicents: r.net_revpar_op_mc !== null ? BigInt(r.net_revpar_op_mc) : null,
      netRevparPostOtaMillicents: r.net_revpar_ota_mc !== null ? BigInt(r.net_revpar_ota_mc) : null
    };
  }
  return {
    vertical: "RESTAURANT",
    locationId: r.location_id,
    locationName: r.location_name,
    businessDate: r.business_date,
    dayState: r.day_state,
    missingInputs: r.missing_inputs ?? [],
    trueNetSalesMillicents: r.net_sales_mc !== null ? BigInt(r.net_sales_mc) : null,
    foodCostBps: r.food_cost_bps,
    laborCostBps: r.labor_cost_bps,
    primeCostBps: r.prime_cost_bps,
    burdenedLaborMillicents: r.burdened_labor_mc !== null ? BigInt(r.burdened_labor_mc) : null,
    operatingProfitMillicents: r.op_profit_mc !== null ? BigInt(r.op_profit_mc) : null,
    operatingMarginBps: r.op_margin_bps
  };
}

/**
 * Builds a PostgreSQL-backed `DigestDispatchStore` for a single tenant silo.
 * Strictly reads stored `daily_kpi_snapshots` and enforces atomic DB idempotency on
 * `digest_dispatch_log (user_id, location_id, business_date, channel)`.
 */
export function createPostgresDigestDispatchStore(params: {
  readonly sql: Sql;
  readonly tenantId: string;
}): DigestDispatchStore {
  const schemaName = resolveTenantSchemaName(params.tenantId);

  return {
    async loadSnapshot(locationId: string, businessDate: string): Promise<StoredSnapshotForDigest | null> {
      const tx = await params.sql.transaction([
        ...rlsWorkerQueries(params.sql, schemaName),
        params.sql.query(
          `SELECT s.location_id, l.name AS location_name, s.vertical,
                  s.business_date::text AS business_date, s.day_state, s.missing_inputs,
                  s.available_rooms, s.occupied_rooms, s.occupancy_bps,
                  s.adr_millicents::text AS adr_mc,
                  s.revpar_millicents::text AS revpar_mc,
                  s.cpor_millicents::text AS cpor_mc,
                  s.net_revpar_operating_millicents::text AS net_revpar_op_mc,
                  s.net_revpar_post_ota_millicents::text AS net_revpar_ota_mc,
                  s.true_net_sales_millicents::text AS net_sales_mc,
                  s.food_cost_bps, s.labor_cost_bps, s.prime_cost_bps,
                  s.burdened_labor_millicents::text AS burdened_labor_mc,
                  s.operating_profit_millicents::text AS op_profit_mc,
                  s.operating_margin_bps
           FROM "${schemaName}".daily_kpi_snapshots s
           JOIN "${schemaName}".locations l ON l.id = s.location_id
           WHERE s.location_id = $1 AND s.business_date = $2::date
           LIMIT 1`,
          [locationId, businessDate]
        )
      ]);
      const row = ((tx[2] ?? []) as SnapshotDbRow[])[0];
      return row ? mapSnapshotRow(row) : null;
    },

    async loadTopMismatch(locationId: string, businessDate: string): Promise<DigestTopMismatch | null> {
      const tx = await params.sql.transaction([
        ...rlsWorkerQueries(params.sql, schemaName),
        params.sql.query(
          `SELECT provider, classification, reference_id,
                  variance_millicents::text AS var_mc, summary_text
           FROM "${schemaName}".payout_reconciliation_mismatches
           WHERE location_id = $1
             AND classification <> 'CLEAN_MATCH'
             AND status = 'OPEN'
             AND business_date BETWEEN ($2::date - INTERVAL '7 days') AND $2::date
           ORDER BY ABS(variance_millicents) DESC, business_date DESC
           LIMIT 1`,
          [locationId, businessDate]
        )
      ]);
      const row = ((tx[2] ?? []) as Array<{
        provider: string;
        classification: string;
        reference_id: string;
        var_mc: string;
        summary_text: string;
      }>)[0];
      if (!row) return null;
      return {
        provider: row.provider,
        classification: row.classification,
        referenceId: row.reference_id,
        varianceMillicents: BigInt(row.var_mc),
        summaryText: row.summary_text
      };
    },

    async loadTopSpike(locationId: string): Promise<DigestTopSpike | null> {
      const tx = await params.sql.transaction([
        ...rlsWorkerQueries(params.sql, schemaName),
        params.sql.query(
          `SELECT alert_category, item_label, variance_bps,
                  estimated_impact_millicents::text AS impact_mc, summary_text
           FROM "${schemaName}".operational_anomaly_alerts
           WHERE location_id = $1 AND status = 'OPEN'
           ORDER BY estimated_impact_millicents DESC, created_at DESC
           LIMIT 1`,
          [locationId]
        ),
        params.sql.query(
          `SELECT canonical_sku_id, alert_type, variance_bps,
                  est_weekly_impact_millicents::text AS impact_mc
           FROM "${schemaName}".price_spike_alerts
           WHERE location_id = $1 AND status = 'OPEN'
           ORDER BY est_weekly_impact_millicents DESC, created_at DESC
           LIMIT 1`,
          [locationId]
        )
      ]);
      const opRow = ((tx[2] ?? []) as Array<{
        alert_category: string;
        item_label: string;
        variance_bps: number | null;
        impact_mc: string;
        summary_text: string;
      }>)[0];
      if (opRow) {
        return {
          category:
            opRow.alert_category === "UTILITY_PER_OCC_ROOM_SPIKE"
              ? "UTILITY_SPIKE"
              : opRow.alert_category === "LABOR_OVERTIME_DRIFT"
                ? "LABOR_OT_DRIFT"
                : "VENDOR_PRICE_SPIKE",
          label: opRow.item_label,
          varianceBps: opRow.variance_bps,
          impactMillicents: BigInt(opRow.impact_mc),
          summaryText: opRow.summary_text
        };
      }
      const row = ((tx[3] ?? []) as Array<{
        canonical_sku_id: string;
        alert_type: string;
        variance_bps: number;
        impact_mc: string;
      }>)[0];
      if (!row) return null;
      return {
        category: "VENDOR_PRICE_SPIKE",
        label: row.canonical_sku_id,
        varianceBps: row.variance_bps,
        impactMillicents: BigInt(row.impact_mc),
        summaryText: `${row.alert_type} on ${row.canonical_sku_id}`
      };
    },

    async claimIdempotencySlot(entry) {
      const id = `ddlg_${crypto.randomBytes(8).toString("hex")}`;
      const timeSec =
        entry.localSendTime.length === 5
          ? `${entry.localSendTime}:00`
          : entry.localSendTime;

      const tx = await params.sql.transaction([
        ...rlsWorkerQueries(params.sql, schemaName),
        params.sql.query(
          `INSERT INTO "${schemaName}".digest_dispatch_log (
             id, location_id, user_id, user_role, vertical, business_date,
             channel, day_state, status, recipient_address, local_send_time,
             location_timezone, deep_link_url, redacted_fields
           ) VALUES (
             $1, $2, $3, $4, $5, $6::date,
             $7, $8, 'SENT', $9, $10::time,
             $11, $12, $13::text[]
           )
           ON CONFLICT (user_id, location_id, business_date, channel) DO NOTHING
           RETURNING id`,
          [
            id,
            entry.locationId,
            entry.userId,
            entry.userRole,
            entry.vertical,
            entry.businessDate,
            entry.channel,
            entry.dayState,
            entry.recipientAddress,
            timeSec,
            entry.locationTimezone,
            entry.deepLinkUrl,
            entry.redactedFields
          ]
        )
      ]);
      const inserted = ((tx[2] ?? []) as Array<{ id: string }>)[0];
      if (!inserted) return { claimed: false };
      return { claimed: true, dispatchId: inserted.id };
    },

    async markDispatchOutcome({ dispatchId, status, providerMessageId }) {
      await params.sql.transaction([
        ...rlsWorkerQueries(params.sql, schemaName),
        params.sql.query(
          `UPDATE "${schemaName}".digest_dispatch_log
           SET status = $2, provider_message_id = $3
           WHERE id = $1`,
          [dispatchId, status, providerMessageId ?? null]
        )
      ]);
    }
  };
}

/**
 * Loads all eligible `(user, location)` digest targets for a tenant across BOTH
 * `HOTEL` and `RESTAURANT` locations, honoring per-user local send time, channel
 * toggles, and role/location scoping.
 */
export async function loadTenantDigestTargets(params: {
  readonly sql: Sql;
  readonly tenantId: string;
}): Promise<readonly DigestRecipientTarget[]> {
  const schemaName = resolveTenantSchemaName(params.tenantId);
  if (!(await tenantSchemaExists(params.sql, schemaName))) return [];

  const members = (await params.sql`
    SELECT m.user_id, m.role, m.location_ids, u.email
    FROM tenant_memberships m
    JOIN users u ON u.id = m.user_id AND u.status = 'ACTIVE'
    WHERE m.tenant_id = ${params.tenantId} AND m.status = 'ACTIVE'
    LIMIT 100
  `) as Array<{
    user_id: string;
    role: DigestUserRole;
    location_ids: string[] | null;
    email: string;
  }>;

  if (members.length === 0) return [];

  const tx = await params.sql.transaction([
    ...rlsWorkerQueries(params.sql, schemaName),
    params.sql.query(
      `SELECT id, name, vertical, timezone,
              to_char(business_day_cutoff_local, 'HH24:MI') AS cutoff_hhmm,
              to_char(night_audit_local_time, 'HH24:MI') AS audit_hhmm
       FROM "${schemaName}".locations
       WHERE is_active = TRUE
       ORDER BY vertical ASC, name ASC`
    ),
    params.sql.query(
      `SELECT user_id, location_id, whatsapp_enabled, whatsapp_phone_e164,
              sms_fallback_enabled, sms_phone_e164, email_enabled,
              to_char(daily_brief_local_time, 'HH24:MI') AS brief_hhmm,
              skip_when_partial, timezone_override
       FROM "${schemaName}".notification_preferences`
    )
  ]);

  const locs = (tx[2] ?? []) as Array<{
    id: string;
    name: string;
    vertical: "HOTEL" | "RESTAURANT";
    timezone: string;
    cutoff_hhmm: string | null;
    audit_hhmm: string | null;
  }>;
  const prefs = (tx[3] ?? []) as Array<{
    user_id: string;
    location_id: string | null;
    whatsapp_enabled: boolean;
    whatsapp_phone_e164: string | null;
    sms_fallback_enabled: boolean;
    sms_phone_e164: string | null;
    email_enabled: boolean;
    brief_hhmm: string | null;
    skip_when_partial: boolean;
    timezone_override: string | null;
  }>;

  const targets: DigestRecipientTarget[] = [];

  for (const m of members) {
    if (m.email.includes("+smoketest@")) continue;
    const isTenantWide =
      m.role === "OWNER" || m.role === "CPA_ADVISOR" || m.role === "MULTI_UNIT_DIRECTOR";
    const allowedSet = new Set(m.location_ids ?? []);

    for (const loc of locs) {
      if (!isTenantWide && allowedSet.size > 0 && !allowedSet.has(loc.id)) continue;

      const pref =
        prefs.find((p) => p.user_id === m.user_id && p.location_id === loc.id) ??
        prefs.find((p) => p.user_id === m.user_id && p.location_id === null);

      const channels: Array<{ channel: DigestChannel; recipientAddress: string }> = [];
      if (pref ? pref.email_enabled : true) {
        channels.push({ channel: "EMAIL", recipientAddress: m.email });
      }
      if (pref?.whatsapp_enabled && pref.whatsapp_phone_e164) {
        channels.push({ channel: "WHATSAPP", recipientAddress: pref.whatsapp_phone_e164 });
      }
      if (pref?.sms_fallback_enabled && (pref.sms_phone_e164 || pref.whatsapp_phone_e164)) {
        channels.push({
          channel: "SMS",
          recipientAddress: (pref.sms_phone_e164 || pref.whatsapp_phone_e164)!
        });
      }
      if (channels.length === 0) continue;

      const tz =
        pref?.timezone_override && isValidIanaTimeZone(pref.timezone_override)
          ? pref.timezone_override
          : isValidIanaTimeZone(loc.timezone)
            ? loc.timezone
            : "America/New_York";

      targets.push({
        userId: m.user_id,
        userRole: m.role,
        locationId: loc.id,
        locationName: loc.name,
        vertical: loc.vertical,
        locationTimezone: tz,
        businessDayCutoffLocal: loc.cutoff_hhmm ?? "04:00",
        nightAuditLocalTime: loc.audit_hhmm ?? "03:00",
        dailyBriefLocalTime: pref?.brief_hhmm ?? "06:00",
        skipWhenPartial: pref?.skip_when_partial ?? false,
        channels
      });
    }
  }

  return targets;
}

/**
 * Loads the latest stored `daily_kpi_snapshots` row for a user-accessible location
 * and builds a role-redacted dual-vertical digest preview (zero math, zero estimates).
 */
export async function loadRoleRedactedLocationDigestPreview(params: {
  readonly sql: Sql | null;
  readonly session: SessionClaims;
  readonly locationId?: string;
}): Promise<RenderedDualVerticalDigest | null> {
  const schemaName = resolveTenantSchemaName(params.session.tenantId);
  if (!params.sql || !(await tenantSchemaExists(params.sql, schemaName))) {
    return null;
  }

  const filterLoc = params.locationId ?? null;
  const tx = await params.sql.transaction([
    ...rlsSessionQueries(params.sql, schemaName, params.session),
    params.sql.query(
      `SELECT s.location_id, l.name AS location_name, s.vertical,
              s.business_date::text AS business_date, s.day_state, s.missing_inputs,
              s.available_rooms, s.occupied_rooms, s.occupancy_bps,
              s.adr_millicents::text AS adr_mc,
              s.revpar_millicents::text AS revpar_mc,
              s.cpor_millicents::text AS cpor_mc,
              s.net_revpar_operating_millicents::text AS net_revpar_op_mc,
              s.net_revpar_post_ota_millicents::text AS net_revpar_ota_mc,
              s.true_net_sales_millicents::text AS net_sales_mc,
              s.food_cost_bps, s.labor_cost_bps, s.prime_cost_bps,
              s.burdened_labor_millicents::text AS burdened_labor_mc,
              s.operating_profit_millicents::text AS op_profit_mc,
              s.operating_margin_bps
       FROM "${schemaName}".daily_kpi_snapshots s
       JOIN "${schemaName}".locations l ON l.id = s.location_id
       WHERE ($1::text IS NULL OR s.location_id = $1)
       ORDER BY s.business_date DESC
       LIMIT 1`,
      [filterLoc]
    )
  ]);

  const snapRow = ((tx[3] ?? []) as SnapshotDbRow[])[0];
  if (!snapRow) return null;

  const snapshot = mapSnapshotRow(snapRow);

  const extraTx = await params.sql.transaction([
    ...rlsSessionQueries(params.sql, schemaName, params.session),
    params.sql.query(
      `SELECT provider, classification, reference_id,
              variance_millicents::text AS var_mc, summary_text
       FROM "${schemaName}".payout_reconciliation_mismatches
       WHERE location_id = $1 AND classification <> 'CLEAN_MATCH' AND status = 'OPEN'
       ORDER BY ABS(variance_millicents) DESC, business_date DESC
       LIMIT 1`,
      [snapshot.locationId]
    ),
    params.sql.query(
      `SELECT canonical_sku_id, alert_type, variance_bps,
              est_weekly_impact_millicents::text AS impact_mc
       FROM "${schemaName}".price_spike_alerts
       WHERE location_id = $1 AND status = 'OPEN'
       ORDER BY est_weekly_impact_millicents DESC, created_at DESC
       LIMIT 1`,
      [snapshot.locationId]
    )
  ]);

  const mmRow = ((extraTx[3] ?? []) as Array<{
    provider: string;
    classification: string;
    reference_id: string;
    var_mc: string;
    summary_text: string;
  }>)[0];

  const spRow = ((extraTx[4] ?? []) as Array<{
    canonical_sku_id: string;
    alert_type: string;
    variance_bps: number;
    impact_mc: string;
  }>)[0];

  return buildDualVerticalDigestFromSnapshot({
    snapshot,
    fallbackVertical: snapshot.vertical,
    fallbackLocationId: snapshot.locationId,
    fallbackBusinessDate: snapshot.businessDate,
    userRole: params.session.role,
    topPayoutMismatch: mmRow
      ? {
          provider: mmRow.provider,
          classification: mmRow.classification,
          referenceId: mmRow.reference_id,
          varianceMillicents: BigInt(mmRow.var_mc),
          summaryText: mmRow.summary_text
        }
      : null,
    topSpike: spRow
      ? {
          category: "VENDOR_PRICE_SPIKE",
          label: spRow.canonical_sku_id,
          varianceBps: spRow.variance_bps,
          impactMillicents: BigInt(spRow.impact_mc),
          summaryText: `${spRow.alert_type} on ${spRow.canonical_sku_id}`
        }
      : null
  });
}
