import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  computeRatioBpsOrNull,
  formatBpsPercentOrNoData,
  formatMillicentsToUsdOrNoData
} from "@cashcall/domain-money";
import {
  computeRestaurantDailyKpisV2,
  computeRestaurantRollupKpis,
  type DayDataState,
  type RestaurantDailyKpiV2Result
} from "@cashcall/domain-accounting";
import { getControlDb, requireSession } from "../../../../lib/server-auth";
import { resolveTenantSchemaName, tenantSchemaExists } from "../../../../lib/tenant-silo";

export const dynamic = "force-dynamic";

const RoleQuerySchema = z.object({
  role: z.enum(["OWNER", "CPA_ADVISOR", "GM", "CHEF"]).default("OWNER"),
  allowedLocations: z.string().optional()
});

interface StoreSummaryRow {
  id: string;
  name: string;
  vertical: "RESTAURANT" | "HOTEL";
  dayState: DayDataState;
  missingInputs: readonly string[];
  netSalesMillicents: bigint | null;
  foodPct: string;
  laborPct: string;
  primePct: string;
  primeCostBps: number | null;
  salariedPayrollMillicents: bigint | null;
  kpiResult: RestaurantDailyKpiV2Result;
}

async function loadStoresFromTenantSilo(
  tenantId: string
): Promise<{
  source: "neon_tenant_silo" | "unsynced_empty_silo";
  schemaName: string;
  rows: StoreSummaryRow[];
}> {
  const schemaName = resolveTenantSchemaName(tenantId);
  const sql = getControlDb();

  if (!sql) {
    return { source: "unsynced_empty_silo", schemaName, rows: [] };
  }

  try {
    const exists = await tenantSchemaExists(sql, schemaName);
    if (!exists) {
      return { source: "unsynced_empty_silo", schemaName, rows: [] };
    }

    // Query strictly within the caller's isolated Neon schema with RLS session context set
    const results = await sql.transaction([
      sql.query(`SET LOCAL app.role = 'OWNER'`),
      sql.query(`SET LOCAL app.tenant_schema = '${schemaName}'`),
      sql.query(`
        SELECT
          l.id,
          l.name,
          COALESCE(l.vertical, 'RESTAURANT') AS vertical,
          s.true_net_sales_millicents::text AS net_sales_mc,
          lb.fully_burdened_labor_millicents::text AS labor_mc,
          lb.salaried_prorated_millicents::text AS salaried_mc,
          inv.inv_cnt::int AS inv_cnt,
          inv.food_mc::text AS food_mc
        FROM "${schemaName}".locations l
        LEFT JOIN LATERAL (
          SELECT true_net_sales_millicents
          FROM "${schemaName}".daily_sales_ledgers
          WHERE location_id = l.id
          ORDER BY business_date DESC
          LIMIT 1
        ) s ON TRUE
        LEFT JOIN LATERAL (
          SELECT fully_burdened_labor_millicents, salaried_prorated_millicents
          FROM "${schemaName}".daily_labor_ledgers
          WHERE location_id = l.id
          ORDER BY business_date DESC
          LIMIT 1
        ) lb ON TRUE
        LEFT JOIN LATERAL (
          SELECT COUNT(*)::int AS inv_cnt, COALESCE(SUM(food_subtotal_millicents), 0) AS food_mc
          FROM "${schemaName}".invoices
          WHERE location_id = l.id
            AND math_verified = TRUE
            AND invoice_date >= CURRENT_DATE - INTERVAL '7 days'
        ) inv ON TRUE
        WHERE l.is_active = TRUE
        ORDER BY l.id ASC
      `)
    ]);

    const dbRows = (results[2] ?? []) as Array<{
      id: string;
      name: string;
      vertical: string;
      net_sales_mc: string | null;
      labor_mc: string | null;
      salaried_mc: string | null;
      inv_cnt: number;
      food_mc: string | null;
    }>;

    if (dbRows.length === 0) {
      return { source: "unsynced_empty_silo", schemaName, rows: [] };
    }

    const mapped: StoreSummaryRow[] = dbRows.map((r) => {
      const sales = r.net_sales_mc !== null ? BigInt(r.net_sales_mc) : null;
      const labor = r.labor_mc !== null ? BigInt(r.labor_mc) : null;
      const salaried = r.salaried_mc !== null ? BigInt(r.salaried_mc) : null;
      const food = r.inv_cnt > 0 && r.food_mc !== null ? BigInt(r.food_mc) : null;

      const kpiResult = computeRestaurantDailyKpisV2({
        locationId: r.id,
        businessDate: new Date().toISOString().slice(0, 10),
        isSynced: sales !== null || labor !== null || food !== null,
        trueNetSalesMillicents: sales,
        foodCostMillicents: food,
        burdenedLaborMillicents: labor,
        dailyOverheadMillicents: null,
        totalHoursMicro: null
      });

      const missingInputs: string[] = [];
      if (sales === null) missingInputs.push("pos_sales");
      if (food === null) missingInputs.push("food_cogs");
      if (labor === null) missingInputs.push("payroll_labor");

      const laborBps =
        sales !== null && labor !== null ? computeRatioBpsOrNull(labor, sales) : null;
      const foodBps =
        sales !== null && food !== null ? computeRatioBpsOrNull(food, sales) : null;

      let dayState: DayDataState;
      if (sales === null && labor === null && food === null) {
        dayState = "UNSYNCED";
      } else if (missingInputs.length > 0) {
        dayState = "PARTIAL";
      } else if (sales === 0n) {
        dayState = "ZERO_ACTIVITY";
      } else {
        dayState = "SYNCED";
      }

      return {
        id: r.id,
        name: r.name,
        vertical: r.vertical === "HOTEL" ? "HOTEL" : "RESTAURANT",
        dayState,
        missingInputs,
        netSalesMillicents: sales,
        foodPct: formatBpsPercentOrNoData(foodBps),
        laborPct: formatBpsPercentOrNoData(laborBps),
        primePct: formatBpsPercentOrNoData(kpiResult.primeCostBps),
        primeCostBps: kpiResult.primeCostBps,
        salariedPayrollMillicents: salaried,
        kpiResult
      };
    });

    return { source: "neon_tenant_silo", schemaName, rows: mapped };
  } catch {
    return { source: "unsynced_empty_silo", schemaName, rows: [] };
  }
}

