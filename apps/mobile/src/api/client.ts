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
  foodPct: z.string(),
  netSalesFormatted: z.string().optional(),
  laborPct: z.string().optional(),
  salariedPayrollFormatted: z.string().optional(),
  payrollPiiRedacted: z.boolean().optional(),
  salariedPayrollRedactedForGm: z.boolean().optional()
});

export const DashboardSummarySchema = z.object({
  dataSource: z.enum(["neon_tenant_silo", "deterministic_fallback", "new_tenant_empty_silo"]),
  siloSchema: z.string(),
  role: z.string(),
  visibleLocationCount: z.number().int().nonnegative(),
  stores: z.array(DashboardStoreSchema)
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

export const ApPayResponseSchema = z.object({
  paymentId: z.string(),
  status: z.string(),
  operatorFeeFormatted: z.string(),
  netCashDisbursedFormatted: z.string(),
  ledgerDiscrepancyMillicents: z.string()
});

export const PriceDisputeResponseSchema = z.object({
  dispatched: z.boolean()
});

export const HealthResponseSchema = z.object({
  status: z.string().optional(),
  ok: z.boolean().optional()
});

export type DashboardStore = z.infer<typeof DashboardStoreSchema>;
export type DashboardSummary = z.infer<typeof DashboardSummarySchema>;
export type InvoiceIngestResponse = z.infer<typeof InvoiceIngestResponseSchema>;
export type ApPayResponse = z.infer<typeof ApPayResponseSchema>;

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
    method?: "GET" | "POST";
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
    // Always clear local Keystore even if offline in walk-in cooler
  }
}

export async function checkApiHealth(): Promise<boolean> {
  try {
    const raw = await requestJson("/api/health", { auth: false, timeoutMs: 6_000 });
    const parsed = HealthResponseSchema.safeParse(raw);
    return parsed.success;
  } catch {
    return false;
  }
}

export async function fetchDashboardSummary(): Promise<DashboardSummary> {
  const raw = await requestJson("/api/dashboard/summary", { auth: true });
  return DashboardSummarySchema.parse(raw);
}

export async function fetchPublicSandbox(): Promise<{
  readonly dailyFlashCount: number;
  readonly alertCount: number;
  readonly weeklyAlertTotalUsd: string;
}> {
  const raw = (await requestJson("/api/sandbox", { auth: false })) as {
    days?: unknown[];
    priceAlerts?: Array<{ weeklyImpactMillicents?: string | number }>;
    priceTrackerHeaderTotalFormatted?: string;
  };
  const days = Array.isArray(raw?.days) ? raw.days : [];
  const alerts = Array.isArray(raw?.priceAlerts) ? raw.priceAlerts : [];
  if (typeof raw?.priceTrackerHeaderTotalFormatted === "string" && raw.priceTrackerHeaderTotalFormatted.length > 0) {
    return {
      dailyFlashCount: days.length,
      alertCount: alerts.length,
      weeklyAlertTotalUsd: raw.priceTrackerHeaderTotalFormatted
    };
  }
  let sumMc = 0;
  for (const a of alerts) {
    const n = Number(a?.weeklyImpactMillicents ?? 0);
    if (Number.isFinite(n)) sumMc += n;
  }
  const usd = (sumMc / 100_000).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  return {
    dailyFlashCount: days.length,
    alertCount: alerts.length,
    weeklyAlertTotalUsd: `+$${usd}`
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

export async function submitApPayment(input: {
  invoiceId: string;
  vendorId: string;
  vendorW9Verified: boolean;
  rail: "ACH_FREE" | "VIRTUAL_CARD";
  grossInvoiceUsd: string;
  operatingBalanceUsd: string;
  initiatedByUserId: string;
  secondApproverUserId?: string;
}): Promise<ApPayResponse> {
  const raw = await requestJson("/api/ap/pay", {
    method: "POST",
    auth: true,
    body: {
      ...input,
      creditAppliedUsd: "0.00"
    }
  });
  return ApPayResponseSchema.parse(raw);
}

export async function submitPriceDispute(input: {
  restaurantName: string;
  vendorName: string;
  vendorRepEmail: string;
  ownerEmail: string;
  invoiceNumber: string;
  itemDescription: string;
  currentUnitCostUsd: string;
  baselineUnitCostUsd: string;
  varianceBps: number;
  weeklyImpactUsd: string;
  croppedInvoiceS3Key: string;
}): Promise<{ dispatched: boolean }> {
  const raw = await requestJson("/api/price-guard/dispute", {
    method: "POST",
    auth: true,
    body: input
  });
  return PriceDisputeResponseSchema.parse(raw);
}
