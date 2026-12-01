/**
 * CashCall v2 — Private S3 Vault & Dynamic AWS STS Inline Session Policy Engine (AUD-011)
 *
 * Neither apps/web nor apps/worker holds static S3 read/write keys.
 * Every object operation acquires a 900-second STS credential scoped strictly to:
 *   arn:aws:s3:::cashcall-vault-prod/tenants/<tenant_id>/*
 * Canonical path normalization blocks any traversal (`../../other-tenant/file.pdf`) at the IAM boundary.
 */

import crypto from "node:crypto";
import path from "node:path";

export class StsAccessDeniedError extends Error {
  readonly code = "AccessDenied";
  constructor(message: string) {
    super(message);
    this.name = "StsAccessDeniedError";
  }
}

export interface StsInlineSessionPolicy {
  readonly Version: "2012-10-17";
  readonly Statement: readonly [
    {
      readonly Sid: "TenantScopedS3ObjectsOnly";
      readonly Effect: "Allow";
      readonly Action: readonly ["s3:GetObject", "s3:PutObject"];
      readonly Resource: string;
    },
    {
      readonly Sid: "TenantScopedKMSContextOnly";
      readonly Effect: "Allow";
      readonly Action: readonly ["kms:Decrypt", "kms:GenerateDataKey"];
      readonly Resource: string;
      readonly Condition: {
        readonly StringEquals: {
          readonly "kms:EncryptionContext:tenant_id": string;
          readonly "kms:EncryptionContext:env": string;
        };
      };
    }
  ];
}

export interface ScopedStsCredentials {
  readonly tenantId: string;
  readonly bucket: string;
  readonly allowedPrefix: string;
  readonly policy: StsInlineSessionPolicy;
  readonly sessionToken: string;
  readonly expiresAtMs: number;
}

export function buildTenantStsInlinePolicy(params: {
  tenantId: string;
  bucket?: string;
  kmsKeyArn?: string;
  env?: "prod" | "staging" | "test";
}): StsInlineSessionPolicy {
  const bucket = params.bucket ?? "cashcall-vault-prod";
  const kmsKeyArn =
    params.kmsKeyArn ?? "arn:aws:kms:us-east-1:000000000000:key/cashcall-prod-cmk";
  const env = params.env ?? "prod";

  return {
    Version: "2012-10-17",
    Statement: [
      {
        Sid: "TenantScopedS3ObjectsOnly",
        Effect: "Allow",
        Action: ["s3:GetObject", "s3:PutObject"],
        Resource: `arn:aws:s3:::${bucket}/tenants/${params.tenantId}/*`
      },
      {
        Sid: "TenantScopedKMSContextOnly",
        Effect: "Allow",
        Action: ["kms:Decrypt", "kms:GenerateDataKey"],
        Resource: kmsKeyArn,
        Condition: {
          StringEquals: {
            "kms:EncryptionContext:tenant_id": params.tenantId,
            "kms:EncryptionContext:env": env
          }
        }
      }
    ]
  };
}

export function mintTenantStsCredentials(params: {
  tenantId: string;
  bucket?: string;
  ttlSeconds?: number;
  nowMs?: number;
}): ScopedStsCredentials {
  const ttl = Math.min(params.ttlSeconds ?? 900, 900); // Hard max 15 minutes
  const now = params.nowMs ?? Date.now();
  const bucket = params.bucket ?? "cashcall-vault-prod";
  return {
    tenantId: params.tenantId,
    bucket,
    allowedPrefix: `tenants/${params.tenantId}/`,
    policy: buildTenantStsInlinePolicy({ tenantId: params.tenantId, bucket }),
    sessionToken: `sts_${crypto.randomBytes(24).toString("hex")}`,
    expiresAtMs: now + ttl * 1000
  };
}

function normalizeS3Key(key: string): string {
  // Collapse POSIX path segments to defeat `tenants/alpha/../bravo/invoice.pdf` traversal
  const cleaned = path.posix.normalize(key).replace(/^\/+/, "");
  return cleaned;
}

/**
 * Private S3 Vault Simulator enforcing IAM inline session policy & SSE-KMS prefix containment.
 */
export class TenantScopedS3Vault {
  private readonly objects = new Map<string, { body: Buffer; sha256: string; contentType: string }>();

  private assertAuthorized(creds: ScopedStsCredentials, rawKey: string, nowMs = Date.now()): string {
    if (nowMs > creds.expiresAtMs) {
      throw new StsAccessDeniedError("STS session credentials expired");
    }
    const normalized = normalizeS3Key(rawKey);
    if (!normalized.startsWith(creds.allowedPrefix) || normalized === creds.allowedPrefix) {
      throw new StsAccessDeniedError(
        `AccessDenied: STS policy restricts access to ${creds.allowedPrefix}*, attempted "${rawKey}" (normalized: "${normalized}")`
      );
    }
    return normalized;
  }

  putObject(
    creds: ScopedStsCredentials,
    objectKey: string,
    body: Buffer,
    contentType = "application/pdf"
  ): { key: string; sha256: string } {
    const key = this.assertAuthorized(creds, objectKey);
    const sha256 = crypto.createHash("sha256").update(body).digest("hex");
    this.objects.set(key, { body: Buffer.from(body), sha256, contentType });
    return { key, sha256 };
  }

  getObject(creds: ScopedStsCredentials, objectKey: string): { body: Buffer; sha256: string } {
    const key = this.assertAuthorized(creds, objectKey);
    const found = this.objects.get(key);
    if (!found) {
      throw new Error(`NoSuchKey: ${key}`);
    }
    return { body: Buffer.from(found.body), sha256: found.sha256 };
  }

  purgeTenantPrefix(tenantId: string): number {
    const prefix = `tenants/${tenantId}/`;
    let deleted = 0;
    for (const k of [...this.objects.keys()]) {
      if (k.startsWith(prefix)) {
        this.objects.delete(k);
        deleted++;
      }
    }
    return deleted;
  }
}
