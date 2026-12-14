import Constants from "expo-constants";
import { z } from "zod";
import { readSessionToken, type StoredSessionMeta } from "../security/biometric-gate";

const configuredBase =
  (Constants.expoConfig?.extra as { apiBaseUrl?: string } | undefined)?.apiBaseUrl ??
  process.env.EXPO_PUBLIC_API_BASE_URL ??
  "https://cashcall.io";

export const API_BASE_URL = configuredBase.replace(/\/+$/, "");

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

const LoginResponseSchema = z.object({
  authenticated: z.literal(true),
  userId: z.string().min(1),
  email: z.string().email(),
  tenantSlug: z.string().min(1),
  role: z.string().min(1),
  locations: z.array(z.string()).default([]),
  isSuperAdmin: z.boolean().default(false),
  sessionToken: z.string().min(10),
  expiresAt: z.number().int().positive()
});

export const DashboardStoreSchema = z.object({
  id: z.string(),
  name: z.string(),
  vertical: z.enum(["RESTAURANT", "HOTEL"]).default("RESTAURANT"),
  dayState: z.string().optional(),
  missingInputs: z.array(z.string()).default([]),
  foodPct: z.string(),
  netSalesFormatted: z.string().optional(),
  laborPct: z.string().optional(),
  primePct: z.string().optional(),
  primeCostBps: z.number().int().nullable().optional(),
  salariedPayrollFormatted: z.string().optional(),
  payrollPiiRedacted: z.boolean().optional(),
  salariedPayrollRedactedForGm: z.boolean().optional()
});

export const DashboardSummarySchema = z.object({
  dataSource: z.string(),
  siloSchema: z.string(),
  role: z.string(),
  visibleLocationCount: z.number().int().nonnegative(),
  groupRollup: z
    .object({
      id: z.string(),
      name: z.string(),
      dayState: z.string(),
      missingInputs: z.array(z.string()).default([]),
      netSalesFormatted: z.string(),
      foodPct: z.string(),
      laborPct: z.string(),
      primePct: z.string()
    })
    .nullable()
    .optional(),
  stores: z.array(DashboardStoreSchema)
});

export const HotelSnapshotsResponseSchema = z.object({
  hotelLocations: z.array(
    z.object({
      id: z.string(),
      code: z.string(),
      name: z.string(),
      timezone: z.string(),
      stateCode: z.string(),
      totalRooms: z.number().int(),
      franchiseFlag: z.string().nullable()
    })
  ),
  snapshots: z.array(
    z.object({
      id: z.string(),
      locationId: z.string(),
      businessDate: z.string(),
      dayState: z.string(),
      missingInputs: z.array(z.string()).default([]),
      availableRooms: z.number().int(),
      occupiedRooms: z.number().int(),
      effectiveRoomRevenueFormatted: z.string(),
      occupancyFormatted: z.string(),
      adrFormatted: z.string(),
      revparFormatted: z.string(),
      cporFormatted: z.string(),
      netRevparOperatingFormatted: z.string(),
      netRevparPostOtaFormatted: z.string()
    })
  )
});

export const HotelCostSummarySchema = z.object({
  opexTotalFormatted: z.string(),
  capexPipTotalFormatted: z.string(),
  surchargesTotalFormatted: z.string(),
  verifiedInvoiceCount: z.number().int(),
  hitlPendingCount: z.number().int(),
  accrualsByBucket: z.array(
    z.object({
      bucket: z.string(),
      totalFormatted: z.string()
    })
  ),
  housekeepingDays: z.array(
    z.object({
      businessDate: z.string(),
      workedMinutes: z.number().int(),
      overtimeMinutes: z.number().int(),
      checkoutsCount: z.number().int(),
      stayoversCount: z.number().int(),
      burdenedLaborFormatted: z.string(),
      minutesPerCheckoutEqFormatted: z.string(),
      alertThresholdMin: z.number().int(),
      isOverThreshold: z.boolean()
    })
  )
});

export const ReconciliationMismatchesSchema = z.object({
  openMismatchCount: z.number().int(),
  cleanMatchCount: z.number().int(),
  totalOpenLeakageFormatted: z.string(),
  mismatches: z.array(
    z.object({
      id: z.string(),
      locationId: z.string(),
      vertical: z.string(),
      provider: z.string(),
      businessDate: z.string(),
      referenceId: z.string(),
      classification: z.string(),
      severity: z.string(),
      expectedFormatted: z.string(),
      actualFormatted: z.string(),
      varianceFormatted: z.string(),
      summaryText: z.string(),
      status: z.string()
    })
  )
});

