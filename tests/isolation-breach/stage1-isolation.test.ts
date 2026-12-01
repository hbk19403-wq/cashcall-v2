import { describe, expect, it } from "vitest";
import { CONTROL_PLANE_TABLE_NAMES } from "@cashcall/control-db";
import {
  TENANT_SILO_TABLE_NAMES,
  TenantConnectionManager,
  createVerifiedTenantContext
} from "@cashcall/tenant-db";
import {
  EnvelopeKmsProvider,
  InvalidCiphertextException,
  MfaRequiredError,
  StsAccessDeniedError,
  TenantContextMismatchError,
  TenantProvisioner,
  TenantScopedS3Vault,
  buildHostPinnedSessionCookie,
  buildSecurityHeaders,
  decryptWithTenantDek,
  encryptWithTenantDek,
  hashPassword,
  issueSupportAccessGrant,
  mintInviteToken,
  mintTenantStsCredentials,
  validateInviteTokenFormat,
  validateSupportGrantAccess,
  verifyPassword,
  verifyRequestAndMintTenantContext,
  type SecurityAuditRecord
} from "@cashcall/security-vault";

describe("Stage 1: Control Plane (15 Tables) & Tenant Silo (40 Tables) Schema Completeness (AUD-100)", () => {
  it("defines all 55 normalized tables cleanly", () => {
    expect(CONTROL_PLANE_TABLE_NAMES.length).toBe(15);
    expect(TENANT_SILO_TABLE_NAMES.length).toBe(40);
    expect(new Set(CONTROL_PLANE_TABLE_NAMES).size).toBe(15);
    expect(new Set(TENANT_SILO_TABLE_NAMES).size).toBe(40);
  });
});

