/**
 * CashCall v2 — Live QuickBooks Online (Intuit OAuth 2.0), Square POS (OAuth 2.0) & Toast POS Engine
 *
 * Security Invariants:
 *  1. Every OAuth access/refresh token payload is encrypted at rest using per-tenant HKDF + AES-256-GCM
 *     with AAD bound strictly to `oauth:<tenantId>:<provider>:v1` (zero cross-tenant decryption possible).
 *  2. OAuth state nonces are 256-bit CSPRNG tokens stored only as SHA-256 hashes with 15-min TTL & single-use consumption.
 *  3. All POS daily sales & QBO accounting rows write strictly inside the caller's isolated Neon schema (`tenant_<id>`).
 */

import crypto from "node:crypto";
import { URLSearchParams } from "node:url";
import { parseDollarsToMillicents } from "@cashcall/domain-money";
import { getSessionSecret, newId, sha256Hex, type Sql } from "./server-auth";
import { resolveTenantSchemaName, tenantSchemaExists } from "./tenant-silo";

export type LiveIntegrationProvider = "QBO" | "SQUARE" | "TOAST" | "CLOVER" | "XERO" | "PAYROLL";

export interface StoredTokenBundle {
  readonly accessToken: string;
  readonly refreshToken?: string | undefined;
  readonly tokenType?: string | undefined;
  readonly realmId?: string | undefined;
  readonly merchantId?: string | undefined;
  readonly xeroTenantId?: string | undefined;
  readonly toastRestaurantGuid?: string | undefined;
}

// ── Per-Tenant AES-256-GCM Token Vault ──────────────────────────────────────

function deriveOAuthVaultKey(tenantId: string, masterSecret: string): Buffer {
  return Buffer.from(
    crypto.hkdfSync(
      "sha256",
      Buffer.from(masterSecret, "utf8"),
      Buffer.from("cashcall-v2-oauth-vault", "utf8"),
      Buffer.from(`tenant-oauth-key:${tenantId}`, "utf8"),
      32
    )
  );
}

export function encryptIntegrationTokens(params: {
  readonly tenantId: string;
  readonly provider: LiveIntegrationProvider;
  readonly bundle: StoredTokenBundle;
  readonly masterSecret: string;
}): { readonly ctHex: string; readonly ivHex: string; readonly tagHex: string } {
  const key = deriveOAuthVaultKey(params.tenantId, params.masterSecret);
  try {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(Buffer.from(`oauth:${params.tenantId}:${params.provider}:v1`, "utf8"));
    const plaintext = JSON.stringify(params.bundle);
    const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
    return {
      ctHex: ct.toString("hex"),
      ivHex: iv.toString("hex"),
      tagHex: cipher.getAuthTag().toString("hex")
    };
  } finally {
    key.fill(0);
  }
}

export function decryptIntegrationTokens(params: {
  readonly tenantId: string;
  readonly provider: LiveIntegrationProvider;
  readonly ctHex: string;
  readonly ivHex: string;
  readonly tagHex: string;
  readonly masterSecret: string;
}): StoredTokenBundle | null {
  const key = deriveOAuthVaultKey(params.tenantId, params.masterSecret);
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(params.ivHex, "hex"));
    decipher.setAAD(Buffer.from(`oauth:${params.tenantId}:${params.provider}:v1`, "utf8"));
    decipher.setAuthTag(Buffer.from(params.tagHex, "hex"));
    const pt = Buffer.concat([
      decipher.update(Buffer.from(params.ctHex, "hex")),
      decipher.final()
    ]).toString("utf8");
    return JSON.parse(pt) as StoredTokenBundle;
  } catch {
    return null;
  } finally {
    key.fill(0);
  }
}

// ── Single-Use OAuth CSRF State Nonces ──────────────────────────────────────

export async function mintOAuthStateNonce(params: {
  readonly sql: Sql;
  readonly tenantId: string;
  readonly userId: string;
  readonly provider: LiveIntegrationProvider;
  readonly returnTo?: string | undefined;
}): Promise<string> {
  const plainState = crypto.randomBytes(32).toString("base64url");
  const stateHash = sha256Hex(plainState);
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  await params.sql`
    INSERT INTO oauth_state_nonces (state_sha256, tenant_id, user_id, provider, return_to, expires_at)
    VALUES (
      ${stateHash}, ${params.tenantId}, ${params.userId}, ${params.provider},
      ${params.returnTo ?? "/settings/integrations"}, ${expiresAt}::timestamptz
    )
  `;
  return plainState;
}

export async function consumeOAuthStateNonce(params: {
  readonly sql: Sql;
  readonly plainState: string;
  readonly expectedProvider: LiveIntegrationProvider;
}): Promise<{ tenantId: string; userId: string; returnTo: string } | null> {
  if (!params.plainState || params.plainState.length < 16) return null;
  const stateHash = sha256Hex(params.plainState);
  const rows = (await params.sql`
    UPDATE oauth_state_nonces
    SET consumed_at = NOW()
    WHERE state_sha256 = ${stateHash}
      AND provider = ${params.expectedProvider}
      AND consumed_at IS NULL
      AND expires_at > NOW()
    RETURNING tenant_id, user_id, return_to
  `) as Array<{ tenant_id: string; user_id: string; return_to: string }>;
  const hit = rows[0];
  if (!hit) return null;
  return { tenantId: hit.tenant_id, userId: hit.user_id, returnTo: hit.return_to };
}

