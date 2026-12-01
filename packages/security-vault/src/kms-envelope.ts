/**
 * CashCall v2 — Per-Tenant AWS KMS Envelope Encryption (AUD-001, AUD-013, AUD-014)
 *
 * Every tenant receives a unique 256-bit Data Encryption Key (DEK) wrapped under the
 * Master CMK using a mandatory cryptographic EncryptionContext: { tenant_id, env }.
 * Attempting to unwrap Tenant A's DEK with Tenant B's tenant_id throws InvalidCiphertextException.
 */

import crypto from "node:crypto";

export interface KmsEncryptionContext {
  readonly tenant_id: string;
  readonly env: "prod" | "staging" | "test";
}

export interface WrappedDataKey {
  readonly wrappedDek: Buffer;
  readonly kmsKeyArn: string;
  readonly dekVersion: number;
}

export interface EncryptedBlob {
  readonly ciphertext: Buffer;
  readonly iv: Buffer;
  readonly authTag: Buffer;
  readonly dekVersion: number;
}

export class InvalidCiphertextException extends Error {
  readonly code = "InvalidCiphertextException";
  constructor(message = "AWS KMS rejected ciphertext: EncryptionContext mismatch or key shredded") {
    super(message);
    this.name = "InvalidCiphertextException";
  }
}

export interface KmsProvider {
  generateDataKey(context: KmsEncryptionContext): Promise<{
    plaintextDek: Buffer;
    wrapped: WrappedDataKey;
  }>;
  decryptDataKey(wrappedDek: Buffer, context: KmsEncryptionContext): Promise<Buffer>;
}

/**
 * Deterministic HSM-Equivalent KMS Provider using AES-256-GCM with canonicalized
 * EncryptionContext bound as AEAD Additional Authenticated Data (AAD).
 * In production, swap with AwsKmsClientProvider calling @aws-sdk/client-kms directly.
 */
export class EnvelopeKmsProvider implements KmsProvider {
  private readonly masterCmk: Buffer;
  private readonly kmsKeyArn: string;
  private readonly shreddedTenants = new Set<string>();

  constructor(
    masterKeyMaterial: Buffer = crypto.randomBytes(32),
    kmsKeyArn = "arn:aws:kms:us-east-1:000000000000:key/cashcall-prod-cmk"
  ) {
    if (masterKeyMaterial.length !== 32) {
      throw new RangeError("Master CMK must be exactly 32 bytes (256-bit)");
    }
    this.masterCmk = Buffer.from(masterKeyMaterial);
    this.kmsKeyArn = kmsKeyArn;
  }

  private canonicalAad(context: KmsEncryptionContext): Buffer {
    return Buffer.from(
      JSON.stringify({ env: context.env, tenant_id: context.tenant_id }),
      "utf8"
    );
  }

  markTenantShredded(tenantId: string): void {
    this.shreddedTenants.add(tenantId);
  }

  async generateDataKey(context: KmsEncryptionContext): Promise<{
    plaintextDek: Buffer;
    wrapped: WrappedDataKey;
  }> {
    const plaintextDek = crypto.randomBytes(32);
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", this.masterCmk, iv);
    cipher.setAAD(this.canonicalAad(context));
    const enc = Buffer.concat([cipher.update(plaintextDek), cipher.final()]);
    const authTag = cipher.getAuthTag();
    // Wire format: [12B IV][16B AuthTag][32B Ciphertext]
    const wrappedDek = Buffer.concat([iv, authTag, enc]);
    return {
      plaintextDek,
      wrapped: {
        wrappedDek,
        kmsKeyArn: this.kmsKeyArn,
        dekVersion: 1
      }
    };
  }

  async decryptDataKey(wrappedDek: Buffer, context: KmsEncryptionContext): Promise<Buffer> {
    if (this.shreddedTenants.has(context.tenant_id)) {
      throw new InvalidCiphertextException(
        `CRYPTO_SHREDDED: Tenant ${context.tenant_id} key material permanently destroyed`
      );
    }
    if (wrappedDek.length < 28) {
      throw new InvalidCiphertextException("Malformed wrapped DEK payload");
    }
    const iv = wrappedDek.subarray(0, 12);
    const authTag = wrappedDek.subarray(12, 28);
    const ciphertext = wrappedDek.subarray(28);
    try {
      const decipher = crypto.createDecipheriv("aes-256-gcm", this.masterCmk, iv);
      decipher.setAAD(this.canonicalAad(context));
      decipher.setAuthTag(authTag);
      return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    } catch {
      throw new InvalidCiphertextException(
        `EncryptionContext verification failed for tenant_id=${context.tenant_id}`
      );
    }
  }
}

/**
 * Encrypt sensitive tenant secrets (OAuth refresh tokens, SFTP passwords, Neon DB URLs)
 * using the tenant's unwrapped DEK and immediately zeroing the plaintext DEK buffer in memory.
 */
export async function encryptWithTenantDek(
  kms: KmsProvider,
  wrappedDek: Buffer,
  context: KmsEncryptionContext,
  plaintext: string | Buffer,
  dekVersion = 1
): Promise<EncryptedBlob> {
  const dek = await kms.decryptDataKey(wrappedDek, context);
  try {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", dek, iv);
    cipher.setAAD(Buffer.from(`${context.env}:${context.tenant_id}:v${dekVersion}`, "utf8"));
    const inputBuf = typeof plaintext === "string" ? Buffer.from(plaintext, "utf8") : plaintext;
    const ciphertext = Buffer.concat([cipher.update(inputBuf), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return { ciphertext, iv, authTag, dekVersion };
  } finally {
    dek.fill(0); // Zero ephemeral plaintext DEK in server memory
  }
}

export async function decryptWithTenantDek(
  kms: KmsProvider,
  wrappedDek: Buffer,
  context: KmsEncryptionContext,
  blob: EncryptedBlob
): Promise<string> {
  const dek = await kms.decryptDataKey(wrappedDek, context);
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", dek, blob.iv);
    decipher.setAAD(Buffer.from(`${context.env}:${context.tenant_id}:v${blob.dekVersion}`, "utf8"));
    decipher.setAuthTag(blob.authTag);
    const plain = Buffer.concat([decipher.update(blob.ciphertext), decipher.final()]);
    return plain.toString("utf8");
  } catch {
    throw new InvalidCiphertextException(
      `Failed to decrypt tenant blob for tenant_id=${context.tenant_id}`
    );
  } finally {
    dek.fill(0);
  }
}
