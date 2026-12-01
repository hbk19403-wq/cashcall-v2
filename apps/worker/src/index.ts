/**
 * CashCall v2 — Partitioned Background Worker Definitions (apps/worker)
 * Enforces per-tenant concurrency isolation (limit: 5) and Neon scale-to-zero batching
 * (AUD-045, AUD-047, AUD-066, AUD-069, AUD-076, AUD-099).
 */

export interface WorkerJobSpec {
  readonly id: string;
  readonly eventName: string;
  readonly perTenantConcurrencyLimit: number;
  readonly cronSchedule?: string;
  readonly description: string;
}

export const CASHCALL_WORKER_JOBS: readonly WorkerJobSpec[] = [
  {
    id: "invoice-ocr-extract-and-gate",
    eventName: "invoice/ingested",
    perTenantConcurrencyLimit: 5,
    description:
      "Runs SHA-256 dedup, EDI/multimodal extraction, canonical SKU/UOM normalization, deterministic math gate, and HITL routing."
  },
  {
    id: "pos-webhook-coalesced-flush",
    eventName: "pos/coalesced.flush",
    perTenantConcurrencyLimit: 5,
    cronSchedule: "*/15 * * * *",
    description:
      "Flushes Redis-buffered POS webhooks only during active store operating hours or 05:30 local batch to preserve Neon scale-to-zero."
  },
  {
    id: "morning-timezone-reconcile-and-whatsapp",
    eventName: "brief/morning.dispatch",
    perTenantConcurrencyLimit: 5,
    cronSchedule: "*/15 * * * *",
    description:
      "Consolidated timezone-aware morning batch: Toast SFTP/ADP ingestion, QBO sync, Price Guard evaluation, and 07:00 local Twilio WhatsApp brief."
  },
  {
    id: "short-pay-7day-rep-nudge",
    eventName: "ap/shortpay.nudge",
    perTenantConcurrencyLimit: 5,
    cronSchedule: "0 14 * * *",
    description:
      "Auto-nudges vendor reps on CREDIT_REQUESTED claims whose credit memo has not arrived after 7 days."
  },
  {
    id: "nightly-kanon-regional-benchmarks",
    eventName: "benchmarks/regional.compute",
    perTenantConcurrencyLimit: 1,
    cronSchedule: "0 3 * * *",
    description:
      "Aggregates regional commodity p25/p50/p75 strictly enforcing contributing_tenants >= 5 (k-anonymity)."
  },
  {
    id: "tenant-offboard-crypto-shred",
    eventName: "tenant/offboard.shred",
    perTenantConcurrencyLimit: 1,
    cronSchedule: "0 4 * * *",
    description:
      "Destroys wrapped KMS DEKs, Neon projects, and S3 prefixes after 30-day export grace period expires."
  }
];