// ── Env Readiness Inspection ────────────────────────────────────────────────

export function getProviderEnvStatus() {
  const qboEnv = (process.env["INTUIT_ENV"] || "production").toLowerCase() === "sandbox" ? "SANDBOX" : "PRODUCTION";
  const squareEnv = (process.env["SQUARE_ENV"] || "production").toLowerCase() === "sandbox" ? "SANDBOX" : "PRODUCTION";
  const cloverEnv = (process.env["CLOVER_ENV"] || "production").toLowerCase() === "sandbox" ? "SANDBOX" : "PRODUCTION";
  return {
    qboConfigured: Boolean(process.env["INTUIT_CLIENT_ID"] && process.env["INTUIT_CLIENT_SECRET"]),
    qboEnv,
    xeroConfigured: Boolean(process.env["XERO_CLIENT_ID"] && process.env["XERO_CLIENT_SECRET"]),
    squareConfigured: Boolean(process.env["SQUARE_APPLICATION_ID"] && process.env["SQUARE_APPLICATION_SECRET"]),
    squareEnv,
    cloverConfigured: Boolean(process.env["CLOVER_APP_ID"] && process.env["CLOVER_APP_SECRET"]),
    cloverEnv,
    toastPartnerApiConfigured: Boolean(process.env["TOAST_CLIENT_ID"] && process.env["TOAST_CLIENT_SECRET"])
  } as const;
}

// ── QuickBooks Online (Intuit OAuth 2.0 + Accounting v3 REST) ───────────────

export function getQboRedirectUri(origin: string): string {
  return process.env["INTUIT_REDIRECT_URI"] || `${origin}/api/integrations/qbo/callback`;
}

export function buildQboAuthorizeUrl(params: {
  readonly state: string;
  readonly origin: string;
  readonly clientId?: string | undefined;
}): string {
  const clientId = params.clientId ?? process.env["INTUIT_CLIENT_ID"] ?? "";
  const qs = new URLSearchParams({
    client_id: clientId,
    response_type: "code",
    scope: "com.intuit.quickbooks.accounting",
    redirect_uri: getQboRedirectUri(params.origin),
    state: params.state
  });
  return `https://appcenter.intuit.com/connect/oauth2?${qs.toString()}`;
}

export async function exchangeQboAuthCode(params: {
  readonly code: string;
  readonly origin: string;
}): Promise<{
  accessToken: string;
  refreshToken: string;
  expiresInSeconds: number;
  refreshExpiresInSeconds: number;
}> {
  const clientId = process.env["INTUIT_CLIENT_ID"] ?? "";
  const clientSecret = process.env["INTUIT_CLIENT_SECRET"] ?? "";
  const basic = Buffer.from(`${clientId}:${clientSecret}`, "utf8").toString("base64");
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: params.code,
    redirect_uri: getQboRedirectUri(params.origin)
  });

  const res = await fetch("https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer", {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: body.toString()
  });
  if (!res.ok) {
    throw new Error(`INTUIT_TOKEN_EXCHANGE_FAILED_${res.status}`);
  }
  const data = (await res.json()) as {
    access_token: string;
    refresh_token: string;
    expires_in: number;
    x_refresh_token_expires_in?: number;
  };
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresInSeconds: Number(data.expires_in || 3600),
    refreshExpiresInSeconds: Number(data.x_refresh_token_expires_in || 8_726_400)
  };
}

export async function refreshQboAccessToken(refreshToken: string): Promise<{
  accessToken: string;
  refreshToken: string;
  expiresInSeconds: number;
}> {
  const clientId = process.env["INTUIT_CLIENT_ID"] ?? "";
  const clientSecret = process.env["INTUIT_CLIENT_SECRET"] ?? "";
  const basic = Buffer.from(`${clientId}:${clientSecret}`, "utf8").toString("base64");
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: refreshToken
  });

  const res = await fetch("https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer", {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: body.toString()
  });
  if (!res.ok) {
    throw new Error(`INTUIT_REFRESH_FAILED_${res.status}`);
  }
  const data = (await res.json()) as {
    access_token: string;
    refresh_token: string;
    expires_in: number;
  };
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || refreshToken,
    expiresInSeconds: Number(data.expires_in || 3600)
  };
}

function qboApiBaseUrl(env: string): string {
  return env === "SANDBOX"
    ? "https://sandbox-quickbooks.api.intuit.com"
    : "https://quickbooks.api.intuit.com";
}

export async function fetchQboCompanyInfo(params: {
  readonly accessToken: string;
  readonly realmId: string;
  readonly env: string;
}): Promise<{ companyName: string; country: string }> {
  const url = `${qboApiBaseUrl(params.env)}/v3/company/${encodeURIComponent(params.realmId)}/companyinfo/${encodeURIComponent(params.realmId)}?minorversion=73`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      Accept: "application/json"
    }
  });
  if (!res.ok) {
    return { companyName: `QBO Realm ${params.realmId}`, country: "US" };
  }
  const json = (await res.json()) as {
    CompanyInfo?: { CompanyName?: string; Country?: string };
  };
  return {
    companyName: json.CompanyInfo?.CompanyName || `QBO Realm ${params.realmId}`,
    country: json.CompanyInfo?.Country || "US"
  };
}

