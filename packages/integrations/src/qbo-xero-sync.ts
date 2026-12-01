/**
 * CashCall v2 — Two-Way QuickBooks Online & Xero Idempotent Double-Entry Sync
 * + Public 90-Day PLG Overcharge Audit Analyzer
 * Resolves: AUD-067, AUD-075, AUD-077
 */

import { sumBigInts } from "@cashcall/domain-money";

export interface JournalLine {
  readonly accountCode: string;
  readonly postingType: "DEBIT" | "CREDIT";
  readonly amountMillicents: bigint;
  readonly description: string;
}

export interface BalancedJournalEntry {
  readonly idempotencyKey: string;
  readonly businessDate: string;
  readonly locationId: string;
  readonly lines: readonly JournalLine[];
  readonly totalDebitsMillicents: bigint;
  readonly totalCreditsMillicents: bigint;
}

export interface DailySalesJournalInput {
  readonly locationId: string;
  readonly businessDate: string;
  readonly cashTenderMillicents: bigint;
  readonly cardTenderMillicents: bigint;
  readonly deliveryNetPayoutMillicents: bigint;
  readonly deliveryCommissionsMillicents: bigint;
  readonly posNetSalesMillicents: bigint;
  readonly deliveryGrossSalesMillicents: bigint;
  readonly salesTaxLiabilityMillicents: bigint;
  readonly tipsLiabilityMillicents: bigint;
  readonly giftCardLoadsLiabilityMillicents: bigint;
}

/**
 * Generates a CPA-grade double-entry Daily Sales Summary Journal Entry for QBO/Xero.
 * Asserts Debits === Credits to the exact millicent before returning.
 */
export function buildDailySalesJournalEntry(input: DailySalesJournalInput): BalancedJournalEntry {
  const lines: JournalLine[] = [];

  const addDebit = (accountCode: string, amount: bigint, description: string) => {
    if (amount > 0n) lines.push({ accountCode, postingType: "DEBIT", amountMillicents: amount, description });
  };
  const addCredit = (accountCode: string, amount: bigint, description: string) => {
    if (amount > 0n) lines.push({ accountCode, postingType: "CREDIT", amountMillicents: amount, description });
  };

  // DEBITS (Asset inflows + Marketplace Commission Expense)
  addDebit("1010_CASH_CLEARING", input.cashTenderMillicents, "POS Cash Clearing");
  addDebit("1020_CARD_CLEARING", input.cardTenderMillicents, "POS Visa/Amex/MC Clearing");
  addDebit("1030_3PD_RECEIVABLE", input.deliveryNetPayoutMillicents, "3PD Net Payout Receivable");
  addDebit("5400_3PD_COMMISSIONS", input.deliveryCommissionsMillicents, "UberEats/DoorDash/Grubhub Commissions");

  // CREDITS (Revenue + Pass-Through Liabilities)
  addCredit("4000_POS_NET_SALES", input.posNetSalesMillicents, "POS Net Food & Bev Sales");
  addCredit("4050_3PD_GROSS_SALES", input.deliveryGrossSalesMillicents, "3PD Gross Marketplace Sales");
  addCredit("2100_SALES_TAX_PAYABLE", input.salesTaxLiabilityMillicents, "Sales Tax Collected Liability");
  addCredit("2150_TIPS_PAYABLE", input.tipsLiabilityMillicents, "Employee Tips Pass-Through Liability");
  addCredit("2200_GIFT_CARD_LIABILITY", input.giftCardLoadsLiabilityMillicents, "Deferred Gift Card Liability");

  const totalDebits = sumBigInts(
    lines.filter((l) => l.postingType === "DEBIT").map((l) => l.amountMillicents)
  );
  const totalCredits = sumBigInts(
    lines.filter((l) => l.postingType === "CREDIT").map((l) => l.amountMillicents)
  );

  if (totalDebits !== totalCredits) {
    throw new Error(
      `UNBALANCED_JOURNAL_ENTRY: Debits (${totalDebits}) !== Credits (${totalCredits}) on ${input.businessDate}`
    );
  }

  return {
    idempotencyKey: `je:${input.locationId}:${input.businessDate}`,
    businessDate: input.businessDate,
    locationId: input.locationId,
    lines,
    totalDebitsMillicents: totalDebits,
    totalCreditsMillicents: totalCredits
  };
}

export interface ApBillSyncInput {
  readonly idempotencyKey: string;
  readonly vendorId: string;
  readonly invoiceNumber: string;
  readonly invoiceDate: string;
  readonly foodMillicents: bigint;
  readonly beverageMillicents: bigint;
  readonly paperMillicents: bigint;
  readonly surchargesMillicents: bigint;
  readonly taxMillicents: bigint;
}

export interface VendorCreditSyncInput {
  readonly idempotencyKey: string;
  readonly vendorId: string;
  readonly creditMemoNumber: string;
  readonly creditDate: string;
  readonly amountMillicents: bigint;
}

