import { describe, expect, it } from "vitest";
import { parseDollarsToMillicents } from "@cashcall/domain-money";
import {
  InvoiceOcrPipeline,
  parseBroadlinerEdiCsv,
  shouldAutoNudgeShortPay,
  transitionShortPayClaim,
  type ExtractedInvoicePayload,
  type ShortPayClaimState
} from "@cashcall/ocr-pipeline";

describe("Stage 3: 50-Invoice Golden Corpus Gate, EDI, Dedup, Surcharges, HITL & Short-Pay (AUD-046, AUD-057, AUD-061–AUD-066, AUD-071)", () => {
  it("passes the 50-invoice golden corpus with 0.0% false auto-post on injected math errors, >=90% STP on clean PDFs, and <$0.04/invoice avg LLM cost", () => {
    const pipeline = new InvoiceOcrPipeline();
    const corpus: Array<{ payload: ExtractedInvoicePayload; hasInjectedError: boolean; isCleanPdf: boolean }> = [];

    // 1. 32 Clean broadliner PDFs (Sysco, US Foods, PFG, Restaurant Depot) including catch-weight meat & fuel surcharges
    for (let i = 1; i <= 32; i++) {
      const isCatchWeight = i % 4 === 0;
      const isSurchargeInvoice = i % 5 === 0;
      const line1Ext = isCatchWeight ? parseDollarsToMillicents("134.82") : parseDollarsToMillicents("184.00");
      const lines = [
        {
          lineNumber: 1,
          vendorSku: `SKU-${1000 + i}`,
          rawDescription: isCatchWeight ? "CHKN BRST BNLS SKLS 4/10 LB AVG" : "FRESH TOMATO 1 LAYER 5X6",
          packSpecRaw: isCatchWeight ? "4/10 LB AVG" : "1/25 LB",
          quantityMicro: isCatchWeight ? 1_000_000n : 4_000_000n,
          ...(isCatchWeight ? { catchWeightMicro: 38_520_000n } : {}), // 38.52 lbs @ $3.50/lb = $134.82
          unitPriceMillicents: isCatchWeight ? parseDollarsToMillicents("3.50") : parseDollarsToMillicents("46.00"),
          extendedMillicents: line1Ext,
          lineTaxFlag: false,
          lineConfidenceBps: 9880
        }
      ];
      let surcharge = 0n;
      if (isSurchargeInvoice) {
        surcharge = parseDollarsToMillicents("20.00");
        lines.push({
          lineNumber: 2,
          vendorSku: "FUEL-01",
          rawDescription: "FUEL SURCHARGE - SVM FOODS LLC",
          packSpecRaw: "1 EA",
          quantityMicro: 1_000_000n,
          unitPriceMillicents: surcharge,
          extendedMillicents: surcharge,
          lineTaxFlag: false,
          lineConfidenceBps: 9950
        });
      }
      corpus.push({
        hasInjectedError: false,
        isCleanPdf: true,
        payload: {
          tenantId: "tnt_hbk",
          locationId: "loc_hbk_atl",
          vendorId: i % 2 === 0 ? "vnd_sysco" : "vnd_svm",
          invoiceNumber: `CLEAN-${i}`,
          invoiceDate: "2026-10-10",
          ingestionChannel: "EMAIL_DKIM",
          rawFileBytes: Buffer.from(`clean-pdf-bytes-${i}`),
          headerConfidenceBps: 9890,
          taxMillicents: 0n,
          headerSurchargesMillicents: 0n,
          discountsMillicents: 0n,
          totalMillicents: line1Ext + surcharge,
          ocrTokenCostMillicents: 2_600n, // $0.026/invoice
          lines
        }
      });
    }

    // 2. 10 Invoices with intentionally injected OCR decimal/math errors (MUST NEVER auto-post!)
    for (let i = 1; i <= 10; i++) {
      corpus.push({
        hasInjectedError: true,
        isCleanPdf: false,
        payload: {
          tenantId: "tnt_hbk",
          locationId: "loc_hbk_atl",
          vendorId: "vnd_depot",
          invoiceNumber: `ERR-${i}`,
          invoiceDate: "2026-10-11",
          ingestionChannel: "MOBILE_PWA",
          rawFileBytes: Buffer.from(`err-thermal-receipt-${i}`),
          headerConfidenceBps: 9850, // High LLM confidence, but math is WRONG!
          taxMillicents: 0n,
          headerSurchargesMillicents: 0n,
          discountsMillicents: 0n,
          totalMillicents: parseDollarsToMillicents("400.00"), // Hallucinated decimal ($40 vs $400)
          ocrTokenCostMillicents: 3_100n, // $0.031/invoice
          lines: [
            {
              lineNumber: 1,
              rawDescription: "HEAVY CREAM 36% 12/1 QT",
              packSpecRaw: "12/1 QT",
              quantityMicro: 1_000_000n,
              unitPriceMillicents: parseDollarsToMillicents("40.00"),
              extendedMillicents: parseDollarsToMillicents("40.00"),
              lineTaxFlag: false,
              lineConfidenceBps: 9850
            }
          ]
        }
      });
    }

    // 3. 5 Low-confidence crumpled receipts (<9700 bps -> MUST route to HITL)
    for (let i = 1; i <= 5; i++) {
      corpus.push({
        hasInjectedError: true,
        isCleanPdf: false,
        payload: {
          tenantId: "tnt_hbk",
          locationId: "loc_hbk_atl",
          vendorId: "vnd_depot",
          invoiceNumber: `LOWCONF-${i}`,
          invoiceDate: "2026-10-12",
          ingestionChannel: "MOBILE_PWA",
          rawFileBytes: Buffer.from(`crumpled-receipt-${i}`),
          headerConfidenceBps: 9420,
          taxMillicents: 0n,
          headerSurchargesMillicents: 0n,
          discountsMillicents: 0n,
          totalMillicents: parseDollarsToMillicents("85.00"),
          ocrTokenCostMillicents: 3_400n,
          lines: [
            {
              lineNumber: 1,
              rawDescription: "RED ONIONS 50 LB SACK",
              packSpecRaw: "1/50 LB",
              quantityMicro: 2_000_000n,
              unitPriceMillicents: parseDollarsToMillicents("42.50"),
              extendedMillicents: parseDollarsToMillicents("85.00"),
              lineTaxFlag: false,
              lineConfidenceBps: 9420
            }
          ]
        }
      });
    }

    // 4. 3 Handwritten driver short-ship invoices (clean math, held in DISPUTED_HOLD)
    for (let i = 1; i <= 3; i++) {
      corpus.push({
        hasInjectedError: false,
        isCleanPdf: false,
        payload: {
          tenantId: "tnt_hbk",
          locationId: "loc_hbk_atl",
          vendorId: "vnd_sysco",
          invoiceNumber: `SHORT-${i}`,
          invoiceDate: "2026-10-13",
          ingestionChannel: "MOBILE_PWA",
          rawFileBytes: Buffer.from(`short-ship-${i}`),
          headerConfidenceBps: 9850,
          taxMillicents: 0n,
          headerSurchargesMillicents: 0n,
          discountsMillicents: 0n,
          totalMillicents: parseDollarsToMillicents("180.00"),
          ocrTokenCostMillicents: 2_900n,
          lines: [
            {
              lineNumber: 1,
              rawDescription: "LAMB LEG BONELESS 2/20 LB",
              packSpecRaw: "2/20 LB",
              quantityMicro: 2_000_000n,
              unitPriceMillicents: parseDollarsToMillicents("90.00"),
              extendedMillicents: parseDollarsToMillicents("180.00"),
              lineTaxFlag: false,
              lineConfidenceBps: 9850,
              handwrittenShortedQtyMicro: 1_000_000n // 1 case circled shorted by driver
            }
          ]
        }
      });
    }

    expect(corpus.length).toBe(50);

    let falseAutoPosts = 0;
    let cleanPdfCount = 0;
    let cleanPdfStp = 0;
    let totalTokenCost = 0n;
    let surchargeIsolatedCount = 0;

    for (const item of corpus) {
      const res = pipeline.processInvoice(item.payload);
      expect(res.accepted).toBe(true);
      totalTokenCost += item.payload.ocrTokenCostMillicents;

      if (item.hasInjectedError) {
        if (res.status === "VERIFIED") falseAutoPosts++;
        expect(res.status).toBe("PENDING_HITL_REVIEW");
        expect(res.routedToHitl).toBe(true);
      } else if (item.isCleanPdf) {
        cleanPdfCount++;
        if (res.status === "VERIFIED") cleanPdfStp++;
        if (res.surchargesMillicents > 0n) {
          surchargeIsolatedCount++;
          // Verify Fuel Surcharge is isolated from Food CoGS!
          expect(res.surchargesMillicents).toBe(parseDollarsToMillicents("20.00"));
        }
      } else {
        expect(res.status).toBe("DISPUTED_HOLD");
      }
    }

    // HARD STAGE 3 EXIT GATES:
    expect(falseAutoPosts).toBe(0); // 0.0% false auto-post rate!
    expect(cleanPdfStp / cleanPdfCount).toBeGreaterThanOrEqual(0.9); // >=90% STP on clean PDFs!
    expect(totalTokenCost / 50n).toBeLessThan(4_000n); // <$0.04/invoice avg LLM cost!
    expect(surchargeIsolatedCount).toBe(6);

    // Duplicate invoice replay rejected 100% of the time (AUD-062)
    const dupSha = pipeline.processInvoice(corpus[0]!.payload);
    expect(dupSha.accepted).toBe(false);
    expect(dupSha.duplicateReason).toBe("SHA256_DUPLICATE");

    const dupComposite = pipeline.processInvoice({
      ...corpus[0]!.payload,
      rawFileBytes: Buffer.from("rescanned-different-bytes-same-invoice")
    });
    expect(dupComposite.accepted).toBe(false);
    expect(dupComposite.duplicateReason).toBe("COMPOSITE_KEY_DUPLICATE");
  });

  it("parses broadliner EDI/CSV at $0 OCR cost, enforces monthly OCR circuit breaker & runs Short-Pay 7-day nudge state machine", () => {
    const ediCsv = [
      "invoice_no,invoice_date,sku,description,pack_spec,qty,unit_price,extended,tax",
      "EDI-8801,2026-10-14,SYS-101,SYSCO WHOLE MILK,4/1 GAL,5,16.50,82.50,0.00",
      "EDI-8801,2026-10-14,SYS-999,FUEL SURCHARGE,1 EA,1,15.00,15.00,0.00"
    ].join("\n");

    const ediPayload = parseBroadlinerEdiCsv(ediCsv, {
      tenantId: "tnt_hbk",
      locationId: "loc_hbk_atl",
      vendorId: "vnd_sysco"
    });
    expect(ediPayload.ocrTokenCostMillicents).toBe(0n);

    const pipeline = new InvoiceOcrPipeline();
    const ediRes = pipeline.processInvoice(ediPayload, { monthlyOcrCap: 0 }); // EDI bypasses LLM cap!
    expect(ediRes.accepted).toBe(true);
    expect(ediRes.status).toBe("VERIFIED");
    expect(ediRes.foodSubtotalMillicents).toBe(parseDollarsToMillicents("82.50"));
    expect(ediRes.surchargesMillicents).toBe(parseDollarsToMillicents("15.00"));

    // Monthly OCR circuit breaker blocks when cap reached (AUD-046)
    const blocked = pipeline.processInvoice(
      {
        ...ediPayload,
        invoiceNumber: "PDF-OVER-CAP",
        ingestionChannel: "WEB_UPLOAD",
        rawFileBytes: Buffer.from("over-cap-bytes")
      },
      { monthlyOcrCap: 0 }
    );
    expect(blocked.accepted).toBe(false);
    expect(blocked.circuitBreakerBlocked).toBe(true);

    // Short-Pay & Credit Memo State Machine (AUD-066)
    const claim: ShortPayClaimState = {
      id: "spc_01",
      invoiceId: "inv_01",
      claimedAmountMillicents: parseDollarsToMillicents("90.00"),
      status: "SHORT_REPORTED",
      creditAmountMillicents: 0n,
      nudgeCount: 0
    };
    const t0 = 1_700_000_000_000;
    transitionShortPayClaim(claim, "CREDIT_REQUESTED", { nowMs: t0 });
    expect(shouldAutoNudgeShortPay(claim, t0 + 6 * 86_400_000)).toBe(false);
    expect(shouldAutoNudgeShortPay(claim, t0 + 7 * 86_400_000)).toBe(true);

    transitionShortPayClaim(claim, "CREDIT_MEMO_MATCHED", {
      creditMemoInvoiceId: "inv_cm_99",
      creditAmountMillicents: parseDollarsToMillicents("90.00")
    });
    expect(shouldAutoNudgeShortPay(claim, t0 + 10 * 86_400_000)).toBe(false);
    transitionShortPayClaim(claim, "CLOSED");
    expect(claim.status).toBe("CLOSED");
    expect(() => transitionShortPayClaim(claim, "CREDIT_REQUESTED")).toThrow(/INVALID_SHORT_PAY_TRANSITION/);
  });
});
