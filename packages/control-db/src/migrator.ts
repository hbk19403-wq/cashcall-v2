/**
 * CashCall v2 — Control Plane PostgreSQL Migration Runner (15 Tables)
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export interface ControlSqlQueryable {
  query<T = Record<string, unknown>>(sql: string, params?: readonly unknown[]): Promise<{ rows: T[] }>;
}

export function loadControlPlaneInitSql(): string {
  const sqlPath = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../sql/0001_control_plane_init.sql"
  );
  return fs.readFileSync(sqlPath, "utf8");
}

export async function applyControlPlaneMigration(
  client: ControlSqlQueryable
): Promise<{ tablesEnsured: number }> {
  const ddl = loadControlPlaneInitSql();
  await client.query("BEGIN");
  try {
    await client.query(ddl);
    await client.query("COMMIT");
    const tablesEnsured = (ddl.match(/CREATE TABLE IF NOT EXISTS/g) ?? []).length;
    return { tablesEnsured };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  }
}