export async function fetchQboChartOfAccountsSummary(params: {
  readonly accessToken: string;
  readonly realmId: string;
  readonly env: string;
}): Promise<{
  totalAccounts: number;
  foodCogsAccount: { id: string; name: string } | null;
  apAccount: { id: string; name: string } | null;
  salesAccount: { id: string; name: string } | null;
}> {
  const query = encodeURIComponent("SELECT Id, Name, AccountType, AccountSubType FROM Account WHERE Active = true MAXRESULTS 200");
  const url = `${qboApiBaseUrl(params.env)}/v3/company/${encodeURIComponent(params.realmId)}/query?query=${query}&minorversion=73`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      Accept: "application/json"
    }
  });
  if (!res.ok) {
    throw new Error(`QBO_COA_QUERY_FAILED_${res.status}`);
  }
  const data = (await res.json()) as {
    QueryResponse?: {
      Account?: Array<{ Id: string; Name: string; AccountType: string; AccountSubType?: string }>;
    };
  };
  const accounts = data.QueryResponse?.Account ?? [];
  const foodCogs =
    accounts.find((a) => a.AccountType === "Cost of Goods Sold" && /food|cogs|supplies/i.test(a.Name)) ??
    accounts.find((a) => a.AccountType === "Cost of Goods Sold") ??
    null;
  const ap = accounts.find((a) => a.AccountType === "Accounts Payable") ?? null;
  const sales =
    accounts.find((a) => a.AccountType === "Income" && /food|sales|pos|revenue/i.test(a.Name)) ??
    accounts.find((a) => a.AccountType === "Income") ??
    null;

  return {
    totalAccounts: accounts.length,
    foodCogsAccount: foodCogs ? { id: foodCogs.Id, name: foodCogs.Name } : null,
    apAccount: ap ? { id: ap.Id, name: ap.Name } : null,
    salesAccount: sales ? { id: sales.Id, name: sales.Name } : null
  };
}

// ── Square POS (OAuth 2.0 + Daily Sales Pull) ───────────────────────────────

function squareBaseUrl(env: string): string {
  return env === "SANDBOX" ? "https://connect.squareupsandbox.com" : "https://connect.squareup.com";
}

export function getSquareRedirectUri(origin: string): string {
  return process.env["SQUARE_REDIRECT_URI"] || `${origin}/api/integrations/square/callback`;
}

export function buildSquareAuthorizeUrl(params: {
  readonly state: string;
  readonly origin: string;
  readonly appId?: string | undefined;
  readonly env?: string | undefined;
}): string {
  const env = params.env ?? getProviderEnvStatus().squareEnv;
  const appId = params.appId ?? process.env["SQUARE_APPLICATION_ID"] ?? "";
  const qs = new URLSearchParams({
    client_id: appId,
    scope: "MERCHANT_PROFILE_READ ITEMS_READ ORDERS_READ PAYMENTS_READ",
    session: "false",
    state: params.state,
    redirect_uri: getSquareRedirectUri(params.origin)
  });
  return `${squareBaseUrl(env)}/oauth2/authorize?${qs.toString()}`;
}

