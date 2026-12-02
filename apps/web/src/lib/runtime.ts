/**
 * Server-only Runtime Registry for CashCall v2 BFF Route Handlers.
 * Strictly server-side (never imported from apps/web/src/components/*).
 */

import { TenantConnectionManager } from "@cashcall/tenant-db";
import {
  EnvelopeKmsProvider,
  TenantProvisioner,
  TenantScopedS3Vault,
  type SecurityAuditRecord,
  type SupportAccessGrant
} from "@cashcall/security-vault";
import { InvoiceOcrPipeline, type ShortPayClaimState } from "@cashcall/ocr-pipeline";
import {
  AccountingLedgerSyncClient,
  EmbeddedApPaymentEngine,
  InteractiveWhatsAppEngine
} from "@cashcall/integrations";
import { parseDollarsToMillicents } from "@cashcall/domain-money";

class CashCallServerRuntime {
  readonly connManager = new TenantConnectionManager();
  readonly kms = new EnvelopeKmsProvider();
  readonly s3Vault = new TenantScopedS3Vault();
  readonly provisioner = new TenantProvisioner(this.connManager, this.kms, this.s3Vault, "prod");
  readonly ocrPipeline = new InvoiceOcrPipeline();
  readonly whatsapp = new InteractiveWhatsAppEngine();
  readonly qboClient = new AccountingLedgerSyncClient();
  readonly apEngine = new EmbeddedApPaymentEngine();
  readonly shortPayClaims = new Map<string, ShortPayClaimState>();
  readonly lockedPeriods = new Map<string, { locationId: string; periodStart: string; periodEnd: string; checksum: string }>();
  notificationPrefs = {
    whatsappEnabled: true,
    whatsappPhoneE164: "+14045550199",
    smsFallbackEnabled: true,
    emailEnabled: true,
    dailyBriefLocalTime: "07:00",
    priceAlertThresholdBps: 300,
    minWeeklyImpactUsd: "25.00"
  };
  readonly auditLog: SecurityAuditRecord[] = [];
  readonly supportGrants = new Map<string, SupportAccessGrant>();

  constructor() {
    // Accounts are NOT seeded here. Users, memberships, MFA factors and sessions live in the
    // control-plane database (see lib/server-auth.ts and /api/auth/*).

    // Seed active 7:00 AM WhatsApp morning brief session for HBK Atlanta
    this.whatsapp.registerMorningBriefSession({
      phoneE164: "+14045550199",
      disputeActionPayload: {
        restaurantName: "HBK Atlanta",
        vendorName: "Sysco Allentown",
        vendorRepEmail: "rep@sysco.example.com",
        ownerEmail: "owner@example.com",
        invoiceNumber: "SYS-44219",
        itemDescription: "Fresh Tomato 1 Layer 5x6",
        currentUnitCostMillicents: parseDollarsToMillicents("43.95"),
        baselineUnitCostMillicents: parseDollarsToMillicents("32.80"),
        varianceBps: 3400,
        weeklyImpactMillicents: parseDollarsToMillicents("223.00"),
        croppedInvoiceS3Key: "tenants/tnt_hbk/crops/sys-44219-l1.png"
      },
      overtimeBreakdownLines: [
        "1. Line Cook A — 2.5h OT ($67.50) — Closing Prep",
        "2. Dishwasher B — 1.2h OT ($24.00) — Late Banquet"
      ]
    });
  }
}

const globalForRuntime = globalThis as unknown as { __cashcallRuntime?: CashCallServerRuntime };

export function getServerRuntime(): CashCallServerRuntime {
  if (!globalForRuntime.__cashcallRuntime) {
    globalForRuntime.__cashcallRuntime = new CashCallServerRuntime();
  }
  return globalForRuntime.__cashcallRuntime;
}
