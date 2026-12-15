/**
 * CashCall v2.0 — Phase 8 Mobile Deep Links, >=600dp Tablet Breakpoints,
 * Android API 26–35 / CameraX + ML Kit Config & Honesty Audit Tests
 */

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { afterEach, describe, expect, it } from "vitest";
import { parseVerifiedDeepLink } from "../../apps/mobile/src/navigation/deep-links.js";
import {
  computeResponsiveLayout,
  TABLET_MIN_WIDTH_DP
} from "../../apps/mobile/src/layout/responsive.js";
import { GET as getAssetLinks } from "../../apps/web/src/app/.well-known/assetlinks.json/route.js";
import { GET as getAppleAasa } from "../../apps/web/src/app/.well-known/apple-app-site-association/route.js";

const require = createRequire(import.meta.url);

describe("Phase 8 — Verified Deep Links, >=600dp Tablet Layout, API 26–35 Config & Honesty Audit", () => {
  const origAndroidFp = process.env["ANDROID_SHA256_CERT_FINGERPRINTS"];
  const origAppleTeam = process.env["APPLE_TEAM_ID"];

  afterEach(() => {
    if (origAndroidFp === undefined) delete process.env["ANDROID_SHA256_CERT_FINGERPRINTS"];
    else process.env["ANDROID_SHA256_CERT_FINGERPRINTS"] = origAndroidFp;

    if (origAppleTeam === undefined) delete process.env["APPLE_TEAM_ID"];
    else process.env["APPLE_TEAM_ID"] = origAppleTeam;
  });

  it("parses allowlisted dual-vertical deep links and rejects untrusted hosts, schemes, traversal, and web-only paths", () => {
    const hotel = parseVerifiedDeepLink(
      "https://cashcall.io/dashboard/hotel?locationId=loc_htl_01&date=2026-10-15"
    );
    expect(hotel.ok).toBe(true);
    if (hotel.ok) {
      expect(hotel.pathname).toBe("/(tabs)");
      expect(hotel.params).toEqual({
        locationId: "loc_htl_01",
        date: "2026-10-15",
        vertical: "HOTEL"
      });
    }

    const recon = parseVerifiedDeepLink(
      "https://cashcall.io/dashboard/reconciliation?locationId=loc_htl_01"
    );
    expect(recon.ok).toBe(true);
    if (recon.ok) {
      expect(recon.pathname).toBe("/(tabs)/costs");
      expect(recon.params.section).toBe("reconciliation");
    }

    const dispute = parseVerifiedDeepLink("https://cashcall.io/dispute/alt_pack_shrink_9");
    expect(dispute.ok).toBe(true);
    if (dispute.ok) {
      expect(dispute.pathname).toBe("/(tabs)/costs");
      expect(dispute.params.alertId).toBe("alt_pack_shrink_9");
    }

    const hk = parseVerifiedDeepLink("cashcall://housekeeping?locationId=loc_htl_01");
    expect(hk.ok).toBe(true);
    if (hk.ok) {
      expect(hk.pathname).toBe("/(tabs)/labor");
      expect(hk.params.vertical).toBe("HOTEL");
    }

    const cpa = parseVerifiedDeepLink("https://app.cashcall.io/dashboard/tax-docs?locationId=loc_rest_1");
    expect(cpa.ok).toBe(true);
    if (cpa.ok) {
      expect(cpa.pathname).toBe("/(tabs)/fintech");
      expect(cpa.params.section).toBe("tax");
    }

    // Security rejections
    const untrustedHost = parseVerifiedDeepLink("https://evil.example.com/dashboard/hotel");
    expect(untrustedHost).toEqual({ ok: false, reason: "UNTRUSTED_HOST" });

    const insecureHttp = parseVerifiedDeepLink("http://cashcall.io/dashboard");
    expect(insecureHttp).toEqual({ ok: false, reason: "UNTRUSTED_SCHEME" });

    const jsScheme = parseVerifiedDeepLink("javascript:alert(1)");
    expect(jsScheme).toEqual({ ok: false, reason: "UNTRUSTED_SCHEME" });

    const traversal = parseVerifiedDeepLink("https://cashcall.io/dashboard/%2e%2e/admin");
    expect(traversal).toEqual({ ok: false, reason: "HOSTILE_PATH" });

    const traversalToAllowed = parseVerifiedDeepLink("https://cashcall.io/dashboard/%2e%2e/sandbox");
    expect(traversalToAllowed).toEqual({ ok: false, reason: "HOSTILE_PATH" });

    const apiPath = parseVerifiedDeepLink("https://cashcall.io/api/cpa/pnl");
    expect(apiPath).toEqual({ ok: false, reason: "EXCLUDED_WEB_ONLY_PATH" });

    const adminPath = parseVerifiedDeepLink("https://cashcall.io/admin");
    expect(adminPath).toEqual({ ok: false, reason: "EXCLUDED_WEB_ONLY_PATH" });
  });

  it("switches cleanly between single-column phone (<600dp) and split master-detail tablet (>=600dp)", () => {
    expect(TABLET_MIN_WIDTH_DP).toBe(600);

    for (const [w, h] of [
      [360, 800],
      [390, 844],
      [430, 932],
      [599, 900]
    ] as const) {
      const m = computeResponsiveLayout(w, h);
      expect(m.mode).toBe("phone");
      expect(m.isTablet).toBe(false);
      expect(m.masterWidthPct).toBe(100);
      expect(m.kpiColumns).toBe(2);
    }

    for (const [w, h] of [
      [600, 960],
      [768, 1024],
      [1024, 768],
      [1280, 800]
    ] as const) {
      const m = computeResponsiveLayout(w, h);
      expect(m.mode).toBe("tablet");
      expect(m.isTablet).toBe(true);
      expect(m.kpiColumns).toBe(3);
      expect(m.masterWidthPct + m.detailWidthPct).toBe(100);
      expect(m.masterWidthPct).toBeGreaterThanOrEqual(30);
      expect(m.detailWidthPct).toBeGreaterThanOrEqual(60);
    }
  });

  it("serves verified JSON for /.well-known/assetlinks.json and apple-app-site-association without placeholder secrets", async () => {
    delete process.env["ANDROID_SHA256_CERT_FINGERPRINTS"];
    delete process.env["APPLE_TEAM_ID"];

    const uncfgAsset = getAssetLinks();
    expect(uncfgAsset.status).toBe(200);
    expect(uncfgAsset.headers.get("content-type")).toContain("application/json");
    expect(uncfgAsset.headers.get("x-cashcall-applinks-status")).toBe("unconfigured");
    const uncfgAssetJson = (await uncfgAsset.json()) as Array<{
      target: { package_name: string; sha256_cert_fingerprints: string[] };
    }>;
    expect(uncfgAssetJson[0]?.target.package_name).toBe("io.cashcall.app");
    expect(uncfgAssetJson[0]?.target.sha256_cert_fingerprints).toEqual([]);

    const uncfgAasa = getAppleAasa();
    expect(uncfgAasa.headers.get("x-cashcall-universallinks-status")).toBe("unconfigured");
    const uncfgAasaText = await uncfgAasa.text();
    expect(uncfgAasaText).not.toContain("TEAMIDPLACEHOLDER");

    // Configured env produces verified App Links & Universal Links
    const sampleFp =
      "AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99";
    process.env["ANDROID_SHA256_CERT_FINGERPRINTS"] = sampleFp;
    process.env["APPLE_TEAM_ID"] = "AB12CD34EF";

    const cfgAsset = getAssetLinks();
    expect(cfgAsset.headers.get("x-cashcall-applinks-status")).toBe("configured");
    const cfgAssetJson = (await cfgAsset.json()) as Array<{
      target: { sha256_cert_fingerprints: string[] };
    }>;
    expect(cfgAssetJson[0]?.target.sha256_cert_fingerprints).toEqual([sampleFp]);

    const cfgAasa = getAppleAasa();
    expect(cfgAasa.headers.get("x-cashcall-universallinks-status")).toBe("configured");
    const cfgAasaJson = (await cfgAasa.json()) as {
      applinks: { details: Array<{ appIDs: string[]; components: Array<{ "/": string }> }> };
    };
    expect(cfgAasaJson.applinks.details[0]?.appIDs).toEqual(["AB12CD34EF.io.cashcall.app"]);
    const paths = cfgAasaJson.applinks.details[0]?.components.map((c) => c["/"]) ?? [];
    expect(paths).toContain("/dashboard/hotel*");
    expect(paths).toContain("/dashboard/reconciliation*");
    expect(paths).toContain("/dashboard/cpa*");
  });

  it("configures Android API 26–35, .aab production bundle, and idempotent CameraX + ML Kit Gradle injection", () => {
    const appConfig = require(path.join(process.cwd(), "apps/mobile/app.config.js")) as {
      orientation: string;
      plugins: Array<string | [string, Record<string, Record<string, number>>]>;
    };
    expect(appConfig.orientation).toBe("default");
    const buildProps = appConfig.plugins.find(
      (p) => Array.isArray(p) && p[0] === "expo-build-properties"
    ) as [string, { android: { minSdkVersion: number; targetSdkVersion: number; compileSdkVersion: number } }];
    expect(buildProps[1].android.minSdkVersion).toBe(26);
    expect(buildProps[1].android.targetSdkVersion).toBe(35);
    expect(buildProps[1].android.compileSdkVersion).toBe(35);
    expect(appConfig.plugins).toContain("./plugins/withCameraXAndMlKit");

    const eas = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "apps/mobile/eas.json"), "utf8")
    ) as { build: { production: { android: { buildType: string } } } };
    expect(eas.build.production.android.buildType).toBe("app-bundle");

    const plugin = require(
      path.join(process.cwd(), "apps/mobile/plugins/withCameraXAndMlKit.js")
    ) as {
      injectCameraXAndMlKitDependencies: (s: string) => string;
    };
    const sampleGradle = `android { compileSdk 35 }\ndependencies {\n    implementation("com.facebook.react:react-android")\n}\n`;
    const once = plugin.injectCameraXAndMlKitDependencies(sampleGradle);
    expect(once).toContain("androidx.camera:camera-camera2");
    expect(once).toContain("play-services-mlkit-document-scanner");
    // Idempotent on second pass
    const twice = plugin.injectCameraXAndMlKitDependencies(once);
    expect(twice).toBe(once);
  });

  it("enforces zero-knowledge scrub, no live money movement, and zero tenant hardcoding across apps/mobile", () => {
    const roots = [
      path.join(process.cwd(), "apps/mobile/app"),
      path.join(process.cwd(), "apps/mobile/src")
    ];
    const files: string[] = [];
    for (const root of roots) {
      const walk = (dir: string) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) walk(full);
          else if (/\.(ts|tsx|js)$/.test(entry.name)) files.push(full);
        }
      };
      walk(root);
    }
    expect(files.length).toBeGreaterThanOrEqual(10);

    for (const f of files) {
      const text = fs.readFileSync(f, "utf8");
      expect(text.toLowerCase(), f).not.toContain("zero-knowledge");
      expect(text, f).not.toContain("UNLOCK_ZK_VAULT");
      expect(text, f).not.toContain("/api/ap/pay");
      expect(text, f).not.toContain("Mock disbursement");
      expect(text, f).not.toContain("HBK Atlanta");
      expect(text, f).not.toContain("activeLocationCount: 35");
    }
  });
});
