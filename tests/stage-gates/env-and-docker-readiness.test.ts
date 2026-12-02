import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { validateProductionEnv } from "@cashcall/security-vault";

describe("Production Readiness: Zod Env Validator & Docker Postgres 16 Stack", () => {
  it("validates complete production env and rejects missing or malformed ARNs/keys", () => {
    const validEnv = {
      CONTROL_PLANE_DATABASE_URL: "postgres://u:p@ep-cp.neon.tech/cashcall_control?sslmode=require",
      NEON_API_KEY: "neon_api_live_1234567890",
      AWS_REGION: "us-east-1",
      AWS_KMS_MASTER_KEY_ARN: "arn:aws:kms:us-east-1:123456789012:key/abc-123",
      AWS_S3_VAULT_BUCKET: "cashcall-vault-prod",
      AWS_STS_TENANT_BROKER_ROLE_ARN: "arn:aws:iam::123456789012:role/cashcall-sts-broker",
      UPSTASH_REDIS_REST_URL: "https://cashcall.upstash.io",
      UPSTASH_REDIS_REST_TOKEN: "AX_upstash_token_123456",
      STRIPE_SECRET_KEY: "sk_live_1234567890",
      STRIPE_WEBHOOK_SECRET: "whsec_1234567890",
      TWILIO_ACCOUNT_SID: "AC_TEST_PLACEHOLDER_SID_VALUE",
      TWILIO_AUTH_TOKEN: "twilio_auth_token_1234567890",
      RESEND_API_KEY: "re_1234567890",
      ANTHROPIC_API_KEY: "sk-ant-api03-1234567890"
    };

    expect(validateProductionEnv(validEnv).AWS_REGION).toBe("us-east-1");
    // Also supports Vercel Marketplace auto-injected Neon (DATABASE_URL) & Upstash (KV_REST_API_*) vars
    const marketplaceEnv = {
      ...validEnv,
      CONTROL_PLANE_DATABASE_URL: undefined,
      UPSTASH_REDIS_REST_URL: undefined,
      UPSTASH_REDIS_REST_TOKEN: undefined,
      DATABASE_URL: validEnv.CONTROL_PLANE_DATABASE_URL,
      KV_REST_API_URL: validEnv.UPSTASH_REDIS_REST_URL,
      KV_REST_API_TOKEN: validEnv.UPSTASH_REDIS_REST_TOKEN,
    };
    expect(validateProductionEnv(marketplaceEnv).CONTROL_PLANE_DATABASE_URL).toBe(validEnv.CONTROL_PLANE_DATABASE_URL);
    expect(validateProductionEnv(marketplaceEnv).UPSTASH_REDIS_REST_URL).toBe(validEnv.UPSTASH_REDIS_REST_URL);
    expect(() => validateProductionEnv({ ...validEnv, AWS_KMS_MASTER_KEY_ARN: "not-an-arn" })).toThrow();
    expect(() => validateProductionEnv({ ...validEnv, STRIPE_WEBHOOK_SECRET: "bad" })).toThrow();
    expect(() => validateProductionEnv({})).toThrow();
  });

  it("mounts both 0001_control_plane_init.sql and 0001_tenant_silo_init.sql cleanly in docker-compose.yml", () => {
    const compose = fs.readFileSync(path.join(process.cwd(), "docker-compose.yml"), "utf8");
    expect(compose).toContain("0001_control_plane_init.sql");
    expect(compose).toContain("0001_tenant_silo_init.sql");
    expect(compose).toContain("postgres:16-alpine");
    expect(compose).toContain("redis:7-alpine");
  });
});
