import * as LocalAuth from "expo-local-authentication";
import * as SecureStore from "expo-secure-store";

const SESSION_KEY = "cashcall.session.token.v1";

export type StepUpAction = "APPROVE_BILL_PAY" | "UNLOCK_ZK_VAULT" | "EXPORT_DATA";

export async function saveSessionToken(token: string): Promise<void> {
  await SecureStore.setItemAsync(SESSION_KEY, token, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY
  });
}

export async function readSessionToken(): Promise<string | null> {
  return SecureStore.getItemAsync(SESSION_KEY);
}

export async function clearSessionToken(): Promise<void> {
  await SecureStore.deleteItemAsync(SESSION_KEY);
}

export async function requireBiometricStepUp(
  action: StepUpAction,
  summaryLabel: string
): Promise<{ verified: true } | { verified: false; error: string }> {
  const enrolled = await LocalAuth.isEnrolledAsync();
  if (!enrolled) {
    return { verified: false, error: "BIOMETRICS_NOT_ENROLLED_USE_TOTP" };
  }
  const promptByAction: Record<StepUpAction, string> = {
    APPROVE_BILL_PAY: `Authorize vendor payment: ${summaryLabel}`,
    UNLOCK_ZK_VAULT: "Unlock Zero-Knowledge Document Vault",
    EXPORT_DATA: "Confirm organization data export"
  };
  const res = await LocalAuth.authenticateAsync({
    promptMessage: promptByAction[action],
    cancelLabel: "Cancel",
    disableDeviceFallback: action === "APPROVE_BILL_PAY",
    biometricsSecurityLevel: "strong"
  });
  return res.success ? { verified: true } : { verified: false, error: res.error ?? "CANCELLED" };
}
