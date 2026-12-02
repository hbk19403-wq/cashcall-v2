import { NextResponse } from "next/server";
import { neon } from "@neondatabase/serverless";

export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse> {
  const dbUrl =
    process.env.CONTROL_PLANE_DATABASE_URL ||
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL;

  let neonConnected = false;
  let controlPlaneTables = 0;

  if (dbUrl) {
    try {
      const sql = neon(dbUrl);
      const rows = (await sql`
        SELECT count(*)::int AS table_count
        FROM information_schema.tables
        WHERE table_schema = 'public'
      `) as Array<{ table_count: number }>;
      neonConnected = true;
      controlPlaneTables = Number(rows[0]?.table_count ?? 0);
    } catch {
      neonConnected = false;
    }
  }

  return NextResponse.json({
    service: "cashcall-v2-web",
    status: "ok",
    isolationModel: "db-per-subscriber-neon-kms-sts",
    database: {
      configured: Boolean(dbUrl),
      neonConnected,
      controlPlaneTables,
      expectedControlPlaneTables: 15
    },
    integrations: {
      upstashRedis: Boolean(
        (process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL) &&
          (process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN)
      ),
      anthropic: Boolean(process.env.ANTHROPIC_API_KEY),
      stripeApi: Boolean(process.env.STRIPE_SECRET_KEY),
      stripeWebhook: Boolean(process.env.STRIPE_WEBHOOK_SECRET),
      twilio: Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN),
      inboundEmail: Boolean(process.env.INBOUND_EMAIL_WEBHOOK_SECRET),
      resend: Boolean(process.env.RESEND_API_KEY),
      qboOAuth: Boolean(process.env.QBO_CLIENT_ID && process.env.QBO_CLIENT_SECRET),
      cloverOAuth: Boolean(process.env.CLOVER_CLIENT_ID && process.env.CLOVER_CLIENT_SECRET),
      gustoOAuth: Boolean(process.env.GUSTO_CLIENT_ID && process.env.GUSTO_CLIENT_SECRET),
      awsKmsVault: Boolean(
        process.env.AWS_KMS_MASTER_KEY_ARN && process.env.AWS_STS_TENANT_BROKER_ROLE_ARN
      ),
      neonProvisioningApi: Boolean(process.env.NEON_API_KEY)
    },
    timestamp: new Date().toISOString()
  });
}
