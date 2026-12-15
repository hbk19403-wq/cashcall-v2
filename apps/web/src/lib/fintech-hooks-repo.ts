/**
 * CashCall v2.0 — Phase 9 Neon PostgreSQL Tenant-Silo Repository (Fintech Hooks Only)
 *
 * Implements ONLY the 4 sanctioned Fintech hooks inside strict tenant RLS transactions:
 *   1. Vendor entity (W-9 / 1099 / last-4 TIN metadata)
 *   2. Invoice payable status lifecycle (W-9 + math-verified + dual-control gates)
 *   3. Append-only double-entry ledger with PostgreSQL period-close & immutability triggers
 *   4. Append-only consent ledger (GRANTED / REVOKED chronological audit log)
 *
 * Zero money movement, zero credit extension, zero third-party data sharing.
 */

import crypto from "node:crypto";
import { formatMillicentsToUsdOrNoData } from "@cashcall/domain-money";
import {
  buildBalancedDoubleEntryGroup,
  deriveEffectiveConsentStates,
  evaluatePayableStatusTransition,
  hashConsentDisclosureText,
  type ClosedPeriodRange,
  type ConsentAction,
  type ConsentLedgerRecord,
  type ConsentScope,
  type DoubleEntryLineInput,
  type InvoicePayableStatus,
  type LedgerSourceType,
  type VendorTaxClassification,
  type VendorW9Status
} from "@cashcall/domain-accounting";
import { isReadOnlyRole, type SessionClaims } from "./auth-core";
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

export function canReadFintechHooks(session: SessionClaims): boolean {
  return (
    session.role === "OWNER" ||
    session.role === "CPA_ADVISOR" ||
    session.role === "CPA_READONLY" ||
    session.role === "LENDER_VIEWER" ||
    session.role === "MULTI_UNIT_DIRECTOR" ||
    session.role === "AP_CLERK" ||
    session.role === "GM"
  );
}

export function canMutatePayablesAndVendors(session: SessionClaims): boolean {
  if (isReadOnlyRole(session.role)) return false;
  return (
    session.role === "OWNER" ||
    session.role === "MULTI_UNIT_DIRECTOR" ||
    session.role === "CPA_ADVISOR" ||
    session.role === "AP_CLERK"
  );
}

export function canMutateConsentLedger(session: SessionClaims): boolean {
  if (isReadOnlyRole(session.role)) return false;
  return session.role === "OWNER" || session.role === "MULTI_UNIT_DIRECTOR";
}

// ── 1. Vendor Entity Hook ─────────────────────────────────────────────────────

export async function listVendorsInSilo(params: {
  readonly sql: Sql | null;
  readonly session: SessionClaims;
}) {
  const schemaName = resolveTenantSchemaName(params.session.tenantId);
  if (!params.sql || !(await tenantSchemaExists(params.sql, schemaName))) {
    return { readOnly: isReadOnlyRole(params.session.role), vendors: [] as Array<Record<string, unknown>> };
  }

  const tx = await params.sql.transaction([
    ...rlsQueries(params.sql, schemaName, params.session),
    params.sql.query(
      `SELECT id, name, vendor_type, ap_remit_email, payment_terms_days,
              w9_status, w9_verified_at::text AS w9_verified_at,
              tax_id_last4, tax_classification, is_1099_eligible, payable_enabled
       FROM "${schemaName}".vendors
       ORDER BY name ASC
       LIMIT 200`
    )
  ]);

  const rows = (tx[3] ?? []) as Array<{
    id: string;
    name: string;
    vendor_type: string;
    ap_remit_email: string | null;
    payment_terms_days: number;
    w9_status: string;
    w9_verified_at: string | null;
    tax_id_last4: string | null;
    tax_classification: string | null;
    is_1099_eligible: boolean;
    payable_enabled: boolean;
  }>;

  return {
    readOnly: isReadOnlyRole(params.session.role),
    vendors: rows.map((r) => ({
      id: r.id,
      name: r.name,
      vendorType: r.vendor_type,
      apRemitEmail: r.ap_remit_email,
      paymentTermsDays: r.payment_terms_days,
      w9Status: r.w9_status,
      w9VerifiedAt: r.w9_verified_at,
      taxIdLast4: r.tax_id_last4,
      taxClassification: r.tax_classification,
      is1099Eligible: r.is_1099_eligible,
      payableEnabled: r.payable_enabled
    }))
  };
}

