/**
 * Server-only Runtime Registry for CashCall v2 BFF Route Handlers.
 * Strictly server-side (never imported from apps/web/src/components/*).
 */

import { TenantConnectionManager } from "@cashcall/tenant-db";
import {
  EnvelopeKmsProvider,
  TenantProvisioner,
  TenantScopedS3Vault,
  hashPassword,
  mintInviteToken,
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

export interface RuntimeUser {
  id: string;
  email: string;
  fullName: string;
  passwordHash: string;
  role: "OWNER" | "GM" | "CHEF" | "CPA_ADVISOR";
  tenantId: string;
  tenantSlug: string;
  mfaRequired: boolean;
  totpDemoCode: string;
}

export interface RuntimeInvite {
  tokenSha256: string;
  email: string;
  tenantSlug: string;
  intendedRole: "OWNER" | "GM" | "CHEF" | "CPA_ADVISOR";
  consumedAt?: number;
}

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
  readonly usersByEmail = new Map<string, RuntimeUser>();
  readonly invitesBySha256 = new Map<string, RuntimeInvite>();
  readonly supportGrants = new Map<string, SupportAccessGrant>();
  readonly seededInviteRawToken: string;

  constructor() {
    // Seed hardened demo owner account (strong password + MFA required, fixing AUD-003 & AUD-015)
    const demoOwner: RuntimeUser = {
      id: "usr_hbk_owner_01",
      email: "owner@hbk.cashcall.io",
      fullName: "HBK Managing Partner",
      passwordHash: hashPassword("CashCall-Hbk-2026!#Vault"),
      role: "OWNER",
      tenantId: "tnt_hbk",
      tenantSlug: "hbk",
      mfaRequired: true,
      totpDemoCode: "482910"
    };
    this.usersByEmail.set(demoOwner.email, demoOwner);

    // Seed one valid 256-bit CSPRNG invite token for verification (AUD-004, AUD-005)
    const invite = mintInviteToken();
    this.seededInviteRawToken = invite.rawToken;
    this.invitesBySha256.set(invite.tokenSha256, {
      tokenSha256: invite.tokenSha256,
      email: "new.operator@southfork.example.com",
      tenantSlug: "southfork",
      intendedRole: "OWNER"
    });

    // Seed active 7:00 AM WhatsApp morning brief session for HBK Atlanta
    this.whatsapp.registerMorningBriefSession({
      phoneE164: "+14045550199",
      disputeActionPayload: {
        restaurantName: "HBK Atlanta",
        vendorName: "Sysco Allentown",
        vendorRepEmail: "rep@sysco.example.com",
        ownerEmail: "owner@hbk.cashcall.io",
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
