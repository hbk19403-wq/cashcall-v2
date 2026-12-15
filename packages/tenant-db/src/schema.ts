/**
 * CashCall v2 — Per-Subscriber Silo Drizzle Schema (packages/tenant-db)
 * 40 Tables provisioned inside every subscriber's isolated Neon Postgres project.
 * Every monetary column is BIGINT millicents (1 USD = 100,000); weights are BIGINT micro-units.
 */

import {
  bigint,
  boolean,
  char,
  customType,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  smallint,
  text,
  time,
  timestamp,
  uniqueIndex
} from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return "bytea";
  }
});

// 1. Core Locations, Periods, Audit & Tax Docs (4 tables)
export const locations = pgTable("locations", {
  id: text("id").primaryKey(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  legalEntityName: text("legal_entity_name"),
  timezone: text("timezone").notNull().default("America/New_York"),
  stateCode: char("state_code", { length: 2 }).notNull(),
  addressLine1: text("address_line1"),
  city: text("city"),
  postalCode: text("postal_code"),
  operatingOpenLocal: time("operating_open_local").notNull().default("10:00:00"),
  operatingCloseLocal: time("operating_close_local").notNull().default("23:00:00"),
  salesTaxBps: integer("sales_tax_bps").notNull(),
  payrollBurdenBps: integer("payroll_burden_bps").notNull().default(1250),
  primeCostTargetBps: integer("prime_cost_target_bps").notNull().default(5800),
  foodCostMode: text("food_cost_mode").notNull().default("FLASH_7D_SMOOTHED"),
  priceAlertThresholdBps: integer("price_alert_threshold_bps").notNull().default(300),
  priceAlertMinImpactMillicents: bigint("price_alert_min_impact_millicents", { mode: "bigint" })
    .notNull()
    .default(2_500_000n),
  ocrAutoPostMinConfidenceBps: integer("ocr_auto_post_min_confidence_bps").notNull().default(9700),
  qboClassId: text("qbo_class_id"),
  qboDepartmentId: text("qbo_department_id"),
  vertical: text("vertical").notNull().default("RESTAURANT"),
  businessDayCutoffLocal: time("business_day_cutoff_local").notNull().default("04:00:00"),
  totalRooms: integer("total_rooms"),
  nightAuditLocalTime: time("night_audit_local_time").notNull().default("03:00:00"),
  franchiseFlag: text("franchise_flag"),
  compRoomsInOccupancy: boolean("comp_rooms_in_occupancy").notNull().default(false),
  houseUseReducesAvailable: boolean("house_use_reduces_available").notNull().default(false),
  includeResortFeesInRoomRev: boolean("include_resort_fees_in_room_rev").notNull().default(false),
  housekeepingTargetMinCheckout: integer("housekeeping_target_min_checkout").notNull().default(30),
  housekeepingTargetMinStayover: integer("housekeeping_target_min_stayover").notNull().default(15),
  baselineWindowDays: integer("baseline_window_days").notNull().default(90),
  utilitySpikeThresholdBps: integer("utility_spike_threshold_bps").notNull().default(1500),
  laborOtDriftThresholdBps: integer("labor_ot_drift_threshold_bps").notNull().default(1500),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
});

export const accountingPeriods = pgTable(
  "accounting_periods",
  {
    id: text("id").primaryKey(),
    locationId: text("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "restrict" }),
    periodStart: date("period_start").notNull(),
    periodEnd: date("period_end").notNull(),
    status: text("status").notNull().default("OPEN"),
    vertical: text("vertical").notNull().default("RESTAURANT"),
    revenueTotalMillicents: bigint("revenue_total_millicents", { mode: "bigint" }).notNull().default(0n),
    opexTotalMillicents: bigint("opex_total_millicents", { mode: "bigint" }).notNull().default(0n),
    capexPipTotalMillicents: bigint("capex_pip_total_millicents", { mode: "bigint" }).notNull().default(0n),
    taxTotalMillicents: bigint("tax_total_millicents", { mode: "bigint" }).notNull().default(0n),
    controlHashPayloadJson: jsonb("control_hash_payload_json").notNull().default({}),
    lockedByUserId: text("locked_by_user_id"),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    ledgerSha256Checksum: char("ledger_sha256_checksum", { length: 64 })
  },
  (t) => [uniqueIndex("uq_period_loc_dates").on(t.locationId, t.periodStart, t.periodEnd)]
);

export const tenantSecurityAuditLog = pgTable("tenant_security_audit_log", {
  id: text("id").primaryKey(),
  actorUserId: text("actor_user_id").notNull(),
  actorRole: text("actor_role").notNull(),
  isSupportImpersonation: boolean("is_support_impersonation").notNull().default(false),
  supportGrantId: text("support_grant_id"),
  action: text("action").notNull(),
  resourceType: text("resource_type").notNull(),
  resourceId: text("resource_id"),
  beforeState: jsonb("before_state"),
  afterState: jsonb("after_state"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});

export const taxComplianceDocuments = pgTable("tax_compliance_documents", {
  id: text("id").primaryKey(),
  locationId: text("location_id")
    .notNull()
    .references(() => locations.id, { onDelete: "restrict" }),
  taxYear: smallint("tax_year").notNull(),
  documentType: text("document_type").notNull(),
  title: text("title").notNull(),
  s3ObjectKey: text("s3_object_key").notNull(),
  fileSha256: char("file_sha256", { length: 64 }).notNull(),
  uploadedByUserId: text("uploaded_by_user_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});

// 2. Vendors, SKU Mappings, Contracts, Invoices, Lines, Short-Pays, Audit (7 tables)
export const vendors = pgTable("vendors", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  normalizedName: text("normalized_name").notNull().unique(),
  vendorType: text("vendor_type").notNull().default("BROADLINE"),
  repName: text("rep_name"),
  repEmail: text("rep_email"),
  repPhoneE164: text("rep_phone_e164"),
  apRemitEmail: text("ap_remit_email"),
  paymentTermsDays: smallint("payment_terms_days").notNull().default(7),
  acceptsVirtualCard: boolean("accepts_virtual_card").notNull().default(false),
  w9Status: text("w9_status").notNull().default("MISSING"),
  w9VerifiedAt: timestamp("w9_verified_at", { withTimezone: true }),
  w9VerifiedByUserId: text("w9_verified_by_user_id"),
  taxIdLast4: char("tax_id_last4", { length: 4 }),
  taxClassification: text("tax_classification"),
  payableEnabled: boolean("payable_enabled").notNull().default(false),
  encryptedRemitMetadataB64: text("encrypted_remit_metadata_b64"),
  is1099Eligible: boolean("is_1099_eligible").notNull().default(false),
  qboVendorId: text("qbo_vendor_id"),
  xeroContactId: text("xero_contact_id"),
  ediTradingPartnerId: text("edi_trading_partner_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});

export const vendorSkuMappings = pgTable(
  "vendor_sku_mappings",
  {
    id: text("id").primaryKey(),
    vendorId: text("vendor_id")
      .notNull()
      .references(() => vendors.id, { onDelete: "cascade" }),
    vendorSku: text("vendor_sku").notNull(),
    vendorDescription: text("vendor_description").notNull(),
    canonicalSkuId: text("canonical_sku_id").notNull(),
    packSpecRaw: text("pack_spec_raw").notNull(),
    packCount: integer("pack_count").notNull(),
    unitSizeMicro: bigint("unit_size_micro", { mode: "bigint" }).notNull(),
    baseUom: text("base_uom").notNull(),
    isCatchWeight: boolean("is_catch_weight").notNull().default(false),
    defaultGlBucket: text("default_gl_bucket").notNull(),
    verifiedByHuman: boolean("verified_by_human").notNull().default(false)
  },
  (t) => [uniqueIndex("uq_vsm_vendor_sku").on(t.vendorId, t.vendorSku)]
);

export const vendorContractPrices = pgTable("vendor_contract_prices", {
  id: text("id").primaryKey(),
  locationId: text("location_id").references(() => locations.id, { onDelete: "cascade" }),
  vendorId: text("vendor_id")
    .notNull()
    .references(() => vendors.id, { onDelete: "cascade" }),
  canonicalSkuId: text("canonical_sku_id").notNull(),
  contractedUnitCostMillicents: bigint("contracted_unit_cost_millicents", { mode: "bigint" }).notNull(),
  baseUom: text("base_uom").notNull(),
  effectiveFrom: date("effective_from").notNull(),
  effectiveTo: date("effective_to"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});

export const invoices = pgTable(
  "invoices",
  {
    id: text("id").primaryKey(),
    locationId: text("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "restrict" }),
    vendorId: text("vendor_id")
      .notNull()
      .references(() => vendors.id, { onDelete: "restrict" }),
    invoiceNumber: text("invoice_number").notNull(),
    invoiceDate: date("invoice_date").notNull(),
    dueDate: date("due_date"),
    ingestionChannel: text("ingestion_channel").notNull(),
    s3ObjectKey: text("s3_object_key").notNull(),
    fileSha256: char("file_sha256", { length: 64 }).notNull(),
    status: text("status").notNull(),
    payableStatus: text("payable_status").notNull().default("NOT_PAYABLE"),
    payableApprovedByUserId: text("payable_approved_by_user_id"),
    payableApprovedAt: timestamp("payable_approved_at", { withTimezone: true }),
    payableSecondApproverUserId: text("payable_second_approver_user_id"),
    payableSecondApprovedAt: timestamp("payable_second_approved_at", { withTimezone: true }),
    externalPaymentRef: text("external_payment_ref"),
    expenseClassification: text("expense_classification").notNull().default("OPEX"),
    servicePeriodStart: date("service_period_start"),
    servicePeriodEnd: date("service_period_end"),
    opexSubtotalMillicents: bigint("opex_subtotal_millicents", { mode: "bigint" }).notNull().default(0n),
    capexPipSubtotalMillicents: bigint("capex_pip_subtotal_millicents", { mode: "bigint" }).notNull().default(0n),
    foodSubtotalMillicents: bigint("food_subtotal_millicents", { mode: "bigint" }).notNull().default(0n),
    beverageSubtotalMillicents: bigint("beverage_subtotal_millicents", { mode: "bigint" }).notNull().default(0n),
    paperSubtotalMillicents: bigint("paper_subtotal_millicents", { mode: "bigint" }).notNull().default(0n),
    suppliesSubtotalMillicents: bigint("supplies_subtotal_millicents", { mode: "bigint" }).notNull().default(0n),
    surchargesMillicents: bigint("surcharges_millicents", { mode: "bigint" }).notNull().default(0n),
    discountsMillicents: bigint("discounts_millicents", { mode: "bigint" }).notNull().default(0n),
    taxMillicents: bigint("tax_millicents", { mode: "bigint" }).notNull().default(0n),
    totalMillicents: bigint("total_millicents", { mode: "bigint" }).notNull(),
    computedLinesSumMillicents: bigint("computed_lines_sum_millicents", { mode: "bigint" }).notNull().default(0n),
    mathVerified: boolean("math_verified").notNull().default(false),
    ocrConfidenceBps: integer("ocr_confidence_bps").notNull().default(0),
    ocrModelVersion: text("ocr_model_version"),
    ocrTokenCostMillicents: bigint("ocr_token_cost_millicents", { mode: "bigint" }).notNull().default(0n),
    hasHandwrittenShortMarks: boolean("has_handwritten_short_marks").notNull().default(false),
    qboBillId: text("qbo_bill_id"),
    xeroInvoiceId: text("xero_invoice_id"),
    glSyncIdempotencyKey: text("gl_sync_idempotency_key").unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    uniqueIndex("uq_invoice_dedup").on(t.vendorId, t.invoiceNumber, t.invoiceDate, t.totalMillicents),
    index("idx_invoices_loc_date_status").on(t.locationId, t.invoiceDate, t.status),
    index("idx_invoices_sha256").on(t.fileSha256)
  ]
);

export const invoiceLines = pgTable(
  "invoice_lines",
  {
    id: text("id").primaryKey(),
    invoiceId: text("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "cascade" }),
    lineNumber: integer("line_number").notNull(),
    vendorSku: text("vendor_sku"),
    rawDescription: text("raw_description").notNull(),
    canonicalSkuId: text("canonical_sku_id"),
    glBucket: text("gl_bucket").notNull(),
    expenseClassification: text("expense_classification").notNull().default("OPEX"),
    glAccountId: text("gl_account_id"),
    quantityMicro: bigint("quantity_micro", { mode: "bigint" }).notNull(),
    catchWeightMicro: bigint("catch_weight_micro", { mode: "bigint" }),
    packSpecRaw: text("pack_spec_raw"),
    packParseStatus: text("pack_parse_status").notNull().default("PARSED"),
    packBaseUom: text("pack_base_uom").notNull(),
    normalizedBaseQtyMicro: bigint("normalized_base_qty_micro", { mode: "bigint" }),
    unitPriceMillicents: bigint("unit_price_millicents", { mode: "bigint" }).notNull(),
    normalizedUnitCostMillicents: bigint("normalized_unit_cost_millicents", { mode: "bigint" }),
    allocatedFreightMillicents: bigint("allocated_freight_millicents", { mode: "bigint" }).notNull().default(0n),
    extendedMillicents: bigint("extended_millicents", { mode: "bigint" }).notNull(),
    lineTaxFlag: boolean("line_tax_flag").notNull().default(false),
    lineConfidenceBps: integer("line_confidence_bps").notNull().default(10000),
    shortedQtyMicro: bigint("shorted_qty_micro", { mode: "bigint" }).notNull().default(0n),
    boundingBoxJson: jsonb("bounding_box_json")
  },
  (t) => [
    uniqueIndex("uq_invoice_line_num").on(t.invoiceId, t.lineNumber),
    index("idx_invoice_lines_canonical").on(t.canonicalSkuId, t.invoiceId)
  ]
);

export const shortPayClaims = pgTable(
  "short_pay_claims",
  {
    id: text("id").primaryKey(),
    locationId: text("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "restrict" }),
    invoiceId: text("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "restrict" }),
    invoiceLineId: text("invoice_line_id").references(() => invoiceLines.id, { onDelete: "set null" }),
    vendorId: text("vendor_id")
      .notNull()
      .references(() => vendors.id, { onDelete: "restrict" }),
    claimReason: text("claim_reason").notNull(),
    claimedAmountMillicents: bigint("claimed_amount_millicents", { mode: "bigint" }).notNull(),
    evidenceS3Key: text("evidence_s3_key"),
    status: text("status").notNull().default("SHORT_REPORTED"),
    creditMemoInvoiceId: text("credit_memo_invoice_id").references(() => invoices.id),
    creditAmountMillicents: bigint("credit_amount_millicents", { mode: "bigint" }).notNull().default(0n),
    lastNudgedAt: timestamp("last_nudged_at", { withTimezone: true }),
    nudgeCount: smallint("nudge_count").notNull().default(0),
    nextNudgeAt: timestamp("next_nudge_at", { withTimezone: true }),
    qboVendorCreditId: text("qbo_vendor_credit_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [index("idx_short_pay_nudge").on(t.status, t.nextNudgeAt)]
);

export const invoiceAuditEvents = pgTable("invoice_audit_events", {
  id: text("id").primaryKey(),
  invoiceId: text("invoice_id")
    .notNull()
    .references(() => invoices.id, { onDelete: "restrict" }),
  actorType: text("actor_type").notNull(),
  actorId: text("actor_id").notNull(),
  eventType: text("event_type").notNull(),
  previousStatus: text("previous_status"),
  newStatus: text("new_status"),
  diffJson: jsonb("diff_json").notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});

// 3. Sales, 3PD, Inventory & AvT Recipes (8 tables)
export const dailySalesLedgers = pgTable(
  "daily_sales_ledgers",
  {
    id: text("id").primaryKey(),
    locationId: text("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "restrict" }),
    businessDate: date("business_date").notNull(),
    grossPosMillicents: bigint("gross_pos_millicents", { mode: "bigint" }).notNull().default(0n),
    discountsMillicents: bigint("discounts_millicents", { mode: "bigint" }).notNull().default(0n),
    compsMillicents: bigint("comps_millicents", { mode: "bigint" }).notNull().default(0n),
    refundsMillicents: bigint("refunds_millicents", { mode: "bigint" }).notNull().default(0n),
    voidsMillicents: bigint("voids_millicents", { mode: "bigint" }).notNull().default(0n),
    salesTaxMillicents: bigint("sales_tax_millicents", { mode: "bigint" }).notNull().default(0n),
    tipsLiabilityMillicents: bigint("tips_liability_millicents", { mode: "bigint" }).notNull().default(0n),
    giftCardLoadsMillicents: bigint("gift_card_loads_millicents", { mode: "bigint" }).notNull().default(0n),
    giftCardRedemptionsMillicents: bigint("gift_card_redemptions_millicents", { mode: "bigint" }).notNull().default(0n),
    cashTenderMillicents: bigint("cash_tender_millicents", { mode: "bigint" }).notNull().default(0n),
    cardTenderMillicents: bigint("card_tender_millicents", { mode: "bigint" }).notNull().default(0n),
    otherTenderMillicents: bigint("other_tender_millicents", { mode: "bigint" }).notNull().default(0n),
    cateringNetMillicents: bigint("catering_net_millicents", { mode: "bigint" }).notNull().default(0n),
    deliveryGrossMillicents: bigint("delivery_gross_millicents", { mode: "bigint" }).notNull().default(0n),
    deliveryCommMillicents: bigint("delivery_comm_millicents", { mode: "bigint" }).notNull().default(0n),
    deliveryPromoMillicents: bigint("delivery_promo_millicents", { mode: "bigint" }).notNull().default(0n),
    deliveryAdjustmentsMillicents: bigint("delivery_adjustments_millicents", { mode: "bigint" }).notNull().default(0n),
    trueNetSalesMillicents: bigint("true_net_sales_millicents", { mode: "bigint" }).notNull().default(0n),
    sourceSystem: text("source_system").notNull(),
    qboJournalEntryId: text("qbo_journal_entry_id"),
    xeroManualJournalId: text("xero_manual_journal_id"),
    glSyncIdempotencyKey: text("gl_sync_idempotency_key").unique(),
    isLocked: boolean("is_locked").notNull().default(false),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [uniqueIndex("uq_sales_loc_date").on(t.locationId, t.businessDate)]
);

export const deliveryChannelDailySales = pgTable(
  "delivery_channel_daily_sales",
  {
    id: text("id").primaryKey(),
    dailySalesLedgerId: text("daily_sales_ledger_id")
      .notNull()
      .references(() => dailySalesLedgers.id, { onDelete: "cascade" }),
    locationId: text("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "restrict" }),
    businessDate: date("business_date").notNull(),
    channel: text("channel").notNull(),
    grossMillicents: bigint("gross_millicents", { mode: "bigint" }).notNull().default(0n),
    commissionMillicents: bigint("commission_millicents", { mode: "bigint" }).notNull().default(0n),
    promoMillicents: bigint("promo_millicents", { mode: "bigint" }).notNull().default(0n),
    adjustmentMillicents: bigint("adjustment_millicents", { mode: "bigint" }).notNull().default(0n)
  },
  (t) => [uniqueIndex("uq_3pd_loc_date_channel").on(t.locationId, t.businessDate, t.channel)]
);

export const inventoryItems = pgTable(
  "inventory_items",
  {
    id: text("id").primaryKey(),
    locationId: text("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "cascade" }),
    canonicalSkuId: text("canonical_sku_id").notNull(),
    displayName: text("display_name").notNull(),
    countUom: text("count_uom").notNull(),
    conversionToBaseMicro: bigint("conversion_to_base_micro", { mode: "bigint" }).notNull().default(1_000_000n),
    parLevelMicro: bigint("par_level_micro", { mode: "bigint" }),
    isKeyItem: boolean("is_key_item").notNull().default(true),
    storageZone: text("storage_zone"),
    sortOrder: integer("sort_order").notNull().default(0)
  },
  (t) => [uniqueIndex("uq_inv_item_loc_sku").on(t.locationId, t.canonicalSkuId)]
);

export const inventoryCounts = pgTable(
  "inventory_counts",
  {
    id: text("id").primaryKey(),
    locationId: text("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "restrict" }),
    countDate: date("count_date").notNull(),
    countScope: text("count_scope").notNull().default("KEY_ITEMS"),
    status: text("status").notNull().default("DRAFT"),
    totalValuationMillicents: bigint("total_valuation_millicents", { mode: "bigint" }).notNull().default(0n),
    countedByUserId: text("counted_by_user_id").notNull(),
    finalizedAt: timestamp("finalized_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [uniqueIndex("uq_inv_count_loc_date_scope").on(t.locationId, t.countDate, t.countScope)]
);

export const inventoryCountLines = pgTable(
  "inventory_count_lines",
  {
    id: text("id").primaryKey(),
    inventoryCountId: text("inventory_count_id")
      .notNull()
      .references(() => inventoryCounts.id, { onDelete: "cascade" }),
    inventoryItemId: text("inventory_item_id")
      .notNull()
      .references(() => inventoryItems.id, { onDelete: "restrict" }),
    countedQtyMicro: bigint("counted_qty_micro", { mode: "bigint" }).notNull(),
    unitCostMillicents: bigint("unit_cost_millicents", { mode: "bigint" }).notNull(),
    extendedMillicents: bigint("extended_millicents", { mode: "bigint" }).notNull()
  },
  (t) => [uniqueIndex("uq_icl_count_item").on(t.inventoryCountId, t.inventoryItemId)]
);

export const menuItems = pgTable(
  "menu_items",
  {
    id: text("id").primaryKey(),
    locationId: text("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "cascade" }),
    posItemId: text("pos_item_id").notNull(),
    name: text("name").notNull(),
    category: text("category"),
    menuPriceMillicents: bigint("menu_price_millicents", { mode: "bigint" }).notNull().default(0n)
  },
  (t) => [uniqueIndex("uq_menu_loc_pos_item").on(t.locationId, t.posItemId)]
);

export const menuItemRecipeIngredients = pgTable(
  "menu_item_recipe_ingredients",
  {
    id: text("id").primaryKey(),
    menuItemId: text("menu_item_id")
      .notNull()
      .references(() => menuItems.id, { onDelete: "cascade" }),
    canonicalSkuId: text("canonical_sku_id").notNull(),
    portionBaseQtyMicro: bigint("portion_base_qty_micro", { mode: "bigint" }).notNull(),
    yieldLossBps: integer("yield_loss_bps").notNull().default(0)
  },
  (t) => [uniqueIndex("uq_recipe_item_sku").on(t.menuItemId, t.canonicalSkuId)]
);

export const dailyMenuMixSales = pgTable(
  "daily_menu_mix_sales",
  {
    id: text("id").primaryKey(),
    locationId: text("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "cascade" }),
    businessDate: date("business_date").notNull(),
    menuItemId: text("menu_item_id")
      .notNull()
      .references(() => menuItems.id, { onDelete: "cascade" }),
    unitsSold: integer("units_sold").notNull().default(0),
    netSalesMillicents: bigint("net_sales_millicents", { mode: "bigint" }).notNull().default(0n)
  },
  (t) => [uniqueIndex("uq_mmx_loc_date_item").on(t.locationId, t.businessDate, t.menuItemId)]
);

// 4. Unified Burdened Labor, Overhead, Safe Cash & Forecasts (7 tables)
export const employees = pgTable("employees", {
  id: text("id").primaryKey(),
  locationId: text("location_id")
    .notNull()
    .references(() => locations.id, { onDelete: "restrict" }),
  externalPayrollId: text("external_payroll_id"),
  externalPosEmployeeId: text("external_pos_employee_id"),
  fullName: text("full_name").notNull(),
  department: text("department").notNull(),
  payType: text("pay_type").notNull(),
  hourlyRateMillicents: bigint("hourly_rate_millicents", { mode: "bigint" }),
  annualSalaryMillicents: bigint("annual_salary_millicents", { mode: "bigint" }),
  isTipped: boolean("is_tipped").notNull().default(false),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});

export const laborTimePunches = pgTable(
  "labor_time_punches",
  {
    id: text("id").primaryKey(),
    locationId: text("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "restrict" }),
    employeeId: text("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "restrict" }),
    businessDate: date("business_date").notNull(),
    jobCode: text("job_code").notNull(),
    clockInAt: timestamp("clock_in_at", { withTimezone: true }).notNull(),
    clockOutAt: timestamp("clock_out_at", { withTimezone: true }),
    regularMinutes: integer("regular_minutes").notNull().default(0),
    overtimeMinutes: integer("overtime_minutes").notNull().default(0),
    doubleTimeMinutes: integer("double_time_minutes").notNull().default(0),
    scheduledMinutes: integer("scheduled_minutes"),
    regularWagesMillicents: bigint("regular_wages_millicents", { mode: "bigint" }).notNull().default(0n),
    overtimeWagesMillicents: bigint("overtime_wages_millicents", { mode: "bigint" }).notNull().default(0n),
    declaredTipsMillicents: bigint("declared_tips_millicents", { mode: "bigint" }).notNull().default(0n),
    externalPunchId: text("external_punch_id")
  },
  (t) => [
    uniqueIndex("uq_punch_loc_ext").on(t.locationId, t.externalPunchId),
    index("idx_punches_emp_date").on(t.employeeId, t.businessDate)
  ]
);

export const dailyLaborLedgers = pgTable(
  "daily_labor_ledgers",
  {
    id: text("id").primaryKey(),
    locationId: text("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "restrict" }),
    businessDate: date("business_date").notNull(),
    hourlyRegularMillicents: bigint("hourly_regular_millicents", { mode: "bigint" }).notNull().default(0n),
    hourlyOvertimeMillicents: bigint("hourly_overtime_millicents", { mode: "bigint" }).notNull().default(0n),
    salariedProratedMillicents: bigint("salaried_prorated_millicents", { mode: "bigint" }).notNull().default(0n),
    employerBurdenBps: integer("employer_burden_bps").notNull(),
    employerBurdenMillicents: bigint("employer_burden_millicents", { mode: "bigint" }).notNull().default(0n),
    passThroughTipsMillicents: bigint("pass_through_tips_millicents", { mode: "bigint" }).notNull().default(0n),
    totalHoursMicro: bigint("total_hours_micro", { mode: "bigint" }).notNull().default(0n),
    sourceSystem: text("source_system").notNull()
  },
  (t) => [uniqueIndex("uq_labor_loc_date").on(t.locationId, t.businessDate)]
);

export const payrollRunReconciliations = pgTable(
  "payroll_run_reconciliations",
  {
    id: text("id").primaryKey(),
    locationId: text("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "restrict" }),
    payPeriodStart: date("pay_period_start").notNull(),
    payPeriodEnd: date("pay_period_end").notNull(),
    payDate: date("pay_date").notNull(),
    provider: text("provider").notNull(),
    grossWagesMillicents: bigint("gross_wages_millicents", { mode: "bigint" }).notNull(),
    employerTaxesMillicents: bigint("employer_taxes_millicents", { mode: "bigint" }).notNull(),
    employerBenefitsMillicents: bigint("employer_benefits_millicents", { mode: "bigint" }).notNull().default(0n),
    externalRunId: text("external_run_id"),
    qboJournalEntryId: text("qbo_journal_entry_id")
  },
  (t) => [uniqueIndex("uq_prr_loc_prov_period").on(t.locationId, t.provider, t.payPeriodStart, t.payPeriodEnd)]
);

export const overheadEntries = pgTable("overhead_entries", {
  id: text("id").primaryKey(),
  locationId: text("location_id")
    .notNull()
    .references(() => locations.id, { onDelete: "restrict" }),
  periodMonth: date("period_month").notNull(),
  category: text("category").notNull(),
  description: text("description"),
  amountMillicents: bigint("amount_millicents", { mode: "bigint" }).notNull(),
  prorateDaily: boolean("prorate_daily").notNull().default(true)
});

export const safeCashLedgers = pgTable(
  "safe_cash_ledgers",
  {
    id: text("id").primaryKey(),
    locationId: text("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "restrict" }),
    businessDate: date("business_date").notNull(),
    openingSafeMillicents: bigint("opening_safe_millicents", { mode: "bigint" }).notNull(),
    cashSalesInMillicents: bigint("cash_sales_in_millicents", { mode: "bigint" }).notNull().default(0n),
    paidOutsMillicents: bigint("paid_outs_millicents", { mode: "bigint" }).notNull().default(0n),
    bankDepositMillicents: bigint("bank_deposit_millicents", { mode: "bigint" }).notNull().default(0n),
    closingSafeMillicents: bigint("closing_safe_millicents", { mode: "bigint" }).notNull(),
    notes: text("notes")
  },
  (t) => [uniqueIndex("uq_safe_cash_loc_date").on(t.locationId, t.businessDate)]
);

export const locationBudgetsAndForecasts = pgTable(
  "location_budgets_and_forecasts",
  {
    id: text("id").primaryKey(),
    locationId: text("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "restrict" }),
    targetDate: date("target_date").notNull(),
    recordType: text("record_type").notNull(),
    projectedNetSalesMillicents: bigint("projected_net_sales_millicents", { mode: "bigint" }).notNull(),
    projectedFoodMillicents: bigint("projected_food_millicents", { mode: "bigint" }).notNull(),
    projectedLaborMillicents: bigint("projected_labor_millicents", { mode: "bigint" }).notNull(),
    projectedOverheadMillicents: bigint("projected_overhead_millicents", { mode: "bigint" }).notNull().default(0n),
    modelVersion: text("model_version").notNull().default("8WK_SAME_WEEKDAY_WEIGHTED"),
    holidayFlag: text("holiday_flag"),
    generatedAt: timestamp("generated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [uniqueIndex("uq_bfc_loc_date_type").on(t.locationId, t.targetDate, t.recordType)]
);

// 5. Integrations, GL Mappings, Price Guard, WhatsApp, Ordering & GPO (10 tables)
export const integrationConnections = pgTable("integration_connections", {
  id: text("id").primaryKey(),
  locationId: text("location_id").references(() => locations.id, { onDelete: "cascade" }),
  category: text("category").notNull(),
  provider: text("provider").notNull(),
  externalAccountId: text("external_account_id"),
  encryptedCredentials: bytea("encrypted_credentials").notNull(),
  credentialsIv: bytea("credentials_iv").notNull(),
  credentialsAuthTag: bytea("credentials_auth_tag").notNull(),
  dekVersion: integer("dek_version").notNull().default(1),
  scopes: text("scopes").array(),
  status: text("status").notNull().default("CONNECTED"),
  lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
  lastError: text("last_error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
});

export const integrationSyncLogs = pgTable("integration_sync_logs", {
  id: text("id").primaryKey(),
  connectionId: text("connection_id")
    .notNull()
    .references(() => integrationConnections.id, { onDelete: "cascade" }),
  syncMode: text("sync_mode").notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  status: text("status").notNull(),
  recordsIngested: integer("records_ingested").notNull().default(0),
  errorMessage: text("error_message")
});

export const glAccountMappings = pgTable(
  "gl_account_mappings",
  {
    id: text("id").primaryKey(),
    locationId: text("location_id").references(() => locations.id, { onDelete: "cascade" }),
    internalBucket: text("internal_bucket").notNull(),
    provider: text("provider").notNull(),
    externalAccountId: text("external_account_id").notNull(),
    externalAccountName: text("external_account_name").notNull()
  },
  (t) => [uniqueIndex("uq_glm_loc_prov_bucket").on(t.locationId, t.provider, t.internalBucket)]
);

export const priceSpikeAlerts = pgTable(
  "price_spike_alerts",
  {
    id: text("id").primaryKey(),
    locationId: text("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "cascade" }),
    invoiceId: text("invoice_id")
      .notNull()
      .references(() => invoices.id, { onDelete: "cascade" }),
    invoiceLineId: text("invoice_line_id")
      .notNull()
      .references(() => invoiceLines.id, { onDelete: "cascade" }),
    vendorId: text("vendor_id")
      .notNull()
      .references(() => vendors.id, { onDelete: "restrict" }),
    canonicalSkuId: text("canonical_sku_id").notNull(),
    alertType: text("alert_type").notNull(),
    currentUnitCostMillicents: bigint("current_unit_cost_millicents", { mode: "bigint" }).notNull(),
    baselineUnitCostMillicents: bigint("baseline_unit_cost_millicents", { mode: "bigint" }).notNull(),
    peerP50UnitCostMillicents: bigint("peer_p50_unit_cost_millicents", { mode: "bigint" }),
    varianceBps: integer("variance_bps").notNull(),
    estWeeklyImpactMillicents: bigint("est_weekly_impact_millicents", { mode: "bigint" }).notNull(),
    inflationClassification: text("inflation_classification").notNull().default("UNKNOWN"),
    status: text("status").notNull().default("OPEN"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [index("idx_price_alerts_open").on(t.locationId, t.status, t.createdAt)]
);

export const vendorDisputeRequests = pgTable("vendor_dispute_requests", {
  id: text("id").primaryKey(),
  locationId: text("location_id")
    .notNull()
    .references(() => locations.id, { onDelete: "restrict" }),
  priceSpikeAlertId: text("price_spike_alert_id").references(() => priceSpikeAlerts.id, { onDelete: "set null" }),
  shortPayClaimId: text("short_pay_claim_id").references(() => shortPayClaims.id, { onDelete: "set null" }),
  vendorId: text("vendor_id")
    .notNull()
    .references(() => vendors.id, { onDelete: "restrict" }),
  recipientEmail: text("recipient_email").notNull(),
  ccEmails: text("cc_emails").array().notNull().default([]),
  subject: text("subject").notNull(),
  bodyMarkdown: text("body_markdown").notNull(),
  croppedInvoiceS3Key: text("cropped_invoice_s3_key"),
  triggeredVia: text("triggered_via").notNull(),
  resendMessageId: text("resend_message_id"),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});

export const notificationPreferences = pgTable(
  "notification_preferences",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    locationId: text("location_id").references(() => locations.id, { onDelete: "cascade" }),
    whatsappEnabled: boolean("whatsapp_enabled").notNull().default(true),
    whatsappPhoneE164: text("whatsapp_phone_e164"),
    smsFallbackEnabled: boolean("sms_fallback_enabled").notNull().default(true),
    emailEnabled: boolean("email_enabled").notNull().default(true),
    dailyBriefLocalTime: time("daily_brief_local_time").notNull().default("06:00:00"),
    skipWhenPartial: boolean("skip_when_partial").notNull().default(false),
    timezoneOverride: text("timezone_override"),
    smsPhoneE164: text("sms_phone_e164"),
    alertOnPriceSpike: boolean("alert_on_price_spike").notNull().default(true),
    alertOnOvertime: boolean("alert_on_overtime").notNull().default(true),
    alertOnApApproval: boolean("alert_on_ap_approval").notNull().default(true)
  },
  (t) => [uniqueIndex("uq_npf_user_loc").on(t.userId, t.locationId)]
);

export const whatsappSessionsAndMessages = pgTable(
  "whatsapp_sessions_and_messages",
  {
    id: text("id").primaryKey(),
    locationId: text("location_id").references(() => locations.id, { onDelete: "set null" }),
    userId: text("user_id"),
    phoneE164: text("phone_e164").notNull(),
    direction: text("direction").notNull(),
    twilioMessageSid: text("twilio_message_sid").unique(),
    bodyText: text("body_text").notNull(),
    actionBindingsJson: jsonb("action_bindings_json").notNull().default({}),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [index("idx_whatsapp_phone_time").on(t.phoneE164, t.createdAt)]
);

export const orderDrafts = pgTable("order_drafts", {
  id: text("id").primaryKey(),
  locationId: text("location_id")
    .notNull()
    .references(() => locations.id, { onDelete: "restrict" }),
  vendorId: text("vendor_id")
    .notNull()
    .references(() => vendors.id, { onDelete: "restrict" }),
  status: text("status").notNull().default("DRAFT"),
  expectedDeliveryDate: date("expected_delivery_date"),
  estTotalMillicents: bigint("est_total_millicents", { mode: "bigint" }).notNull().default(0n),
  createdByUserId: text("created_by_user_id").notNull(),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});

export const orderDraftLines = pgTable("order_draft_lines", {
  id: text("id").primaryKey(),
  orderDraftId: text("order_draft_id")
    .notNull()
    .references(() => orderDrafts.id, { onDelete: "cascade" }),
  canonicalSkuId: text("canonical_sku_id").notNull(),
  vendorSku: text("vendor_sku"),
  suggestedQtyMicro: bigint("suggested_qty_micro", { mode: "bigint" }),
  orderedQtyMicro: bigint("ordered_qty_micro", { mode: "bigint" }).notNull(),
  quotedUnitCostMillicents: bigint("quoted_unit_cost_millicents", { mode: "bigint" }).notNull(),
  cheapestAltVendorId: text("cheapest_alt_vendor_id").references(() => vendors.id),
  cheapestAltUnitMillicents: bigint("cheapest_alt_unit_millicents", { mode: "bigint" })
});

export const gpoRebateLedger = pgTable(
  "gpo_rebate_ledger",
  {
    id: text("id").primaryKey(),
    locationId: text("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "restrict" }),
    partnerProvider: text("partner_provider").notNull().default("DINING_ALLIANCE"),
    enrollmentId: text("enrollment_id").notNull(),
    periodQuarter: text("period_quarter").notNull(),
    eligibleSpendMillicents: bigint("eligible_spend_millicents", { mode: "bigint" }).notNull().default(0n),
    operatorRebateMillicents: bigint("operator_rebate_millicents", { mode: "bigint" }).notNull().default(0n),
    status: text("status").notNull(),
    paidAt: timestamp("paid_at", { withTimezone: true })
  },
  (t) => [uniqueIndex("uq_gpo_loc_prov_qtr").on(t.locationId, t.partnerProvider, t.periodQuarter)]
);

// 6. Stage 7 Embedded AP Bill-Pay, Approvals & Net-Terms Financing (4 tables)
export const apApprovalRules = pgTable("ap_approval_rules", {
  id: text("id").primaryKey(),
  locationId: text("location_id").references(() => locations.id, { onDelete: "cascade" }),
  minAmountMillicents: bigint("min_amount_millicents", { mode: "bigint" }).notNull().default(250_000_000n),
  requiredApproverRole: text("required_approver_role").notNull().default("OWNER"),
  requireDualControl: boolean("require_dual_control").notNull().default(true),
  allowWhatsappApproval: boolean("allow_whatsapp_approval").notNull().default(true),
  isActive: boolean("is_active").notNull().default(true)
});

export const apPayments = pgTable("ap_payments", {
  id: text("id").primaryKey(),
  locationId: text("location_id")
    .notNull()
    .references(() => locations.id, { onDelete: "restrict" }),
  vendorId: text("vendor_id")
    .notNull()
    .references(() => vendors.id, { onDelete: "restrict" }),
  invoiceId: text("invoice_id")
    .notNull()
    .references(() => invoices.id, { onDelete: "restrict" }),
  rail: text("rail").notNull(),
  grossInvoiceMillicents: bigint("gross_invoice_millicents", { mode: "bigint" }).notNull(),
  creditAppliedMillicents: bigint("credit_applied_millicents", { mode: "bigint" }).notNull().default(0n),
  operatorFeeMillicents: bigint("operator_fee_millicents", { mode: "bigint" }).notNull().default(0n),
  plaidBalanceVerifiedAt: timestamp("plaid_balance_verified_at", { withTimezone: true }),
  approvedByUserId: text("approved_by_user_id"),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  secondApproverUserId: text("second_approver_user_id"),
  secondApprovedAt: timestamp("second_approved_at", { withTimezone: true }),
  providerTransferId: text("provider_transfer_id").unique(),
  qboBillPaymentId: text("qbo_bill_payment_id"),
  status: text("status").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
});

export const apPaymentLedgerEntries = pgTable(
  "ap_payment_ledger_entries",
  {
    id: text("id").primaryKey(),
    paymentId: text("payment_id")
      .notNull()
      .references(() => apPayments.id, { onDelete: "restrict" }),
    entryGroupId: text("entry_group_id").notNull(),
    accountCode: text("account_code").notNull(),
    debitMillicents: bigint("debit_millicents", { mode: "bigint" }).notNull().default(0n),
    creditMillicents: bigint("credit_millicents", { mode: "bigint" }).notNull().default(0n),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [index("idx_payment_ledger_group").on(t.entryGroupId)]
);

export const netTermsFinancingOffers = pgTable("net_terms_financing_offers", {
  id: text("id").primaryKey(),
  locationId: text("location_id")
    .notNull()
    .references(() => locations.id, { onDelete: "restrict" }),
  invoiceId: text("invoice_id")
    .notNull()
    .references(() => invoices.id, { onDelete: "restrict" }),
  partnerProvider: text("partner_provider").notNull(),
  principalMillicents: bigint("principal_millicents", { mode: "bigint" }).notNull(),
  flatFeeBps: integer("flat_fee_bps").notNull(),
  extensionDays: smallint("extension_days").notNull(),
  tenantDataConsentAt: timestamp("tenant_data_consent_at", { withTimezone: true }).notNull(),
  status: text("status").notNull(),
  partnerLoanId: text("partner_loan_id").unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});

export const dailyKpiSnapshots = pgTable(
  "daily_kpi_snapshots",
  {
    id: text("id").primaryKey(),
    locationId: text("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "restrict" }),
    vertical: text("vertical").notNull(),
    businessDate: date("business_date").notNull(),
    dayState: text("day_state").notNull(),
    missingInputs: text("missing_inputs").array().notNull().default([]),
    optionalMissingInputs: text("optional_missing_inputs").array().notNull().default([]),
    trueNetSalesMillicents: bigint("true_net_sales_millicents", { mode: "bigint" }),
    foodCostMillicents: bigint("food_cost_millicents", { mode: "bigint" }),
    burdenedLaborMillicents: bigint("burdened_labor_millicents", { mode: "bigint" }),
    dailyOverheadMillicents: bigint("daily_overhead_millicents", { mode: "bigint" }),
    primeCostMillicents: bigint("prime_cost_millicents", { mode: "bigint" }),
    operatingProfitMillicents: bigint("operating_profit_millicents", { mode: "bigint" }),
    foodCostBps: integer("food_cost_bps"),
    rolling7dFoodCostBps: integer("rolling_7d_food_cost_bps"),
    laborCostBps: integer("labor_cost_bps"),
    primeCostBps: integer("prime_cost_bps"),
    operatingMarginBps: integer("operating_margin_bps"),
    spmhMillicents: bigint("spmh_millicents", { mode: "bigint" }),
    totalPhysicalRooms: integer("total_physical_rooms"),
    outOfOrderRooms: integer("out_of_order_rooms"),
    availableRooms: integer("available_rooms"),
    occupiedRooms: integer("occupied_rooms"),
    effectiveRoomRevenueMillicents: bigint("effective_room_revenue_millicents", { mode: "bigint" }),
    totalCporCostMillicents: bigint("total_cpor_cost_millicents", { mode: "bigint" }),
    accruedOtaCommissionsMillicents: bigint("accrued_ota_commissions_millicents", { mode: "bigint" }),
    occupancyBps: integer("occupancy_bps"),
    adrMillicents: bigint("adr_millicents", { mode: "bigint" }),
    revparMillicents: bigint("revpar_millicents", { mode: "bigint" }),
    cporMillicents: bigint("cpor_millicents", { mode: "bigint" }),
    netRevparOperatingMillicents: bigint("net_revpar_operating_millicents", { mode: "bigint" }),
    netRevparPostOtaMillicents: bigint("net_revpar_post_ota_millicents", { mode: "bigint" }),
    policySnapshotJson: jsonb("policy_snapshot_json").notNull().default({}),
    computedAt: timestamp("computed_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    uniqueIndex("uq_daily_kpi_snapshots_loc_date").on(t.locationId, t.businessDate),
    index("idx_daily_kpi_snapshots_loc_date").on(t.locationId, t.businessDate)
  ]
);

export const pmsImportRuns = pgTable(
  "pms_import_runs",
  {
    id: text("id").primaryKey(),
    locationId: text("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "restrict" }),
    pmsProvider: text("pms_provider").notNull(),
    sourceFormat: text("source_format").notNull(),
    sourceFilename: text("source_filename").notNull(),
    fileSha256: char("file_sha256", { length: 64 }).notNull(),
    businessDateStart: date("business_date_start"),
    businessDateEnd: date("business_date_end"),
    status: text("status").notNull(),
    providerReportedTotalMillicents: bigint("provider_reported_total_millicents", { mode: "bigint" }),
    computedTotalMillicents: bigint("computed_total_millicents", { mode: "bigint" }),
    reconciliationDiffMillicents: bigint("reconciliation_diff_millicents", { mode: "bigint" }),
    recordsIngested: integer("records_ingested").notNull().default(0),
    foliosIngested: integer("folios_ingested").notNull().default(0),
    rejectionCode: text("rejection_code"),
    rejectionReason: text("rejection_reason"),
    payloadShapeJson: jsonb("payload_shape_json").notNull().default({}),
    importedByUserId: text("imported_by_user_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    uniqueIndex("uq_pms_import_runs_loc_sha256").on(t.locationId, t.fileSha256),
    index("idx_pms_import_runs_loc_created").on(t.locationId, t.createdAt)
  ]
);

export const pmsFieldMappings = pgTable(
  "pms_field_mappings",
  {
    id: text("id").primaryKey(),
    locationId: text("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "cascade" }),
    pmsProvider: text("pms_provider").notNull(),
    reportKind: text("report_kind").notNull(),
    mappingJson: jsonb("mapping_json").notNull(),
    updatedByUserId: text("updated_by_user_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [uniqueIndex("uq_pms_field_mappings_loc_prov_kind").on(t.locationId, t.pmsProvider, t.reportKind)]
);

export const hotelDailyNightAudits = pgTable(
  "hotel_daily_night_audits",
  {
    id: text("id").primaryKey(),
    locationId: text("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "restrict" }),
    importRunId: text("import_run_id")
      .notNull()
      .references(() => pmsImportRuns.id, { onDelete: "restrict" }),
    pmsProvider: text("pms_provider").notNull(),
    businessDate: date("business_date").notNull(),
    totalPhysicalRooms: integer("total_physical_rooms").notNull(),
    outOfOrderRooms: integer("out_of_order_rooms").notNull().default(0),
    outOfServiceRooms: integer("out_of_service_rooms").notNull().default(0),
    availableRooms: integer("available_rooms").notNull(),
    paidOccupiedRooms: integer("paid_occupied_rooms").notNull(),
    compRooms: integer("comp_rooms").notNull().default(0),
    houseUseRooms: integer("house_use_rooms").notNull().default(0),
    checkoutsCount: integer("checkouts_count").notNull().default(0),
    stayoversCount: integer("stayovers_count").notNull().default(0),
    arrivalsCount: integer("arrivals_count").notNull().default(0),
    noShowsCount: integer("no_shows_count").notNull().default(0),
    roomRevenueMillicents: bigint("room_revenue_millicents", { mode: "bigint" }).notNull(),
    resortFeesMillicents: bigint("resort_fees_millicents", { mode: "bigint" }).notNull().default(0n),
    occupancyTaxMillicents: bigint("occupancy_tax_millicents", { mode: "bigint" }).notNull().default(0n),
    nonRoomRevenueMillicents: bigint("non_room_revenue_millicents", { mode: "bigint" }).notNull().default(0n),
    totalRevenueMillicents: bigint("total_revenue_millicents", { mode: "bigint" }).notNull(),
    providerReportedTotalMillicents: bigint("provider_reported_total_millicents", { mode: "bigint" }).notNull(),
    providerReportedAdrMillicents: bigint("provider_reported_adr_millicents", { mode: "bigint" }),
    providerReportedRevparMillicents: bigint("provider_reported_revpar_millicents", { mode: "bigint" }),
    providerReportedOccupancyBps: integer("provider_reported_occupancy_bps"),
    isLocked: boolean("is_locked").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    uniqueIndex("uq_hotel_night_audits_loc_date").on(t.locationId, t.businessDate),
    index("idx_hotel_night_audits_loc_date").on(t.locationId, t.businessDate)
  ]
);

export const hotelFolios = pgTable(
  "hotel_folios",
  {
    id: text("id").primaryKey(),
    locationId: text("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "restrict" }),
    importRunId: text("import_run_id")
      .notNull()
      .references(() => pmsImportRuns.id, { onDelete: "restrict" }),
    pmsProvider: text("pms_provider").notNull(),
    businessDate: date("business_date").notNull(),
    folioNumber: text("folio_number").notNull(),
    reservationId: text("reservation_id").notNull(),
    externalOtaConfirmation: text("external_ota_confirmation"),
    bookingChannel: text("booking_channel").notNull().default("DIRECT"),
    guestName: text("guest_name"),
    checkInDate: date("check_in_date"),
    checkOutDate: date("check_out_date"),
    folioStatus: text("folio_status").notNull().default("IN_HOUSE"),
    paymentMethod: text("payment_method").notNull().default("CARD"),
    roomChargesMillicents: bigint("room_charges_millicents", { mode: "bigint" }).notNull().default(0n),
    taxChargesMillicents: bigint("tax_charges_millicents", { mode: "bigint" }).notNull().default(0n),
    feeChargesMillicents: bigint("fee_charges_millicents", { mode: "bigint" }).notNull().default(0n),
    otherChargesMillicents: bigint("other_charges_millicents", { mode: "bigint" }).notNull().default(0n),
    paymentsCollectedMillicents: bigint("payments_collected_millicents", { mode: "bigint" }).notNull().default(0n),
    balanceMillicents: bigint("balance_millicents", { mode: "bigint" }).notNull().default(0n),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    uniqueIndex("uq_hotel_folios_loc_prov_num").on(t.locationId, t.pmsProvider, t.folioNumber),
    index("idx_hotel_folios_loc_date_channel").on(t.locationId, t.businessDate, t.bookingChannel)
  ]
);

export const dailyCostAccruals = pgTable(
  "daily_cost_accruals",
  {
    id: text("id").primaryKey(),
    locationId: text("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "restrict" }),
    businessDate: date("business_date").notNull(),
    sourceType: text("source_type").notNull(),
    sourceId: text("source_id").notNull(),
    cporBucket: text("cpor_bucket").notNull(),
    expenseClassification: text("expense_classification").notNull(),
    accruedMillicents: bigint("accrued_millicents", { mode: "bigint" }).notNull(),
    servicePeriodStart: date("service_period_start").notNull(),
    servicePeriodEnd: date("service_period_end").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    uniqueIndex("uq_daily_cost_accruals_key").on(
      t.locationId,
      t.sourceType,
      t.sourceId,
      t.cporBucket,
      t.businessDate
    ),
    index("idx_daily_cost_accruals_loc_date_bucket").on(t.locationId, t.businessDate, t.cporBucket)
  ]
);

export const housekeepingDailyMetrics = pgTable(
  "housekeeping_daily_metrics",
  {
    id: text("id").primaryKey(),
    locationId: text("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "restrict" }),
    businessDate: date("business_date").notNull(),
    payrollImportSha256: char("payroll_import_sha256", { length: 64 }),
    workedMinutes: integer("worked_minutes").notNull(),
    overtimeMinutes: integer("overtime_minutes").notNull().default(0),
    burdenedLaborMillicents: bigint("burdened_labor_millicents", { mode: "bigint" }).notNull(),
    checkoutsCount: integer("checkouts_count").notNull().default(0),
    stayoversCount: integer("stayovers_count").notNull().default(0),
    targetMinPerCheckout: integer("target_min_per_checkout").notNull().default(30),
    targetMinPerStayover: integer("target_min_per_stayover").notNull().default(15),
    alertThresholdMinPerCheckout: integer("alert_threshold_min_per_checkout").notNull().default(35),
    expectedTotalMinutes: integer("expected_total_minutes").notNull().default(0),
    varianceMinutes: integer("variance_minutes").notNull().default(0),
    actualMinPerRoomTenths: integer("actual_min_per_room_tenths"),
    minPerCheckoutEqTenths: integer("min_per_checkout_eq_tenths"),
    isOverThreshold: boolean("is_over_threshold").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    uniqueIndex("uq_housekeeping_metrics_loc_date").on(t.locationId, t.businessDate),
    index("idx_housekeeping_metrics_loc_date").on(t.locationId, t.businessDate)
  ]
);

export const otaPayoutStatements = pgTable(
  "ota_payout_statements",
  {
    id: text("id").primaryKey(),
    locationId: text("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "restrict" }),
    provider: text("provider").notNull(),
    sourceFormat: text("source_format").notNull(),
    sourceFilename: text("source_filename").notNull(),
    fileSha256: char("file_sha256", { length: 64 }).notNull(),
    statementPeriodStart: date("statement_period_start"),
    statementPeriodEnd: date("statement_period_end"),
    contractedCommissionBps: integer("contracted_commission_bps").notNull().default(1800),
    status: text("status").notNull(),
    providerReportedGrossMillicents: bigint("provider_reported_gross_millicents", { mode: "bigint" }),
    providerReportedCommissionMillicents: bigint("provider_reported_commission_millicents", { mode: "bigint" }),
    providerReportedNetMillicents: bigint("provider_reported_net_millicents", { mode: "bigint" }),
    computedGrossMillicents: bigint("computed_gross_millicents", { mode: "bigint" }),
    computedCommissionMillicents: bigint("computed_commission_millicents", { mode: "bigint" }),
    computedNetMillicents: bigint("computed_net_millicents", { mode: "bigint" }),
    reconciliationDiffMillicents: bigint("reconciliation_diff_millicents", { mode: "bigint" }),
    linesIngested: integer("lines_ingested").notNull().default(0),
    mismatchesFound: integer("mismatches_found").notNull().default(0),
    rejectionCode: text("rejection_code"),
    rejectionReason: text("rejection_reason"),
    payloadShapeJson: jsonb("payload_shape_json").notNull().default({}),
    importedByUserId: text("imported_by_user_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    uniqueIndex("uq_ota_payout_stmt_loc_sha").on(t.locationId, t.fileSha256),
    index("idx_ota_payout_statements_loc_created").on(t.locationId, t.createdAt)
  ]
);

export const otaPayoutLines = pgTable(
  "ota_payout_lines",
  {
    id: text("id").primaryKey(),
    statementId: text("statement_id")
      .notNull()
      .references(() => otaPayoutStatements.id, { onDelete: "cascade" }),
    locationId: text("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "restrict" }),
    provider: text("provider").notNull(),
    businessDate: date("business_date").notNull(),
    externalConfirmationId: text("external_confirmation_id").notNull(),
    reservationId: text("reservation_id"),
    guestName: text("guest_name"),
    bookingStatus: text("booking_status").notNull().default("STAYED"),
    paymentRail: text("payment_rail").notNull().default("OTA_VIRTUAL_CARD"),
    vccLast4: text("vcc_last4"),
    grossBookingMillicents: bigint("gross_booking_millicents", { mode: "bigint" }).notNull(),
    commissionMillicents: bigint("commission_millicents", { mode: "bigint" }).notNull().default(0n),
    commissionRateBps: integer("commission_rate_bps"),
    taxRemittedByOtaMillicents: bigint("tax_remitted_by_ota_millicents", { mode: "bigint" }).notNull().default(0n),
    adjustmentsMillicents: bigint("adjustments_millicents", { mode: "bigint" }).notNull().default(0n),
    netPayoutMillicents: bigint("net_payout_millicents", { mode: "bigint" }).notNull(),
    vccChargedMillicents: bigint("vcc_charged_millicents", { mode: "bigint" }).notNull().default(0n),
    matchedFolioId: text("matched_folio_id").references(() => hotelFolios.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    uniqueIndex("uq_ota_payout_line_key").on(
      t.locationId,
      t.statementId,
      t.externalConfirmationId,
      t.businessDate
    ),
    index("idx_ota_payout_lines_loc_date_provider").on(t.locationId, t.businessDate, t.provider)
  ]
);

export const deliveryPayoutStatements = pgTable(
  "delivery_payout_statements",
  {
    id: text("id").primaryKey(),
    locationId: text("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "restrict" }),
    channel: text("channel").notNull(),
    sourceFormat: text("source_format").notNull(),
    sourceFilename: text("source_filename").notNull(),
    fileSha256: char("file_sha256", { length: 64 }).notNull(),
    statementPeriodStart: date("statement_period_start"),
    statementPeriodEnd: date("statement_period_end"),
    contractedCommissionBps: integer("contracted_commission_bps").notNull().default(2500),
    status: text("status").notNull(),
    providerReportedGrossMillicents: bigint("provider_reported_gross_millicents", { mode: "bigint" }),
    providerReportedCommissionMillicents: bigint("provider_reported_commission_millicents", { mode: "bigint" }),
    providerReportedTaxMillicents: bigint("provider_reported_tax_millicents", { mode: "bigint" }),
    providerReportedRefundsMillicents: bigint("provider_reported_refunds_millicents", { mode: "bigint" }),
    providerReportedNetMillicents: bigint("provider_reported_net_millicents", { mode: "bigint" }),
    computedGrossMillicents: bigint("computed_gross_millicents", { mode: "bigint" }),
    computedNetMillicents: bigint("computed_net_millicents", { mode: "bigint" }),
    reconciliationDiffMillicents: bigint("reconciliation_diff_millicents", { mode: "bigint" }),
    daysIngested: integer("days_ingested").notNull().default(0),
    mismatchesFound: integer("mismatches_found").notNull().default(0),
    rejectionCode: text("rejection_code"),
    rejectionReason: text("rejection_reason"),
    payloadShapeJson: jsonb("payload_shape_json").notNull().default({}),
    importedByUserId: text("imported_by_user_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    uniqueIndex("uq_delivery_payout_stmt_loc_sha").on(t.locationId, t.fileSha256),
    index("idx_delivery_payout_statements_loc_created").on(t.locationId, t.createdAt)
  ]
);

export const payoutReconciliationMismatches = pgTable(
  "payout_reconciliation_mismatches",
  {
    id: text("id").primaryKey(),
    locationId: text("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "restrict" }),
    vertical: text("vertical").notNull(),
    statementSourceType: text("statement_source_type").notNull(),
    statementId: text("statement_id").notNull(),
    provider: text("provider").notNull(),
    businessDate: date("business_date").notNull(),
    referenceId: text("reference_id").notNull(),
    classification: text("classification").notNull(),
    severity: text("severity").notNull(),
    expectedMillicents: bigint("expected_millicents", { mode: "bigint" }).notNull().default(0n),
    actualMillicents: bigint("actual_millicents", { mode: "bigint" }).notNull().default(0n),
    varianceMillicents: bigint("variance_millicents", { mode: "bigint" }).notNull().default(0n),
    contractedRateBps: integer("contracted_rate_bps"),
    actualRateBps: integer("actual_rate_bps"),
    summaryText: text("summary_text").notNull(),
    evidenceJson: jsonb("evidence_json").notNull().default({}),
    status: text("status").notNull().default("OPEN"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    uniqueIndex("uq_payout_mismatch_key").on(
      t.locationId,
      t.statementId,
      t.referenceId,
      t.classification
    ),
    index("idx_payout_mismatches_loc_vert_status").on(
      t.locationId,
      t.vertical,
      t.status,
      t.businessDate
    )
  ]
);

export const digestDispatchLog = pgTable(
  "digest_dispatch_log",
  {
    id: text("id").primaryKey(),
    locationId: text("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "restrict" }),
    userId: text("user_id").notNull(),
    userRole: text("user_role").notNull(),
    vertical: text("vertical").notNull(),
    businessDate: date("business_date").notNull(),
    channel: text("channel").notNull(),
    dayState: text("day_state").notNull(),
    status: text("status").notNull(),
    recipientAddress: text("recipient_address").notNull(),
    localSendTime: time("local_send_time").notNull().default("06:00:00"),
    locationTimezone: text("location_timezone").notNull(),
    providerMessageId: text("provider_message_id"),
    deepLinkUrl: text("deep_link_url").notNull(),
    redactedFields: text("redacted_fields").array().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    uniqueIndex("uq_digest_dispatch_idempotency").on(
      t.userId,
      t.locationId,
      t.businessDate,
      t.channel
    ),
    index("idx_digest_dispatch_loc_date").on(t.locationId, t.businessDate, t.createdAt)
  ]
);

export const operationalAnomalyAlerts = pgTable(
  "operational_anomaly_alerts",
  {
    id: text("id").primaryKey(),
    locationId: text("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "restrict" }),
    vertical: text("vertical").notNull(),
    businessDate: date("business_date").notNull(),
    alertCategory: text("alert_category").notNull(),
    severity: text("severity").notNull(),
    referenceKey: text("reference_key").notNull(),
    vendorName: text("vendor_name"),
    itemLabel: text("item_label").notNull(),
    currentMetricMillicents: bigint("current_metric_millicents", { mode: "bigint" }).notNull().default(0n),
    baselineMetricMillicents: bigint("baseline_metric_millicents", { mode: "bigint" }).notNull().default(0n),
    varianceBps: integer("variance_bps"),
    estimatedImpactMillicents: bigint("estimated_impact_millicents", { mode: "bigint" }).notNull().default(0n),
    thresholdBps: integer("threshold_bps"),
    summaryText: text("summary_text").notNull(),
    evidenceJson: jsonb("evidence_json").notNull().default({}),
    status: text("status").notNull().default("OPEN"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    uniqueIndex("uq_operational_anomaly_key").on(t.locationId, t.alertCategory, t.referenceKey),
    index("idx_operational_anomalies_loc_status").on(t.locationId, t.status, t.businessDate)
  ]
);

export const fintechDoubleEntryLedger = pgTable(
  "fintech_double_entry_ledger",
  {
    id: text("id").primaryKey(),
    entryGroupId: text("entry_group_id").notNull(),
    locationId: text("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "restrict" }),
    businessDate: date("business_date").notNull(),
    sourceType: text("source_type").notNull(),
    sourceId: text("source_id").notNull(),
    accountCode: text("account_code").notNull(),
    accountName: text("account_name").notNull(),
    debitMillicents: bigint("debit_millicents", { mode: "bigint" }).notNull().default(0n),
    creditMillicents: bigint("credit_millicents", { mode: "bigint" }).notNull().default(0n),
    memo: text("memo"),
    entryGroupSha256: char("entry_group_sha256", { length: 64 }).notNull(),
    createdByUserId: text("created_by_user_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    index("idx_fintech_ledger_loc_date").on(t.locationId, t.businessDate, t.entryGroupId),
    index("idx_fintech_ledger_group").on(t.entryGroupId)
  ]
);

export const tenantConsentLedger = pgTable(
  "tenant_consent_ledger",
  {
    id: text("id").primaryKey(),
    consentScope: text("consent_scope").notNull(),
    action: text("action").notNull(),
    actorUserId: text("actor_user_id").notNull(),
    actorRole: text("actor_role").notNull(),
    policyVersion: text("policy_version").notNull(),
    consentTextSha256: char("consent_text_sha256", { length: 64 }).notNull(),
    partnerName: text("partner_name"),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [index("idx_tenant_consent_scope_time").on(t.consentScope, t.createdAt)]
);

export const TENANT_SILO_TABLE_NAMES = [
  "locations",
  "accounting_periods",
  "tenant_security_audit_log",
  "tax_compliance_documents",
  "vendors",
  "vendor_sku_mappings",
  "vendor_contract_prices",
  "invoices",
  "invoice_lines",
  "short_pay_claims",
  "invoice_audit_events",
  "daily_sales_ledgers",
  "delivery_channel_daily_sales",
  "inventory_items",
  "inventory_counts",
  "inventory_count_lines",
  "menu_items",
  "menu_item_recipe_ingredients",
  "daily_menu_mix_sales",
  "employees",
  "labor_time_punches",
  "daily_labor_ledgers",
  "payroll_run_reconciliations",
  "overhead_entries",
  "safe_cash_ledgers",
  "location_budgets_and_forecasts",
  "integration_connections",
  "integration_sync_logs",
  "gl_account_mappings",
  "price_spike_alerts",
  "vendor_dispute_requests",
  "notification_preferences",
  "whatsapp_sessions_and_messages",
  "order_drafts",
  "order_draft_lines",
  "gpo_rebate_ledger",
  "ap_approval_rules",
  "ap_payments",
  "ap_payment_ledger_entries",
  "net_terms_financing_offers"
] as const;

export const HOSPITALITY_V2_TENANT_TABLE_NAMES = [
  "daily_kpi_snapshots",
  "pms_import_runs",
  "pms_field_mappings",
  "hotel_daily_night_audits",
  "hotel_folios",
  "daily_cost_accruals",
  "housekeeping_daily_metrics",
  "ota_payout_statements",
  "ota_payout_lines",
  "delivery_payout_statements",
  "payout_reconciliation_mismatches",
  "digest_dispatch_log",
  "operational_anomaly_alerts",
  "fintech_double_entry_ledger",
  "tenant_consent_ledger"
] as const;

export const ALL_TENANT_SILO_TABLE_NAMES = [
  ...TENANT_SILO_TABLE_NAMES,
  ...HOSPITALITY_V2_TENANT_TABLE_NAMES
] as const;