export async function exchangeSquareAuthCode(params: {
  readonly code: string;
  readonly origin: string;
  readonly env: string;
}): Promise<{
  accessToken: string;
  refreshToken: string;
  merchantId: string;
  expiresAtIso: string;
}> {
  const res = await fetch(`${squareBaseUrl(params.env)}/oauth2/token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Square-Version": "2025-01-23"
    },
    body: JSON.stringify({
      client_id: process.env["SQUARE_APPLICATION_ID"] ?? "",
      client_secret: process.env["SQUARE_APPLICATION_SECRET"] ?? "",
      code: params.code,
      grant_type: "authorization_code",
      redirect_uri: getSquareRedirectUri(params.origin)
    })
  });
  if (!res.ok) {
    throw new Error(`SQUARE_TOKEN_EXCHANGE_FAILED_${res.status}`);
  }
  const data = (await res.json()) as {
    access_token: string;
    refresh_token: string;
    merchant_id: string;
    expires_at?: string;
  };
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    merchantId: data.merchant_id,
    expiresAtIso: data.expires_at ?? new Date(Date.now() + 30 * 86_400_000).toISOString()
  };
}

export async function fetchSquareDailySales(params: {
  readonly accessToken: string;
  readonly env: string;
  readonly businessDate: string; // YYYY-MM-DD
}): Promise<{
  merchantName: string;
  locationsCount: number;
  paymentsCount: number;
  grossSalesMillicents: bigint;
  tipsMillicents: bigint;
}> {
  const headers = {
    Authorization: `Bearer ${params.accessToken}`,
    "Square-Version": "2025-01-23",
    Accept: "application/json"
  };

  const locRes = await fetch(`${squareBaseUrl(params.env)}/v2/locations`, { headers });
  const locJson = locRes.ok
    ? ((await locRes.json()) as { locations?: Array<{ name?: string; business_name?: string }> })
    : {};
  const locs = locJson.locations ?? [];
  const merchantName = locs[0]?.business_name || locs[0]?.name || "Square Restaurant";

  const beginTime = `${params.businessDate}T00:00:00Z`;
  const endTime = `${params.businessDate}T23:59:59Z`;
  const payUrl = `${squareBaseUrl(params.env)}/v2/payments?begin_time=${encodeURIComponent(beginTime)}&end_time=${encodeURIComponent(endTime)}&limit=100`;
  const payRes = await fetch(payUrl, { headers });
  const payJson = payRes.ok
    ? ((await payRes.json()) as {
        payments?: Array<{
          status?: string;
          amount_money?: { amount?: number };
          tip_money?: { amount?: number };
        }>;
      })
    : {};

  let grossCents = 0n;
  let tipsCents = 0n;
  let completed = 0;
  for (const p of payJson.payments ?? []) {
    if (p.status !== "COMPLETED") continue;
    completed++;
    grossCents += BigInt(Math.max(0, Math.round(Number(p.amount_money?.amount ?? 0))));
    tipsCents += BigInt(Math.max(0, Math.round(Number(p.tip_money?.amount ?? 0))));
  }

  // 1 cent = 1,000 millicents
  return {
    merchantName,
    locationsCount: Math.max(1, locs.length),
    paymentsCount: completed,
    grossSalesMillicents: grossCents * 1_000n,
    tipsMillicents: tipsCents * 1_000n
  };
}

// ── Toast POS Day-1 CSV / Daily Email Parser ────────────────────────────────

export interface ParsedToastDailySales {
  readonly businessDate: string;
  readonly grossPosMillicents: bigint;
  readonly discountsMillicents: bigint;
  readonly salesTaxMillicents: bigint;
  readonly tipsMillicents: bigint;
  readonly thirdPartyCommMillicents: bigint;
  readonly netSalesMillicents: bigint;
  readonly sourceMode: "TOAST_CSV" | "TOAST_EMAIL";
}

function parseUsdSafe(raw: string | undefined): bigint {
  if (!raw) return 0n;
  const cleaned = raw.replace(/[$,\s()]/g, "");
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) return 0n;
  return parseDollarsToMillicents(cleaned);
}

export function parseToastDailySalesInput(rawText: string, fallbackDate?: string): ParsedToastDailySales {
  const trimmed = rawText.trim();
  const defaultDate = fallbackDate || new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

  // Detect CSV format (header line with commas)
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length >= 2 && lines[0]!.includes(",") && /sales|date|net|gross/i.test(lines[0]!)) {
    const headers = lines[0]!.split(",").map((h) => h.replace(/^"|"$/g, "").trim().toLowerCase());
    const row = lines[1]!.split(",").map((c) => c.replace(/^"|"$/g, "").trim());
    const col = (patterns: RegExp[]): string | undefined => {
      for (const pat of patterns) {
        const idx = headers.findIndex((h) => pat.test(h));
        if (idx >= 0 && row[idx]) return row[idx];
      }
      return undefined;
    };

    const rawDate = col([/business.?date/, /^date$/]);
    const dateMatch = rawDate?.match(/\d{4}-\d{2}-\d{2}/);
    const businessDate = dateMatch?.[0] ?? defaultDate;

    const netMc = parseUsdSafe(col([/net.?sales/, /total.?net/]));
    const grossMc = parseUsdSafe(col([/gross.?sales/, /total.?sales/])) || netMc;
    const discMc = parseUsdSafe(col([/discount/, /comp/]));
    const taxMc = parseUsdSafe(col([/tax/]));
    const tipsMc = parseUsdSafe(col([/tip/]));
    const commMc = parseUsdSafe(col([/3pd/, /commission/, /doordash|ubereats/]));
    const effectiveNet = netMc > 0n ? netMc : grossMc > discMc ? grossMc - discMc : grossMc;

    return {
      businessDate,
      grossPosMillicents: grossMc > 0n ? grossMc : effectiveNet,
      discountsMillicents: discMc,
      salesTaxMillicents: taxMc,
      tipsMillicents: tipsMc,
      thirdPartyCommMillicents: commMc,
      netSalesMillicents: effectiveNet,
      sourceMode: "TOAST_CSV"
    };
  }

  // Fallback: Toast Daily Summary Email text
  const dateMatch = trimmed.match(/(\d{4}-\d{2}-\d{2})/);
  const extractMetric = (pat: RegExp): bigint => {
    const m = trimmed.match(pat);
    return parseUsdSafe(m?.[1]);
  };
  const netMc = extractMetric(/net\s+sales[^\d$]{0,20}\$?\s*(\d{1,3}(?:,\d{3})*(?:\.\d{2})?|\d+(?:\.\d{2})?)/i);
  const grossMc =
    extractMetric(/gross\s+sales[^\d$]{0,20}\$?\s*(\d{1,3}(?:,\d{3})*(?:\.\d{2})?|\d+(?:\.\d{2})?)/i) ||
    netMc;
  const discMc = extractMetric(/(?:discounts?|comps?)[^\d$]{0,20}\$?\s*(\d{1,3}(?:,\d{3})*(?:\.\d{2})?|\d+(?:\.\d{2})?)/i);
  const taxMc = extractMetric(/(?:sales\s+)?tax[^\d$]{0,20}\$?\s*(\d{1,3}(?:,\d{3})*(?:\.\d{2})?|\d+(?:\.\d{2})?)/i);
  const tipsMc = extractMetric(/tips?[^\d$]{0,20}\$?\s*(\d{1,3}(?:,\d{3})*(?:\.\d{2})?|\d+(?:\.\d{2})?)/i);
  const commMc = extractMetric(/(?:3pd|delivery)\s+commissions?[^\d$]{0,20}\$?\s*(\d{1,3}(?:,\d{3})*(?:\.\d{2})?|\d+(?:\.\d{2})?)/i);

  return {
    businessDate: dateMatch?.[1] ?? defaultDate,
    grossPosMillicents: grossMc,
    discountsMillicents: discMc,
    salesTaxMillicents: taxMc,
    tipsMillicents: tipsMc,
    thirdPartyCommMillicents: commMc,
    netSalesMillicents: netMc > 0n ? netMc : grossMc,
    sourceMode: "TOAST_EMAIL"
  };
}

// ── Shared Persistence Helpers ──────────────────────────────────────────────

export async function upsertTenantConnection(params: {
  readonly sql: Sql;
  readonly tenantId: string;
  readonly provider: LiveIntegrationProvider;
  readonly userId: string;
  readonly externalAccountId: string | null;
  readonly externalAccountName: string | null;
  readonly environment: string;
  readonly scopes: string;
  readonly bundle: StoredTokenBundle;
  readonly accessTokenExpiresAt: string | null;
  readonly refreshTokenExpiresAt: string | null;
  readonly lastSyncSummary?: Record<string, unknown> | undefined;
}): Promise<void> {
  const secret = getSessionSecret();
  if (!secret) throw new Error("SESSION_SECRET_MISSING");
  const enc = encryptIntegrationTokens({
    tenantId: params.tenantId,
    provider: params.provider,
    bundle: params.bundle,
    masterSecret: secret
  });
  const id = newId("int");
  await params.sql`
    INSERT INTO tenant_integration_connections (
      id, tenant_id, provider, status, external_account_id, external_account_name,
      environment, scopes, token_ct_hex, token_iv_hex, token_tag_hex,
      access_token_expires_at, refresh_token_expires_at,
      last_sync_at, last_sync_status, last_sync_summary_json, connected_by_user_id
    ) VALUES (
      ${id}, ${params.tenantId}, ${params.provider}, 'CONNECTED',
      ${params.externalAccountId}, ${params.externalAccountName},
      ${params.environment}, ${params.scopes},
      ${enc.ctHex}, ${enc.ivHex}, ${enc.tagHex},
      ${params.accessTokenExpiresAt}::timestamptz,
      ${params.refreshTokenExpiresAt}::timestamptz,
      NOW(), 'CONNECTED', ${JSON.stringify(params.lastSyncSummary ?? {})}::jsonb,
      ${params.userId}
    )
    ON CONFLICT (tenant_id, provider) DO UPDATE SET
      status = 'CONNECTED',
      external_account_id = EXCLUDED.external_account_id,
      external_account_name = EXCLUDED.external_account_name,
      environment = EXCLUDED.environment,
      scopes = EXCLUDED.scopes,
      token_ct_hex = EXCLUDED.token_ct_hex,
      token_iv_hex = EXCLUDED.token_iv_hex,
      token_tag_hex = EXCLUDED.token_tag_hex,
      access_token_expires_at = EXCLUDED.access_token_expires_at,
      refresh_token_expires_at = EXCLUDED.refresh_token_expires_at,
      last_sync_at = NOW(),
      last_sync_status = 'CONNECTED',
      last_sync_summary_json = EXCLUDED.last_sync_summary_json,
      connected_by_user_id = EXCLUDED.connected_by_user_id,
      updated_at = NOW()
  `;
}

export async function writeDailySalesToTenantSilo(params: {
  readonly sql: Sql;
  readonly tenantId: string;
  readonly businessDate: string;
  readonly grossPosMillicents: bigint;
  readonly sourceSystem: string;
  readonly preferredLocationId?: string | undefined;
}): Promise<{ persisted: boolean; locationId: string | null }> {
  const schemaName = resolveTenantSchemaName(params.tenantId);
  if (!(await tenantSchemaExists(params.sql, schemaName))) {
    return { persisted: false, locationId: null };
  }
  const locRows = (await params.sql.transaction([
    params.sql.query(`SET LOCAL app.role = 'SYSTEM_WORKER'`),
    params.sql.query(`SELECT id FROM "${schemaName}".locations ORDER BY created_at ASC LIMIT 10`)
  ])) as [unknown, Array<{ id: string }>];
  const locations = locRows[1] ?? [];
  const targetLocId =
    (params.preferredLocationId && locations.some((l) => l.id === params.preferredLocationId)
      ? params.preferredLocationId
      : locations[0]?.id) ?? null;
  if (!targetLocId) return { persisted: false, locationId: null };

  const ledgerId = `dsl_${targetLocId}_${params.businessDate.replace(/-/g, "_")}`;
  await params.sql.transaction([
    params.sql.query(`SET LOCAL app.role = 'SYSTEM_WORKER'`),
    params.sql.query(
      `INSERT INTO "${schemaName}".daily_sales_ledgers (
         id, location_id, business_date, gross_pos_millicents, source_system
       ) VALUES ($1, $2, $3::date, $4::bigint, $5)
       ON CONFLICT (location_id, business_date) DO UPDATE SET
         gross_pos_millicents = EXCLUDED.gross_pos_millicents,
         source_system = EXCLUDED.source_system`,
      [ledgerId, targetLocId, params.businessDate, params.grossPosMillicents.toString(), params.sourceSystem]
    )
  ]);

  return { persisted: true, locationId: targetLocId };
}

// ── Clover POS (OAuth 2.0 + Daily Orders Sales Pull) ────────────────────────

function cloverBaseUrl(env: string): string {
  return env === "SANDBOX" ? "https://sandbox.dev.clover.com" : "https://www.clover.com";
}

function cloverApiBaseUrl(env: string): string {
  return env === "SANDBOX" ? "https://apisandbox.dev.clover.com" : "https://api.clover.com";
}

export function getCloverRedirectUri(origin: string): string {
  return process.env["CLOVER_REDIRECT_URI"] || `${origin}/api/integrations/clover/callback`;
}

export function buildCloverAuthorizeUrl(params: {
  readonly state: string;
  readonly origin: string;
  readonly appId?: string | undefined;
  readonly env?: string | undefined;
}): string {
  const env = params.env ?? getProviderEnvStatus().cloverEnv;
  const appId = params.appId ?? process.env["CLOVER_APP_ID"] ?? "";
  const qs = new URLSearchParams({
    client_id: appId,
    redirect_uri: getCloverRedirectUri(params.origin),
    state: params.state
  });
  return `${cloverBaseUrl(env)}/oauth/v2/authorize?${qs.toString()}`;
}

export async function exchangeCloverAuthCode(params: {
  readonly code: string;
  readonly env: string;
}): Promise<{ accessToken: string; refreshToken?: string | undefined }> {
  const res = await fetch(`${cloverApiBaseUrl(params.env)}/oauth/v2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_id: process.env["CLOVER_APP_ID"] ?? "",
      client_secret: process.env["CLOVER_APP_SECRET"] ?? "",
      code: params.code
    })
  });
  if (!res.ok) throw new Error(`CLOVER_TOKEN_EXCHANGE_FAILED_${res.status}`);
  const data = (await res.json()) as { access_token: string; refresh_token?: string };
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token
  };
}

