import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { formatMillicentsToUsd } from "@cashcall/domain-money";
import {
  OAUTH_PROVIDER_CONFIGS,
  normalizeMaghilDailySales,
  parseAdpPayrollRegisterCsv,
  parseToastDailySummaryEmail
} from "@cashcall/integrations";
import { isReadOnlyRole } from "../../../../lib/auth-core";
import { requireSession } from "../../../../lib/server-auth";

const TestSyncSchema = z.object({
  provider: z.enum(["MAGHIL", "TOAST_EMAIL", "ADP_CSV", "SQUARE", "CLOVER", "GUSTO", "QBO", "XERO"])
});

export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  if (isReadOnlyRole(auth.session.role)) {
    return NextResponse.json(
      { error: "READ_ONLY_ROLE_FORBIDDEN", message: "Read-only roles cannot trigger integration sync tests." },
      { status: 403 }
    );
  }
  const parsed = TestSyncSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_PROVIDER" }, { status: 400 });
  }

  switch (parsed.data.provider) {
    case "MAGHIL": {
      const m = normalizeMaghilDailySales("loc_hbk_atl", {
        storeId: "5445437339",
        businessDate: "2026-10-15",
        posSalesUsd: "4800.00",
        cashSalesUsd: "600.00",
        discountsUsd: "100.00",
        compsUsd: "50.00",
        salesTaxUsd: "380.00",
        tipsUsd: "420.00",
        uberEatsGrossUsd: "1000.00",
        uberEatsCommUsd: "250.00",
        doordashGrossUsd: "800.00",
        doordashCommUsd: "200.00"
      });
      return NextResponse.json({
        provider: "MAGHIL",
        status: "SYNCED",
        trueNetSalesFormatted: formatMillicentsToUsd(m.trueNetSalesMillicents)
      });
    }
    case "TOAST_EMAIL": {
      const t = parseToastDailySummaryEmail(
        "loc_toast_1",
        "Toast Daily Summary\nBusiness Date: 2026-10-15\nNet Sales: $7,150.00\n3PD Commissions: $425.00"
      );
      return NextResponse.json({
        provider: "TOAST_EMAIL",
        status: "SYNCED",
        businessDate: t.businessDate,
        trueNetSalesFormatted: formatMillicentsToUsd(t.trueNetSalesMillicents)
      });
    }
    case "ADP_CSV": {
      const a = parseAdpPayrollRegisterCsv(
        "period_start,period_end,employee_id,reg_pay,ot_pay,salary_pay,er_fica,er_futa_suta,er_benefits\n2026-10-01,2026-10-14,E01,1600.00,240.00,0.00,140.76,45.00,120.00"
      );
      return NextResponse.json({
        provider: "ADP_CSV",
        status: "SYNCED",
        grossWagesFormatted: formatMillicentsToUsd(a.grossWagesMillicents),
        employerTaxesFormatted: formatMillicentsToUsd(a.employerTaxesMillicents)
      });
    }
    default: {
      const cfg = OAUTH_PROVIDER_CONFIGS[parsed.data.provider];
      return NextResponse.json({
        provider: parsed.data.provider,
        status: "OAUTH_READY",
        authorizeUrl: cfg.authorizeUrl,
        scopes: cfg.scopes
      });
    }
  }
}
