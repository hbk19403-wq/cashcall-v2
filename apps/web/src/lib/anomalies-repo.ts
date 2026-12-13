/**
 * CashCall v2.0 — Phase 6 Neon PostgreSQL Tenant-Silo Repository for
 * Dual-Vertical Operational Anomaly Alerts (53/53 FORCE RLS).
 */

import crypto from "node:crypto";
import {
  formatBpsPercentOrNoData,
  formatMillicentsToUsdOrNoData
} from "@cashcall/domain-money";
import type { OperationalAnomalyAlert } from "@cashcall/integrations";
import type { SessionClaims } from "./auth-core";
import type { Sql } from "./server-auth";
import { resolveTenantSchemaName, tenantSchemaExists } from "./tenant-silo";

function rlsQueries(sql: Sql, schemaName: string, session: SessionClaims) {
  return [
    sql.query(`SELECT set_config('app.role', $1, true)`, [session.role]),
    sql.query(`SELECT set_config('app.tenant_schema', $1, true)`, [schemaName]),
    sql.query(`SELECT set_config('app.allowed_locations', $1, true)`, [
      session.locations.join(",")
    ])
  ];
}

export async function persistOperationalAnomalyAlert(params: {
  readonly sql: Sql;
  readonly session: SessionClaims;
  readonly locationId: string;
  readonly alert: OperationalAnomalyAlert;
}): Promise<{ readonly id: string; readonly created: boolean }> {
  const schemaName = resolveTenantSchemaName(params.session.tenantId);
  const id = `anm_${crypto.randomBytes(8).toString("hex")}`;

  const tx = await params.sql.transaction([
    ...rlsQueries(params.sql, schemaName, params.session),
    params.sql.query(
      `INSERT INTO "${schemaName}".operational_anomaly_alerts (
         id, location_id, vertical, business_date, alert_category, severity,
         reference_key, vendor_name, item_label,
         current_metric_millicents, baseline_metric_millicents, variance_bps,
         estimated_impact_millicents, threshold_bps, summary_text, evidence_json, status
       ) VALUES (
         $1, $2, $3, $4::date, $5, $6,
         $7, $8, $9,
         $10::bigint, $11::bigint, $12,
         $13::bigint, $14, $15, $16::jsonb, 'OPEN'
       )
       ON CONFLICT (location_id, alert_category, reference_key) DO NOTHING
       RETURNING id`,
      [
        id,
        params.locationId,
        params.alert.vertical,
        params.alert.businessDate,
        params.alert.alertCategory,
        params.alert.severity,
        params.alert.referenceKey,
        params.alert.vendorName,
        params.alert.itemLabel,
        params.alert.currentMetricMillicents.toString(),
        params.alert.baselineMetricMillicents.toString(),
        params.alert.varianceBps,
        params.alert.estimatedImpactMillicents.toString(),
        params.alert.thresholdBps,
        params.alert.summaryText,
        JSON.stringify(params.alert.evidence)
      ]
    )
  ]);

  const inserted = ((tx[3] ?? []) as Array<{ id: string }>)[0];
  return { id: inserted?.id ?? id, created: Boolean(inserted) };
}

