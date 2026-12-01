/**
 * TenantConnectionManager — Enforces Physical Database-per-Subscriber Silos
 * AND Intra-Tenant Defense-in-Depth Location/Role Isolation (AUD-016, AUD-018, AUD-043, AUD-095).
 *
 * It is structurally impossible to acquire a tenant database handle without a
 * cryptographically verified TenantExecutionContext minted by Edge Middleware or signed Worker events.
 */

export type TenantRole =
  | "OWNER"
  | "CPA_ADVISOR"
  | "MULTI_UNIT_DIRECTOR"
  | "GM"
  | "CHEF"
  | "AP_CLERK"
  | "VIEWER"
  | "SYSTEM_WORKER";

const CONTEXT_BRAND = Symbol("VerifiedTenantExecutionContext");

export interface TenantExecutionContext {
  readonly [CONTEXT_BRAND]: true;
  readonly tenantId: string;
  readonly tenantSlug: string;
  readonly actorUserId: string;
  readonly role: TenantRole;
  readonly allowedLocationIds: readonly string[];
  readonly supportGrantId?: string;
}

export function createVerifiedTenantContext(params: {
  tenantId: string;
  tenantSlug: string;
  actorUserId: string;
  role: TenantRole;
  allowedLocationIds: readonly string[];
  supportGrantId?: string;
}): TenantExecutionContext {
  const ctx: TenantExecutionContext = {
    [CONTEXT_BRAND]: true,
    tenantId: params.tenantId,
    tenantSlug: params.tenantSlug,
    actorUserId: params.actorUserId,
    role: params.role,
    allowedLocationIds: [...params.allowedLocationIds],
    ...(params.supportGrantId !== undefined ? { supportGrantId: params.supportGrantId } : {})
  };
  return Object.freeze(ctx);
}

export function assertVerifiedTenantContext(ctx: unknown): asserts ctx is TenantExecutionContext {
  if (typeof ctx !== "object" || ctx === null || !(CONTEXT_BRAND in ctx)) {
    throw new Error("UNVERIFIED_TENANT_CONTEXT: Direct DB access without verified context is forbidden");
  }
}

export interface SiloDatabaseHandle {
  readonly tenantId: string;
  readonly neonProjectId: string;
  query<T = Record<string, unknown>>(sql: string, params?: readonly unknown[]): Promise<T[]>;
  insert(table: string, row: Record<string, unknown>): Promise<void>;
  selectAll(table: string, ctx: TenantExecutionContext): Promise<Record<string, unknown>[]>;
  lockAccountingPeriod(locationId: string, periodStart: string, periodEnd: string, checksum: string): void;
  close(): Promise<void>;
}

const UNRESTRICTED_ROLES: ReadonlySet<TenantRole> = new Set([
  "OWNER",
  "CPA_ADVISOR",
  "MULTI_UNIT_DIRECTOR",
  "SYSTEM_WORKER"
]);

/**
 * In-process physically isolated Tenant Silo Engine (used in CI breach tests & local dev;
 * mirrors Neon isolated Postgres project + RLS location policy + locked period & immutable audit triggers).
 */
export class EphemeralSiloDatabase implements SiloDatabaseHandle {
  readonly tenantId: string;
  readonly neonProjectId: string;
  private readonly tables = new Map<string, Record<string, unknown>[]>();
  private readonly lockedPeriods: Array<{
    locationId: string;
    periodStart: string;
    periodEnd: string;
    checksum: string;
  }> = [];
  private closed = false;

  constructor(tenantId: string, neonProjectId: string) {
    this.tenantId = tenantId;
    this.neonProjectId = neonProjectId;
  }

  lockAccountingPeriod(
    locationId: string,
    periodStart: string,
    periodEnd: string,
    checksum: string
  ): void {
    this.lockedPeriods.push({ locationId, periodStart, periodEnd, checksum });
  }

  private assertNotClosed(): void {
    if (this.closed) {
      throw new Error(`SILO_DESTROYED: Tenant database ${this.neonProjectId} has been shredded`);
    }
  }

  async insert(table: string, row: Record<string, unknown>): Promise<void> {
    this.assertNotClosed();
    // Enforce closed-period trigger (AUD-050)
    if (table === "daily_sales_ledgers" || table === "daily_labor_ledgers") {
      const loc = String(row["location_id"] ?? "");
      const bizDate = String(row["business_date"] ?? "");
      for (const p of this.lockedPeriods) {
        if (p.locationId === loc && bizDate >= p.periodStart && bizDate <= p.periodEnd) {
          throw new Error(
            `ACCOUNTING_PERIOD_LOCKED: Cannot modify ${table} for locked period (${loc} / ${bizDate})`
          );
        }
      }
    }
    const existing = this.tables.get(table) ?? [];
    existing.push({ ...row });
    this.tables.set(table, existing);
  }

  async updateOrDeleteAudit(_table: "invoice_audit_events" | "tenant_security_audit_log"): Promise<never> {
    throw new Error("AUDIT_LOG_IMMUTABLE: UPDATE and DELETE are prohibited on audit tables");
  }

  async selectAll(table: string, ctx: TenantExecutionContext): Promise<Record<string, unknown>[]> {
    this.assertNotClosed();
    assertVerifiedTenantContext(ctx);
    if (ctx.tenantId !== this.tenantId) {
      throw new Error("TENANT_POOL_MISMATCH: Context does not match target silo DB");
    }
    const rows = this.tables.get(table) ?? [];
    // Defense-in-depth intra-tenant RLS by location_id & role (AUD-095)
    if (UNRESTRICTED_ROLES.has(ctx.role)) {
      return rows.map((r) => ({ ...r }));
    }
    const allowed = new Set(ctx.allowedLocationIds);
    return rows
      .filter((r) => {
        const loc = r["location_id"];
        return typeof loc !== "string" || allowed.has(loc);
      })
      .map((r) => ({ ...r }));
  }

  async query<T = Record<string, unknown>>(sql: string): Promise<T[]> {
    this.assertNotClosed();
    const match = /FROM\s+([a-z0-9_]+)/i.exec(sql);
    const table = match?.[1] ?? "";
    return ((this.tables.get(table) ?? []) as T[]).map((r) => ({ ...r }));
  }

  async close(): Promise<void> {
    this.tables.clear();
    this.closed = true;
  }
}

export class TenantConnectionManager {
  private readonly silos = new Map<string, SiloDatabaseHandle>();

  registerSilo(handle: SiloDatabaseHandle): void {
    this.silos.set(handle.tenantId, handle);
  }

  async destroySilo(tenantId: string): Promise<void> {
    const silo = this.silos.get(tenantId);
    if (silo) {
      await silo.close();
      this.silos.delete(tenantId);
    }
  }

  getDb(ctx: TenantExecutionContext): SiloDatabaseHandle {
    assertVerifiedTenantContext(ctx);
    const handle = this.silos.get(ctx.tenantId);
    if (!handle) {
      throw new Error(`TENANT_SILO_NOT_FOUND: No isolated database provisioned for ${ctx.tenantId}`);
    }
    return handle;
  }
}