export async function upsertVendorHookInSilo(params: {
  readonly sql: Sql;
  readonly session: SessionClaims;
  readonly name: string;
  readonly vendorType: string;
  readonly apRemitEmail?: string | null;
  readonly paymentTermsDays: number;
  readonly w9Status: VendorW9Status;
  readonly is1099Eligible: boolean;
  readonly taxIdLast4?: string | null;
  readonly taxClassification?: VendorTaxClassification | null;
  readonly payableEnabled: boolean;
}) {
  const schemaName = resolveTenantSchemaName(params.session.tenantId);
  const normalizedName = params.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_");
  const id = `vnd_${crypto.randomBytes(6).toString("hex")}`;
  const verifiedAt = params.w9Status === "VERIFIED" ? new Date().toISOString() : null;
  const verifiedBy = params.w9Status === "VERIFIED" ? params.session.uid : null;

  const tx = await params.sql.transaction([
    ...rlsQueries(params.sql, schemaName, params.session),
    params.sql.query(
      `INSERT INTO "${schemaName}".vendors (
         id, name, normalized_name, vendor_type, ap_remit_email, payment_terms_days,
         w9_status, w9_verified_at, w9_verified_by_user_id,
         tax_id_last4, tax_classification, is_1099_eligible, payable_enabled
       ) VALUES (
         $1, $2, $3, $4, $5, $6,
         $7, $8::timestamptz, $9,
         $10, $11, $12, $13
       )
       ON CONFLICT (normalized_name) DO UPDATE SET
         name = EXCLUDED.name,
         vendor_type = EXCLUDED.vendor_type,
         ap_remit_email = EXCLUDED.ap_remit_email,
         payment_terms_days = EXCLUDED.payment_terms_days,
         w9_status = EXCLUDED.w9_status,
         w9_verified_at = COALESCE(EXCLUDED.w9_verified_at, vendors.w9_verified_at),
         w9_verified_by_user_id = COALESCE(EXCLUDED.w9_verified_by_user_id, vendors.w9_verified_by_user_id),
         tax_id_last4 = COALESCE(EXCLUDED.tax_id_last4, vendors.tax_id_last4),
         tax_classification = COALESCE(EXCLUDED.tax_classification, vendors.tax_classification),
         is_1099_eligible = EXCLUDED.is_1099_eligible,
         payable_enabled = EXCLUDED.payable_enabled
       RETURNING id, name, w9_status, is_1099_eligible, tax_id_last4, payable_enabled`,
      [
        id,
        params.name.trim(),
        normalizedName,
        params.vendorType,
        params.apRemitEmail ?? null,
        params.paymentTermsDays,
        params.w9Status,
        verifiedAt,
        verifiedBy,
        params.taxIdLast4 ?? null,
        params.taxClassification ?? null,
        params.is1099Eligible,
        params.payableEnabled
      ]
    )
  ]);

  const row = ((tx[3] ?? []) as Array<{
    id: string;
    name: string;
    w9_status: string;
    is_1099_eligible: boolean;
    tax_id_last4: string | null;
    payable_enabled: boolean;
  }>)[0];

  return {
    id: row?.id ?? id,
    name: row?.name ?? params.name.trim(),
    w9Status: row?.w9_status ?? params.w9Status,
    is1099Eligible: row?.is_1099_eligible ?? params.is1099Eligible,
    taxIdLast4: row?.tax_id_last4 ?? params.taxIdLast4 ?? null,
    payableEnabled: row?.payable_enabled ?? params.payableEnabled
  };
}

