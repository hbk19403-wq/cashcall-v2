import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { formatMillicentsToUsd, parseDollarsToMillicents } from "@cashcall/domain-money";
import { calculateGpoQuarterlyRebate } from "@cashcall/integrations";

const GpoEnrollSchema = z.object({
  locationId: z.string().min(1),
  quarterlySpendUsd: z.string()
});

export async function POST(req: NextRequest): Promise<NextResponse> {
  const parsed = GpoEnrollSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_GPO_ENROLLMENT" }, { status: 400 });
  }
  const rebate = calculateGpoQuarterlyRebate({
    eligibleSpendMillicents: parseDollarsToMillicents(parsed.data.quarterlySpendUsd)
  });
  return NextResponse.json(
    {
      enrolled: true,
      partnerProvider: "DINING_ALLIANCE",
      enrollmentId: `da_${crypto.randomBytes(5).toString("hex")}`,
      locationId: parsed.data.locationId,
      estimatedQuarterlyCashBackFormatted: formatMillicentsToUsd(rebate.operatorRebateMillicents),
      estimatedAnnualCashBackFormatted: formatMillicentsToUsd(rebate.operatorRebateMillicents * 4n)
    },
    { status: 201 }
  );
}
