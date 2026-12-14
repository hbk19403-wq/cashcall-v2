import { Platform } from "react-native";
import * as Crypto from "expo-crypto";
import * as LocalAuth from "expo-local-authentication";
import * as SecureStore from "expo-secure-store";

const SESSION_KEY = "cashcall.session.token.v1";
const SESSION_META_KEY = "cashcall.session.meta.v1";
const SQLCIPHER_KEY = "cashcall.sqlcipher.key.v1";
const BIOMETRIC_LOCK_PREF_KEY = "cashcall.biometric.session_lock.v1";

export type StepUpAction = "UNLOCK_SESSION" | "UNLOCK_LOCAL_VAULT" | "EXPORT_DATA";

export interface StoredSessionMeta {
  readonly userId: string;
  readonly email: string;
  readonly tenantSlug: string;
  readonly role: string;
  readonly locations: readonly string[];
  readonly isSuperAdmin: boolean;
  readonly expiresAt: number;
}

const SECURE_OPTS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY
};

export async function saveSessionToken(token: string): Promise<void> {
  await SecureStore.setItemAsync(SESSION_KEY, token, SECURE_OPTS);
}

export async function readSessionToken(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(SESSION_KEY);
  } catch {
    return null;
  }
}

export async function saveSessionMeta(meta: StoredSessionMeta): Promise<void> {
  await SecureStore.setItemAsync(SESSION_META_KEY, JSON.stringify(meta), SECURE_OPTS);
}

export async function readSessionMeta(): Promise<StoredSessionMeta | null> {
  try {
    const raw = await SecureStore.getItemAsync(SESSION_META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredSessionMeta>;
    if (
      typeof parsed.userId !== "string" ||
      typeof parsed.email !== "string" ||
      typeof parsed.tenantSlug !== "string" ||
      typeof parsed.role !== "string" ||
      typeof parsed.expiresAt !== "number"
    ) {
      return null;
    }
    return {
      userId: parsed.userId,
      email: parsed.email,
      tenantSlug: parsed.tenantSlug,
      role: parsed.role,
      locations: Array.isArray(parsed.locations)
        ? parsed.locations.filter((x): x is string => typeof x === "string")
        : [],
      isSuperAdmin: parsed.isSuperAdmin === true,
      expiresAt: parsed.expiresAt
    };
  } catch {
    return null;
  }
}

export async function clearSessionToken(): Promise<void> {
  await Promise.allSettled([
    SecureStore.deleteItemAsync(SESSION_KEY),
    SecureStore.deleteItemAsync(SESSION_META_KEY)
  ]);
}

export async function isBiometricSessionLockEnabled(): Promise<boolean> {
  try {
    const raw = await SecureStore.getItemAsync(BIOMETRIC_LOCK_PREF_KEY);
    return raw === "1";
  } catch {
    return false;
  }
}

export async function setBiometricSessionLockEnabled(enabled: boolean): Promise<void> {
  await SecureStore.setItemAsync(BIOMETRIC_LOCK_PREF_KEY, enabled ? "1" : "0", SECURE_OPTS);
}

/**
 * Lazily generates and persists a 256-bit key in Android Keystore / iOS Keychain
 * for locally cached SQLCipher document & scan queue encryption.
 */
export async function getOrCreateOfflineDbKey(): Promise<string> {
  const existing = await SecureStore.getItemAsync(SQLCIPHER_KEY);
  if (existing && /^[0-9a-f]{64}$/i.test(existing)) return existing;
  const bytes = await Crypto.getRandomBytesAsync(32);
  let hex = "";
  for (const b of bytes) hex += b.toString(16).padStart(2, "0");
  await SecureStore.setItemAsync(SQLCIPHER_KEY, hex, SECURE_OPTS);
  return hex;
}

export function biometricLabel(): string {
  return Platform.OS === "android" ? "Biometrics" : "Face ID";
}

export async function requireBiometricStepUp(
  action: StepUpAction,
  summaryLabel: string
): Promise<{ verified: true } | { verified: false; error: string }> {
  const hasHardware = await LocalAuth.hasHardwareAsync();
  const enrolled = await LocalAuth.isEnrolledAsync();
  if (!hasHardware || !enrolled) {
    return { verified: false, error: "BIOMETRICS_NOT_ENROLLED_USE_TOTP" };
  }
  const promptByAction: Record<StepUpAction, string> = {
    UNLOCK_SESSION: `Unlock CashCall session (${summaryLabel})`,
    UNLOCK_LOCAL_VAULT: `Unlock encrypted local document vault (${summaryLabel})`,
    EXPORT_DATA: `Confirm report export (${summaryLabel})`
  };
  const res = await LocalAuth.authenticateAsync({
    promptMessage: promptByAction[action],
    cancelLabel: "Cancel",
    disableDeviceFallback: false,
    biometricsSecurityLevel: "strong"
  });
  return res.success ? { verified: true } : { verified: false, error: res.error ?? "CANCELLED" };
}
