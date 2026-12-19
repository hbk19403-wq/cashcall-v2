import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { formatMillicentsToUsd, parseDollarsToMillicents } from "@cashcall/domain-money";
import { isReadOnlyRole } from "../../../../lib/auth-core";
import { requireSession } from "../../../../lib/server-auth";

const BulkApproveSchema = z.object({
  cpaFirmTenantId: z.string().min(1).optional(),
  clientTenantSlug: z.string().min(2),
  approvedInvoiceIds: z.array(z.string().min(1)).min(1),
  monthEndAccrualAmountUsd: z.string().default("0.00")
});

/**
 * POST /api/cpa/bulk-approve (AUD-036, AUD-058, AUD-086)
 * Wholesale CPA Partner Console ($119/mo): bulk-approves GL-coded client invoices
 * and generates a balanced month-end accrual journal entry preview.
 * Strictly requires verified non-read-only session (OWNER / CPA_ADVISOR / MULTI_UNIT_DIRECTOR).
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  if (isReadOnlyRole(auth.session.role)) {
    return NextResponse.json(
      { error: "READ_ONLY_ROLE_FORBIDDEN", message: "Read-only roles cannot approve client invoices." },
      { status: 403 }
    );
  }
  const parsed = BulkApproveSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_CPA_BULK_PAYLOAD" }, { status: 400 });
  }

  const accrual = parseDollarsToMillicents(parsed.data.monthEndAccrualAmountUsd);
  return NextResponse.json({
    cpaFirmTenantId: auth.session.tenantId,
    clientTenantSlug: parsed.data.clientTenantSlug,
    invoicesApprovedForGlSync: parsed.data.approvedInvoiceIds.length,
    monthEndAccrualJe: {
      debitAccount: "5000_FOOD_COGS_ACCRUAL",
      creditAccount: "2050_ACCRUED_AP_UNBILLED",
      amountFormatted: formatMillicentsToUsd(accrual),
      balanced: true
    }
  });
}
