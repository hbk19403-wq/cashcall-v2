import * as SQLite from "expo-sqlite";
import { getOrCreateOfflineDbKey } from "../security/biometric-gate";
import {
  OFFLINE_SCAN_SCHEMA_SQL,
  type OfflineScanRow,
  type SqlDbAdapter
} from "./scan-queue";

export interface OfflineScanDisplayRow extends OfflineScanRow {
  readonly server_invoice_id: string | null;
  readonly last_error: string | null;
  readonly created_at_ms: number;
}

let cachedDbPromise: Promise<SqlDbAdapter> | null = null;

/**
 * Opens the local invoice scan queue database.
 * When compiled with SQLCipher (EAS Android/iOS preview & production builds),
 * applies a 256-bit key stored in Android Keystore / iOS Keychain.
 */
export function openOfflineScanDb(): Promise<SqlDbAdapter> {
  if (!cachedDbPromise) {
    cachedDbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync("cashcall_offline_scans.db");
      try {
        const keyHex = await getOrCreateOfflineDbKey();
        await db.execAsync(`PRAGMA key = "x'${keyHex}'";`);
      } catch {
        // Non-SQLCipher SQLite (e.g., Expo Go) ignores PRAGMA key
      }
      await db.execAsync("PRAGMA journal_mode = WAL;");
      await db.execAsync(OFFLINE_SCAN_SCHEMA_SQL);

      const adapter: SqlDbAdapter = {
        execAsync: (sql) => db.execAsync(sql),
        runAsync: (sql, params = []) =>
          db.runAsync(sql, params as SQLite.SQLiteBindValue[]),
        getFirstAsync: <T,>(sql: string, params: unknown[] = []) =>
          db.getFirstAsync<T>(sql, params as SQLite.SQLiteBindValue[]),
        getAllAsync: <T,>(sql: string, params: unknown[] = []) =>
          db.getAllAsync<T>(sql, params as SQLite.SQLiteBindValue[])
      };
      return adapter;
    })();
  }
  return cachedDbPromise;
}

export async function listQueuedScans(db: SqlDbAdapter): Promise<OfflineScanDisplayRow[]> {
  return db.getAllAsync<OfflineScanDisplayRow>(
    "SELECT * FROM offline_scan_batches ORDER BY created_at_ms DESC LIMIT 20"
  );
}

export async function countPendingScans(db: SqlDbAdapter): Promise<number> {
  const row = await db.getFirstAsync<{ n: number }>(
    "SELECT COUNT(*) AS n FROM offline_scan_batches WHERE state IN ('CAPTURED_LOCAL','QUEUED_OFFLINE','UPLOADING')"
  );
  return row?.n ?? 0;
}

export async function deleteQueuedScan(db: SqlDbAdapter, id: string): Promise<void> {
  await db.runAsync("DELETE FROM offline_scan_batches WHERE id = ?", [id]);
}
