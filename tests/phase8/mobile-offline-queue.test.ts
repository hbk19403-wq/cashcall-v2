/**
 * CashCall v2.0 — Phase 8 Offline Document Scan Queue Tests (Dual-Vertical)
 *
 * Exercises `apps/mobile/src/offline/scan-queue-core.ts` against an in-memory
 * SQLite-compatible adapter to prove:
 *   - Restaurant & Hotel document types enqueue cleanly with SHA-256 local dedup
 *   - Offline state (`isOnline: false`) never attempts network uploads
 *   - Stale `UPLOADING` rows (>3 min) recover cleanly after app kill
 *   - `409` responses mark `DUPLICATE_409`; `200` marks `OCR_PROCESSING`
 *   - Repeated upload failures back off exponentially and hit `FAILED_PERM` at retry #12
 */

import { describe, expect, it } from "vitest";
import {
  computeNextRetryMs,
  enqueueCapturedDocumentCore,
  flushOfflineScanQueueCore,
  MAX_RETRY_ATTEMPTS,
  STALE_UPLOADING_TIMEOUT_MS,
  type OfflineScanRow,
  type SqlDbAdapter
} from "../../apps/mobile/src/offline/scan-queue-core.js";

function createInMemoryQueueDb(): {
  db: SqlDbAdapter;
  rows: Map<string, OfflineScanRow & { verified_at_ms?: number | null }>;
} {
  const rows = new Map<string, OfflineScanRow & { verified_at_ms?: number | null }>();

  const db: SqlDbAdapter = {
    async execAsync() {},
    async runAsync(sql: string, params: unknown[] = []) {
      if (sql.startsWith("INSERT INTO offline_scan_batches_v2")) {
        const [
          id,
          org_id,
          location_id,
          vertical,
          doc_type,
          scanner_engine,
          page_count,
          merged_file_uri,
          file_sha256_hex,
          file_bytes,
          created_at_ms
        ] = params;
        rows.set(String(id), {
          id: String(id),
          org_id: String(org_id),
          location_id: String(location_id),
          vertical: vertical as "RESTAURANT" | "HOTEL",
          doc_type: doc_type as OfflineScanRow["doc_type"],
          scanner_engine: scanner_engine as OfflineScanRow["scanner_engine"],
          page_count: Number(page_count),
          merged_file_uri: String(merged_file_uri),
          file_sha256_hex: String(file_sha256_hex),
          file_bytes: Number(file_bytes),
          state: "QUEUED_OFFLINE",
          retry_count: 0,
          next_retry_at_ms: 0,
          server_invoice_id: null,
          last_error: null,
          created_at_ms: Number(created_at_ms)
        });
        return;
      }

      if (sql.includes("SET state = 'QUEUED_OFFLINE' WHERE state = 'UPLOADING'")) {
        const cutoff = Number(params[0]);
        for (const [k, r] of rows) {
          if (r.state === "UPLOADING" && r.next_retry_at_ms < cutoff) {
            rows.set(k, { ...r, state: "QUEUED_OFFLINE" });
          }
        }
        return;
      }

      if (sql.includes("SET state = 'UPLOADING', next_retry_at_ms = ?")) {
        const [ts, id] = params;
        const r = rows.get(String(id));
        if (r) rows.set(String(id), { ...r, state: "UPLOADING", next_retry_at_ms: Number(ts) });
        return;
      }

      if (sql.includes("SET state = 'DUPLICATE_409'")) {
        const [ts, id] = params;
        const r = rows.get(String(id));
        if (r) rows.set(String(id), { ...r, state: "DUPLICATE_409", verified_at_ms: Number(ts) });
        return;
      }

      if (sql.includes("SET state = 'OCR_PROCESSING'")) {
        const [invId, id] = params;
        const r = rows.get(String(id));
        if (r) {
          rows.set(String(id), {
            ...r,
            state: "OCR_PROCESSING",
            server_invoice_id: invId ? String(invId) : null
          });
        }
        return;
      }

      if (sql.includes("SET state = ?, retry_count = ?, next_retry_at_ms = ?, last_error = ?")) {
        const [state, retryCount, nextRetry, lastErr, id] = params;
        const r = rows.get(String(id));
        if (r) {
          rows.set(String(id), {
            ...r,
            state: String(state),
            retry_count: Number(retryCount),
            next_retry_at_ms: Number(nextRetry),
            last_error: String(lastErr)
          });
        }
      }
    },
    async getFirstAsync<T>(sql: string, params: unknown[] = []): Promise<T | null> {
      if (sql.includes("WHERE file_sha256_hex = ?")) {
        const sha = String(params[0]);
        for (const r of rows.values()) {
          if (r.file_sha256_hex === sha) return { id: r.id } as T;
        }
      }
      return null;
    },
    async getAllAsync<T>(sql: string, params: unknown[] = []): Promise<T[]> {
      if (sql.includes("WHERE state = 'QUEUED_OFFLINE'")) {
        const now = Number(params[0]);
        return [...rows.values()]
          .filter((r) => r.state === "QUEUED_OFFLINE" && r.next_retry_at_ms <= now)
          .sort((a, b) => (a.created_at_ms ?? 0) - (b.created_at_ms ?? 0))
          .slice(0, 3) as T[];
      }
      return [...rows.values()] as T[];
    }
  };

  return { db, rows };
}

