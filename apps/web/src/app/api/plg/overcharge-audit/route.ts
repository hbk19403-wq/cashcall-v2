import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { formatMillicentsToUsd, parseDollarsToMillicents } from "@cashcall/domain-money";
import { runPlgOverchargeAudit } from "@cashcall/integrations";
import { clientIp } from "../../../../lib/server-auth";
import { buildRateLimitDeniedResponse, checkRateLimit } from "../../../../lib/rate-limit";

const PlgAuditSchema = z.object({
  email: z.string().email(),
  invoices: z
    .array(
      z.object({
        vendorName: z.string().min(1),
        totalSpendUsd: z.string(),
        surchargesUsd: z.string(),
        estimatedAnnualCreepUsd: z.string()
      })
    )
    .min(1)
    .max(10)
});

/**
 * POST /api/plg/overcharge-audit (AUD-077)
 * Free 90-Day Broadliner Overcharge Audit PLG funnel: quantifies annual price creep,
 * avoidable vendor surcharges, and Day-1 Dining Alliance GPO CashBack rebates.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const rl = await checkRateLimit({
    scope: "plg_overcharge_audit",
    identifier: clientIp(req.headers) ?? "unknown",
    limit: 15,
    windowSeconds: 3600
  });
  if (!rl.allowed) return buildRateLimitDeniedResponse(rl);

  const parsed = PlgAuditSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_AUDIT_INPUT" }, { status: 400 });
  }

  const result = runPlgOverchargeAudit(
    parsed.data.invoices.map((i) => ({
      vendorName: i.vendorName,
      totalSpendMillicents: parseDollarsToMillicents(i.totalSpendUsd),
      surchargesMillicents: parseDollarsToMillicents(i.surchargesUsd),
      detectedPriceCreepAnnualizedMillicents: parseDollarsToMillicents(i.estimatedAnnualCreepUsd)
    }))
  );

  return NextResponse.json({
    email: parsed.data.email,
    retentionPolicy: "Ephemeral private prefix — auto-purged after 7 days",
    totalSpendAnalyzedFormatted: formatMillicentsToUsd(result.totalSpendAnalyzedMillicents),
    avoidableSurchargesAnnualFormatted: formatMillicentsToUsd(result.avoidableSurchargesAnnualizedMillicents),
    priceCreepAnnualFormatted: formatMillicentsToUsd(result.priceCreepAnnualizedMillicents),
    estimatedGpoRebateAnnualFormatted: formatMillicentsToUsd(result.estimatedGpoRebateAnnualMillicents),
    totalRecoverableAnnualFormatted: formatMillicentsToUsd(result.totalRecoverableAnnualMillicents)
  });
}
