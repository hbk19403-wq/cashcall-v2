import http from "node:http";
import { describe, expect, it } from "vitest";
import { createOpsHttpServer } from "../../apps/control-plane/src/server.js";

async function reqJson(
  port: number,
  method: string,
  path: string,
  body?: unknown,
  headers?: Record<string, string>
): Promise<{ status: number; data: Record<string, unknown> }> {
  const res = await fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(headers ?? {})
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  });
  return { status: res.status, data: (await res.json()) as Record<string, unknown> };
}

describe("Isolated Control Plane Ops Server (ops.cashcall.io — AUD-002, AUD-038, AUD-048)", () => {
  it("enforces Super-Admin MFA, resolves HITL queue only on passing math gate, and runs Ring 0->3 fleet rollout", async () => {
    const server: http.Server = createOpsHttpServer();
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;

    try {
      const h = await reqJson(port, "GET", "/health");
      expect(h.status).toBe(200);

      // Missing MFA header blocked with HTTP 403
      const noMfa = await reqJson(port, "POST", "/ops/hitl/resolve", {
        taskId: "hitl_sample_001",
        mathVerifiedAfterFix: true
      });
      expect(noMfa.status).toBe(403);

      // Unverified math rejected with HTTP 400
      const badMath = await reqJson(
        port,
        "POST",
        "/ops/hitl/resolve",
        { taskId: "hitl_sample_001", mathVerifiedAfterFix: false },
        { "x-ops-superadmin-mfa": "verified" }
      );
      expect(badMath.status).toBe(400);

      // Valid math resolves HITL task
      const okHitl = await reqJson(
        port,
        "POST",
        "/ops/hitl/resolve",
        { taskId: "hitl_sample_001", reviewerId: "usr_ops_lead", mathVerifiedAfterFix: true },
        { "x-ops-superadmin-mfa": "verified" }
      );
      expect(okHitl.status).toBe(200);

      // Ring-based fleet migration halts & rolls back on Ring 1 Canary failure
      const mig = await reqJson(
        port,
        "POST",
        "/ops/fleet/migrate",
        {
          targetSchemaVersion: 2,
          fleet: [
            { tenantId: "tnt_shadow", ring: 0, schemaVersion: 1, ledgerChecksum: "a" },
            { tenantId: "tnt_hbk", ring: 1, schemaVersion: 1, ledgerChecksum: "b", simulateInvariantFailure: true },
            { tenantId: "tnt_ga", ring: 3, schemaVersion: 1, ledgerChecksum: "c" }
          ]
        },
        { "x-ops-superadmin-mfa": "verified" }
      );
      expect(mig.status).toBe(200);
      expect(mig.data["haltedAtRing"]).toBe(1);
      expect(mig.data["rolledBackTenants"]).toEqual(["tnt_hbk"]);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
