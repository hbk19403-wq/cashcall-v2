/**
 * CashCall v2 — Production AWS KMS & STS Client Adapter (Zero-Dependency SigV4-Ready Boundary)
 * Implements the exact KmsProvider interface so production deployments swap seamlessly
 * from EnvelopeKmsProvider (local HSM simulator) to live AWS KMS CMKs with EncryptionContext.
 */

import {
  InvalidCiphertextException,
  type KmsEncryptionContext,
  type KmsProvider,
  type WrappedDataKey
} from "./kms-envelope.js";
import { buildTenantStsInlinePolicy, type StsInlineSessionPolicy } from "./s3-sts-vault.js";

export interface AwsKmsHttpTransport {
  invokeKms(
    action: "GenerateDataKey" | "Decrypt",
    payload: Record<string, unknown>
  ): Promise<Record<string, unknown>>;
}

export class AwsKmsProductionProvider implements KmsProvider {
  constructor(
    private readonly kmsKeyArn: string,
    private readonly transport: AwsKmsHttpTransport
  ) {}

  async generateDataKey(context: KmsEncryptionContext): Promise<{
    plaintextDek: Buffer;
    wrapped: WrappedDataKey;
  }> {
    const res = await this.transport.invokeKms("GenerateDataKey", {
      KeyId: this.kmsKeyArn,
      KeySpec: "AES_256",
      EncryptionContext: {
        tenant_id: context.tenant_id,
        env: context.env
      }
    });
    const plaintextB64 = String(res["Plaintext"] ?? "");
    const ciphertextB64 = String(res["CiphertextBlob"] ?? "");
    if (!plaintextB64 || !ciphertextB64) {
      throw new Error("AWS_KMS_INVALID_RESPONSE: Missing Plaintext or CiphertextBlob");
    }
    return {
      plaintextDek: Buffer.from(plaintextB64, "base64"),
      wrapped: {
        wrappedDek: Buffer.from(ciphertextB64, "base64"),
        kmsKeyArn: this.kmsKeyArn,
        dekVersion: 1
      }
    };
  }

  async decryptDataKey(wrappedDek: Buffer, context: KmsEncryptionContext): Promise<Buffer> {
    try {
      const res = await this.transport.invokeKms("Decrypt", {
        KeyId: this.kmsKeyArn,
        CiphertextBlob: wrappedDek.toString("base64"),
        EncryptionContext: {
          tenant_id: context.tenant_id,
          env: context.env
        }
      });
      const plaintextB64 = String(res["Plaintext"] ?? "");
      if (!plaintextB64) {
        throw new InvalidCiphertextException("AWS KMS Decrypt returned empty plaintext");
      }
      return Buffer.from(plaintextB64, "base64");
    } catch (err) {
      if (err instanceof InvalidCiphertextException) throw err;
      throw new InvalidCiphertextException(
        err instanceof Error ? err.message : "AWS KMS Decrypt failed"
      );
    }
  }
}

export function buildAssumeRoleStsPayload(params: {
  roleArn: string;
  tenantId: string;
  bucket?: string;
  kmsKeyArn?: string;
  env?: "prod" | "staging" | "test";
}): {
  RoleArn: string;
  RoleSessionName: string;
  DurationSeconds: 900;
  Policy: string;
  parsedPolicy: StsInlineSessionPolicy;
} {
  const parsedPolicy = buildTenantStsInlinePolicy({
    tenantId: params.tenantId,
    ...(params.bucket !== undefined ? { bucket: params.bucket } : {}),
    ...(params.kmsKeyArn !== undefined ? { kmsKeyArn: params.kmsKeyArn } : {}),
    ...(params.env !== undefined ? { env: params.env } : {})
  });
  return {
    RoleArn: params.roleArn,
    RoleSessionName: `cc-silo-${params.tenantId}`.slice(0, 64),
    DurationSeconds: 900,
    Policy: JSON.stringify(parsedPolicy),
    parsedPolicy
  };
}