export const MobileAnomaliesSchema = z.object({
  openCount: z.number().int(),
  criticalCount: z.number().int(),
  totalOpenImpactFormatted: z.string(),
  alerts: z.array(
    z.object({
      id: z.string(),
      locationId: z.string(),
      vertical: z.string(),
      businessDate: z.string(),
      alertCategory: z.string(),
      severity: z.string(),
      vendorName: z.string().nullable(),
      itemLabel: z.string(),
      currentMetricFormatted: z.string(),
      baselineMetricFormatted: z.string(),
      varianceFormatted: z.string(),
      estimatedImpactFormatted: z.string(),
      summaryText: z.string(),
      status: z.string()
    })
  )
});

export const CpaOverviewSchema = z.object({
  role: z.string(),
  readOnly: z.boolean(),
  locations: z.array(
    z.object({
      id: z.string(),
      code: z.string(),
      name: z.string(),
      vertical: z.string(),
      stateCode: z.string()
    })
  ),
  closedPeriods: z.array(
    z.object({
      id: z.string(),
      locationId: z.string(),
      vertical: z.string(),
      periodStart: z.string(),
      periodEnd: z.string(),
      status: z.string(),
      revenueFormatted: z.string(),
      opexFormatted: z.string(),
      capexPipFormatted: z.string(),
      ledgerSha256Checksum: z.string().nullable()
    })
  )
});

export const InvoiceIngestResponseSchema = z.object({
  accepted: z.boolean(),
  persistedToSilo: z.boolean(),
  tenantId: z.string(),
  duplicateReason: z.string().nullable(),
  invoiceId: z.string().nullable(),
  status: z.string().nullable(),
  mathVerified: z.boolean(),
  routedToHitl: z.boolean(),
  failureReasons: z.array(z.string()),
  foodSubtotalFormatted: z.string(),
  surchargesFormatted: z.string()
});

export type DashboardStore = z.infer<typeof DashboardStoreSchema>;
export type DashboardSummary = z.infer<typeof DashboardSummarySchema>;
export type HotelSnapshotsResponse = z.infer<typeof HotelSnapshotsResponseSchema>;
export type HotelCostSummary = z.infer<typeof HotelCostSummarySchema>;
export type ReconciliationMismatchesResponse = z.infer<typeof ReconciliationMismatchesSchema>;
export type MobileAnomaliesResponse = z.infer<typeof MobileAnomaliesSchema>;
export type CpaOverviewResponse = z.infer<typeof CpaOverviewSchema>;
export type InvoiceIngestResponse = z.infer<typeof InvoiceIngestResponseSchema>;

export interface LoginResult {
  readonly token: string;
  readonly meta: StoredSessionMeta;
}

export interface InvoiceOcrLineInput {
  readonly description: string;
  readonly packSpec: string;
  readonly qty: number;
  readonly unitPriceUsd: string;
  readonly extendedUsd: string;
  readonly confidenceBps?: number;
}

export interface InvoiceOcrIngestInput {
  readonly locationId: string;
  readonly vendorId: string;
  readonly invoiceNumber: string;
  readonly invoiceDate: string;
  readonly headerConfidenceBps: number;
  readonly totalUsd: string;
  readonly lines: readonly InvoiceOcrLineInput[];
}

async function requestJson(
  path: string,
  init: {
    method?: "GET" | "POST" | "PATCH";
    body?: unknown;
    auth?: boolean;
    extraHeaders?: Record<string, string>;
    timeoutMs?: number;
  } = {}
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), init.timeoutMs ?? 15_000);

  try {
    const headers: Record<string, string> = {
      Accept: "application/json",
      "x-cc-client": "mobile",
      ...init.extraHeaders
    };
    if (init.body !== undefined) {
      headers["Content-Type"] = "application/json";
    }
    if (init.auth !== false) {
      const token = await readSessionToken();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    }

    const res = await fetch(`${API_BASE_URL}${path}`, {
      method: init.method ?? "GET",
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: controller.signal
    });

    const text = await res.text();
    let json: unknown = null;
    if (text.length > 0) {
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
    }

    if (!res.ok) {
      const errObj = (json && typeof json === "object" ? json : {}) as {
        error?: string;
        message?: string;
      };
      throw new ApiError(
        res.status,
        errObj.error ?? `HTTP_${res.status}`,
        errObj.message ?? errObj.error ?? `Request failed (HTTP ${res.status})`
      );
    }

    return json;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new ApiError(0, "TIMEOUT", "Request timed out — check cellular/Wi-Fi signal.");
    }
    throw new ApiError(0, "NETWORK_ERROR", "Unable to reach cashcall.io — operating offline.");
  } finally {
    clearTimeout(timer);
  }
}