export async function loadOperationalAnomalies(params: {
  readonly sql: Sql | null;
  readonly session: SessionClaims;
  readonly locationId?: string;
  readonly vertical?: "HOTEL" | "RESTAURANT";
}) {
  const schemaName = resolveTenantSchemaName(params.session.tenantId);
  if (!params.sql || !(await tenantSchemaExists(params.sql, schemaName))) {
    return {
      locations: [] as Array<{ id: string; code: string; name: string; vertical: string }>,
      openCount: 0,
      criticalCount: 0,
      totalOpenImpactFormatted: "$0.00",
      alerts: [] as Array<{
        id: string;
        locationId: string;
        vertical: string;
        businessDate: string;
        alertCategory: string;
        severity: string;
        vendorName: string | null;
        itemLabel: string;
        currentMetricFormatted: string;
        baselineMetricFormatted: string;
        varianceFormatted: string;
        estimatedImpactFormatted: string;
        thresholdFormatted: string;
        summaryText: string;
        evidence: Record<string, unknown>;
        status: string;
      }>
    };
  }

  const filterLoc = params.locationId ?? null;
  const filterVert = params.vertical ?? null;

  const tx = await params.sql.transaction([
    ...rlsQueries(params.sql, schemaName, params.session),
    params.sql.query(
      `SELECT id, code, name, vertical
       FROM "${schemaName}".locations
       WHERE is_active = TRUE AND ($1::text IS NULL OR vertical = $1)
       ORDER BY vertical ASC, name ASC`,
      [filterVert]
    ),
    params.sql.query(
      `SELECT id, location_id, vertical, business_date::text AS business_date,
              alert_category, severity, vendor_name, item_label,
              current_metric_millicents::text AS cur_mc,
              baseline_metric_millicents::text AS base_mc,
              variance_bps, estimated_impact_millicents::text AS imp_mc,
              threshold_bps, summary_text, evidence_json, status
       FROM "${schemaName}".operational_anomaly_alerts
       WHERE ($1::text IS NULL OR location_id = $1)
         AND ($2::text IS NULL OR vertical = $2)
       ORDER BY
         CASE WHEN status = 'OPEN' THEN 0 ELSE 1 END,
         CASE severity WHEN 'CRITICAL' THEN 0 ELSE 1 END,
         business_date DESC, created_at DESC
       LIMIT 100`,
      [filterLoc, filterVert]
    )
  ]);

  const locs = (tx[3] ?? []) as Array<{
    id: string;
    code: string;
    name: string;
    vertical: string;
  }>;
  const rows = (tx[4] ?? []) as Array<{
    id: string;
    location_id: string;
    vertical: string;
    business_date: string;
    alert_category: string;
    severity: string;
    vendor_name: string | null;
    item_label: string;
    cur_mc: string;
    base_mc: string;
    variance_bps: number | null;
    imp_mc: string;
    threshold_bps: number | null;
    summary_text: string;
    evidence_json: Record<string, unknown>;
    status: string;
  }>;

  let openCount = 0;
  let criticalCount = 0;
  let totalOpenImpactMc = 0n;

  const alerts = rows.map((r) => {
    const impMc = BigInt(r.imp_mc);
    if (r.status === "OPEN" || r.status === "DISPUTED") {
      openCount++;
      if (r.severity === "CRITICAL") criticalCount++;
      totalOpenImpactMc += impMc > 0n ? impMc : 0n;
    }
    return {
      id: r.id,
      locationId: r.location_id,
      vertical: r.vertical,
      businessDate: r.business_date,
      alertCategory: r.alert_category,
      severity: r.severity,
      vendorName: r.vendor_name,
      itemLabel: r.item_label,
      currentMetricFormatted: formatMillicentsToUsdOrNoData(BigInt(r.cur_mc)),
      baselineMetricFormatted: formatMillicentsToUsdOrNoData(BigInt(r.base_mc)),
      varianceFormatted: formatBpsPercentOrNoData(r.variance_bps, { decimals: 2 }),
      estimatedImpactFormatted: formatMillicentsToUsdOrNoData(impMc),
      thresholdFormatted: formatBpsPercentOrNoData(r.threshold_bps, { decimals: 2 }),
      summaryText: r.summary_text,
      evidence: r.evidence_json ?? {},
      status: r.status
    };
  });

  return {
    locations: locs,
    openCount,
    criticalCount,
    totalOpenImpactFormatted: formatMillicentsToUsdOrNoData(totalOpenImpactMc),
    alerts
  };
}

export async function updateOperationalAnomalyStatus(params: {
  readonly sql: Sql;
  readonly session: SessionClaims;
  readonly alertId: string;
  readonly status: "ACKNOWLEDGED" | "DISPUTED" | "RESOLVED" | "DISMISSED";
}): Promise<boolean> {
  const schemaName = resolveTenantSchemaName(params.session.tenantId);
  const tx = await params.sql.transaction([
    ...rlsQueries(params.sql, schemaName, params.session),
    params.sql.query(
      `UPDATE "${schemaName}".operational_anomaly_alerts
       SET status = $2, updated_at = NOW()
       WHERE id = $1
       RETURNING id`,
      [params.alertId, params.status]
    )
  ]);
  return ((tx[3] ?? []) as Array<{ id: string }>).length > 0;
}
