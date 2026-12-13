import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  formatBpsPercentOrNoData,
  formatMillicentsToUsdOrNoData,
  parseDecimalToMicroUnits,
  parseDollarsToMillicents
} from "@cashcall/domain-money";
import {
  detectLaborOvertimeDrift,
  detectShortShipAnomaly,
  detectSubstitutionUpcharge,
  detectUtilityPerOccupiedRoomSpike,
  evaluateNormalizedPriceCreep,
  type AnomalyDetectionResult
} from "@cashcall/integrations";
import { getControlDb, requireSession } from "../../../../lib/server-auth";
import { canWriteHotelNightAudit } from "../../../../lib/hotel-night-audit-repo";
import { persistOperationalAnomalyAlert } from "../../../../lib/anomalies-repo";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const ScanPayloadSchema = z.discriminatedUnion("scanType", [
  z.object({
    scanType: z.literal("PACK_PRICE_CREEP"),
    locationId: z.string().trim().min(2).max(80),
    vertical: z.enum(["RESTAURANT", "HOTEL"]),
    businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    referenceKey: z.string().trim().min(2).max(120),
    vendorName: z.string().trim().min(1).max(120),
    itemLabel: z.string().trim().min(1).max(160),
    currentCasePriceUsd: z.string().min(1),
    currentPackSpecRaw: z.string().trim().min(1).max(40),
    historicalObservations: z
      .array(
        z.object({
          casePriceUsd: z.string().min(1),
          packSpecRaw: z.string().trim().min(1).max(40)
        })
      )
      .max(90)
      .default([]),
    estimatedWeeklyBaseQty: z.string().optional(),
    thresholdBps: z.coerce.number().int().min(50).max(5000).default(300)
  }),
  z.object({
    scanType: z.literal("SUBSTITUTION"),
    locationId: z.string().trim().min(2).max(80),
    vertical: z.enum(["RESTAURANT", "HOTEL"]),
    businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    referenceKey: z.string().trim().min(2).max(120),
    vendorName: z.string().trim().min(1).max(120),
    itemLabel: z.string().trim().min(1).max(160),
    orderedVendorSku: z.string().trim().min(1).max(60),
    billedVendorSku: z.string().trim().min(1).max(60),
    orderedUnitCostUsd: z.string().nullable(),
    billedUnitCostUsd: z.string().min(1),
    billedBaseQty: z.string().min(1),
    baseUom: z.enum(["LB", "OZ", "GAL", "FL_OZ", "EA"]).default("LB"),
    thresholdBps: z.coerce.number().int().min(50).max(5000).default(300)
  }),
  z.object({
    scanType: z.literal("SHORT_SHIP"),
    locationId: z.string().trim().min(2).max(80),
    vertical: z.enum(["RESTAURANT", "HOTEL"]),
    businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    referenceKey: z.string().trim().min(2).max(120),
    vendorName: z.string().trim().min(1).max(120),
    itemLabel: z.string().trim().min(1).max(160),
    billedQty: z.string().min(1),
    receivedQty: z.string().min(1),
    unitPriceUsd: z.string().min(1)
  }),
  z.object({
    scanType: z.literal("UTILITY_SPIKE"),
    locationId: z.string().trim().min(2).max(80),
    businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    referenceKey: z.string().trim().min(2).max(120),
    utilityLabel: z.string().trim().min(1).max(80),
    currentAccruedUtilityUsd: z.string().min(1),
    currentOccupiedRooms: z.coerce.number().int().min(0).max(5000),
    trailingObservations: z
      .array(
        z.object({
          businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          accruedUtilityUsd: z.string().min(1),
          occupiedRooms: z.coerce.number().int().min(0).max(5000)
        })
      )
      .max(90)
      .default([]),
    thresholdBps: z.coerce.number().int().min(100).max(5000).default(1500)
  }),
  z.object({
    scanType: z.literal("LABOR_OT_DRIFT"),
    locationId: z.string().trim().min(2).max(80),
    vertical: z.enum(["RESTAURANT", "HOTEL"]),
    businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    referenceKey: z.string().trim().min(2).max(120),
    departmentLabel: z.string().trim().min(1).max(80),
    currentTotalWorkedMinutes: z.coerce.number().int().min(0),
    currentOvertimeMinutes: z.coerce.number().int().min(0),
    currentOvertimeCostUsd: z.string().min(1),
    trailingObservations: z
      .array(
        z.object({
          businessDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          totalWorkedMinutes: z.coerce.number().int().min(0),
          overtimeMinutes: z.coerce.number().int().min(0),
          overtimeCostUsd: z.string().min(1)
        })
      )
      .max(90)
      .default([]),
    thresholdBps: z.coerce.number().int().min(100).max(5000).default(1500)
  })
]);

/**
 * POST /api/anomalies/scan
 * Executes server-side integer anomaly detection (pack-size shrink, price creep,
 * substitution upcharge, short-ship, hotel utility $/occ-room spike, or labor OT drift)
 * and persists any triggered alert idempotently into `operational_anomaly_alerts`.
 */
