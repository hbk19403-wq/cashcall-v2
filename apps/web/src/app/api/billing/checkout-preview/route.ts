import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { formatMillicentsToUsd } from "@cashcall/domain-money";
import {
  PLANS,
  calculateOnboardingFeeMillicents,
  canConnectPos,
  type PlanCode
} from "@cashcall/pricing-config";

const CheckoutPreviewSchema = z.object({
  planCode: z.enum([
    "CORE_149_ANNUAL",
    "CORE_169_M2M",
    "PRO_219_ANNUAL",
    "PRO_249_M2M",
    "CPA_119_ANNUAL",
    "CPA_139_M2M"
  ]),
  locationCount: z.number().int().min(1).max(200)
});

export async function POST(req: NextRequest): Promise<NextResponse> {
  const parsed = CheckoutPreviewSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_BILLING_SELECTION" }, { status: 400 });
  }
  const code: PlanCode = parsed.data.planCode;
  const plan = PLANS[code];
  const monthlyTotal = plan.monthlyPriceMillicents * BigInt(parsed.data.locationCount);
  const onboarding = calculateOnboardingFeeMillicents(code, parsed.data.locationCount);

  return NextResponse.json({
    planCode: code,
    displayName: plan.displayName,
    locationCount: parsed.data.locationCount,
    posAndPayrollSyncIncluded: canConnectPos(code),
    monthlySubtotalFormatted: formatMillicentsToUsd(monthlyTotal),
    onboardingFeeFormatted: formatMillicentsToUsd(onboarding),
    ocrMonthlyAllowance: plan.ocrMonthlyCapPerLocation * parsed.data.locationCount
  });
}
