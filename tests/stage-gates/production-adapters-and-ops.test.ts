import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  applyTenantSiloMigration,
  createVerifiedTenantContext,
  withTenantRlsTransaction,
  type SqlQueryable
} from "@cashcall/tenant-db";
import {
  AwsKmsProductionProvider,
  InvalidCiphertextException,
  buildAssumeRoleStsPayload,
  issueSupportAccessGrant,
  signStripeWebhookPayload,
  verifyStripeWebhookSignature
} from "@cashcall/security-vault";
import { ControlPlaneOpsService } from "../../apps/control-plane/src/index.js";
import { CASHCALL_WORKER_JOBS } from "../../apps/worker/src/index.js";
import { runFullHbkSixStoreMigration } from "../../tools/migrate-hbk-xlsx/src/cli.js";

describe("Production Adapters, RLS Migrator, AWS KMS/STS, Control Plane Ops, Worker Registry & 6-Store HBK CLI", () => {
  it("executes withTenantRlsTransaction setting app.tenant_id, app.role, and app.allowed_locations inside BEGIN/COMMIT", async () => {
    const executedSql: Array<{ sql: string; params?: readonly unknown[] }> = [];
    const mockClient: SqlQueryable = {
      async query(sql, params) {
        executedSql.push({ sql, ...(params !== undefined ? { params } : {}) });
        return { rows: [] };
      }
    };

    const ctx = createVerifiedTenantContext({
      tenantId: "tnt_hbk",
      tenantSlug: "hbk",
      actorUserId: "usr_gm_atl",
      role: "GM",
      allowedLocationIds: ["loc_hbk_atl", "loc_hbk_law"]
    });

    await withTenantRlsTransaction(mockClient, ctx, async (tx) => {
      await tx.query("SELECT * FROM invoices");
    });

    expect(executedSql[0]?.sql).toBe("BEGIN");
    expect(executedSql[1]?.params).toEqual(["tnt_hbk"]);
    expect(executedSql[2]?.params).toEqual(["GM"]);
    expect(executedSql[3]?.params).toEqual(["loc_hbk_atl,loc_hbk_law"]);
    expect(executedSql[5]?.sql).toBe("COMMIT");

    const mig = await applyTenantSiloMigration(mockClient);
    expect(mig.statementsExecuted).toBe(40);
  });

  it("verifies AwsKmsProductionProvider EncryptionContext binding, STS 900s policy payload & Stripe HMAC-SHA256 webhook verification", async () => {
    const keyStore = new Map<string, { dek: Buffer; ctx: Record<string, string> }>();
    const kms = new AwsKmsProductionProvider(
      "arn:aws:kms:us-east-1:123456789012:key/prod-cmk",
      {
        async invokeKms(action, payload) {
          if (action === "GenerateDataKey") {
            const dek = crypto.randomBytes(32);
            const blob = crypto.randomBytes(24).toString("base64");
            keyStore.set(blob, {
              dek,
              ctx: payload["EncryptionContext"] as Record<string, string>
            });
            return { Plaintext: dek.toString("base64"), CiphertextBlob: blob };
          }
          const entry = keyStore.get(String(payload["CiphertextBlob"]));
          const reqCtx = payload["EncryptionContext"] as Record<string, string>;
          if (!entry || entry.ctx["tenant_id"] !== reqCtx["tenant_id"]) {
            throw new Error("InvalidCiphertextException");
          }
          return { Plaintext: entry.dek.toString("base64") };
        }
      }
    );

    const gen = await kms.generateDataKey({ tenant_id: "tnt_alpha", env: "prod" });
    const okDek = await kms.decryptDataKey(gen.wrapped.wrappedDek, {
      tenant_id: "tnt_alpha",
      env: "prod"
    });
    expect(okDek.equals(gen.plaintextDek)).toBe(true);

    await expect(
      kms.decryptDataKey(gen.wrapped.wrappedDek, { tenant_id: "tnt_bravo", env: "prod" })
    ).rejects.toThrow(InvalidCiphertextException);

    const sts = buildAssumeRoleStsPayload({
      roleArn: "arn:aws:iam::123456789012:role/cashcall-prod-sts-tenant-broker",
      tenantId: "tnt_alpha"
    });
    expect(sts.DurationSeconds).toBe(900);
    expect(sts.Policy).toContain("tenants/tnt_alpha/*");

    const sig = signStripeWebhookPayload('{"id":"evt_1"}', "whsec_secret", 1_700_000_000);
    expect(
      verifyStripeWebhookSignature({
        rawBody: '{"id":"evt_1"}',
        signatureHeader: sig,
        webhookSecret: "whsec_secret",
        nowSec: 1_700_000_020
      })
    ).toBe(true);
    expect(
      verifyStripeWebhookSignature({
        rawBody: '{"id":"evt_1"}',
        signatureHeader: sig,
        webhookSecret: "whsec_secret",
        nowSec: 1_700_000_999 // Expired replay window (>300s)
      })
    ).toBe(false);
  });

  it("verifies ControlPlaneOpsService HITL gate, Worker concurrency=5 invariants & 6-Store HBK Migration CLI", () => {
    const ops = new ControlPlaneOpsService();
    ops.enqueueHitlTask({
      id: "hitl_1",
      tenantId: "tnt_hbk",
      tenantInvoiceId: "inv_99",
      failureReasons: ["INVOICE_TOTAL_MATH_MISMATCH"],
      ocrConfidenceBps: 9420,
      status: "OPEN"
    });
    ops.claimHitlTask("hitl_1", "usr_ops_1");
    expect(() => ops.resolveHitlTask("hitl_1", false)).toThrow(/HITL_MATH_GATE_REQUIRED/);
    expect(ops.resolveHitlTask("hitl_1", true).status).toBe("RESOLVED");

    const grant = issueSupportAccessGrant({
      tenantId: "tnt_hbk",
      grantedByUserId: "usr_owner",
      scope: "READ_ONLY",
      reason: "Verify QBO sync"
    });
    expect(() => ops.assertConsentedSupportImpersonation(grant, "tnt_hbk")).not.toThrow();

    // Every worker job enforces per-tenant concurrency <= 5 (AUD-045)
    expect(CASHCALL_WORKER_JOBS.length).toBe(6);
    expect(CASHCALL_WORKER_JOBS.every((j) => j.perTenantConcurrencyLimit <= 5)).toBe(true);

    // 6-Store HBK Migration CLI reconciles all 6 locations with 0-cent Safe Cash variance
    const hbkMig = runFullHbkSixStoreMigration();
    expect(hbkMig.locationsMigrated).toBe(6);
    expect(hbkMig.migrationRing).toBe(1);
    expect(hbkMig.groupSafeCashVarianceMillicents).toBe(0n);
  });
});