// ── 2. Invoice Payable Status Hook ────────────────────────────────────────────

export async function listInvoicePayablesInSilo(params: {
  readonly sql: Sql | null;
  readonly session: SessionClaims;
}) {
  const schemaName = resolveTenantSchemaName(params.session.tenantId);
  if (!params.sql || !(await tenantSchemaExists(params.sql, schemaName))) {
    return { readOnly: isReadOnlyRole(params.session.role), payables: [] as Array<Record<string, unknown>> };
  }

  const tx = await params.sql.transaction([
    ...rlsQueries(params.sql, schemaName, params.session),
    params.sql.query(
      `SELECT i.id, i.location_id, i.vendor_id, v.name AS vendor_name,
              v.w9_status, v.is_1099_eligible,
              i.invoice_number, i.invoice_date::text AS invoice_date,
              i.due_date::text AS due_date, i.status, i.math_verified,
              i.payable_status, i.total_millicents::text AS total_mc,
              i.payable_approved_by_user_id, i.payable_second_approver_user_id,
              i.external_payment_ref
       FROM "${schemaName}".invoices i
       JOIN "${schemaName}".vendors v ON v.id = i.vendor_id
       ORDER BY i.invoice_date DESC, i.created_at DESC
       LIMIT 100`
    )
  ]);

  const rows = (tx[3] ?? []) as Array<{
    id: string;
    location_id: string;
    vendor_id: string;
    vendor_name: string;
    w9_status: string;
    is_1099_eligible: boolean;
    invoice_number: string;
    invoice_date: string;
    due_date: string | null;
    status: string;
    math_verified: boolean;
    payable_status: string;
    total_mc: string;
    payable_approved_by_user_id: string | null;
    payable_second_approver_user_id: string | null;
    external_payment_ref: string | null;
  }>;

  return {
    readOnly: isReadOnlyRole(params.session.role),
    payables: rows.map((r) => ({
      invoiceId: r.id,
      locationId: r.location_id,
      vendorId: r.vendor_id,
      vendorName: r.vendor_name,
      vendorW9Status: r.w9_status,
      vendorIs1099Eligible: r.is_1099_eligible,
      invoiceNumber: r.invoice_number,
      invoiceDate: r.invoice_date,
      dueDate: r.due_date,
      ocrStatus: r.status,
      mathVerified: r.math_verified,
      payableStatus: r.payable_status,
      totalFormatted: formatMillicentsToUsdOrNoData(BigInt(r.total_mc)),
      firstApproverUserId: r.payable_approved_by_user_id,
      secondApproverUserId: r.payable_second_approver_user_id,
      externalPaymentRef: r.external_payment_ref
    }))
  };
}