export async function fetchCloverDailySales(params: {
  readonly accessToken: string;
  readonly merchantId: string;
  readonly env: string;
  readonly businessDate: string;
}): Promise<{
  merchantName: string;
  ordersCount: number;
  grossSalesMillicents: bigint;
}> {
  const headers = {
    Authorization: `Bearer ${params.accessToken}`,
    Accept: "application/json"
  };
  const mRes = await fetch(
    `${cloverApiBaseUrl(params.env)}/v3/merchants/${encodeURIComponent(params.merchantId)}`,
    { headers }
  );
  const mJson = mRes.ok ? ((await mRes.json()) as { name?: string }) : {};
  const merchantName = mJson.name || `Clover Merchant ${params.merchantId}`;

  const startMs = new Date(`${params.businessDate}T00:00:00Z`).getTime();
  const endMs = new Date(`${params.businessDate}T23:59:59Z`).getTime();
  const ordersUrl = `${cloverApiBaseUrl(params.env)}/v3/merchants/${encodeURIComponent(params.merchantId)}/orders?filter=createdTime>=${startMs}&filter=createdTime<=${endMs}&limit=250`;
  const oRes = await fetch(ordersUrl, { headers });
  const oJson = oRes.ok
    ? ((await oRes.json()) as { elements?: Array<{ total?: number; state?: string }> })
    : {};

  let totalCents = 0n;
  let count = 0;
  for (const o of oJson.elements ?? []) {
    if (typeof o.total === "number" && o.total > 0) {
      totalCents += BigInt(Math.round(o.total));
      count++;
    }
  }
  return {
    merchantName,
    ordersCount: count,
    grossSalesMillicents: totalCents * 1_000n
  };
}

