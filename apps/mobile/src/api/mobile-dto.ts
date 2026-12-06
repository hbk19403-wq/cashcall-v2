import { z } from "zod";

export const StatusSeveritySchema = z.enum(["on_target", "watch", "over_budget"]);

export const MobileAlertCardSchema = z.discriminatedUnion("kind", [
  z.object({
    id: z.string(),
    kind: z.literal("price_spike"),
    locationId: z.string(),
    invoiceId: z.string(),
    canonicalSkuName: z.string(),
    vendorName: z.string(),
    currentUnitCents: z.number().int(),
    baselineUnitCents: z.number().int(),
    uom: z.enum(["lb", "oz", "ea", "qt", "gal", "ct"]),
    variancePct: z.number(),
    weeklyImpactCents: z.number().int(),
    peerBestVendor: z.string().nullable(),
    peerBestUnitCents: z.number().int().nullable()
  }),
  z.object({
    id: z.string(),
    kind: z.literal("shift_overtime"),
    locationId: z.string(),
    workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    shiftBucket: z.enum(["prep", "lunch", "dinner", "late_night"]),
    overtimeHours: z.number().nonnegative(),
    overtimePremiumCents: z.number().int(),
    affectedStaffCount: z.number().int().positive()
  })
]);

export const TodaySnapshotResponseSchema = z.object({
  scope: z.enum(["all_locations", "single_location"]),
  activeLocationCount: z.number().int().positive(),
  locationId: z.string().nullable(),
  locationName: z.string(),
  businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  posSyncHealth: z.object({
    provider: z.enum(["toast", "square", "clover", "csv"]),
    status: z.enum(["synced", "reauth_required", "delayed"]),
    lastSyncedLabel: z.string()
  }),
  pnl: z.object({
    netSalesCents: z.number().int(),
    netProfitCents: z.number().int(),
    netMarginPct: z.number(),
    foodCost7dPct: z.number(),
    foodTargetPct: z.number(),
    foodCostCents: z.number().int(),
    laborCostPct: z.number(),
    laborTargetPct: z.number(),
    laborCostCents: z.number().int(),
    primeCostPct: z.number(),
    overheadCents: z.number().int(),
    severity: StatusSeveritySchema
  }),
  alerts: z.array(MobileAlertCardSchema),
  pendingOfflineUploads: z.number().int().nonnegative().default(0)
});

export type MobileAlertCard = z.infer<typeof MobileAlertCardSchema>;
export type TodaySnapshotResponse = z.infer<typeof TodaySnapshotResponseSchema>;

export function formatCentsUsd(cents: number, opts?: { showPlus?: boolean; whole?: boolean }): string {
  const sign = cents < 0 ? "-" : opts?.showPlus && cents > 0 ? "+" : "";
  const abs = Math.abs(cents) / 100;
  return `${sign}$${abs.toLocaleString("en-US", {
    minimumFractionDigits: opts?.whole ? 0 : 2,
    maximumFractionDigits: opts?.whole ? 0 : 2
  })}`;
}

export const DEMO_TODAY_SNAPSHOT: TodaySnapshotResponse = {
  scope: "single_location",
  activeLocationCount: 35,
  locationId: "hbk-atl",
  locationName: "HBK Atlanta",
  businessDate: "2026-11-20",
  posSyncHealth: { provider: "toast", status: "synced", lastSyncedLabel: "Toast synced 2:04 AM" },
  pnl: {
    netSalesCents: 1_003_800,
    netProfitCents: 184_700,
    netMarginPct: 18.4,
    foodCost7dPct: 27.4,
    foodTargetPct: 28.0,
    foodCostCents: 275_041,
    laborCostPct: 29.1,
    laborTargetPct: 29.0,
    laborCostCents: 292_387,
    primeCostPct: 56.5,
    overheadCents: 251_672,
    severity: "on_target"
  },
  alerts: [
    {
      id: "alt-chkn",
      kind: "price_spike",
      locationId: "hbk-atl",
      invoiceId: "SYS-8849201",
      canonicalSkuName: "Chicken Breast Bnls Sknls",
      vendorName: "Sysco Atlanta",
      currentUnitCents: 342,
      baselineUnitCents: 289,
      uom: "lb",
      variancePct: 18.3,
      weeklyImpactCents: 30_740,
      peerBestVendor: "US Foods",
      peerBestUnitCents: 294
    },
    {
      id: "alt-ot",
      kind: "shift_overtime",
      locationId: "hbk-atl",
      workDate: "2026-11-20",
      shiftBucket: "dinner",
      overtimeHours: 3.2,
      overtimePremiumCents: 2918,
      affectedStaffCount: 2
    }
  ],
  pendingOfflineUploads: 0
};
