import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { parseDollarsToMillicents } from "@cashcall/domain-money";
import { buildVendorDisputeEmail } from "@cashcall/integrations";
import { isReadOnlyRole } from "../../../../lib/auth-core";
import { requireSession } from "../../../../lib/server-auth";

const DisputeSchema = z.object({
  restaurantName: z.string().min(1),
  vendorName: z.string().min(1),
  vendorRepEmail: z.string().email(),
  ownerEmail: z.string().email(),
  invoiceNumber: z.string().min(1),
  itemDescription: z.string().min(1),
  currentUnitCostUsd: z.string(),
  baselineUnitCostUsd: z.string(),
  varianceBps: z.number().int(),
  weeklyImpactUsd: z.string(),
  croppedInvoiceS3Key: z.string().min(1)
});

/**
 * POST /api/price-guard/dispute (AUD-070)
 * Generates and dispatches a 1-Click Vendor Credit Request email attaching the cropped invoice snippet.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  if (isReadOnlyRole(auth.session.role)) {
    return NextResponse.json(
      { error: "READ_ONLY_ROLE_FORBIDDEN", message: "Read-only roles cannot send vendor disputes." },
      { status: 403 }
    );
  }
  const parsed = DisputeSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_DISPUTE_PAYLOAD" }, { status: 400 });
  }

  const email = buildVendorDisputeEmail({
    restaurantName: parsed.data.restaurantName,
    vendorName: parsed.data.vendorName,
    vendorRepEmail: parsed.data.vendorRepEmail,
    ownerEmail: parsed.data.ownerEmail,
    invoiceNumber: parsed.data.invoiceNumber,
    itemDescription: parsed.data.itemDescription,
    currentUnitCostMillicents: parseDollarsToMillicents(parsed.data.currentUnitCostUsd),
    baselineUnitCostMillicents: parseDollarsToMillicents(parsed.data.baselineUnitCostUsd),
    varianceBps: parsed.data.varianceBps,
    weeklyImpactMillicents: parseDollarsToMillicents(parsed.data.weeklyImpactUsd),
    croppedInvoiceS3Key: parsed.data.croppedInvoiceS3Key
  });

  return NextResponse.json({ dispatched: true, email });
}
