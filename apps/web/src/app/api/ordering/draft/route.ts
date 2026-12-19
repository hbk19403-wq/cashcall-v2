import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { formatMillicentsToUsd, parseDollarsToMillicents } from "@cashcall/domain-money";
import { buildSmartOrderLine } from "@cashcall/integrations";
import { isReadOnlyRole } from "../../../../lib/auth-core";
import { requireSession } from "../../../../lib/server-auth";

const OrderDraftSchema = z.object({
  locationId: z.string().min(1),
  parCases: z.number().positive(),
  onHandCases: z.number().nonnegative()
});

export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  if (isReadOnlyRole(auth.session.role)) {
    return NextResponse.json(
      { error: "READ_ONLY_ROLE_FORBIDDEN", message: "Read-only roles cannot create order drafts." },
      { status: 403 }
    );
  }
  const parsed = OrderDraftSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_ORDER_INPUT" }, { status: 400 });
  }
  const line = buildSmartOrderLine({
    canonicalSkuId: "sku_tomato_5x6",
    parLevelMicro: BigInt(Math.round(parsed.data.parCases * 1_000_000)),
    onHandMicro: BigInt(Math.round(parsed.data.onHandCases * 1_000_000)),
    currentVendorId: "vnd_sysco",
    quotes: [
      { vendorId: "vnd_sysco", vendorName: "Sysco", unitCostMillicents: parseDollarsToMillicents("43.95") },
      { vendorId: "vnd_pfg", vendorName: "PFG", unitCostMillicents: parseDollarsToMillicents("31.95") },
      { vendorId: "vnd_usfoods", vendorName: "US Foods", unitCostMillicents: parseDollarsToMillicents("36.50") }
    ]
  });

  return NextResponse.json({
    locationId: parsed.data.locationId,
    suggestedCases: Number(line.suggestedOrderMicro) / 1_000_000,
    recommendedVendor: line.bestQuote.vendorName,
    bestUnitCostFormatted: formatMillicentsToUsd(line.bestQuote.unitCostMillicents),
    estimatedSavingsFormatted: formatMillicentsToUsd(line.estimatedSavingsMillicents)
  });
}
