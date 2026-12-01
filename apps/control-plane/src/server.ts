/**
 * CashCall v2 — Standalone Internal Ops Control Plane HTTP Server (ops.cashcall.io)
 * Strictly separated from customer apps/web (AUD-002, AUD-010, AUD-038, AUD-048).
 * Protected by Super-Admin MFA enforcement header (behind Cloudflare Access Zero Trust in prod).
 */

import http from "node:http";
import { ControlPlaneOpsService } from "./index.js";
import type { FleetTenantTarget } from "@cashcall/integrations";

export function createOpsHttpServer(ops = new ControlPlaneOpsService()): http.Server {
  // Seed one sample HITL exception task for immediate ops verification
  ops.enqueueHitlTask({
    id: "hitl_sample_001",
    tenantId: "tnt_hbk",
    tenantInvoiceId: "inv_depot_err_001",
    failureReasons: ["INVOICE_TOTAL_MATH_MISMATCH", "LOW_OCR_CONFIDENCE"],
    ocrConfidenceBps: 9420,
    status: "OPEN"
  });

  return http.createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const sendJson = (status: number, body: unknown) => {
      res.writeHead(status, {
        "Content-Type": "application/json",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY"
      });
      res.end(JSON.stringify(body));
    };

    if (req.method === "GET" && url.pathname === "/health") {
      return sendJson(200, { service: "cashcall-control-plane-ops", status: "ok" });
    }

    if (req.method === "GET" && url.pathname === "/") {
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY"
      });
      res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>CashCall Ops Control Plane (ops.cashcall.io)</title></head>
<body style="font-family:system-ui;background:#0b1120;color:#f8fafc;padding:24px">
<h1>CashCall Control Plane (ops.cashcall.io) — Isolated Admin &amp; HITL Queue</h1>
<p>Strictly isolated from customer tenant silos. All /ops/* mutations require verified SUPER_ADMIN MFA header.</p>
<ul>
  <li><strong>Split-Screen HITL Exception Queue:</strong> <code>POST /ops/hitl/resolve</code></li>
  <li><strong>Ring 0→1→2→3 Fleet Migration Controller:</strong> <code>POST /ops/fleet/migrate</code></li>
</ul>
</body></html>`);
      return;
    }

    // All /ops/* endpoints require verified SUPER_ADMIN MFA header
    if (req.headers["x-ops-superadmin-mfa"] !== "verified") {
      return sendJson(403, { error: "SUPER_ADMIN_MFA_REQUIRED" });
    }

    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};

      try {
        if (req.method === "POST" && url.pathname === "/ops/hitl/resolve") {
          const taskId = String(parsed["taskId"] ?? "");
          const reviewerId = String(parsed["reviewerId"] ?? "usr_ops_admin");
          const mathVerified = Boolean(parsed["mathVerifiedAfterFix"]);
          ops.claimHitlTask(taskId, reviewerId);
          const resolved = ops.resolveHitlTask(taskId, mathVerified);
          return sendJson(200, { resolved });
        }

        if (req.method === "POST" && url.pathname === "/ops/fleet/migrate") {
          const targetVersion = Number(parsed["targetSchemaVersion"] ?? 2);
          const fleet = (parsed["fleet"] ?? []) as FleetTenantTarget[];
          const outcome = ops.triggerFleetSchemaRollout(fleet, targetVersion);
          return sendJson(200, outcome);
        }

        return sendJson(404, { error: "NOT_FOUND" });
      } catch (err) {
        return sendJson(400, {
          error: err instanceof Error ? err.message : "OPS_REQUEST_FAILED"
        });
      }
    });
  });
}
