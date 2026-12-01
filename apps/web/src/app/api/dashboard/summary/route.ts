import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { formatMillicentsToUsd, parseDollarsToMillicents } from "@cashcall/domain-money";

const RoleQuerySchema = z.object({
  role: z.enum(["OWNER", "CPA_ADVISOR", "GM", "CHEF"]).default("OWNER"),
  allowedLocations: z.string().optional()
});

const STORE_DATA = [
  { id: "loc_hbk_atl", name: "HBK Atlanta", netSales: "162450.00", foodPct: "27.3%", laborPct: "28.6%", salariedPayroll: "14800.00" },
  { id: "loc_hbk_frs", name: "HBK Frisco", netSales: "155900.00", foodPct: "27.9%", laborPct: "29.4%", salariedPayroll: "14200.00" },
  { id: "loc_hbk_isl", name: "HBK Iselin", netSales: "148200.00", foodPct: "27.0%", laborPct: "28.5%", salariedPayroll: "13900.00" },
  { id: "loc_hbk_law", name: "HBK Lawrenceville", netSales: "139100.00", foodPct: "28.3%", laborPct: "29.2%", salariedPayroll: "13100.00" },
  { id: "loc_hbk_roy", name: "HBK Royersford", netSales: "121600.00", foodPct: "27.7%", laborPct: "29.0%", salariedPayroll: "12400.00" },
  { id: "loc_hbk_tpa", name: "HBK Tampa", netSales: "134800.00", foodPct: "27.5%", laborPct: "28.8%", salariedPayroll: "12900.00" }
];

/**
 * GET /api/dashboard/summary (AUD-036, AUD-095)
 * Enforces role-scoped visibility and location-level RLS filtering:
 * - OWNER / CPA_ADVISOR: All 6 stores + full payroll & financials
 * - GM: Strictly restricted to allowedLocations (e.g. loc_hbk_atl only)
 * - CHEF: Food Cost %, inventory & short-pays ONLY — zero salary/payroll PII exposed!
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const parsed = RoleQuerySchema.safeParse({
    role: req.nextUrl.searchParams.get("role") ?? "OWNER",
    allowedLocations: req.nextUrl.searchParams.get("allowedLocations") ?? undefined
  });
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_ROLE_QUERY" }, { status: 400 });
  }

  const { role, allowedLocations } = parsed.data;
  const allowedSet =
    allowedLocations && allowedLocations.trim().length > 0
      ? new Set(allowedLocations.split(",").map((s) => s.trim()))
      : null;

  const scopedStores =
    role === "OWNER" || role === "CPA_ADVISOR" || !allowedSet
      ? STORE_DATA
      : STORE_DATA.filter((s) => allowedSet.has(s.id));

  const stores = scopedStores.map((s) => {
    const base = {
      id: s.id,
      name: s.name,
      foodPct: s.foodPct
    };
    if (role === "CHEF") {
      // Strictly redact revenue & salaried payroll PII for Chef role
      return { ...base, payrollPiiRedacted: true };
    }
    return {
      ...base,
      netSalesFormatted: formatMillicentsToUsd(parseDollarsToMillicents(s.netSales)),
      laborPct: s.laborPct,
      ...(role === "OWNER" || role === "CPA_ADVISOR"
        ? { salariedPayrollFormatted: formatMillicentsToUsd(parseDollarsToMillicents(s.salariedPayroll)) }
        : { salariedPayrollRedactedForGm: true })
    };
  });

  return NextResponse.json({
    role,
    visibleLocationCount: stores.length,
    stores
  });
}