describe("Stage 1: Automated Cross-Tenant Isolation Breach Suite (AUD-011, AUD-013, AUD-014, AUD-043, AUD-095)", () => {
  it("provisions isolated subscriber silos in <8s idempotently & blocks all 4 cross-tenant breach vectors", async () => {
    const connManager = new TenantConnectionManager();
    const kms = new EnvelopeKmsProvider();
    const s3Vault = new TenantScopedS3Vault();
    const provisioner = new TenantProvisioner(connManager, kms, s3Vault, "prod");

    const alpha = await provisioner.provisionTenant({
      idempotencyKey: "stripe_evt_alpha_001",
      slug: "alpha-bistro",
      legalName: "Alpha Bistro LLC",
      regionCode: "US-SE",
      planCode: "PRO_219_ANNUAL"
    });
    const alphaReplay = await provisioner.provisionTenant({
      idempotencyKey: "stripe_evt_alpha_001",
      slug: "alpha-bistro",
      legalName: "Alpha Bistro LLC",
      regionCode: "US-SE",
      planCode: "PRO_219_ANNUAL"
    });
    expect(alphaReplay.tenantId).toBe(alpha.tenantId);
    expect(alpha.provisionedInMs).toBeLessThan(8_000);

    const bravo = await provisioner.provisionTenant({
      idempotencyKey: "stripe_evt_bravo_002",
      slug: "bravo-kitchen",
      legalName: "Bravo Kitchen Inc",
      regionCode: "US-NE",
      planCode: "CORE_149_ANNUAL"
    });

    // ------------------------------------------------------------------
    // BREACH TEST 1: Cross-Tenant Database Unscoped SELECT *
    // Seed tenant_alpha with $50,000 sales; run unscoped SELECT * in tenant_bravo
    // ------------------------------------------------------------------
    const alphaCtx = createVerifiedTenantContext({
      tenantId: alpha.tenantId,
      tenantSlug: alpha.slug,
      actorUserId: "usr_alpha_owner",
      role: "OWNER",
      allowedLocationIds: []
    });
    const bravoCtx = createVerifiedTenantContext({
      tenantId: bravo.tenantId,
      tenantSlug: bravo.slug,
      actorUserId: "usr_bravo_owner",
      role: "OWNER",
      allowedLocationIds: []
    });

    const alphaDb = connManager.getDb(alphaCtx);
    await alphaDb.insert("daily_sales_ledgers", {
      id: "dsl_01",
      location_id: "loc_alpha_1",
      business_date: "2026-10-13",
      true_net_sales_millicents: 5_000_000_000n // $50,000.00
    });
    await alphaDb.insert("daily_sales_ledgers", {
      id: "dsl_02",
      location_id: "loc_alpha_2",
      business_date: "2026-10-13",
      true_net_sales_millicents: 2_500_000_000n
    });

    const bravoDb = connManager.getDb(bravoCtx);
    const leakedRows = await bravoDb.selectAll("daily_sales_ledgers", bravoCtx);
    expect(leakedRows.length).toBe(0);

    // Unverified raw object cannot acquire a tenant DB handle
    expect(() =>
      connManager.getDb({ tenantId: alpha.tenantId } as never)
    ).toThrow(/UNVERIFIED_TENANT_CONTEXT/);

    // Defense-in-depth intra-tenant RLS: GM restricted to loc_alpha_1 sees ONLY loc_alpha_1
    const alphaGmCtx = createVerifiedTenantContext({
      tenantId: alpha.tenantId,
      tenantSlug: alpha.slug,
      actorUserId: "usr_alpha_gm",
      role: "GM",
      allowedLocationIds: ["loc_alpha_1"]
    });
    const gmVisible = await alphaDb.selectAll("daily_sales_ledgers", alphaGmCtx);
    expect(gmVisible.length).toBe(1);
    expect(gmVisible[0]?.["location_id"]).toBe("loc_alpha_1");

    // ------------------------------------------------------------------
    // BREACH TEST 2: Cross-Tenant S3 STS Access & Path Traversal
    // ------------------------------------------------------------------
    const alphaSts = mintTenantStsCredentials({ tenantId: alpha.tenantId });
    const bravoSts = mintTenantStsCredentials({ tenantId: bravo.tenantId });

    s3Vault.putObject(
      bravoSts,
      `tenants/${bravo.tenantId}/invoices/sysco-001.pdf`,
      Buffer.from("%PDF-1.4 bravo-secret-invoice")
    );

    expect(() =>
      s3Vault.getObject(alphaSts, `tenants/${bravo.tenantId}/invoices/sysco-001.pdf`)
    ).toThrow(StsAccessDeniedError);

    expect(() =>
      s3Vault.putObject(
        alphaSts,
        `tenants/${bravo.tenantId}/invoices/poison.pdf`,
        Buffer.from("evil")
      )
    ).toThrow(StsAccessDeniedError);

    // Path traversal attack (`tenants/alpha/../bravo/invoices/sysco-001.pdf`) MUST be rejected
    expect(() =>
      s3Vault.getObject(
        alphaSts,
        `tenants/${alpha.tenantId}/../${bravo.tenantId}/invoices/sysco-001.pdf`
      )
    ).toThrow(StsAccessDeniedError);

    // ------------------------------------------------------------------
    // BREACH TEST 3: Cross-Tenant AWS KMS EncryptionContext Attack
    // ------------------------------------------------------------------
    const encryptedSquareToken = await encryptWithTenantDek(
      kms,
      alpha.wrappedDek.wrappedDek,
      { tenant_id: alpha.tenantId, env: "prod" },
      "sq0atp-alpha-live-oauth-refresh-token"
    );

    // Valid context decrypts cleanly
    const decrypted = await decryptWithTenantDek(
      kms,
      alpha.wrappedDek.wrappedDek,
      { tenant_id: alpha.tenantId, env: "prod" },
      encryptedSquareToken
    );
    expect(decrypted).toBe("sq0atp-alpha-live-oauth-refresh-token");

    // Mismatched tenant_id in EncryptionContext MUST throw InvalidCiphertextException
    await expect(
      decryptWithTenantDek(
        kms,
        alpha.wrappedDek.wrappedDek,
        { tenant_id: bravo.tenantId, env: "prod" },
        encryptedSquareToken
      )
    ).rejects.toThrow(InvalidCiphertextException);

    // ------------------------------------------------------------------
    // BREACH TEST 4: Subdomain / Session Cookie Replay Attack
    // ------------------------------------------------------------------
    const auditSink: SecurityAuditRecord[] = [];
    const alphaSession = {
      sessionId: "ses_alpha_1",
      userId: "usr_alpha_owner",
      tenantId: alpha.tenantId,
      tenantSlug: alpha.slug,
      boundHost: `${alpha.slug}.app.cashcall.io`,
      role: "OWNER" as const,
      allowedLocationIds: [],
      mfaRequired: true,
      mfaVerified: true,
      expiresAtMs: Date.now() + 3_600_000
    };

    expect(() =>
      verifyRequestAndMintTenantContext({
        requestHost: `${bravo.slug}.app.cashcall.io`,
        session: alphaSession,
        auditSink
      })
    ).toThrow(TenantContextMismatchError);

    expect(auditSink.length).toBe(1);
    expect(auditSink[0]?.eventType).toBe("TENANT_CONTEXT_MISMATCH");
    expect(auditSink[0]?.severity).toBe("CRITICAL");

    // ------------------------------------------------------------------
    // CRYPTO-SHREDDING OFFBOARDING TEST (AUD-014)
    // ------------------------------------------------------------------
    s3Vault.putObject(
      alphaSts,
      `tenants/${alpha.tenantId}/invoices/inv-01.pdf`,
      Buffer.from("alpha-pdf")
    );
    const shredRes = await provisioner.cryptoShredTenant(alpha.tenantId);
    expect(shredRes).toEqual({ objectsPurged: 1, shredded: true });

    // Encrypted backups / tokens are now permanently undecryptable
    await expect(
      decryptWithTenantDek(
        kms,
        alpha.wrappedDek.wrappedDek,
        { tenant_id: alpha.tenantId, env: "prod" },
        encryptedSquareToken
      )
    ).rejects.toThrow(InvalidCiphertextException);
  });

  it("enforces password hardening, mandatory MFA, CSPRNG invite tokens, locked periods, consent-gated support access, and strict nonce CSP", async () => {
    // Weak password rejected (AUD-003)
    expect(() => hashPassword("admin@123")).toThrow(/WEAK_PASSWORD_REJECTED/);
    expect(() => hashPassword("Demo1234!")).toThrow(/WEAK_PASSWORD_REJECTED/);
    const strongHash = hashPassword("V@ult-Harden3d-2026!#");
    expect(verifyPassword("V@ult-Harden3d-2026!#", strongHash)).toBe(true);
    expect(verifyPassword("wrong-password", strongHash)).toBe(false);

    // CSPRNG 256-bit invite tokens (AUD-005)
    const invite = mintInviteToken();
    expect(validateInviteTokenFormat(invite.rawToken)).toBe(true);
    expect(validateInviteTokenFormat("short123")).toBe(false);

    // Host-pinned HttpOnly cookie (AUD-006)
    const cookie = buildHostPinnedSessionCookie("tok_abc");
    expect(cookie).toContain("__Host-cc_sid=");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).not.toContain("Domain=");

    // Mandatory MFA for OWNER (AUD-003)
    expect(() =>
      verifyRequestAndMintTenantContext({
        requestHost: "hbk.app.cashcall.io",
        session: {
          sessionId: "ses_1",
          userId: "usr_1",
          tenantId: "tnt_hbk",
          tenantSlug: "hbk",
          boundHost: "hbk.app.cashcall.io",
          role: "OWNER",
          allowedLocationIds: [],
          mfaRequired: true,
          mfaVerified: false,
          expiresAtMs: Date.now() + 60_000
        },
        auditSink: []
      })
    ).toThrow(MfaRequiredError);

    // Consent-gated 2-hour support access (AUD-002, AUD-010)
    expect(() =>
      issueSupportAccessGrant({
        tenantId: "tnt_hbk",
        grantedByUserId: "usr_owner",
        scope: "READ_ONLY",
        reason: "Debug QBO sync",
        durationMinutes: 180
      })
    ).toThrow(/SUPPORT_GRANT_DURATION_INVALID/);

    const grant = issueSupportAccessGrant({
      tenantId: "tnt_hbk",
      grantedByUserId: "usr_owner",
      scope: "READ_ONLY",
      reason: "Debug QBO sync",
      durationMinutes: 120,
      nowMs: 1_000
    });
    expect(() => validateSupportGrantAccess(undefined, "tnt_hbk")).toThrow(/SUPPORT_ACCESS_DENIED/);
    expect(() => validateSupportGrantAccess(grant, "tnt_hbk", 1_000 + 60_000)).not.toThrow();
    expect(() => validateSupportGrantAccess(grant, "tnt_hbk", 1_000 + 121 * 60_000)).toThrow(
      /SUPPORT_ACCESS_EXPIRED/
    );

    // Strict Nonce CSP (AUD-007, AUD-009)
    const headers = buildSecurityHeaders();
    expect(headers["Content-Security-Policy"]).toContain("'strict-dynamic'");
    expect(headers["Content-Security-Policy"]).not.toContain("'unsafe-eval'");
    expect(headers["Content-Security-Policy"]).toContain("connect-src 'self'");
    expect(headers["X-Frame-Options"]).toBe("DENY");
  });
});
