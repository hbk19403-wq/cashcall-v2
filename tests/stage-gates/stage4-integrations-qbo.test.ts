import { describe, expect, it } from "vitest";
import { parseDollarsToMillicents } from "@cashcall/domain-money";
import {
  AccountingLedgerSyncClient,
  OAUTH_PROVIDER_CONFIGS,
  ServiceWindowWebhookCoalescer,
  buildDailySalesJournalEntry,
  normalizeMaghilDailySales,
  parseAdpPayrollRegisterCsv,
  parseToastDailySummaryEmail,
  parseToastSftpSalesCsv,
  runPlgOverchargeAudit
} from "@cashcall/integrations";

describe("Stage 4: Certified POS, Payroll, 2-Way QBO/Xero Double-Entry Sync & PLG Audit", () => {
  it("syncs 30 days multi-tender POS/3PD sales + 25 AP bills + 3 Credit Memos under 3x retry chaos with Debits == Credits to exact penny (AUD-075)", () => {
    const qbo = new AccountingLedgerSyncClient();

    // 30 days of Daily Sales Summary JEs (each retried 3x to simulate webhook/network chaos!)
    for (let day = 1; day <= 30; day++) {
      const bizDate = `2026-10-${String(day).padStart(2, "0")}`;
      const je = buildDailySalesJournalEntry({
        locationId: "loc_hbk_atl",
        businessDate: bizDate,
        cashTenderMillicents: parseDollarsToMillicents("900.00"),
        cardTenderMillicents: parseDollarsToMillicents("5220.00"),
        deliveryNetPayoutMillicents: parseDollarsToMillicents("1500.00"),
        deliveryCommissionsMillicents: parseDollarsToMillicents("500.00"),
        // Debits total = 900 + 5220 + 1500 + 500 = 8,120.00
        posNetSalesMillicents: parseDollarsToMillicents("5000.00"),
        deliveryGrossSalesMillicents: parseDollarsToMillicents("2000.00"),
        salesTaxLiabilityMillicents: parseDollarsToMillicents("420.00"),
        tipsLiabilityMillicents: parseDollarsToMillicents("500.00"),
        giftCardLoadsLiabilityMillicents: parseDollarsToMillicents("200.00")
        // Credits total = 5000 + 2000 + 420 + 500 + 200 = 8,120.00
      });

      // Push 3x -> only first creates; retries are strict no-ops!
      expect(qbo.syncJournalEntry(je).created).toBe(true);
      expect(qbo.syncJournalEntry(je).created).toBe(false);
      expect(qbo.syncJournalEntry(je).created).toBe(false);
    }

    // 25 Verified AP Bills (retried 3x each)
    for (let b = 1; b <= 25; b++) {
      const bill = {
        idempotencyKey: `bill:loc_hbk_atl:SYS-${b}`,
        vendorId: "vnd_sysco",
        invoiceNumber: `SYS-${b}`,
        invoiceDate: "2026-10-15",
        foodMillicents: parseDollarsToMillicents("1420.50"),
        beverageMillicents: parseDollarsToMillicents("180.00"),
        paperMillicents: parseDollarsToMillicents("95.25"),
        surchargesMillicents: parseDollarsToMillicents("20.00"),
        taxMillicents: parseDollarsToMillicents("12.40")
      };
      expect(qbo.syncApBill(bill).created).toBe(true);
      expect(qbo.syncApBill(bill).created).toBe(false);
      expect(qbo.syncApBill(bill).created).toBe(false);
    }

    // 3 Vendor Credit Memos (retried 3x each)
    for (let c = 1; c <= 3; c++) {
      const cm = {
        idempotencyKey: `cm:loc_hbk_atl:CM-${c}`,
        vendorId: "vnd_sysco",
        creditMemoNumber: `CM-${c}`,
        creditDate: "2026-10-20",
        amountMillicents: parseDollarsToMillicents("87.90")
      };
      expect(qbo.syncVendorCredit(cm).created).toBe(true);
      expect(qbo.syncVendorCredit(cm).created).toBe(false);
      expect(qbo.syncVendorCredit(cm).created).toBe(false);
    }

    expect(qbo.syncedJournalCount).toBe(30);
    expect(qbo.syncedBillCount).toBe(25);
    expect(qbo.syncedCreditCount).toBe(3);

    const tb = qbo.getTrialBalance();
    expect(tb.balanced).toBe(true);
    expect(tb.totalDebitsMillicents).toBe(tb.totalCreditsMillicents);
    expect(tb.totalDebitsMillicents > 0n).toBe(true);
  });

  it("ingests Maghil POS, Toast Dual-Mode (SFTP CSV + Email), ADP Payroll CSV & coalesces webhooks for Neon scale-to-zero (AUD-032, AUD-047, AUD-072–074, AUD-099)", () => {
    // 1. Maghil POS pure stateless adapter
    const maghil = normalizeMaghilDailySales("loc_hbk_atl", {
      storeId: "5445437339",
      businessDate: "2026-10-13",
      posSalesUsd: "4800.00",
      cashSalesUsd: "600.00",
      discountsUsd: "100.00",
      compsUsd: "50.00",
      salesTaxUsd: "380.00",
      tipsUsd: "420.00",
      uberEatsGrossUsd: "1000.00",
      uberEatsCommUsd: "250.00",
      doordashGrossUsd: "800.00",
      doordashCommUsd: "200.00"
    });
    expect(maghil.trueNetSalesMillicents).toBe(parseDollarsToMillicents("6600.00"));

    // 2. Toast Dual-Mode SFTP CSV (14-day store cycle) + Daily Summary Email fallback
    const toastRows = [
      "business_date,gross_sales,discounts,comps,refunds,tax,tips,gift_card_loads,delivery_gross,delivery_comm"
    ];
    for (let d = 1; d <= 14; d++) {
      toastRows.push(`2026-10-${String(d).padStart(2, "0")},6000.00,120.00,40.00,20.00,400.00,500.00,100.00,1200.00,300.00`);
    }
    const toastParsed = parseToastSftpSalesCsv("loc_toast_1", toastRows.join("\n"));
    expect(toastParsed.length).toBe(14);
    expect(toastParsed[0]!.trueNetSalesMillicents).toBe(parseDollarsToMillicents("6720.00"));

    const toastEmail = parseToastDailySummaryEmail(
      "loc_toast_1",
      "Toast Daily Summary\nBusiness Date: 2026-10-15\nNet Sales: $7,150.00\n3PD Commissions: $425.00"
    );
    expect(toastEmail.trueNetSalesMillicents).toBe(parseDollarsToMillicents("6725.00"));

    // 3. ADP Run / Workforce Now CSV Payroll Register
    const adpCsv = [
      "period_start,period_end,employee_id,reg_pay,ot_pay,salary_pay,er_fica,er_futa_suta,er_benefits",
      "2026-10-01,2026-10-14,E01,1600.00,240.00,0.00,140.76,45.00,120.00",
      "2026-10-01,2026-10-14,E02,0.00,0.00,2800.00,214.20,30.00,200.00"
    ].join("\n");
    const adp = parseAdpPayrollRegisterCsv(adpCsv);
    expect(adp.employeeCount).toBe(2);
    expect(adp.grossWagesMillicents).toBe(parseDollarsToMillicents("4640.00"));
    expect(adp.employerTaxesMillicents).toBe(parseDollarsToMillicents("429.96"));
    expect(adp.employerBenefitsMillicents).toBe(parseDollarsToMillicents("320.00"));

    // 4. Service-Window Webhook Coalescer (keeps Neon DB asleep at 02:00 AM, flushes at 05:00 AM & 14:00 PM)
    const coalescer = new ServiceWindowWebhookCoalescer<string>();
    coalescer.enqueue("tnt_hbk", "order_evt_1");
    coalescer.enqueue("tnt_hbk", "order_evt_2");
    expect(coalescer.flushIfAllowed("tnt_hbk", 2)).toEqual([]); // Asleep at 2am!
    expect(coalescer.flushIfAllowed("tnt_hbk", 5)).toEqual(["order_evt_1", "order_evt_2"]); // Flushed at 5am batch!

    // 5. OAuth provider registry & PLG 90-Day Overcharge Audit (AUD-077)
    expect(OAUTH_PROVIDER_CONFIGS.QBO.scopes).toContain("com.intuit.quickbooks.accounting");
    const audit = runPlgOverchargeAudit([
      {
        vendorName: "Sysco Allentown",
        totalSpendMillicents: parseDollarsToMillicents("45000.00"),
        surchargesMillicents: parseDollarsToMillicents("240.00"),
        detectedPriceCreepAnnualizedMillicents: parseDollarsToMillicents("6400.00")
      }
    ]);
    // Avoidable surcharges = $960/yr; Price creep = $6,400/yr; GPO 2% on $180k = $3,600/yr -> $10,960/yr recoverable
    expect(audit.totalRecoverableAnnualMillicents).toBe(parseDollarsToMillicents("10960.00"));
  });
});