export async function transitionInvoicePayableStatusInSilo(params: {
  readonly sql: Sql;
  readonly session: SessionClaims;
  readonly invoiceId: string;
  readonly targetPayableStatus: InvoicePayableStatus;
  readonly externalPaymentRef?: string | null;
}) {
  const schemaName = resolveTenantSchemaName(params.session.tenantId);

  const fetchTx = await params.sql.transaction([
    ...rlsQueries(params.sql, schemaName, params.session),
    params.sql.query(
      `SELECT i.id, i.status, i.math_verified, i.payable_status,
              i.total_millicents::text AS total_mc,
              i.payable_approved_by_user_id, i.payable_second_approver_user_id,
              v.w9_status, v.is_1099_eligible
       FROM "${schemaName}".invoices i
       JOIN "${schemaName}".vendors v ON v.id = i.vendor_id
       WHERE i.id = $1
       LIMIT 1`,
      [params.invoiceId]
    )
  ]);

  const inv = ((fetchTx[3] ?? []) as Array<{
    id: string;
    status: string;
    math_verified: boolean;
    payable_status: InvoicePayableStatus;
    total_mc: string;
    payable_approved_by_user_id: string | null;
    payable_second_approver_user_id: string | null;
    w9_status: VendorW9Status;
    is_1099_eligible: boolean;
  }>)[0];

  if (!inv) {
    return { ok: false as const, status: 404, code: "INVOICE_NOT_FOUND", reason: "Invoice not found or out of scope." };
  }

  const decision = evaluatePayableStatusTransition({
    currentPayableStatus: inv.payable_status,
    targetPayableStatus: params.targetPayableStatus,
    invoiceStatus: inv.status,
    mathVerified: inv.math_verified,
    totalMillicents: BigInt(inv.total_mc),
    vendorIs1099Eligible: inv.is_1099_eligible,
    vendorW9Status: inv.w9_status,
    actorUserId: params.session.uid,
    existingFirstApproverUserId: inv.payable_approved_by_user_id,
    secondApproverUserId: inv.payable_second_approver_user_id,
    ...(params.externalPaymentRef !== undefined ? { externalPaymentRef: params.externalPaymentRef } : {})
  });

  if (!decision.allowed) {
    return { ok: false as const, status: 422, code: decision.code, reason: decision.reason };
  }

  await params.sql.transaction([
    ...rlsQueries(params.sql, schemaName, params.session),
    params.sql.query(
      `UPDATE "${schemaName}".invoices
       SET payable_status = $2,
           payable_approved_by_user_id = COALESCE($3, payable_approved_by_user_id),
           payable_approved_at = CASE WHEN $3 IS NOT NULL AND payable_approved_at IS NULL THEN NOW() ELSE payable_approved_at END,
           payable_second_approver_user_id = COALESCE($4, payable_second_approver_user_id),
           payable_second_approved_at = CASE WHEN $4 IS NOT NULL AND payable_second_approved_at IS NULL THEN NOW() ELSE payable_second_approved_at END,
           external_payment_ref = COALESCE($5, external_payment_ref),
           updated_at = NOW()
       WHERE id = $1`,
      [
        params.invoiceId,
        decision.nextStatus,
        decision.firstApproverUserId,
        decision.secondApproverUserId,
        params.externalPaymentRef?.trim() || null
      ]
    )
  ]);

  return {
    ok: true as const,
    invoiceId: params.invoiceId,
    payableStatus: decision.nextStatus,
    firstApproverUserId: decision.firstApproverUserId,
    secondApproverUserId: decision.secondApproverUserId
  };
}

// ── 3. Append-Only Double-Entry Ledger Hook ───────────────────────────────────

export async function listDoubleEntryLedgerInSilo(params: {
  readonly sql: Sql | null;
  readonly session: SessionClaims;
}) {
  const schemaName = resolveTenantSchemaName(params.session.tenantId);
  if (!params.sql || !(await tenantSchemaExists(params.sql, schemaName))) {
    return {
      readOnly: isReadOnlyRole(params.session.role),
      balanced: true,
      totalDebitsFormatted: "$0.00",
      totalCreditsFormatted: "$0.00",
      entries: [] as Array<Record<string, unknown>>
    };
  }

  const tx = await params.sql.transaction([
    ...rlsQueries(params.sql, schemaName, params.session),
    params.sql.query(
      `SELECT id, entry_group_id, location_id, business_date::text AS business_date,
              source_type, source_id, account_code, account_name,
              debit_millicents::text AS dr_mc, credit_millicents::text AS cr_mc,
              memo, entry_group_sha256, created_by_user_id, created_at::text AS created_at
       FROM "${schemaName}".fintech_double_entry_ledger
       ORDER BY business_date DESC, created_at DESC
       LIMIT 200`
    )
  ]);

  const rows = (tx[3] ?? []) as Array<{
    id: string;
    entry_group_id: string;
    location_id: string;
    business_date: string;
    source_type: string;
    source_id: string;
    account_code: string;
    account_name: string;
    dr_mc: string;
    cr_mc: string;
    memo: string | null;
    entry_group_sha256: string;
    created_by_user_id: string;
    created_at: string;
  }>;

  let sumDr = 0n;
  let sumCr = 0n;
  for (const r of rows) {
    sumDr += BigInt(r.dr_mc);
    sumCr += BigInt(r.cr_mc);
  }

  return {
    readOnly: isReadOnlyRole(params.session.role),
    balanced: sumDr === sumCr,
    totalDebitsFormatted: formatMillicentsToUsdOrNoData(sumDr),
    totalCreditsFormatted: formatMillicentsToUsdOrNoData(sumCr),
    entries: rows.map((r) => ({
      id: r.id,
      entryGroupId: r.entry_group_id,
      locationId: r.location_id,
      businessDate: r.business_date,
      sourceType: r.source_type,
      sourceId: r.source_id,
      accountCode: r.account_code,
      accountName: r.account_name,
      debitFormatted: formatMillicentsToUsdOrNoData(BigInt(r.dr_mc)),
      creditFormatted: formatMillicentsToUsdOrNoData(BigInt(r.cr_mc)),
      memo: r.memo,
      entryGroupSha256: r.entry_group_sha256,
      createdByUserId: r.created_by_user_id,
      createdAt: r.created_at
    }))
  };
}