describe("Phase 8 — Offline Document Scan Queue (Restaurant + Hotel, SHA-256 Dedup & Retry Ceiling)", () => {
  const SHA_A = "a".repeat(64);
  const SHA_B = "b".repeat(64);

  it("enqueues Hotel & Restaurant document batches, blocks local SHA-256 duplicates, and rejects invalid batches", async () => {
    const { db, rows } = createInMemoryQueueDb();

    const first = await enqueueCapturedDocumentCore({
      batchId: "batch_hotel_1",
      orgId: "ten_1",
      locationId: "loc_htl_1",
      vertical: "HOTEL",
      docType: "hotel_night_audit",
      scannerEngine: "mlkit_doc_scanner",
      localFileUri: "file:///scans/night_audit.jpg",
      pageCount: 3,
      sha256Hex: SHA_A,
      fileBytes: 245_000,
      db,
      nowMs: 1_000
    });
    expect(first).toEqual({ queued: true, sha256: SHA_A });

    // Exact duplicate SHA-256 is blocked locally
    const dup = await enqueueCapturedDocumentCore({
      batchId: "batch_hotel_dup",
      orgId: "ten_1",
      locationId: "loc_htl_1",
      vertical: "HOTEL",
      docType: "hotel_night_audit",
      scannerEngine: "camerax",
      localFileUri: "file:///scans/night_audit_copy.jpg",
      pageCount: 3,
      sha256Hex: SHA_A.toUpperCase(),
      fileBytes: 245_000,
      db,
      nowMs: 2_000
    });
    expect(dup).toEqual({ queued: false, reason: "LOCAL_DUPLICATE" });

    // Invalid page count (>12) rejected
    const badPages = await enqueueCapturedDocumentCore({
      batchId: "batch_bad",
      orgId: "ten_1",
      locationId: "loc_rest_1",
      vertical: "RESTAURANT",
      docType: "invoice",
      scannerEngine: "camerax",
      localFileUri: "file:///scans/too_big.jpg",
      pageCount: 15,
      sha256Hex: SHA_B,
      fileBytes: 100_000,
      db
    });
    expect(badPages).toEqual({ queued: false, reason: "INVALID_BATCH" });
    expect(rows.size).toBe(1);
  });

  it("defers uploads while offline, recovers stale UPLOADING rows, handles 409 duplicates, and reaches FAILED_PERM at retry #12", async () => {
    const { db, rows } = createInMemoryQueueDb();
    await enqueueCapturedDocumentCore({
      batchId: "b1",
      orgId: "ten_1",
      locationId: "loc_htl_1",
      vertical: "HOTEL",
      docType: "hotel_utility_bill",
      scannerEngine: "mlkit_doc_scanner",
      localFileUri: "file:///scans/util.jpg",
      pageCount: 2,
      sha256Hex: SHA_A,
      fileBytes: 90_000,
      db,
      nowMs: 10_000
    });

    // Offline -> 0 uploaded, uploader never called
    let calls = 0;
    const offlineCount = await flushOfflineScanQueueCore({
      db,
      isOnline: false,
      nowMs: 20_000,
      uploader: async () => {
        calls++;
        return { ok: true, status: 200 };
      }
    });
    expect(offlineCount).toBe(0);
    expect(calls).toBe(0);

    // Simulate OS kill mid-upload (>3 min stale) -> auto-recovered and uploaded cleanly
    rows.set("b1", {
      ...rows.get("b1")!,
      state: "UPLOADING",
      next_retry_at_ms: 10_000
    });
    const recovered = await flushOfflineScanQueueCore({
      db,
      isOnline: true,
      nowMs: 10_000 + STALE_UPLOADING_TIMEOUT_MS + 5_000,
      uploader: async () => ({ ok: true, status: 200, invoiceId: "inv_srv_88" })
    });
    expect(recovered).toBe(1);
    expect(rows.get("b1")?.state).toBe("OCR_PROCESSING");
    expect(rows.get("b1")?.server_invoice_id).toBe("inv_srv_88");

    // 409 duplicate handling
    await enqueueCapturedDocumentCore({
      batchId: "b2",
      orgId: "ten_1",
      locationId: "loc_rest_1",
      vertical: "RESTAURANT",
      docType: "invoice",
      scannerEngine: "camerax",
      localFileUri: "file:///scans/dup.jpg",
      pageCount: 1,
      sha256Hex: SHA_B,
      fileBytes: 50_000,
      db,
      nowMs: 300_000
    });
    await flushOfflineScanQueueCore({
      db,
      isOnline: true,
      nowMs: 300_000,
      uploader: async () => ({ ok: false, status: 409 })
    });
    expect(rows.get("b2")?.state).toBe("DUPLICATE_409");

    // Backoff ceiling -> retry #12 transitions to FAILED_PERM
    const shaC = "c".repeat(64);
    await enqueueCapturedDocumentCore({
      batchId: "b3",
      orgId: "ten_1",
      locationId: "loc_htl_1",
      vertical: "HOTEL",
      docType: "ota_statement",
      scannerEngine: "camerax",
      localFileUri: "file:///scans/ota.jpg",
      pageCount: 1,
      sha256Hex: shaC,
      fileBytes: 60_000,
      db,
      nowMs: 400_000
    });
    rows.set("b3", { ...rows.get("b3")!, retry_count: MAX_RETRY_ATTEMPTS - 1 });
    await flushOfflineScanQueueCore({
      db,
      isOnline: true,
      nowMs: 400_000,
      random: () => 0.5,
      uploader: async () => ({ ok: false, status: 503 })
    });
    expect(rows.get("b3")?.state).toBe("FAILED_PERM");
    expect(rows.get("b3")?.retry_count).toBe(MAX_RETRY_ATTEMPTS);

    // Deterministic backoff check with zero jitter (random=0.5 -> 0 jitter)
    expect(computeNextRetryMs(0, 1_000_000, () => 0.5)).toBe(1_005_000);
    expect(computeNextRetryMs(5, 1_000_000, () => 0.5)).toBe(2_800_000);
  });
});
