import { performance } from "node:perf_hooks";
import { describe, expect, it } from "vitest";
import { parseDollarsToMillicents, parsePackSpec } from "@cashcall/domain-money";
import { computeTrueNetSales } from "@cashcall/domain-accounting";
import { InvoiceOcrPipeline, type ExtractedInvoicePayload } from "@cashcall/ocr-pipeline";
import {
  EnvelopeKmsProvider,
  InvalidCiphertextException,
  decryptWithTenantDek,
  encryptWithTenantDek
} from "@cashcall/security-vault";
import {
  AccountingLedgerSyncClient,
  PerTenantConcurrencyScheduler,
  buildDailySalesJournalEntry
} from "@cashcall/integrations";
import {
  classifyPath,
  isEmailAllowlistedForAdmin,
  signSession,
  verifySession
} from "../../apps/web/src/lib/auth-core";

describe("Beta & High-Load Stress Testing Suite + Super-Admin RBAC Proof", () => {
  it("processes a 200-invoice multi-broadliner burst (Sysco/US Foods/Depot/Costco) with 0.0% false auto-post & 100% SHA-256 dedup", () => {
    const t0 = performance.now();
    const pipeline = new InvoiceOcrPipeline();
    const vendors = ["vnd_sysco", "vnd_usfoods", "vnd_depot", "vnd_costco"] as const;
    const packs = ["4/10 LB", "6/#10 CAN", "1/40 LB AVG", "24/12 OZ"] as const;

    let autoVerified = 0;
    let quarantined = 0;
    let duplicatesBlocked = 0;
    let falseAutoPosts = 0;

    for (let i = 0; i < 200; i++) {
      const isDuplicate = i >= 190; // Last 10 are exact SHA-256 replays of invoices 0..9
      const isMathCorrupted = !isDuplicate && i % 10 === 0; // 19 invoices with injected OCR math drift > $0.02
      const sourceIdx = isDuplicate ? i - 190 : i;
      const vendorId = vendors[sourceIdx % vendors.length]!;
      const packRaw = packs[sourceIdx % packs.length]!;

      const parsedPack = parsePackSpec(packRaw);
      expect(parsedPack.ok).toBe(true);

      const line1Ext = parseDollarsToMillicents("142.00");
      const surcharge = parseDollarsToMillicents("18.50");
      const exactTotal = line1Ext + surcharge;
      const declaredTotal = isMathCorrupted
        ? exactTotal + parseDollarsToMillicents("12.35")
        : exactTotal;

      const payload: ExtractedInvoicePayload = {
        tenantId: "tnt_stress",
        locationId: `loc_${sourceIdx % 6}`,
        vendorId,
        invoiceNumber: `BURST-${10000 + sourceIdx}`,
        invoiceDate: "2026-12-01",
        ingestionChannel: "EMAIL_DKIM",
        rawFileBytes: Buffer.from(`PDF-RAW-INVOICE-${vendorId}-${sourceIdx}`, "utf8"),
        headerConfidenceBps: 9850,
        taxMillicents: 0n,
        headerSurchargesMillicents: 0n,
        discountsMillicents: 0n,
        totalMillicents: declaredTotal,
        ocrTokenCostMillicents: 2_600n,
        lines: [
          {
            lineNumber: 1,
            vendorSku: `SKU-${sourceIdx}`,
            rawDescription: "CHKN BRST BNLS SKLS",
            packSpecRaw: packRaw,
            quantityMicro: 1_000_000n,
            unitPriceMillicents: line1Ext,
            extendedMillicents: line1Ext,
            lineTaxFlag: false,
            lineConfidenceBps: 9890
          },
          {
            lineNumber: 2,
            vendorSku: "FUEL-01",
            rawDescription: "FUEL SURCHARGE - BROADLINER",
            packSpecRaw: "1 EA",
            quantityMicro: 1_000_000n,
            unitPriceMillicents: surcharge,
            extendedMillicents: surcharge,
            lineTaxFlag: false,
            lineConfidenceBps: 9950
          }
        ]
      };

      const res = pipeline.processInvoice(payload);
      if (!res.accepted) {
        duplicatesBlocked++;
      } else if (res.status === "VERIFIED") {
        autoVerified++;
        if (isMathCorrupted) falseAutoPosts++;
        expect(res.surchargesMillicents).toBe(surcharge);
      } else {
        quarantined++;
      }
    }

    const elapsedMs = performance.now() - t0;
    expect(duplicatesBlocked).toBe(10);
    expect(falseAutoPosts).toBe(0);
    expect(quarantined).toBe(19);
    expect(autoVerified).toBe(171);
    expect(elapsedMs).toBeLessThan(2000);
  });

  it("aggregates 60,000 multi-location BigInt sales rows with zero 1,000-row truncation and 0-millicent drift", () => {
    const t0 = performance.now();
    let totalNetMillicents = 0n;
    const perStore = new Map<string, bigint>();
    const stores = ["loc_atl", "loc_frs", "loc_isl", "loc_law", "loc_roy", "loc_tpa"];

    for (let i = 0; i < 60_000; i++) {
      const store = stores[i % stores.length]!;
      const sales = computeTrueNetSales({
        locationId: store,
        businessDate: "2026-12-01",
        rawPosGrossMillicents: parseDollarsToMillicents("107.50"),
        rawPosGrossIncludesTax: true,
        discountsMillicents: parseDollarsToMillicents("4.00"),
        compsMillicents: parseDollarsToMillicents("1.00"),
        refundsMillicents: parseDollarsToMillicents("0.50"),
        salesTaxMillicents: parseDollarsToMillicents("7.50"),
        tipsLiabilityMillicents: parseDollarsToMillicents("12.00"),
        giftCardLoadsMillicents: parseDollarsToMillicents("5.00"),
        deliveryGrossMillicents: parseDollarsToMillicents("25.00"),
        deliveryCommMillicents: parseDollarsToMillicents("5.00"),
        deliveryPromoMillicents: parseDollarsToMillicents("1.50")
      });
      // Exact expected per row: (107.50 - 7.50 - 4 - 1 - 0.50) + (25 - 5 - 1.50) = 94.50 + 18.50 = $113.00 = 11,300,000 millicents
      totalNetMillicents += sales.trueNetSalesMillicents;
      perStore.set(store, (perStore.get(store) ?? 0n) + sales.trueNetSalesMillicents);
    }

    const elapsedMs = performance.now() - t0;
    expect(totalNetMillicents).toBe(60_000n * 11_300_000n);
    for (const store of stores) {
      expect(perStore.get(store)).toBe(10_000n * 11_300_000n);
    }
    expect(elapsedMs).toBeLessThan(2500);
  });

  it("benchmarks 1,000 per-tenant AWS KMS envelope encrypt/decrypt cycles and blocks tampered or cross-tenant ciphertexts", async () => {
    const kms = new EnvelopeKmsProvider();
    const ctxA = { tenant_id: "tnt_alpha", env: "prod" as const };
    const ctxB = { tenant_id: "tnt_beta", env: "prod" as const };
    const { wrapped } = await kms.generateDataKey(ctxA);

    const t0 = performance.now();
    let lastCipher = await encryptWithTenantDek(kms, wrapped.wrappedDek, ctxA, '{"token":"init"}');
    for (let i = 0; i < 1000; i++) {
      const secret = JSON.stringify({ refreshToken: `qbo_rt_${i}`, tenant: "tnt_alpha" });
      lastCipher = await encryptWithTenantDek(kms, wrapped.wrappedDek, ctxA, secret);
      const plain = await decryptWithTenantDek(kms, wrapped.wrappedDek, ctxA, lastCipher);
      expect(plain).toBe(secret);
    }
    const elapsedMs = performance.now() - t0;
    expect(elapsedMs).toBeLessThan(3000);

    // Cross-tenant EncryptionContext mismatch MUST throw InvalidCiphertextException
    await expect(
      decryptWithTenantDek(kms, wrapped.wrappedDek, ctxB, lastCipher)
    ).rejects.toThrow(InvalidCiphertextException);
    // Tampered ciphertext auth tag MUST throw
    const tamperedBytes = Buffer.from(lastCipher.ciphertext);
    tamperedBytes[0] = (tamperedBytes[0] ?? 0) ^ 0xff;
    await expect(
      decryptWithTenantDek(kms, wrapped.wrappedDek, ctxA, { ...lastCipher, ciphertext: tamperedBytes })
    ).rejects.toThrow();
  });

  it("handles 3x duplicate QBO retry chaos and shields 50 standard tenants' 6:00 AM digests from a 500-PDF Whale", () => {
    const qbo = new AccountingLedgerSyncClient();
    const je = buildDailySalesJournalEntry({
      locationId: "loc_hbk_atl",
      businessDate: "2026-12-01",
      cashTenderMillicents: parseDollarsToMillicents("900.00"),
      cardTenderMillicents: parseDollarsToMillicents("5220.00"),
      deliveryNetPayoutMillicents: parseDollarsToMillicents("1500.00"),
      deliveryCommissionsMillicents: parseDollarsToMillicents("500.00"),
      posNetSalesMillicents: parseDollarsToMillicents("5000.00"),
      deliveryGrossSalesMillicents: parseDollarsToMillicents("2000.00"),
      salesTaxLiabilityMillicents: parseDollarsToMillicents("420.00"),
      tipsLiabilityMillicents: parseDollarsToMillicents("500.00"),
      giftCardLoadsLiabilityMillicents: parseDollarsToMillicents("200.00")
    });
    expect(qbo.syncJournalEntry(je).created).toBe(true);
    expect(qbo.syncJournalEntry(je).created).toBe(false);
    expect(qbo.syncJournalEntry(je).created).toBe(false);
    const tb = qbo.getTrialBalance();
    expect(tb.balanced).toBe(true);
    expect(tb.totalDebitsMillicents).toBe(tb.totalCreditsMillicents);

    // 500-PDF Whale vs 50 Standard Tenants 6:00 AM digest burst
    const scheduler = new PerTenantConcurrencyScheduler(5);
    for (let i = 0; i < 500; i++) {
      scheduler.enqueue({ jobId: `whale_${i}`, tenantId: "tnt_whale", jobType: "OCR_INVOICE" });
    }
    for (let t = 0; t < 50; t++) {
      scheduler.enqueue({ jobId: `digest_${t}`, tenantId: `tnt_std_${t}`, jobType: "WHATSAPP_BRIEF" });
    }
    const tick = scheduler.runFairTick();
    expect(tick.filter((j) => j.jobType === "WHATSAPP_BRIEF").length).toBe(50);
    expect(tick.filter((j) => j.tenantId === "tnt_whale").length).toBe(5);
  });

  it("enforces 3-layer Super-Admin path classification, email allowlist strictness, and HMAC session tamper rejection", async () => {
    // Hostile admin paths MUST all classify as admin-page or admin-api (never public!)
    expect(classifyPath("/admin")).toBe("admin-page");
    expect(classifyPath("/admin/")).toBe("admin-page");
    expect(classifyPath("/admin/users")).toBe("admin-page");
    expect(classifyPath("/login/../admin")).toBe("admin-page");
    expect(classifyPath("/%61dmin")).toBe("admin-page");
    expect(classifyPath("/api/admin/overview")).toBe("admin-api");
    expect(classifyPath("/api/admin/invites")).toBe("admin-api");
    expect(classifyPath("//api/admin/users")).toBe("admin-api");
    expect(classifyPath("/API/ADMIN/subscriptions")).toBe("admin-api");

    // Public media audio/image files + strict CSPRNG invite redemption paths MUST be accessible
    expect(classifyPath("/cashcall-explainer-vo.m4a")).toBe("public");
    expect(classifyPath("/cashcall-explainer-thumb.jpg")).toBe("public");
    expect(classifyPath("/api/trial-requests")).toBe("public");
    expect(classifyPath("/api/invites/redeem")).toBe("public");
    expect(classifyPath("/api/admin/trial-requests")).toBe("admin-api");
    expect(classifyPath("/invite/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")).toBe("public");
    // Short/guessable or traversal invite tokens MUST be rejected from public access!
    expect(classifyPath("/invite/short")).toBe("protected-page");
    expect(classifyPath("/invite/../admin")).toBe("admin-page");

    // Zero-sales empty-state guard for minute-1 trial tenants (zero NaN / zero-division)
    const emptySales = computeTrueNetSales({
      locationId: "loc_new_trial_1",
      businessDate: "2026-12-02",
      rawPosGrossMillicents: 0n,
      rawPosGrossIncludesTax: false,
      discountsMillicents: 0n,
      compsMillicents: 0n,
      refundsMillicents: 0n,
      salesTaxMillicents: 0n,
      tipsLiabilityMillicents: 0n,
      giftCardLoadsMillicents: 0n,
      deliveryGrossMillicents: 0n,
      deliveryCommMillicents: 0n,
      deliveryPromoMillicents: 0n
    });
    expect(emptySales.trueNetSalesMillicents).toBe(0n);

    // Strict allowlist check blocks spoofing & empty lists
    const allow = "founder@cashcall.io, ops@cashcall.io";
    expect(isEmailAllowlistedForAdmin("FOUNDER@cashcall.io", allow)).toBe(true);
    expect(isEmailAllowlistedForAdmin("attacker@evil.com", allow)).toBe(false);
    expect(isEmailAllowlistedForAdmin("founder@cashcall.io.evil.com", allow)).toBe(false);
    expect(isEmailAllowlistedForAdmin("founder@cashcall.io", "")).toBe(false);

    // Signed non-admin session MUST NOT carry isSuperAdmin = true
    const secret = "test-super-secret-signing-key-at-least-32-chars!!";
    const nonAdminToken = await signSession(
      {
        sid: "ses_1234567890abcdef",
        uid: "usr_owner_1",
        email: "owner@restaurant.com",
        role: "OWNER",
        tenantId: "tnt_1",
        tenantSlug: "store1",
        locations: [],
        exp: Math.floor(Date.now() / 1000) + 3600
      },
      secret
    );
    const verifiedNonAdmin = await verifySession(nonAdminToken, secret);
    expect(verifiedNonAdmin?.isSuperAdmin).toBeUndefined();

    // Tampering with payload to inject isSuperAdmin:true MUST fail HMAC verification
    const parts = nonAdminToken.split(".");
    const tamperedPayload = Buffer.from(
      JSON.stringify({
        sid: "ses_1234567890abcdef",
        uid: "usr_owner_1",
        email: "founder@cashcall.io",
        role: "OWNER",
        tenantId: "tnt_1",
        tenantSlug: "store1",
        locations: [],
        isSuperAdmin: true,
        exp: Math.floor(Date.now() / 1000) + 3600
      })
    ).toString("base64url");
    const forgedToken = `${parts[0]}.${tamperedPayload}.${parts[2]}`;
    expect(await verifySession(forgedToken, secret)).toBeNull();
  });
});
