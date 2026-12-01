import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { formatMillicentsToUsd, parseDollarsToMillicents } from "@cashcall/domain-money";
import { requestNetTermsExtension } from "@cashcall/integrations";

const NetTermsSchema = z.object({
  invoiceId: z.string().min(1),
  principalUsd: z.string(),
  extensionDays: z.union([z.literal(30), z.literal(45)]),
  partnerProvider: z.enum(["KANMON", "SLOPE", "STRIPE_CAPITAL"]).default("KANMON"),
  consentAccepted: z.boolean()
});

export async function POST(req: NextRequest): Promise<NextResponse> {
  const parsed = NetTermsSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_NET_TERMS_PAYLOAD" }, { status: 400 });
  }
  try {
    const offer = requestNetTermsExtension({
      invoiceId: parsed.data.invoiceId,
      principalMillicents: parseDollarsToMillicents(parsed.data.principalUsd),
      extensionDays: parsed.data.extensionDays,
      partnerProvider: parsed.data.partnerProvider,
      ...(parsed.data.consentAccepted ? { tenantDataConsentAt: new Date() } : {})
    });
    return NextResponse.json({
      partnerProvider: offer.partnerProvider,
      flatFeeBps: offer.flatFeeBps,
      feeFormatted: formatMillicentsToUsd(offer.feeMillicents),
      totalRepaymentFormatted: formatMillicentsToUsd(offer.totalRepaymentMillicents)
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "CONSENT_REQUIRED" },
      { status: 403 }
    );
  }
}