// ── Xero Accounting (OAuth 2.0 + Chart of Accounts Sync) ────────────────────

export function getXeroRedirectUri(origin: string): string {
  return process.env["XERO_REDIRECT_URI"] || `${origin}/api/integrations/xero/callback`;
}

export function buildXeroAuthorizeUrl(params: {
  readonly state: string;
  readonly origin: string;
  readonly clientId?: string | undefined;
}): string {
  const clientId = params.clientId ?? process.env["XERO_CLIENT_ID"] ?? "";
  const qs = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: getXeroRedirectUri(params.origin),
    scope: "offline_access accounting.transactions accounting.contacts accounting.settings",
    state: params.state
  });
  return `https://login.xero.com/identity/connect/authorize?${qs.toString()}`;
}

export async function exchangeXeroAuthCode(params: {
  readonly code: string;
  readonly origin: string;
}): Promise<{ accessToken: string; refreshToken: string; expiresInSeconds: number }> {
  const clientId = process.env["XERO_CLIENT_ID"] ?? "";
  const clientSecret = process.env["XERO_CLIENT_SECRET"] ?? "";
  const basic = Buffer.from(`${clientId}:${clientSecret}`, "utf8").toString("base64");
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: params.code,
    redirect_uri: getXeroRedirectUri(params.origin)
  });

  const res = await fetch("https://identity.xero.com/connect/token", {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: body.toString()
  });
  if (!res.ok) throw new Error(`XERO_TOKEN_EXCHANGE_FAILED_${res.status}`);
  const data = (await res.json()) as {
    access_token: string;
    refresh_token: string;
    expires_in: number;
  };
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresInSeconds: Number(data.expires_in || 1800)
  };
}

