import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { formatMillicentsToUsd, parseDollarsToMillicents } from "@cashcall/domain-money";
import { buildDailySalesJournalEntry } from "@cashcall/integrations";
import { isReadOnlyRole } from "../../../../lib/auth-core";
import { getServerRuntime } from "../../../../lib/runtime";
import { requireSession } from "../../../../lib/server-auth";

const SyncQboSchema = z.object({
  locationId: z.string().min(1),
  businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  cashTenderUsd: z.string(),
  cardTenderUsd: z.string(),
  deliveryNetPayoutUsd: z.string(),
  deliveryCommissionsUsd: z.string(),
  posNetSalesUsd: z.string(),
  deliveryGrossSalesUsd: z.string(),
  salesTaxLiabilityUsd: z.string(),
  tipsLiabilityUsd: z.string(),
  giftCardLoadsLiabilityUsd: z.string().default("0.00")
});

/**
 * POST /api/accounting/sync-qbo (AUD-050, AUD-075)
 * Rejects writes into locked accounting periods and pushes balanced idempotent Daily Sales JE to QBO/Xero.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  if (isReadOnlyRole(auth.session.role)) {
    return NextResponse.json(
      { error: "READ_ONLY_ROLE_FORBIDDEN", message: "Read-only roles cannot sync journal entries." },
      { status: 403 }
    );
  }
  const parsed = SyncQboSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_SYNC_PAYLOAD" }, { status: 400 });
  }
  const rt = getServerRuntime();

  for (const p of rt.lockedPeriods.values()) {
    if (
      p.locationId === parsed.data.locationId &&
      parsed.data.businessDate >= p.periodStart &&
      parsed.data.businessDate <= p.periodEnd
    ) {
      return NextResponse.json(
        { error: "ACCOUNTING_PERIOD_LOCKED", message: "Cannot sync or modify a locked accounting period" },
        { status: 409 }
      );
    }
  }

  try {
    const je = buildDailySalesJournalEntry({
      locationId: parsed.data.locationId,
      businessDate: parsed.data.businessDate,
      cashTenderMillicents: parseDollarsToMillicents(parsed.data.cashTenderUsd),
      cardTenderMillicents: parseDollarsToMillicents(parsed.data.cardTenderUsd),
      deliveryNetPayoutMillicents: parseDollarsToMillicents(parsed.data.deliveryNetPayoutUsd),
      deliveryCommissionsMillicents: parseDollarsToMillicents(parsed.data.deliveryCommissionsUsd),
      posNetSalesMillicents: parseDollarsToMillicents(parsed.data.posNetSalesUsd),
      deliveryGrossSalesMillicents: parseDollarsToMillicents(parsed.data.deliveryGrossSalesUsd),
      salesTaxLiabilityMillicents: parseDollarsToMillicents(parsed.data.salesTaxLiabilityUsd),
      tipsLiabilityMillicents: parseDollarsToMillicents(parsed.data.tipsLiabilityUsd),
      giftCardLoadsLiabilityMillicents: parseDollarsToMillicents(parsed.data.giftCardLoadsLiabilityUsd)
    });
    const syncRes = rt.qboClient.syncJournalEntry(je);
    const tb = rt.qboClient.getTrialBalance();

    return NextResponse.json({
      created: syncRes.created,
      idempotencyKey: je.idempotencyKey,
      trialBalanceBalanced: tb.balanced,
      totalDebitsFormatted: formatMillicentsToUsd(tb.totalDebitsMillicents),
      totalCreditsFormatted: formatMillicentsToUsd(tb.totalCreditsMillicents)
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "UNBALANCED_JOURNAL_ENTRY" },
      { status: 422 }
    );
  }
}
