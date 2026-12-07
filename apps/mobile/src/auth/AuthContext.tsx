import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { loginMobile, logoutMobile } from "../api/client";
import {
  clearSessionToken,
  readSessionMeta,
  readSessionToken,
  saveSessionMeta,
  saveSessionToken,
  type StoredSessionMeta
} from "../security/biometric-gate";

interface AuthContextValue {
  readonly session: StoredSessionMeta | null;
  readonly isHydrating: boolean;
  readonly isAuthenticated: boolean;
  signIn(params: { email: string; password: string; totpCode?: string }): Promise<StoredSessionMeta>;
  signOut(): Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<StoredSessionMeta | null>(null);
  const [isHydrating, setIsHydrating] = useState(true);

  useEffect(() => {
    let active = true;
    async function hydrate() {
      try {
        const [token, meta] = await Promise.all([readSessionToken(), readSessionMeta()]);
        if (!active) return;
        const nowSec = Math.floor(Date.now() / 1000);
        if (token && meta && meta.expiresAt > nowSec + 30) {
          setSession(meta);
        } else if (token || meta) {
          await clearSessionToken();
          setSession(null);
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
      return result.meta;
    },
    []
  );

  const signOut = useCallback(async () => {
    await logoutMobile();
    await clearSessionToken();
    setSession(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        session,
        isHydrating,
        isAuthenticated: session !== null,
        signIn,
        signOut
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