export async function refreshXeroAccessToken(refreshToken: string): Promise<{
  accessToken: string;
  refreshToken: string;
  expiresInSeconds: number;
}> {
  const clientId = process.env["XERO_CLIENT_ID"] ?? "";
  const clientSecret = process.env["XERO_CLIENT_SECRET"] ?? "";
  const basic = Buffer.from(`${clientId}:${clientSecret}`, "utf8").toString("base64");
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: refreshToken
  });
  const res = await fetch("https://identity.xero.com/connect/token", {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: body.toString()
  });
  if (!res.ok) throw new Error(`XERO_REFRESH_FAILED_${res.status}`);
  const data = (await res.json()) as {
    access_token: string;
    refresh_token: string;
    expires_in: number;
  };
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || refreshToken,
    expiresInSeconds: Number(data.expires_in || 1800)
  };
}

export async function fetchXeroOrgAndAccounts(accessToken: string): Promise<{
  xeroTenantId: string;
  orgName: string;
  accountsDiscovered: number;
  mappedFoodCogs: string;
}> {
  const connRes = await fetch("https://api.xero.com/connections", {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" }
  });
  if (!connRes.ok) throw new Error(`XERO_CONNECTIONS_FAILED_${connRes.status}`);
  const conns = (await connRes.json()) as Array<{ tenantId: string; tenantName?: string }>;
  const primary = conns[0];
  if (!primary) throw new Error("XERO_NO_ORG_AUTHORIZED");

  const acctRes = await fetch("https://api.xero.com/api.xro/2.0/Accounts", {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Xero-tenant-id": primary.tenantId,
      Accept: "application/json"
    }
  });
  const acctJson = acctRes.ok
    ? ((await acctRes.json()) as { Accounts?: Array<{ Name?: string; Type?: string }> })
    : {};
  const accounts = acctJson.Accounts ?? [];
  const cogs =
    accounts.find((a) => a.Type === "DIRECTCOSTS" && /food|cogs|cost/i.test(a.Name ?? "")) ??
    accounts.find((a) => a.Type === "DIRECTCOSTS");

  return {
    xeroTenantId: primary.tenantId,
    orgName: primary.tenantName || `Xero Org ${primary.tenantId.slice(0, 8)}`,
    accountsDiscovered: accounts.length,
    mappedFoodCogs: cogs?.Name || "Direct Costs / Food COGS"
  };
}

// ── Day-1 Payroll Register Sync (ADP / Gusto / Paychex / QBO Payroll CSV) ──

export interface ParsedPayrollRegister {
  readonly providerLabel: string;
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly periodDays: number;
  readonly employeeCount: number;
  readonly hourlyRegularMillicents: bigint;
  readonly hourlyOvertimeMillicents: bigint;
  readonly salariedMillicents: bigint;
  readonly employerBurdenMillicents: bigint;
  readonly totalBurdenedLaborMillicents: bigint;
  readonly effectiveBurdenBps: number;
  readonly dailyProratedRegularMc: bigint;
  readonly dailyProratedOvertimeMc: bigint;
  readonly dailyProratedSalariedMc: bigint;
  readonly dailyProratedBurdenMc: bigint;
  readonly dailyProratedTotalMc: bigint;
}

