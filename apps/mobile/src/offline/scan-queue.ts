import * as Crypto from "expo-crypto";
import * as FileSystem from "expo-file-system";
import NetInfo from "@react-native-community/netinfo";

export const OFFLINE_SCAN_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS offline_scan_batches (
  id                  TEXT PRIMARY KEY,
  org_id              TEXT NOT NULL,
  location_id         TEXT NOT NULL,
  doc_type            TEXT NOT NULL CHECK (doc_type IN ('invoice', 'z_report')),
  page_count          INTEGER NOT NULL CHECK (page_count BETWEEN 1 AND 12),
  merged_file_uri     TEXT NOT NULL,
  file_sha256_hex     TEXT NOT NULL UNIQUE,
  file_bytes          INTEGER NOT NULL,
  state               TEXT NOT NULL CHECK (state IN (
                        'CAPTURED_LOCAL','QUEUED_OFFLINE','UPLOADING',
                        'OCR_PROCESSING','AUTO_VERIFIED','NEEDS_REVIEW','DUPLICATE_409','FAILED_PERM'
                      )),
  retry_count         INTEGER NOT NULL DEFAULT 0,
  next_retry_at_ms    INTEGER NOT NULL DEFAULT 0,
  server_invoice_id   TEXT,
  last_error          TEXT,
  created_at_ms       INTEGER NOT NULL,
  verified_at_ms      INTEGER
);
CREATE INDEX IF NOT EXISTS idx_scan_queue_ready ON offline_scan_batches (state, next_retry_at_ms);
`;

export interface OfflineScanRow {
  readonly id: string;
  readonly org_id: string;
  readonly location_id: string;
  readonly doc_type: "invoice" | "z_report";
  readonly page_count: number;
  readonly merged_file_uri: string;
  readonly file_sha256_hex: string;
  readonly file_bytes: number;
  readonly state: string;
  readonly retry_count: number;
  readonly next_retry_at_ms: number;
}

export interface SqlDbAdapter {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, params?: unknown[]): Promise<unknown>;
  getFirstAsync<T>(sql: string, params?: unknown[]): Promise<T | null>;
  getAllAsync<T>(sql: string, params?: unknown[]): Promise<T[]>;
}

const BACKOFF_MS = [5_000, 15_000, 45_000, 120_000, 600_000, 1_800_000] as const;

export function computeNextRetryMs(retryCount: number, nowMs = Date.now(), random = Math.random): number {
  const base = BACKOFF_MS[Math.min(Math.max(0, retryCount), BACKOFF_MS.length - 1)] ?? 1_800_000;
  const jitter = Math.floor(base * (random() * 0.4 - 0.2));
  return nowMs + base + jitter;
}

export async function enqueueCapturedInvoice(params: {
  batchId: string;
  orgId: string;
  locationId: string;
  docType: "invoice" | "z_report";
  localFileUri: string;
  pageCount: number;
  db: SqlDbAdapter;
}): Promise<{ queued: true; sha256: string } | { queued: false; reason: "LOCAL_DUPLICATE" }> {
  const b64 = await FileSystem.readAsStringAsync(params.localFileUri, {
    encoding: FileSystem.EncodingType.Base64
  });
  const sha256 = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, b64);
  const existing = await params.db.getFirstAsync<{ id: string }>(
    "SELECT id FROM offline_scan_batches WHERE file_sha256_hex = ? LIMIT 1",
    [sha256]
  );
  if (existing) return { queued: false, reason: "LOCAL_DUPLICATE" };

  const info = await FileSystem.getInfoAsync(params.localFileUri);
  const size = info.exists && "size" in info ? info.size : 0;

  await params.db.runAsync(
    `INSERT INTO offline_scan_batches
     (id, org_id, location_id, doc_type, page_count, merged_file_uri, file_sha256_hex, file_bytes, state, created_at_ms)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'QUEUED_OFFLINE', ?)`,
    [params.batchId, params.orgId, params.locationId, params.docType, params.pageCount, params.localFileUri, sha256, size, Date.now()]
  );
  return { queued: true, sha256 };
}

export async function flushOfflineScanQueue(
  db: SqlDbAdapter,
  uploader: (row: OfflineScanRow) => Promise<{ ok: boolean; status: number; invoiceId?: string }>
): Promise<number> {
  const net = await NetInfo.fetch();
  if (!net.isConnected || net.isInternetReachable === false) return 0;

  // Recover jobs interrupted if app was killed mid-upload (>3 min stale)
  await db.runAsync(
    "UPDATE offline_scan_batches SET state = 'QUEUED_OFFLINE' WHERE state = 'UPLOADING' AND next_retry_at_ms < ?",
    [Date.now() - 180_000]
  );

  const ready = await db.getAllAsync<OfflineScanRow>(
    "SELECT * FROM offline_scan_batches WHERE state = 'QUEUED_OFFLINE' AND next_retry_at_ms <= ? ORDER BY created_at_ms ASC LIMIT 3",
    [Date.now()]
  );

  let processed = 0;
  for (const row of ready) {
    await db.runAsync("UPDATE offline_scan_batches SET state = 'UPLOADING', next_retry_at_ms = ? WHERE id = ?", [Date.now(), row.id]);
    try {
      const res = await uploader(row);
      if (res.status === 409) {
        await db.runAsync("UPDATE offline_scan_batches SET state = 'DUPLICATE_409', verified_at_ms = ? WHERE id = ?", [Date.now(), row.id]);
      } else if (res.ok) {
        await db.runAsync("UPDATE offline_scan_batches SET state = 'OCR_PROCESSING', server_invoice_id = ? WHERE id = ?", [res.invoiceId ?? null, row.id]);
      } else {
        throw new Error(`HTTP_${res.status}`);
      }
      processed += 1;
    } catch (err) {
      const nextCount = row.retry_count + 1;
      const perm = nextCount >= 12;
      await db.runAsync(
        "UPDATE offline_scan_batches SET state = ?, retry_count = ?, next_retry_at_ms = ?, last_error = ? WHERE id = ?",
        [perm ? "FAILED_PERM" : "QUEUED_OFFLINE", nextCount, computeNextRetryMs(nextCount), String(err), row.id]
      );
    }
  }
  return processed;
}
