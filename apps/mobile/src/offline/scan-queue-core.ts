/**
 * CashCall v2.0 — Pure Offline Document Scan Queue Engine (Dual-Vertical)
 *
 * Zero Expo/React Native imports so the exact same deduplication, exponential
 * backoff, stale-upload recovery, and retry ceiling logic is tested directly
 * under Vitest and executed on iOS/Android SQLCipher SQLite.
 */

export type OfflineScanDocType =
  | "invoice"
  | "z_report"
  | "hotel_night_audit"
  | "hotel_utility_bill"
  | "ota_statement";

export type OfflineScanVertical = "RESTAURANT" | "HOTEL";

export const OFFLINE_SCAN_DOC_TYPES: readonly OfflineScanDocType[] = [
  "invoice",
  "z_report",
  "hotel_night_audit",
  "hotel_utility_bill",
  "ota_statement"
];

export const OFFLINE_SCAN_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS offline_scan_batches_v2 (
  id                  TEXT PRIMARY KEY,
  org_id              TEXT NOT NULL,
  location_id         TEXT NOT NULL,
  vertical            TEXT NOT NULL DEFAULT 'RESTAURANT' CHECK (vertical IN ('RESTAURANT', 'HOTEL')),
  doc_type            TEXT NOT NULL CHECK (doc_type IN (
                        'invoice', 'z_report', 'hotel_night_audit', 'hotel_utility_bill', 'ota_statement'
                      )),
  scanner_engine      TEXT NOT NULL DEFAULT 'camerax' CHECK (scanner_engine IN ('mlkit_doc_scanner', 'camerax', 'gallery')),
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
CREATE INDEX IF NOT EXISTS idx_scan_queue_v2_ready ON offline_scan_batches_v2 (state, next_retry_at_ms);
`;

export interface OfflineScanRow {
  readonly id: string;
  readonly org_id: string;
  readonly location_id: string;
  readonly vertical: OfflineScanVertical;
  readonly doc_type: OfflineScanDocType;
  readonly scanner_engine: "mlkit_doc_scanner" | "camerax" | "gallery";
  readonly page_count: number;
  readonly merged_file_uri: string;
  readonly file_sha256_hex: string;
  readonly file_bytes: number;
  readonly state: string;
  readonly retry_count: number;
  readonly next_retry_at_ms: number;
  readonly server_invoice_id?: string | null;
  readonly last_error?: string | null;
  readonly created_at_ms?: number;
}

export interface SqlDbAdapter {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, params?: unknown[]): Promise<unknown>;
  getFirstAsync<T>(sql: string, params?: unknown[]): Promise<T | null>;
  getAllAsync<T>(sql: string, params?: unknown[]): Promise<T[]>;
}

const BACKOFF_MS = [5_000, 15_000, 45_000, 120_000, 600_000, 1_800_000] as const;
export const MAX_RETRY_ATTEMPTS = 12;
export const STALE_UPLOADING_TIMEOUT_MS = 180_000;

export function computeNextRetryMs(
  retryCount: number,
  nowMs = Date.now(),
  random: () => number = Math.random
): number {
  const base = BACKOFF_MS[Math.min(Math.max(0, retryCount), BACKOFF_MS.length - 1)] ?? 1_800_000;
  const jitter = Math.floor(base * (random() * 0.4 - 0.2));
  return nowMs + base + jitter;
}

export async function enqueueCapturedDocumentCore(params: {
  readonly batchId: string;
  readonly orgId: string;
  readonly locationId: string;
  readonly vertical: OfflineScanVertical;
  readonly docType: OfflineScanDocType;
  readonly scannerEngine: "mlkit_doc_scanner" | "camerax" | "gallery";
  readonly localFileUri: string;
  readonly pageCount: number;
  readonly sha256Hex: string;
  readonly fileBytes: number;
  readonly db: SqlDbAdapter;
  readonly nowMs?: number;
}): Promise<
  | { readonly queued: true; readonly sha256: string }
  | { readonly queued: false; readonly reason: "LOCAL_DUPLICATE" | "INVALID_BATCH" }
> {
  if (
    params.pageCount < 1 ||
    params.pageCount > 12 ||
    !/^[a-f0-9]{64}$/i.test(params.sha256Hex) ||
    !OFFLINE_SCAN_DOC_TYPES.includes(params.docType)
  ) {
    return { queued: false, reason: "INVALID_BATCH" };
  }

  const normalizedSha = params.sha256Hex.toLowerCase();
  const existing = await params.db.getFirstAsync<{ id: string }>(
    "SELECT id FROM offline_scan_batches_v2 WHERE file_sha256_hex = ? LIMIT 1",
    [normalizedSha]
  );
  if (existing) {
    return { queued: false, reason: "LOCAL_DUPLICATE" };
  }

  await params.db.runAsync(
    `INSERT INTO offline_scan_batches_v2
     (id, org_id, location_id, vertical, doc_type, scanner_engine, page_count, merged_file_uri, file_sha256_hex, file_bytes, state, created_at_ms)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'QUEUED_OFFLINE', ?)`,
    [
      params.batchId,
      params.orgId,
      params.locationId,
      params.vertical,
      params.docType,
      params.scannerEngine,
      params.pageCount,
      params.localFileUri,
      normalizedSha,
      Math.max(0, Math.floor(params.fileBytes)),
      params.nowMs ?? Date.now()
    ]
  );

  return { queued: true, sha256: normalizedSha };
}

export async function flushOfflineScanQueueCore(params: {
  readonly db: SqlDbAdapter;
  readonly isOnline: boolean;
  readonly nowMs?: number;
  readonly random?: () => number;
  readonly uploader: (
    row: OfflineScanRow
  ) => Promise<{ ok: boolean; status: number; invoiceId?: string }>;
}): Promise<number> {
  if (!params.isOnline) return 0;

  const now = params.nowMs ?? Date.now();

  // Recover jobs interrupted if OS killed the app mid-upload (>3 min stale)
  await params.db.runAsync(
    "UPDATE offline_scan_batches_v2 SET state = 'QUEUED_OFFLINE' WHERE state = 'UPLOADING' AND next_retry_at_ms < ?",
    [now - STALE_UPLOADING_TIMEOUT_MS]
  );

  const ready = await params.db.getAllAsync<OfflineScanRow>(
    "SELECT * FROM offline_scan_batches_v2 WHERE state = 'QUEUED_OFFLINE' AND next_retry_at_ms <= ? ORDER BY created_at_ms ASC LIMIT 3",
    [now]
  );

  let processed = 0;
  for (const row of ready) {
    await params.db.runAsync(
      "UPDATE offline_scan_batches_v2 SET state = 'UPLOADING', next_retry_at_ms = ? WHERE id = ?",
      [now, row.id]
    );
    try {
      const res = await params.uploader(row);
      if (res.status === 409) {
        await params.db.runAsync(
          "UPDATE offline_scan_batches_v2 SET state = 'DUPLICATE_409', verified_at_ms = ? WHERE id = ?",
          [now, row.id]
        );
      } else if (res.ok) {
        await params.db.runAsync(
          "UPDATE offline_scan_batches_v2 SET state = 'OCR_PROCESSING', server_invoice_id = ? WHERE id = ?",
          [res.invoiceId ?? null, row.id]
        );
      } else {
        throw new Error(`HTTP_${res.status}`);
      }
      processed += 1;
    } catch (err) {
      const nextCount = row.retry_count + 1;
      const perm = nextCount >= MAX_RETRY_ATTEMPTS;
      await params.db.runAsync(
        "UPDATE offline_scan_batches_v2 SET state = ?, retry_count = ?, next_retry_at_ms = ?, last_error = ? WHERE id = ?",
        [
          perm ? "FAILED_PERM" : "QUEUED_OFFLINE",
          nextCount,
          computeNextRetryMs(nextCount, now, params.random),
          err instanceof Error ? err.message : String(err),
          row.id
        ]
      );
    }
  }
  return processed;
}
