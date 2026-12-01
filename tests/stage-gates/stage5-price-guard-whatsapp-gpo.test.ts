import { describe, expect, it } from "vitest";
import { parseDollarsToMillicents } from "@cashcall/domain-money";
import {
  InteractiveWhatsAppEngine,
  buildSmartOrderLine,
  calculateGpoQuarterlyRebate,
  computeKAnonymousRegionalBenchmark,
  computeTwilioSignature,
  evaluatePriceGuard,
  isInLocalMorningBriefWindow
} from "@cashcall/integrations";

describe("Stage 5: Market Price Guard, K-Anonymity (k>=5), Interactive 7am WhatsApp, GPO & Smart Ordering", () => {
  it("enforces hard k>=5 K-Anonymity privacy invariant on regional peer benchmarks (AUD-069)", () => {
    const fourTenants = [
      { tenantId: "t1", regionCode: "US-SE", canonicalSkuId: "sku_heavy_cream", normalizedUnitCostMillicents: parseDollarsToMillicents("14.00") },
      { tenantId: "t2", regionCode: "US-SE", canonicalSkuId: "sku_heavy_cream", normalizedUnitCostMillicents: parseDollarsToMillicents("14.20") },
      { tenantId: "t3", regionCode: "US-SE", canonicalSkuId: "sku_heavy_cream", normalizedUnitCostMillicents: parseDollarsToMillicents("14.10") },
      { tenantId: "t4", regionCode: "US-SE", canonicalSkuId: "sku_heavy_cream", normalizedUnitCostMillicents: parseDollarsToMillicents("14.30") }
    ];
    // 4 tenants MUST return INSUFFICIENT_PEER_SAMPLE (even if t1 has duplicate observations!)
    const blocked = computeKAnonymousRegionalBenchmark(
      [...fourTenants, fourTenants[0]!],
      "US-SE",
      "sku_heavy_cream"
    );
    expect(blocked).toEqual({
      ok: false,
      code: "INSUFFICIENT_PEER_SAMPLE",
      contributingTenants: 4
    });

    // Adding the 5th independent tenant unlocks regional peer benchmark
    const unlocked = computeKAnonymousRegionalBenchmark(
      [
        ...fourTenants,
        { tenantId: "t5", regionCode: "US-SE", canonicalSkuId: "sku_heavy_cream", normalizedUnitCostMillicents: parseDollarsToMillicents("14.40") }
      ],
      "US-SE",
      "sku_heavy_cream"
    );
    expect(unlocked.ok).toBe(true);
    if (unlocked.ok) {
      expect(unlocked.contributingTenants).toBe(5);
      expect(unlocked.p50UnitMillicents).toBe(parseDollarsToMillicents("14.20"));
    }

    // Separate Vendor Creep (+14% above flat SE peers) from Macro Inflation
    const creepEval = evaluatePriceGuard({
      currentUnitCostMillicents: parseDollarsToMillicents("16.20"),
      trailing90dUnitCostsMillicents: [parseDollarsToMillicents("14.20"), parseDollarsToMillicents("14.10"), parseDollarsToMillicents("14.30")],
      estimatedWeeklyBaseQtyMicro: 20_000_000n, // 20 gal/wk -> $40/wk impact
      peerBenchmark: unlocked
    });
    expect(creepEval.shouldAlert).toBe(true);
    expect(creepEval.inflationClassification).toBe("LIKELY_VENDOR_CREEP");

    // Suppress trivial penny-spice spikes below $25/wk minimum impact floor (AUD-096)
    const suppressed = evaluatePriceGuard({
      currentUnitCostMillicents: parseDollarsToMillicents("1.10"),
      trailing90dUnitCostsMillicents: [parseDollarsToMillicents("1.00")],
      estimatedWeeklyBaseQtyMicro: 5_000_000n // $0.50/wk impact < $25/wk floor
    });
    expect(suppressed.shouldAlert).toBe(false);
  });

  it("validates Twilio X-Twilio-Signature, deduplicates replays, schedules 3 US timezones & executes Reply 1 / Reply 2 (AUD-031, AUD-070, AUD-076)", () => {
    const authToken = "twilio_test_secret_token_999";
    const webhookUrl = "https://hbk.app.cashcall.io/api/webhooks/twilio-whatsapp";
    const engine = new InteractiveWhatsAppEngine();

    const brief = engine.registerMorningBriefSession({
      phoneE164: "+14045550199",
      disputeActionPayload: {
        restaurantName: "HBK Atlanta",
        vendorName: "Sysco Allentown",
        vendorRepEmail: "rep@sysco.example.com",
        ownerEmail: "owner@hbkgroup.example.com",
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
    expect(brief).toContain("Reply 1");
    expect(brief).toContain("Reply 2");

    // Bad signature rejected with HTTP 401
    const reply1Body = { MessageSid: "SM_001", From: "+14045550199", Body: "1" };
    const badRes = engine.handleInboundWebhook({
      authToken,
      webhookUrl,
      signatureHeader: "invalid-sig",
      body: reply1Body
    });
    expect(badRes.statusCode).toBe(401);

    // Valid Reply "1" triggers 1-Click Vendor Dispute email (owner CC'd + cropped invoice)
    const sig1 = computeTwilioSignature(authToken, webhookUrl, reply1Body);
    const res1 = engine.handleInboundWebhook({
      authToken,
      webhookUrl,
      signatureHeader: sig1,
      body: reply1Body
    });
    expect(res1.statusCode).toBe(200);
    expect(res1.disputeEmailTriggered?.to).toBe("rep@sysco.example.com");
    expect(res1.disputeEmailTriggered?.cc).toContain("owner@hbkgroup.example.com");
    expect(res1.disputeEmailTriggered?.attachmentKey).toContain("sys-44219-l1.png");

    // Duplicate webhook replay idempotently ignored
    const dup1 = engine.handleInboundWebhook({
      authToken,
      webhookUrl,
      signatureHeader: sig1,
      body: reply1Body
    });
    expect(dup1.statusCode).toBe(200);
    expect(dup1.duplicate).toBe(true);

    // Valid Reply "2" returns shift-by-shift overtime breakdown
    const reply2Body = { MessageSid: "SM_002", From: "+14045550199", Body: "2" };
    const sig2 = computeTwilioSignature(authToken, webhookUrl, reply2Body);
    const res2 = engine.handleInboundWebhook({
      authToken,
      webhookUrl,
      signatureHeader: sig2,
      body: reply2Body
    });
    expect(res2.statusCode).toBe(200);
    expect(res2.replyText).toContain("Line Cook A");

    // Timezone-aware 07:00 local batch scheduling (NY vs Chicago vs LA on Oct 13 EDT/CDT/PDT)
    expect(isInLocalMorningBriefWindow(new Date("2026-10-13T11:05:00Z"), "America/New_York")).toBe(true);
    expect(isInLocalMorningBriefWindow(new Date("2026-10-13T11:05:00Z"), "America/Chicago")).toBe(false);
    expect(isInLocalMorningBriefWindow(new Date("2026-10-13T12:05:00Z"), "America/Chicago")).toBe(true);
    expect(isInLocalMorningBriefWindow(new Date("2026-10-13T14:05:00Z"), "America/Los_Angeles")).toBe(true);
  });

  it("computes Day-1 Dining Alliance GPO rebates & Par-Based Smart Order Guide savings (AUD-029, AUD-030, AUD-079, AUD-080)", () => {
    const gpo = calculateGpoQuarterlyRebate({
      eligibleSpendMillicents: parseDollarsToMillicents("90000.00")
    });
    expect(gpo.operatorRebateMillicents).toBe(parseDollarsToMillicents("1800.00")); // 2.0%
    expect(gpo.platformRevShareMillicents).toBe(parseDollarsToMillicents("450.00")); // 0.5%

    const orderLine = buildSmartOrderLine({
      canonicalSkuId: "sku_tomato_5x6",
      parLevelMicro: 10_000_000n,
      onHandMicro: 3_000_000n, // Need 7 cases
      currentVendorId: "vnd_sysco",
      quotes: [
        { vendorId: "vnd_sysco", vendorName: "Sysco", unitCostMillicents: parseDollarsToMillicents("43.95") },
        { vendorId: "vnd_pfg", vendorName: "PFG", unitCostMillicents: parseDollarsToMillicents("31.95") },
        { vendorId: "vnd_usfoods", vendorName: "US Foods", unitCostMillicents: parseDollarsToMillicents("36.50") }
      ]
    });
    expect(orderLine.suggestedOrderMicro).toBe(7_000_000n);
    expect(orderLine.bestQuote.vendorId).toBe("vnd_pfg");
    expect(orderLine.estimatedSavingsMillicents).toBe(parseDollarsToMillicents("84.00")); // 7 * $12.00
  });
});