/**
 * GET /api/dashboard/summary (AUD-036, AUD-095)
 * Dynamically routes every signed-in tenant strictly to its own isolated Neon schema
 * and enforces role-scoped visibility & location-level RLS filtering.
 * Zero tenant-specific special cases; zero invented default percentages.
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  const session = auth.session;

  const tenantWide = session.role === "OWNER" || session.role === "CPA_ADVISOR";
  const sessionView: "OWNER" | "CPA_ADVISOR" | "GM" | "CHEF" =
    session.role === "OWNER" || session.role === "CPA_ADVISOR"
      ? session.role
      : session.role === "GM" || session.role === "MULTI_UNIT_DIRECTOR"
        ? "GM"
        : "CHEF";

  const parsed = RoleQuerySchema.safeParse({
    role: req.nextUrl.searchParams.get("role") ?? sessionView,
    allowedLocations: req.nextUrl.searchParams.get("allowedLocations") ?? undefined
  });
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_ROLE_QUERY" }, { status: 400 });
  }

  const role = tenantWide ? parsed.data.role : sessionView;
  const { source, schemaName, rows } = await loadStoresFromTenantSilo(session.tenantId);

  let allowedSet: Set<string> | null = null;
  if (!tenantWide) {
    allowedSet = new Set(session.locations);
  } else if (role !== "OWNER" && role !== "CPA_ADVISOR") {
    const previewList = parsed.data.allowedLocations;
    allowedSet =
      previewList && previewList.trim().length > 0
        ? new Set(previewList.split(",").map((part: string) => part.trim()))
        : null;
  }

  const visible: Set<string> | null = allowedSet;
  const scopedStores = visible === null ? rows : rows.filter((s) => visible.has(s.id));

  const stores = scopedStores.map((s) => {
    const base = {
      id: s.id,
      name: s.name,
      vertical: s.vertical,
      dayState: s.dayState,
      missingInputs: s.missingInputs,
      foodPct: s.foodPct
    };
    if (role === "CHEF") {
      return { ...base, payrollPiiRedacted: true };
    }
    return {
      ...base,
      netSalesFormatted: formatMillicentsToUsdOrNoData(s.netSalesMillicents),
      laborPct: s.laborPct,
      primePct: s.primePct,
      primeCostBps: s.primeCostBps,
      ...(role === "OWNER" || role === "CPA_ADVISOR"
        ? { salariedPayrollFormatted: formatMillicentsToUsdOrNoData(s.salariedPayrollMillicents) }
        : { salariedPayrollRedactedForGm: true })
    };
  });

  // Server-computed group roll-up summing underlying amounts (never averages percentages in the browser)
  const rollupKpis =
    scopedStores.length > 0
      ? computeRestaurantRollupKpis(scopedStores.map((s) => s.kpiResult))
      : null;

  const groupRollup =
    rollupKpis && role !== "CHEF"
      ? {
          id: "ALL",
          name: `All ${scopedStores.length} Locations (Server Roll-Up)`,
          dayState: rollupKpis.isPartial ? ("PARTIAL" as const) : ("SYNCED" as const),
          missingInputs: rollupKpis.missingInputs,
          netSalesFormatted:
            rollupKpis.syncedOrZeroDays + rollupKpis.partialDays > 0
              ? formatMillicentsToUsdOrNoData(rollupKpis.totalNetSalesMillicents)
              : "No data",
          foodPct: formatBpsPercentOrNoData(rollupKpis.foodCostBps),
          laborPct: formatBpsPercentOrNoData(rollupKpis.laborCostBps),
          primePct: formatBpsPercentOrNoData(rollupKpis.primeCostBps),
          primeCostBps: rollupKpis.primeCostBps
        }
      : null;

  return NextResponse.json({
    dataSource: source,
    siloSchema: schemaName,
    role,
    visibleLocationCount: stores.length,
    groupRollup,
    stores
  });
}
