/**
 * CashCall v2 — Strict Production Environment Validator (Zod)
 * Prevents silent misconfiguration on Vercel / Inngest / Ops Control Plane boot.
 */

import { z } from "zod";

export const ProductionEnvSchema = z.object({
  CONTROL_PLANE_DATABASE_URL: z.string().url().startsWith("postgres"),
  NEON_API_KEY: z.string().min(10),
  AWS_REGION: z.string().regex(/^[a-z]{2}-[a-z]+-\d$/),
  AWS_KMS_MASTER_KEY_ARN: z.string().startsWith("arn:aws:kms:"),
  AWS_S3_VAULT_BUCKET: z.string().min(3),
  AWS_STS_TENANT_BROKER_ROLE_ARN: z.string().startsWith("arn:aws:iam::"),
  UPSTASH_REDIS_REST_URL: z.string().url().startsWith("https://"),
  UPSTASH_REDIS_REST_TOKEN: z.string().min(10),
  STRIPE_SECRET_KEY: z.string().startsWith("sk_"),
  STRIPE_WEBHOOK_SECRET: z.string().startsWith("whsec_"),
  TWILIO_ACCOUNT_SID: z.string().startsWith("AC"),
  TWILIO_AUTH_TOKEN: z.string().min(16),
  RESEND_API_KEY: z.string().startsWith("re_"),
  ANTHROPIC_API_KEY: z.string().startsWith("sk-ant-")
});

export type ProductionEnv = z.infer<typeof ProductionEnvSchema>;

export function validateProductionEnv(env: Record<string, string | undefined>): ProductionEnv {
  return ProductionEnvSchema.parse({
    ...env,
    CONTROL_PLANE_DATABASE_URL:
      env.CONTROL_PLANE_DATABASE_URL ?? env.DATABASE_URL ?? env.POSTGRES_URL,
    UPSTASH_REDIS_REST_URL:
      env.UPSTASH_REDIS_REST_URL ?? env.KV_REST_API_URL,
    UPSTASH_REDIS_REST_TOKEN:
      env.UPSTASH_REDIS_REST_TOKEN ?? env.KV_REST_API_TOKEN,
  });
}
