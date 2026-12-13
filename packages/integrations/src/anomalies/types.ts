/**
 * CashCall v2.0 — Phase 6 Operational Anomaly Detection Types.
 *
 * Engineering Rules enforced:
 *   - Integer minor units (BigInt millicents) & micro-units (10^6) end-to-end; ZERO floats.
 *   - Ratios are integer basis points (`null` on zero/missing denominator).
 *   - Zero or missing baselines NEVER emit an alert.
 *   - Strict threshold boundaries: e.g. 290 bps (2.9%) is silent when threshold is 300 bps (3.0%).
 */

export const ANOMALY_CATEGORIES = [
  "PRICE_CREEP",
  "PACK_SIZE_SHRINK",
  "SUBSTITUTION_UPCHARGE",
  "SHORT_SHIP",
  "UTILITY_PER_OCC_ROOM_SPIKE",
  "LABOR_OVERTIME_DRIFT"
] as const;

export type AnomalyCategory = (typeof ANOMALY_CATEGORIES)[number];

export type AnomalySeverity = "WARN" | "CRITICAL";

export type AnomalySilenceReason =
  | "NO_VALID_BASELINE"
  | "BELOW_THRESHOLD"
  | "BELOW_MIN_IMPACT_FLOOR"
  | "UNPARSEABLE_PACK_SPEC"
  | "INCOMPATIBLE_UOM_DIMENSION"
  | "NO_SUBSTITUTION"
  | "NO_SHORT_SHIP"
  | "ZERO_OCCUPIED_ROOMS"
  | "ZERO_WORKED_MINUTES";

export type AnomalyEvidencePrimitive = string | number | boolean | null;

export interface OperationalAnomalyAlert {
  readonly vertical: "RESTAURANT" | "HOTEL";
  readonly businessDate: string;
  readonly alertCategory: AnomalyCategory;
  readonly severity: AnomalySeverity;
  readonly referenceKey: string;
  readonly vendorName: string | null;
  readonly itemLabel: string;
  readonly currentMetricMillicents: bigint;
  readonly baselineMetricMillicents: bigint;
  readonly varianceBps: number | null;
  readonly estimatedImpactMillicents: bigint;
  readonly thresholdBps: number | null;
  readonly summaryText: string;
  readonly evidence: Readonly<Record<string, AnomalyEvidencePrimitive>>;
}

export type AnomalyDetectionResult =
  | {
      readonly shouldAlert: true;
      readonly alert: OperationalAnomalyAlert;
      readonly currentMetricMillicents: bigint;
      readonly baselineMetricMillicents: bigint;
      readonly varianceBps: number | null;
    }
  | {
      readonly shouldAlert: false;
      readonly silenceReason: AnomalySilenceReason;
      readonly currentMetricMillicents: bigint | null;
      readonly baselineMetricMillicents: bigint | null;
      readonly varianceBps: number | null;
    };