export async function loginMobile(params: {
  email: string;
  password: string;
  totpCode?: string;
}): Promise<LoginResult> {
  const raw = await requestJson("/api/auth/login", {
    method: "POST",
    auth: false,
    body: {
      email: params.email.trim().toLowerCase(),
      password: params.password,
      ...(params.totpCode?.trim() ? { totpCode: params.totpCode.trim() } : {})
    }
  });
  const parsed = LoginResponseSchema.parse(raw);
  return {
    token: parsed.sessionToken,
    meta: {
      userId: parsed.userId,
      email: parsed.email,
      tenantSlug: parsed.tenantSlug,
      role: parsed.role,
      locations: parsed.locations,
      isSuperAdmin: parsed.isSuperAdmin,
      expiresAt: parsed.expiresAt
    }
  };
}

export async function logoutMobile(): Promise<void> {
  try {
    await requestJson("/api/auth/logout", { method: "POST", auth: true, timeoutMs: 6_000 });
  } catch {
    // Always clear local Keystore even if offline
  }
}

export async function fetchDashboardSummary(): Promise<DashboardSummary> {
  const raw = await requestJson("/api/dashboard/summary", { auth: true });
  return DashboardSummarySchema.parse(raw);
}

export async function fetchHotelSnapshots(locationId?: string): Promise<HotelSnapshotsResponse> {
  const q = locationId ? `?locationId=${encodeURIComponent(locationId)}` : "";
  const raw = await requestJson(`/api/hotel/night-audit/snapshots${q}`, { auth: true });
  return HotelSnapshotsResponseSchema.parse(raw);
}

export async function fetchHotelCostSummary(locationId?: string): Promise<HotelCostSummary> {
  const q = locationId ? `?locationId=${encodeURIComponent(locationId)}` : "";
  const raw = await requestJson(`/api/hotel/costs/summary${q}`, { auth: true });
  return HotelCostSummarySchema.parse(raw);
}

export async function fetchReconciliationMismatches(
  vertical?: "HOTEL" | "RESTAURANT"
): Promise<ReconciliationMismatchesResponse> {
  const q = vertical ? `?vertical=${encodeURIComponent(vertical)}` : "";
  const raw = await requestJson(`/api/reconciliation/mismatches${q}`, { auth: true });
  return ReconciliationMismatchesSchema.parse(raw);
}

export async function fetchMobileAnomalies(
  vertical?: "HOTEL" | "RESTAURANT"
): Promise<MobileAnomaliesResponse> {
  const q = vertical ? `?vertical=${encodeURIComponent(vertical)}` : "";
  const raw = await requestJson(`/api/anomalies${q}`, { auth: true });
  return MobileAnomaliesSchema.parse(raw);
}

export async function updateAnomalyStatus(params: {
  alertId: string;
  locationId: string;
  status: "ACKNOWLEDGED" | "DISPUTED" | "RESOLVED";
}): Promise<void> {
  await requestJson("/api/anomalies", {
    method: "PATCH",
    auth: true,
    body: params
  });
}

export async function fetchCpaOverview(): Promise<CpaOverviewResponse> {
  const raw = await requestJson("/api/cpa/pnl", { auth: true });
  return CpaOverviewSchema.parse(raw);
}

/**
 * Fetches static public sandbox metadata — strictly reads server-formatted
 * strings with zero floating-point client calculations.
 */
export async function fetchPublicSandbox(): Promise<{
  readonly dailyFlashCount: number;
  readonly alertCount: number;
  readonly weeklyAlertTotalUsd: string;
}> {
  const raw = (await requestJson("/api/sandbox", { auth: false })) as {
    days?: unknown[];
    priceAlerts?: unknown[];
    priceTrackerHeaderTotalFormatted?: string;
  };
  const days = Array.isArray(raw?.days) ? raw.days : [];
  const alerts = Array.isArray(raw?.priceAlerts) ? raw.priceAlerts : [];
  return {
    dailyFlashCount: days.length,
    alertCount: alerts.length,
    weeklyAlertTotalUsd:
      typeof raw?.priceTrackerHeaderTotalFormatted === "string" &&
      raw.priceTrackerHeaderTotalFormatted.length > 0
        ? raw.priceTrackerHeaderTotalFormatted
        : "No data"
  };
}

export async function ingestInvoiceOcr(
  input: InvoiceOcrIngestInput
): Promise<InvoiceIngestResponse> {
  const raw = await requestJson("/api/invoices/ingest", {
    method: "POST",
    auth: true,
    body: {
      mode: "OCR_JSON",
      locationId: input.locationId,
      vendorId: input.vendorId,
      invoiceNumber: input.invoiceNumber,
      invoiceDate: input.invoiceDate,
      headerConfidenceBps: input.headerConfidenceBps,
      totalUsd: input.totalUsd,
      lines: input.lines.map((l) => ({
        description: l.description,
        packSpec: l.packSpec,
        qty: l.qty,
        unitPriceUsd: l.unitPriceUsd,
        extendedUsd: l.extendedUsd,
        confidenceBps: l.confidenceBps ?? 9850
      }))
    }
  });
  return InvoiceIngestResponseSchema.parse(raw);
}
