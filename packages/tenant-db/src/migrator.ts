/**
 * CashCall v2 — Production PostgreSQL / Neon Transaction & RLS Scope Executor
 * Applies 0001_tenant_silo_init.sql idempotently and enforces `SET LOCAL app.role`
 * and `SET LOCAL app.allowed_locations` inside every tenant transaction (AUD-095).
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assertVerifiedTenantContext, type TenantExecutionContext } from "./connection-manager.js";

export interface SqlQueryable {
  query<T = Record<string, unknown>>(sql: string, params?: readonly unknown[]): Promise<{ rows: T[] }>;
}

export function loadTenantSiloInitSql(): string {
  const sqlPath = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../sql/0001_tenant_silo_init.sql"
  );
  return fs.readFileSync(sqlPath, "utf8");
}

/**
 * Wraps any tenant SQL callback inside a transaction pinned to the verified
 * TenantExecutionContext's role & allowed location list for defense-in-depth Postgres RLS.
 */
export async function withTenantRlsTransaction<T>(
  client: SqlQueryable,
  ctx: TenantExecutionContext,
  fn: (tx: SqlQueryable) => Promise<T>
): Promise<T> {
  assertVerifiedTenantContext(ctx);
  await client.query("BEGIN");
  try {
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [ctx.tenantId]);
    await client.query("SELECT set_config('app.role', $1, true)", [ctx.role]);
    await client.query("SELECT set_config('app.allowed_locations', $1, true)", [
      ctx.allowedLocationIds.join(",")
    ]);
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  }
}

/**
 * Applies the canonical 40-table tenant silo DDL idempotently to a newly provisioned Neon project.
 */
export async function applyTenantSiloMigration(client: SqlQueryable): Promise<{ statementsExecuted: number }> {
  const ddl = loadTenantSiloInitSql();
  await client.query("BEGIN");
  try {
    await client.query(ddl);
    await client.query("COMMIT");
    const tableCount = (ddl.match(/CREATE TABLE IF NOT EXISTS/g) ?? []).length;
    return { statementsExecuted: tableCount };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  }
}