export async function postDoubleEntryGroupInSilo(params: {
  readonly sql: Sql;
  readonly session: SessionClaims;
  readonly locationId: string;
  readonly businessDate: string;
  readonly sourceType: LedgerSourceType;
  readonly sourceId: string;
  readonly lines: readonly DoubleEntryLineInput[];
}) {
  const schemaName = resolveTenantSchemaName(params.session.tenantId);

  const periodTx = await params.sql.transaction([
    ...rlsQueries(params.sql, schemaName, params.session),
    params.sql.query(
      `SELECT location_id, period_start::text AS period_start, period_end::text AS period_end, status
       FROM "${schemaName}".accounting_periods
       WHERE location_id = $1 AND status = 'LOCKED'`,
      [params.locationId]
    )
  ]);

  const closedPeriods: ClosedPeriodRange[] = ((periodTx[3] ?? []) as Array<{
    location_id: string;
    period_start: string;
    period_end: string;
    status: "OPEN" | "SOFT_CLOSED" | "LOCKED";
  }>).map((p) => ({
    locationId: p.location_id,
    periodStart: p.period_start,
    periodEnd: p.period_end,
    status: p.status
  }));

  const entryGroupId = `jeg_${crypto.randomBytes(6).toString("hex")}`;
  const built = buildBalancedDoubleEntryGroup({
    entryGroupId,
    locationId: params.locationId,
    businessDate: params.businessDate,
    sourceType: params.sourceType,
    sourceId: params.sourceId,
    createdByUserId: params.session.uid,
    lines: params.lines,
    closedPeriods
  });

  if (!built.ok) {
    return {
      ok: false as const,
      status: built.code === "ACCOUNTING_PERIOD_LOCKED" ? 409 : 422,
      code: built.code,
      reason: built.reason
    };
  }

  const writeQueries = [...rlsQueries(params.sql, schemaName, params.session)];
  for (const line of built.group.lines) {
    const lineId = `fle_${crypto.randomBytes(6).toString("hex")}`;
    writeQueries.push(
      params.sql.query(
        `INSERT INTO "${schemaName}".fintech_double_entry_ledger (
           id, entry_group_id, location_id, business_date, source_type, source_id,
           account_code, account_name, debit_millicents, credit_millicents,
           memo, entry_group_sha256, created_by_user_id
         ) VALUES (
           $1, $2, $3, $4::date, $5, $6,
           $7, $8, $9::bigint, $10::bigint,
           $11, $12, $13
         )`,
        [
          lineId,
          built.group.entryGroupId,
          built.group.locationId,
          built.group.businessDate,
          built.group.sourceType,
          built.group.sourceId,
          line.accountCode,
          line.accountName,
          line.debitMillicents.toString(),
          line.creditMillicents.toString(),
          line.memo ?? null,
          built.group.entryGroupSha256,
          params.session.uid
        ]
      )
    );
  }

  await params.sql.transaction(writeQueries);

  return {
    ok: true as const,
    entryGroupId: built.group.entryGroupId,
    entryGroupSha256: built.group.entryGroupSha256,
    totalDebitsFormatted: formatMillicentsToUsdOrNoData(built.group.totalDebitsMillicents),
    totalCreditsFormatted: formatMillicentsToUsdOrNoData(built.group.totalCreditsMillicents),
    lineCount: built.group.lines.length
  };
}