export function parsePayrollRegisterCsv(csvText: string, providerLabel = "ADP / Gusto Payroll"): ParsedPayrollRegister {
  const lines = csvText
    .trim()
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length < 2) {
    throw new Error("EMPTY_PAYROLL_CSV");
  }

  const headers = lines[0]!.split(",").map((h) => h.replace(/^"|"$/g, "").trim().toLowerCase());
  const idx = (patterns: RegExp[]): number => headers.findIndex((h) => patterns.some((p) => p.test(h)));

  const startIdx = idx([/period.?start/, /start.?date/, /pay.?start/]);
  const endIdx = idx([/period.?end/, /end.?date/, /pay.?end/, /check.?date/, /^date$/]);
  const regIdx = idx([/reg.?pay/, /regular/, /hourly.?reg/]);
  const otIdx = idx([/ot.?pay/, /overtime/, /hourly.?ot/]);
  const salIdx = idx([/sal.?pay/, /salary/, /salaried/]);
  const ficaIdx = idx([/er.?fica/, /employer.?fica/, /employer.?tax/, /payroll.?tax/]);
  const futaIdx = idx([/futa/, /suta/, /unemployment/]);
  const benIdx = idx([/er.?benefit/, /benefit/, /workers.?comp/, /health/]);

  let periodStart = new Date(Date.now() - 14 * 86_400_000).toISOString().slice(0, 10);
  let periodEnd = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  let regMc = 0n;
  let otMc = 0n;
  let salMc = 0n;
  let burdenMc = 0n;
  let empCount = 0;

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i]!.split(",").map((c) => c.replace(/^"|"$/g, "").trim());
    if (cols.length < 2) continue;
    if (i === 1) {
      const sMatch = startIdx >= 0 ? cols[startIdx]?.match(/\d{4}-\d{2}-\d{2}/) : null;
      const eMatch = endIdx >= 0 ? cols[endIdx]?.match(/\d{4}-\d{2}-\d{2}/) : null;
      if (sMatch?.[0]) periodStart = sMatch[0];
      if (eMatch?.[0]) periodEnd = eMatch[0];
    }
    const r = regIdx >= 0 ? parseUsdSafe(cols[regIdx]) : 0n;
    const o = otIdx >= 0 ? parseUsdSafe(cols[otIdx]) : 0n;
    const s = salIdx >= 0 ? parseUsdSafe(cols[salIdx]) : 0n;
    const f1 = ficaIdx >= 0 ? parseUsdSafe(cols[ficaIdx]) : 0n;
    const f2 = futaIdx >= 0 ? parseUsdSafe(cols[futaIdx]) : 0n;
    const b = benIdx >= 0 ? parseUsdSafe(cols[benIdx]) : 0n;

    if (r + o + s + f1 + f2 + b > 0n) {
      regMc += r;
      otMc += o;
      salMc += s;
      burdenMc += f1 + f2 + b;
      empCount++;
    }
  }

  const grossWagesMc = regMc + otMc + salMc;
  if (grossWagesMc <= 0n) {
    throw new Error("NO_WAGES_FOUND_IN_PAYROLL_CSV");
  }
  // If register did not include explicit employer taxes, apply conservative 11.5% FICA/FUTA/SUTA/WC baseline
  if (burdenMc === 0n) {
    burdenMc = (grossWagesMc * 1150n) / 10_000n;
  }

  const startMs = new Date(`${periodStart}T00:00:00Z`).getTime();
  const endMs = new Date(`${periodEnd}T00:00:00Z`).getTime();
  const rawDays = Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs
    ? Math.round((endMs - startMs) / 86_400_000) + 1
    : 14;
  const periodDays = Math.max(1, Math.min(31, rawDays));
  const dBig = BigInt(periodDays);

  const totalBurdenedMc = grossWagesMc + burdenMc;
  const effectiveBurdenBps = Number((burdenMc * 10_000n) / grossWagesMc);

  return {
    providerLabel,
    periodStart,
    periodEnd,
    periodDays,
    employeeCount: empCount,
    hourlyRegularMillicents: regMc,
    hourlyOvertimeMillicents: otMc,
    salariedMillicents: salMc,
    employerBurdenMillicents: burdenMc,
    totalBurdenedLaborMillicents: totalBurdenedMc,
    effectiveBurdenBps,
    dailyProratedRegularMc: regMc / dBig,
    dailyProratedOvertimeMc: otMc / dBig,
    dailyProratedSalariedMc: salMc / dBig,
    dailyProratedBurdenMc: burdenMc / dBig,
    dailyProratedTotalMc: totalBurdenedMc / dBig
  };
}

export async function writeDailyLaborToTenantSilo(params: {
  readonly sql: Sql;
  readonly tenantId: string;
  readonly businessDate: string;
  readonly payroll: ParsedPayrollRegister;
  readonly sourceSystem: string;
}): Promise<{ persisted: boolean; locationId: string | null }> {
  const schemaName = resolveTenantSchemaName(params.tenantId);
  if (!(await tenantSchemaExists(params.sql, schemaName))) {
    return { persisted: false, locationId: null };
  }
  const locRows = (await params.sql.transaction([
    params.sql.query(`SET LOCAL app.role = 'SYSTEM_WORKER'`),
    params.sql.query(`SELECT id FROM "${schemaName}".locations ORDER BY created_at ASC LIMIT 1`)
  ])) as [unknown, Array<{ id: string }>];
  const targetLocId = locRows[1]?.[0]?.id ?? null;
  if (!targetLocId) return { persisted: false, locationId: null };

  const ledgerId = `dll_${targetLocId}_${params.businessDate.replace(/-/g, "_")}`;
  await params.sql.transaction([
    params.sql.query(`SET LOCAL app.role = 'SYSTEM_WORKER'`),
    params.sql.query(
      `INSERT INTO "${schemaName}".daily_labor_ledgers (
         id, location_id, business_date,
         hourly_regular_millicents, hourly_overtime_millicents,
         salaried_prorated_millicents, employer_burden_bps,
         employer_burden_millicents, source_system
       ) VALUES ($1, $2, $3::date, $4::bigint, $5::bigint, $6::bigint, $7, $8::bigint, $9)
       ON CONFLICT (location_id, business_date) DO UPDATE SET
         hourly_regular_millicents = EXCLUDED.hourly_regular_millicents,
         hourly_overtime_millicents = EXCLUDED.hourly_overtime_millicents,
         salaried_prorated_millicents = EXCLUDED.salaried_prorated_millicents,
         employer_burden_bps = EXCLUDED.employer_burden_bps,
         employer_burden_millicents = EXCLUDED.employer_burden_millicents,
         source_system = EXCLUDED.source_system`,
      [
        ledgerId,
        targetLocId,
        params.businessDate,
        params.payroll.dailyProratedRegularMc.toString(),
        params.payroll.dailyProratedOvertimeMc.toString(),
        params.payroll.dailyProratedSalariedMc.toString(),
        params.payroll.effectiveBurdenBps,
        params.payroll.dailyProratedBurdenMc.toString(),
        params.sourceSystem
      ]
    )
  ]);

  return { persisted: true, locationId: targetLocId };
}
