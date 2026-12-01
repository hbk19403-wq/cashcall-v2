import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@cashcall/pricing-config": path.resolve(__dirname, "packages/pricing-config/src/index.ts"),
      "@cashcall/domain-money": path.resolve(__dirname, "packages/domain-money/src/index.ts"),
      "@cashcall/control-db": path.resolve(__dirname, "packages/control-db/src/index.ts"),
      "@cashcall/tenant-db": path.resolve(__dirname, "packages/tenant-db/src/index.ts"),
      "@cashcall/security-vault": path.resolve(__dirname, "packages/security-vault/src/index.ts"),
      "@cashcall/domain-accounting": path.resolve(__dirname, "packages/domain-accounting/src/index.ts"),
      "@cashcall/ocr-pipeline": path.resolve(__dirname, "packages/ocr-pipeline/src/index.ts"),
      "@cashcall/integrations": path.resolve(__dirname, "packages/integrations/src/index.ts")
    }
  },
  test: {
    globals: false,
    environment: "node",
    include: [
      "packages/**/*.test.ts",
      "tools/**/*.test.ts",
      "apps/**/*.test.ts",
      "tests/**/*.test.ts"
    ],
    coverage: {
      provider: "v8",
      include: ["packages/domain-money/src/**/*.ts"],
      thresholds: {
        branches: 100,
        functions: 100,
        lines: 100,
        statements: 100
      }
    }
  }
});