// ── 4. Append-Only Tenant Consent Ledger Hook ─────────────────────────────────

export async function listConsentLedgerInSilo(params: {
  readonly sql: Sql | null;
  readonly session: SessionClaims;
}) {
  const schemaName = resolveTenantSchemaName(params.session.tenantId);
  if (!params.sql || !(await tenantSchemaExists(params.sql, schemaName))) {
    return {
      readOnly: isReadOnlyRole(params.session.role),
      effectiveStates: deriveEffectiveConsentStates([]),
      history: [] as ConsentLedgerRecord[]
    };
  }

  const tx = await params.sql.transaction([
    ...rlsQueries(params.sql, schemaName, params.session),
    params.sql.query(
      `SELECT id, consent_scope, action, actor_user_id, actor_role,
              policy_version, consent_text_sha256, partner_name, created_at::text AS created_at
       FROM "${schemaName}".tenant_consent_ledger
       ORDER BY created_at DESC
       LIMIT 200`
    )
  ]);

  const rows = (tx[3] ?? []) as Array<{
    id: string;
    consent_scope: ConsentScope;
    action: ConsentAction;
    actor_user_id: string;
    actor_role: string;
    policy_version: string;
    consent_text_sha256: string;
    partner_name: string | null;
    created_at: string;
  }>;

  const history: ConsentLedgerRecord[] = rows.map((r) => ({
    id: r.id,
    consentScope: r.consent_scope,
    action: r.action,
    actorUserId: r.actor_user_id,
    actorRole: r.actor_role,
    policyVersion: r.policy_version,
    consentTextSha256: r.consent_text_sha256,
    partnerName: r.partner_name,
    createdAtIso: r.created_at
  }));

  return {
    readOnly: isReadOnlyRole(params.session.role),
    effectiveStates: deriveEffectiveConsentStates(history),
    history
  };
}

export async function appendConsentEntryInSilo(params: {
  readonly sql: Sql;
  readonly session: SessionClaims;
  readonly consentScope: ConsentScope;
  readonly action: ConsentAction;
  readonly policyVersion: string;
  readonly disclosureText: string;
  readonly partnerName?: string | null;
  readonly notes?: string | null;
  readonly ipAddress?: string | null;
}) {
  const schemaName = resolveTenantSchemaName(params.session.tenantId);
  const id = `cns_${crypto.randomBytes(6).toString("hex")}`;
  const consentTextSha256 = hashConsentDisclosureText(params.disclosureText);

  await params.sql.transaction([
    ...rlsQueries(params.sql, schemaName, params.session),
    params.sql.query(
      `INSERT INTO "${schemaName}".tenant_consent_ledger (
         id, consent_scope, action, actor_user_id, actor_role,
         policy_version, consent_text_sha256, ip_address, partner_name, notes
       ) VALUES (
         $1, $2, $3, $4, $5,
         $6, $7, $8::inet, $9, $10
       )`,
      [
        id,
        params.consentScope,
        params.action,
        params.session.uid,
        params.session.role,
        params.policyVersion.trim(),
        consentTextSha256,
        params.ipAddress ?? null,
        params.partnerName?.trim() || null,
        params.notes?.trim() || null
      ]
    )
  ]);

  return {
    id,
    consentScope: params.consentScope,
    action: params.action,
    policyVersion: params.policyVersion.trim(),
    consentTextSha256
  };
}
