import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { loginMobile, logoutMobile } from "../api/client";
import {
  clearSessionToken,
  isBiometricSessionLockEnabled,
  readSessionMeta,
  readSessionToken,
  requireBiometricStepUp,
  saveSessionMeta,
  saveSessionToken,
  setBiometricSessionLockEnabled,
  type StoredSessionMeta
} from "../security/biometric-gate";

interface AuthContextValue {
  readonly session: StoredSessionMeta | null;
  readonly isHydrating: boolean;
  readonly isAuthenticated: boolean;
  readonly biometricLockEnabled: boolean;
  readonly isSessionLocked: boolean;
  signIn(params: { email: string; password: string; totpCode?: string }): Promise<StoredSessionMeta>;
  signOut(): Promise<void>;
  unlockWithBiometrics(): Promise<{ verified: boolean; error?: string }>;
  toggleBiometricLock(enabled: boolean): Promise<{ ok: boolean; error?: string }>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<StoredSessionMeta | null>(null);
  const [isHydrating, setIsHydrating] = useState(true);
  const [biometricLockEnabled, setBiometricLockEnabled] = useState(false);
  const [isSessionLocked, setIsSessionLocked] = useState(false);

  useEffect(() => {
    let active = true;
    async function hydrate() {
      try {
        const [token, meta, bioPref] = await Promise.all([
          readSessionToken(),
          readSessionMeta(),
          isBiometricSessionLockEnabled()
        ]);
        if (!active) return;
        setBiometricLockEnabled(bioPref);
        const nowSec = Math.floor(Date.now() / 1000);
        if (token && meta && meta.expiresAt > nowSec + 30) {
          setSession(meta);
          setIsSessionLocked(bioPref);
        } else if (token || meta) {
          await clearSessionToken();
          setSession(null);
          setIsSessionLocked(false);
        }
      } finally {
        if (active) setIsHydrating(false);
      }
    }
    void hydrate();
    return () => {
      active = false;
    };
  }, []);

  const signIn = useCallback(
    async (params: { email: string; password: string; totpCode?: string }) => {
      const result = await loginMobile(params);
      await Promise.all([saveSessionToken(result.token), saveSessionMeta(result.meta)]);
      setSession(result.meta);
      setIsSessionLocked(false);
      return result.meta;
    },
    []
  );

  const signOut = useCallback(async () => {
    await logoutMobile();
    await clearSessionToken();
    setSession(null);
    setIsSessionLocked(false);
  }, []);

  const unlockWithBiometrics = useCallback(async () => {
    const label = session?.email ?? "CashCall";
    const res = await requireBiometricStepUp("UNLOCK_SESSION", label);
    if (res.verified) {
      setIsSessionLocked(false);
      return { verified: true };
    }
    return { verified: false, error: res.error };
  }, [session?.email]);

  const toggleBiometricLock = useCallback(
    async (enabled: boolean) => {
      if (enabled) {
        const check = await requireBiometricStepUp(
          "UNLOCK_SESSION",
          session?.email ?? "Enable lock"
        );
        if (!check.verified) {
          return { ok: false, error: check.error };
        }
      }
      await setBiometricSessionLockEnabled(enabled);
      setBiometricLockEnabled(enabled);
      if (!enabled) setIsSessionLocked(false);
      return { ok: true };
    },
    [session?.email]
  );

  return (
    <AuthContext.Provider
      value={{
        session,
        isHydrating,
        isAuthenticated: session !== null,
        biometricLockEnabled,
        isSessionLocked,
        signIn,
        signOut,
        unlockWithBiometrics,
        toggleBiometricLock
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
