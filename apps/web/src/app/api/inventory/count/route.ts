import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  formatBpsPercent,
  formatMillicentsToUsd,
  multiplyQtyByPrice,
  parseDollarsToMillicents,
  sumBigInts
} from "@cashcall/domain-money";
import { computeInventoryAdjustedCogs } from "@cashcall/domain-accounting";
import { isReadOnlyRole } from "../../../../lib/auth-core";
import { requireSession } from "../../../../lib/server-auth";

const InventoryCountSchema = z.object({
  locationId: z.string().min(1),
  beginningInventoryUsd: z.string(),
  verifiedFoodPurchasesUsd: z.string(),
  vendorCreditsUsd: z.string().default("0.00"),
  periodTrueNetSalesUsd: z.string(),
  countedLines: z
    .array(
      z.object({
        sku: z.string().min(1),
        qtyUnits: z.number().nonnegative(),
        unitCostUsd: z.string()
      })
    )
    .min(1)
});

/**
 * POST /api/inventory/count (AUD-037, AUD-052, AUD-056)
 * Computes live Mode B Key-Item Inventory Valuation & Inventory-Adjusted Actual CoGS.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  if (isReadOnlyRole(auth.session.role)) {
    return NextResponse.json(
      { error: "READ_ONLY_ROLE_FORBIDDEN", message: "Read-only roles cannot post inventory counts." },
      { status: 403 }
    );
  }
  const parsed = InventoryCountSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_INVENTORY_COUNT" }, { status: 400 });
  }

  const endingValuation = sumBigInts(
    parsed.data.countedLines.map((line) =>
      multiplyQtyByPrice(
        BigInt(Math.round(line.qtyUnits * 1_000_000)),
        parseDollarsToMillicents(line.unitCostUsd)
      )
    )
  );

  const cogs = computeInventoryAdjustedCogs({
    beginningInventoryMillicents: parseDollarsToMillicents(parsed.data.beginningInventoryUsd),
    verifiedFoodPurchasesMillicents: parseDollarsToMillicents(parsed.data.verifiedFoodPurchasesUsd),
    vendorCreditsMillicents: parseDollarsToMillicents(parsed.data.vendorCreditsUsd),
    endingInventoryMillicents: endingValuation,
    periodTrueNetSalesMillicents: parseDollarsToMillicents(parsed.data.periodTrueNetSalesUsd)
  });

  return NextResponse.json({
    locationId: parsed.data.locationId,
    modeLabel: cogs.modeLabel,
    endingInventoryFormatted: formatMillicentsToUsd(endingValuation),
    actualFoodCogsFormatted: formatMillicentsToUsd(cogs.actualFoodCogsMillicents),
    actualFoodCostPct: formatBpsPercent(cogs.actualFoodCostBps)
  });
}