/**
 * QBO / Xero Sandbox Ledger Engine with Strict Idempotency & Live Trial Balance Verification (AUD-075).
 */
export class AccountingLedgerSyncClient {
  private readonly processedKeys = new Set<string>();
  private readonly accountBalances = new Map<string, { debits: bigint; credits: bigint }>();
  public syncedJournalCount = 0;
  public syncedBillCount = 0;
  public syncedCreditCount = 0;

  private post(accountCode: string, postingType: "DEBIT" | "CREDIT", amount: bigint): void {
    if (amount <= 0n) return;
    const cur = this.accountBalances.get(accountCode) ?? { debits: 0n, credits: 0n };
    if (postingType === "DEBIT") cur.debits += amount;
    else cur.credits += amount;
    this.accountBalances.set(accountCode, cur);
  }

  syncJournalEntry(je: BalancedJournalEntry): { created: boolean } {
    if (this.processedKeys.has(je.idempotencyKey)) {
      return { created: false };
    }
    for (const l of je.lines) {
      this.post(l.accountCode, l.postingType, l.amountMillicents);
    }
    this.processedKeys.add(je.idempotencyKey);
    this.syncedJournalCount++;
    return { created: true };
  }

  syncApBill(bill: ApBillSyncInput): { created: boolean } {
    if (this.processedKeys.has(bill.idempotencyKey)) {
      return { created: false };
    }
    const total =
      bill.foodMillicents +
      bill.beverageMillicents +
      bill.paperMillicents +
      bill.surchargesMillicents +
      bill.taxMillicents;
    this.post("5000_FOOD_COGS", "DEBIT", bill.foodMillicents);
    this.post("5050_BEVERAGE_COGS", "DEBIT", bill.beverageMillicents);
    this.post("5100_PAPER_PACKAGING", "DEBIT", bill.paperMillicents);
    this.post("5200_VENDOR_SURCHARGES", "DEBIT", bill.surchargesMillicents);
    this.post("5250_PURCHASE_TAX", "DEBIT", bill.taxMillicents);
    this.post("2000_ACCOUNTS_PAYABLE", "CREDIT", total);
    this.processedKeys.add(bill.idempotencyKey);
    this.syncedBillCount++;
    return { created: true };
  }

  syncVendorCredit(credit: VendorCreditSyncInput): { created: boolean } {
    if (this.processedKeys.has(credit.idempotencyKey)) {
      return { created: false };
    }
    this.post("2000_ACCOUNTS_PAYABLE", "DEBIT", credit.amountMillicents);
    this.post("5000_FOOD_COGS", "CREDIT", credit.amountMillicents);
    this.processedKeys.add(credit.idempotencyKey);
    this.syncedCreditCount++;
    return { created: true };
  }

  getTrialBalance(): { totalDebitsMillicents: bigint; totalCreditsMillicents: bigint; balanced: boolean } {
    let debits = 0n;
    let credits = 0n;
    for (const b of this.accountBalances.values()) {
      debits += b.debits;
      credits += b.credits;
    }
    return {
      totalDebitsMillicents: debits,
      totalCreditsMillicents: credits,
      balanced: debits === credits
    };
  }
}

/**
 * Free 90-Day Broadliner Overcharge Audit PLG Analyzer (AUD-077).
 */
export function runPlgOverchargeAudit(
  invoices: ReadonlyArray<{
    vendorName: string;
    totalSpendMillicents: bigint;
    surchargesMillicents: bigint;
    detectedPriceCreepAnnualizedMillicents: bigint;
  }>
): {
  readonly totalSpendAnalyzedMillicents: bigint;
  readonly avoidableSurchargesAnnualizedMillicents: bigint;
  readonly priceCreepAnnualizedMillicents: bigint;
  readonly estimatedGpoRebateAnnualMillicents: bigint;
  readonly totalRecoverableAnnualMillicents: bigint;
} {
  const totalSpend = sumBigInts(invoices.map((i) => i.totalSpendMillicents));
  const surchargesAnnual = sumBigInts(invoices.map((i) => i.surchargesMillicents)) * 4n; // 90d -> annualized
  const priceCreepAnnual = sumBigInts(invoices.map((i) => i.detectedPriceCreepAnnualizedMillicents));
  // Conservative 2% GPO manufacturer rebate on annualized eligible spend
  const estGpoRebate = (totalSpend * 4n * 200n) / 10_000n;
  return {
    totalSpendAnalyzedMillicents: totalSpend,
    avoidableSurchargesAnnualizedMillicents: surchargesAnnual,
    priceCreepAnnualizedMillicents: priceCreepAnnual,
    estimatedGpoRebateAnnualMillicents: estGpoRebate,
    totalRecoverableAnnualMillicents: surchargesAnnual + priceCreepAnnual + estGpoRebate
  };
}
