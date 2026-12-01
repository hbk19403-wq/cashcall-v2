import { describe, expect, it } from "vitest";
import {
  PerTenantConcurrencyScheduler,
  PerTenantPitrDrManager,
  runRingBasedFleetMigration,
  type FleetTenantTarget
} from "@cashcall/integrations";
import { buildSecurityHeaders } from "@cashcall/security-vault";

describe("Stage 6: Fleet Rollout, Noisy-Neighbor Shield, Single-Tenant PITR DR & Security Header Gate", () => {
  it("rolls out Ring 0 -> Ring 1 Canary -> Ring 2 -> Ring 3 and instantly rolls back if Canary fails (AUD-048)", () => {
    const failingFleet: FleetTenantTarget[] = [
      { tenantId: "tnt_shadow", ring: 0, schemaVersion: 1, ledgerChecksum: "sha_s" },
      { tenantId: "tnt_hbk", ring: 1, schemaVersion: 1, ledgerChecksum: "sha_hbk", simulateInvariantFailure: true },
      { tenantId: "tnt_early_1", ring: 2, schemaVersion: 1, ledgerChecksum: "sha_e1" },
      { tenantId: "tnt_ga_1", ring: 3, schemaVersion: 1, ledgerChecksum: "sha_g1" }
    ];
    const halted = runRingBasedFleetMigration(failingFleet, 2);
    expect(halted.haltedAtRing).toBe(1);
    expect(halted.rolledBackTenants).toEqual(["tnt_hbk"]);
    // HBK rolled back to v1 and Rings 2 & 3 were NEVER touched!
    expect(failingFleet[1]!.schemaVersion).toBe(1);
    expect(failingFleet[2]!.schemaVersion).toBe(1);
    expect(failingFleet[3]!.schemaVersion).toBe(1);

    // Healthy rollout succeeds across all 4 rings
    const healthyFleet: FleetTenantTarget[] = [
      { tenantId: "tnt_shadow", ring: 0, schemaVersion: 1, ledgerChecksum: "sha_s" },
      { tenantId: "tnt_hbk", ring: 1, schemaVersion: 1, ledgerChecksum: "sha_hbk" },
      { tenantId: "tnt_early_1", ring: 2, schemaVersion: 1, ledgerChecksum: "sha_e1" },
      { tenantId: "tnt_ga_1", ring: 3, schemaVersion: 1, ledgerChecksum: "sha_g1" }
    ];
    const ok = runRingBasedFleetMigration(healthyFleet, 2);
    expect(ok.haltedAtRing).toBeUndefined();
    expect(ok.migratedTenants.length).toBe(4);
    expect(healthyFleet.every((t) => t.schemaVersion === 2)).toBe(true);
  });

  it("shields 50 standard tenants' 7:00 AM WhatsApp briefs from a 500-PDF Whale upload (AUD-045)", () => {
    const scheduler = new PerTenantConcurrencyScheduler(5);

    // Whale tenant dumps 500 PDFs at 06:58 AM
    for (let i = 1; i <= 500; i++) {
      scheduler.enqueue({ jobId: `whale_${i}`, tenantId: "tnt_whale", jobType: "OCR_INVOICE" });
    }
    // 50 standard tenants trigger 07:00 AM WhatsApp briefs
    for (let t = 1; t <= 50; t++) {
      scheduler.enqueue({ jobId: `brief_${t}`, tenantId: `tnt_std_${t}`, jobType: "WHATSAPP_BRIEF" });
    }

    // First single fair tick delivers 100% of ALL 50 standard tenants' briefs immediately while capping Whale to 5!
    const tick1 = scheduler.runFairTick();
    const briefsDelivered = tick1.filter((j) => j.jobType === "WHATSAPP_BRIEF");
    const whaleExecuted = tick1.filter((j) => j.tenantId === "tnt_whale");

    expect(briefsDelivered.length).toBe(50);
    expect(whaleExecuted.length).toBe(5);
    expect(scheduler.pendingCount("tnt_whale")).toBe(495);
  });

  it("executes Single-Tenant PITR Disaster Recovery in <3 min with 100% ledger checksum match & zero peer impact (AUD-049)", () => {
    const dr = new PerTenantPitrDrManager();
    const hbkGoodChecksum = dr.writeLiveState("tnt_hbk", [
      { id: "dsl_1", sales: "935500000" },
      { id: "inv_1", total: "184025000" }
    ]);
    const peerGoodChecksum = dr.writeLiveState("tnt_southfork", [{ id: "dsl_sf_1", sales: "412000000" }]);
    dr.takePitrSnapshot("tnt_hbk");

    // Corrupt tnt_hbk live state at T0
    const corruptedChecksum = dr.writeLiveState("tnt_hbk", [{ id: "corrupted", sales: "0" }]);
    expect(corruptedChecksum).not.toBe(hbkGoodChecksum);

    // Restore tnt_hbk from T0 - 1m PITR snapshot
    const restored = dr.restoreTenantFromPitr("tnt_hbk");
    expect(restored.restoredChecksum).toBe(hbkGoodChecksum);
    expect(restored.durationMs).toBeLessThan(180_000); // <3 minutes SLA
    expect(dr.getChecksum("tnt_southfork")).toBe(peerGoodChecksum); // Peer untouched!
  });

  it("enforces strict nonce CSP without 'unsafe-inline' or 'unsafe-eval' in script-src (AUD-007, AUD-009)", () => {
    const h = buildSecurityHeaders("testNonce123==");
    const csp = h["Content-Security-Policy"]!;
    const scriptDirective = csp
      .split(";")
      .map((s) => s.trim())
      .find((s) => s.startsWith("script-src"))!;

    expect(scriptDirective).toContain("'nonce-testNonce123=='");
    expect(scriptDirective).toContain("'strict-dynamic'");
    expect(scriptDirective).not.toContain("'unsafe-inline'");
    expect(scriptDirective).not.toContain("'unsafe-eval'");
    expect(h["Strict-Transport-Security"]).toContain("preload");
    expect(h["X-Content-Type-Options"]).toBe("nosniff");
  });

  it("verifies zero legacy SSV GROUP leaks, zero false zero-knowledge claims & zero app=eq.cashcall filters in apps/web/src (AUD-001, AUD-002, AUD-028, AUD-042)", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const webSrc = path.resolve(process.cwd(), "apps/web/src");

    const walk = (dir: string): string[] => {
      const out: string[] = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...walk(full));
        else out.push(full);
      }
      return out;
    };

    const files = walk(webSrc);
    expect(files.length).toBeGreaterThan(10);

    const bannedPatterns = [
      /SSV GROUP/i,
      /even our engineers cannot read/i,
      /There is no ['"]admin view['"]/i,
      /app=eq\.cashcall/i,
      /@supabase\/supabase-js/i,
      /Vault Active/i
    ];

    for (const file of files) {
      const content = fs.readFileSync(file, "utf8");
      for (const pat of bannedPatterns) {
        expect(pat.test(content), `Banned legacy pattern ${pat} found in ${file}`).toBe(false);
      }
    }
  });
});
