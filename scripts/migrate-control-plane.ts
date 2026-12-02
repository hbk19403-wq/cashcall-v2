/**
 * CashCall v2 — Idempotent Control Plane Migrator (Neon Serverless Postgres)
 * Applies packages/control-db/sql/0001_control_plane_init.sql (15 tables + 6 indexes).
 * Safe to run on every Vercel build/deploy: uses CREATE TABLE/INDEX IF NOT EXISTS
 * and skips cleanly when no Control Plane DATABASE_URL is configured (local/CI).
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { neon } from "@neondatabase/serverless";

function splitSqlStatements(sqlText: string): string[] {
  const withoutLineComments = sqlText
    .split("\n")
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n");

  return withoutLineComments
    .split(";")
    .map((stmt) => stmt.trim())
    .filter((stmt) => stmt.length > 0);
}

async function main(): Promise<void> {
  const dbUrl =
    process.env.CONTROL_PLANE_DATABASE_URL ||
    process.env.DATABASE_URL_UNPOOLED ||
    process.env.POSTGRES_URL_NON_POOLING ||
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL;

  if (!dbUrl) {
    console.log("[migrate-control-plane] No DATABASE_URL configured; skipping migration.");
    return;
  }

  const __filename = fileURLToPath(import.meta.url);
  const __dirname = path.dirname(__filename);
  const sqlPath = path.resolve(
    __dirname,
    "../packages/control-db/sql/0001_control_plane_init.sql"
  );
  const sqlText = fs.readFileSync(sqlPath, "utf8");
  const statements = splitSqlStatements(sqlText);

  const sql = neon(dbUrl);
  for (const stmt of statements) {
    await sql.query(stmt);
  }

  const rows = (await sql`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public'
    ORDER BY table_name
  `) as Array<{ table_name: string }>;

  console.log(
    `[migrate-control-plane] Applied ${statements.length} DDL statements. Public tables verified (${rows.length}): ${rows.map((r) => r.table_name).join(", ")}`
  );
}

main().catch((err: unknown) => {
  console.error("[migrate-control-plane] Migration failed:", err);
  process.exit(1);
});