export async function POST(req: NextRequest): Promise<NextResponse> {
  const auth = await requireSession(req);
  if (auth.denied) return auth.denied;
  const { session } = auth;

  const parsed = ScanPayloadSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_ANOMALY_SCAN_PAYLOAD" }, { status: 400 });
  }

  const data = parsed.data;
  if (!canWriteHotelNightAudit(session, data.locationId)) {
    return NextResponse.json({ error: "FORBIDDEN_LOCATION_SCOPE" }, { status: 403 });
  }

  let result: AnomalyDetectionResult;
  try {
    switch (data.scanType) {
      case "PACK_PRICE_CREEP":
        result = evaluateNormalizedPriceCreep({
          vertical: data.vertical,
          businessDate: data.businessDate,
          referenceKey: data.referenceKey,
          vendorName: data.vendorName,
          itemLabel: data.itemLabel,
          currentCasePriceMillicents: parseDollarsToMillicents(data.currentCasePriceUsd),
          currentPackSpecRaw: data.currentPackSpecRaw,
          historicalObservations: data.historicalObservations.map((o) => ({
            casePriceMillicents: parseDollarsToMillicents(o.casePriceUsd),
            packSpecRaw: o.packSpecRaw
          })),
          ...(data.estimatedWeeklyBaseQty
            ? { estimatedWeeklyBaseQtyMicro: parseDecimalToMicroUnits(data.estimatedWeeklyBaseQty) }
            : {}),
          thresholdBps: data.thresholdBps
        });
        break;

      case "SUBSTITUTION":
        result = detectSubstitutionUpcharge({
          vertical: data.vertical,
          businessDate: data.businessDate,
          referenceKey: data.referenceKey,
          vendorName: data.vendorName,
          itemLabel: data.itemLabel,
          orderedVendorSku: data.orderedVendorSku,
          billedVendorSku: data.billedVendorSku,
          orderedNormalizedUnitCostMillicents:
            data.orderedUnitCostUsd !== null
              ? parseDollarsToMillicents(data.orderedUnitCostUsd)
              : null,
          billedNormalizedUnitCostMillicents: parseDollarsToMillicents(data.billedUnitCostUsd),
          billedBaseQtyMicro: parseDecimalToMicroUnits(data.billedBaseQty),
          baseUom: data.baseUom,
          thresholdBps: data.thresholdBps
        });
        break;

      case "SHORT_SHIP":
        result = detectShortShipAnomaly({
          vertical: data.vertical,
          businessDate: data.businessDate,
          referenceKey: data.referenceKey,
          vendorName: data.vendorName,
          itemLabel: data.itemLabel,
          billedQtyMicro: parseDecimalToMicroUnits(data.billedQty),
          receivedQtyMicro: parseDecimalToMicroUnits(data.receivedQty),
          unitPriceMillicents: parseDollarsToMillicents(data.unitPriceUsd)
        });
        break;

      case "UTILITY_SPIKE":
        result = detectUtilityPerOccupiedRoomSpike({
          businessDate: data.businessDate,
          referenceKey: data.referenceKey,
          utilityLabel: data.utilityLabel,
          currentAccruedUtilityMillicents: parseDollarsToMillicents(data.currentAccruedUtilityUsd),
          currentOccupiedRooms: data.currentOccupiedRooms,
          trailingObservations: data.trailingObservations.map((o) => ({
            businessDate: o.businessDate,
            accruedUtilityMillicents: parseDollarsToMillicents(o.accruedUtilityUsd),
            occupiedRooms: o.occupiedRooms
          })),
          thresholdBps: data.thresholdBps
        });
        break;

      case "LABOR_OT_DRIFT":
        result = detectLaborOvertimeDrift({
          vertical: data.vertical,
          businessDate: data.businessDate,
          referenceKey: data.referenceKey,
          departmentLabel: data.departmentLabel,
          currentTotalWorkedMinutes: data.currentTotalWorkedMinutes,
          currentOvertimeMinutes: data.currentOvertimeMinutes,
          currentOvertimeCostMillicents: parseDollarsToMillicents(data.currentOvertimeCostUsd),
          trailingObservations: data.trailingObservations.map((o) => ({
            businessDate: o.businessDate,
            totalWorkedMinutes: o.totalWorkedMinutes,
            overtimeMinutes: o.overtimeMinutes,
            overtimeCostMillicents: parseDollarsToMillicents(o.overtimeCostUsd)
          })),
          thresholdBps: data.thresholdBps
        });
        break;
    }
  } catch {
    return NextResponse.json({ error: "INVALID_NUMERIC_INPUT" }, { status: 400 });
  }

  if (!result.shouldAlert) {
    return NextResponse.json({
      ok: true,
      shouldAlert: false,
      silenceReason: result.silenceReason,
      currentMetricFormatted: formatMillicentsToUsdOrNoData(result.currentMetricMillicents),
      baselineMetricFormatted: formatMillicentsToUsdOrNoData(result.baselineMetricMillicents),
      varianceFormatted: formatBpsPercentOrNoData(result.varianceBps, { decimals: 2 })
    });
  }

  const sql = getControlDb();
  let persistedId: string | null = null;
  let created = false;
  if (sql) {
    const saved = await persistOperationalAnomalyAlert({
      sql,
      session,
      locationId: data.locationId,
      alert: result.alert
    });
    persistedId = saved.id;
    created = saved.created;
  }

  return NextResponse.json({
    ok: true,
    shouldAlert: true,
    persistedId,
    created,
    alert: {
      alertCategory: result.alert.alertCategory,
      severity: result.alert.severity,
      itemLabel: result.alert.itemLabel,
      currentMetricFormatted: formatMillicentsToUsdOrNoData(result.alert.currentMetricMillicents),
      baselineMetricFormatted: formatMillicentsToUsdOrNoData(result.alert.baselineMetricMillicents),
      varianceFormatted: formatBpsPercentOrNoData(result.alert.varianceBps, { decimals: 2 }),
      estimatedImpactFormatted: formatMillicentsToUsdOrNoData(result.alert.estimatedImpactMillicents),
      summaryText: result.alert.summaryText,
      evidence: result.alert.evidence
    }
  });
}
