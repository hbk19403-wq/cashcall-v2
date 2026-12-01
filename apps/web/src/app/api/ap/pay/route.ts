import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { formatMillicentsToUsd, parseDollarsToMillicents } from "@cashcall/domain-money";
import { getServerRuntime } from "../../../../lib/runtime";

const ApPaySchema = z.object({
  invoiceId: z.string().min(1),
  vendorId: z.string().min(1),
  vendorW9Verified: z.boolean(),
  rail: z.enum(["ACH_FREE", "VIRTUAL_CARD", "PHYSICAL_CHECK", "RTP_FEDNOW", "NET_TERMS_PARTNER"]),
  grossInvoiceUsd: z.string(),
  creditAppliedUsd: z.string().default("0.00"),
  operatingBalanceUsd: z.string(),
  initiatedByUserId: z.string().min(1),
  secondApproverUserId: z.string().optional()
});

/**
 * POST /api/ap/pay (AUD-078, AUD-082)
 * Enforces W-9 check, Dual-Control >$2,500 approval, Plaid balance check, Free $0 ACH,
 * and strict zero-cent double-entry payment ledger reconciliation.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const parsed = ApPaySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_AP_PAYMENT" }, { status: 400 });
  }
  const rt = getServerRuntime();
  const paymentId = `pay_${crypto.randomBytes(6).toString("hex")}`;
  const outcome = rt.apEngine.processPayment({
    paymentId,
    invoiceId: parsed.data.invoiceId,
    vendorId: parsed.data.vendorId,
    vendorW9Verified: parsed.data.vendorW9Verified,
    rail: parsed.data.rail,
    grossInvoiceMillicents: parseDollarsToMillicents(parsed.data.grossInvoiceUsd),
    creditAppliedMillicents: parseDollarsToMillicents(parsed.data.creditAppliedUsd),
    operatingBalanceMillicents: parseDollarsToMillicents(parsed.data.operatingBalanceUsd),
    initiatedByUserId: parsed.data.initiatedByUserId,
    ...(parsed.data.secondApproverUserId !== undefined
      ? { secondApproverUserId: parsed.data.secondApproverUserId }
      : {})
  });
  const ledgerCheck = rt.apEngine.verifyZeroCentDiscrepancy();
  return NextResponse.json({
    paymentId,
    status: outcome.status,
    operatorFeeFormatted: formatMillicentsToUsd(outcome.operatorFeeMillicents),
    netCashDisbursedFormatted: formatMillicentsToUsd(outcome.netCashDisbursedMillicents),
    ledgerDiscrepancyMillicents: ledgerCheck.discrepancy.toString()
  });
}
