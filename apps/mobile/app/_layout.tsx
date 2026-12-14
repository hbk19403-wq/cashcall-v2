import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { router, Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import * as Linking from "expo-linking";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { AuthProvider, useAuth } from "../src/auth/AuthContext";
import { parseVerifiedDeepLink } from "../src/navigation/deep-links";
import { biometricLabel } from "../src/security/biometric-gate";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 60_000, gcTime: 24 * 60 * 60 * 1000, retry: 1 }
  }
});

function DeepLinkAndLockShell() {
  const { isAuthenticated, isSessionLocked, session, unlockWithBiometrics, signOut } = useAuth();
  const [lockMsg, setLockMsg] = useState<string | null>(null);

  useEffect(() => {
    function handleUrl(url: string | null) {
      const parsed = parseVerifiedDeepLink(url);
      if (!parsed.ok) return;
      router.push({
        pathname: parsed.pathname,
        params: parsed.params
      });
    }

    void Linking.getInitialURL().then((url) => handleUrl(url));
    const sub = Linking.addEventListener("url", (event) => handleUrl(event.url));
    return () => sub.remove();
  }, []);

  async function onUnlock() {
    setLockMsg(null);
    const res = await unlockWithBiometrics();
    if (!res.verified) {
      setLockMsg(`Unlock cancelled: ${res.error ?? "try again"}`);
    }
  }

  if (isAuthenticated && isSessionLocked) {
    return (
      <SafeAreaView style={lockStyles.safe}>
        <View style={lockStyles.card}>
          <Text style={lockStyles.eyebrow}>HARDWARE KEYSTORE SESSION LOCK</Text>
          <Text style={lockStyles.title}>Unlock CashCall</Text>
          <Text style={lockStyles.sub}>
            Signed in as {session?.email} ({session?.role}). Verify with {biometricLabel()} to view
            live financial snapshots.
          </Text>
          <Pressable style={lockStyles.primaryBtn} onPress={() => void onUnlock()}>
            <Text style={lockStyles.primaryTxt}>Unlock with {biometricLabel()}</Text>
          </Pressable>
          {lockMsg ? <Text style={lockStyles.err}>{lockMsg}</Text> : null}
          <Pressable style={lockStyles.outlineBtn} onPress={() => void signOut()}>
            <Text style={lockStyles.outlineTxt}>Sign Out &amp; Wipe Session</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: "#0B1220" } }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="login" options={{ presentation: "modal" }} />
      <Stack.Screen name="sandbox" options={{ presentation: "modal" }} />
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <StatusBar style="light" backgroundColor="#0B1220" />
          <DeepLinkAndLockShell />
        </AuthProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

const lockStyles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: "#0B1220",
    alignItems: "center",
    justifyContent: "center",
    padding: 20
  },
  card: {
    width: "100%",
    maxWidth: 420,
    backgroundColor: "#111C2E",
    borderColor: "#1E293B",
    borderWidth: 1,
    borderRadius: 18,
    padding: 22,
    gap: 12
  },
  eyebrow: { color: "#34D399", fontSize: 11, fontWeight: "800", letterSpacing: 0.7 },
  title: { color: "#F8FAFC", fontSize: 24, fontWeight: "900" },
  sub: { color: "#94A3B8", fontSize: 13.5, lineHeight: 20 },
  primaryBtn: {
    minHeight: 50,
    borderRadius: 12,
    backgroundColor: "#059669",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 4
  },
  primaryTxt: { color: "#FFFFFF", fontSize: 15, fontWeight: "800" },
  outlineBtn: {
    minHeight: 44,
    borderRadius: 10,
    backgroundColor: "#1E293B",
    borderColor: "#475569",
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center"
  },
  outlineTxt: { color: "#FECACA", fontSize: 13, fontWeight: "700" },
  err: { color: "#FCA5A5", fontSize: 12.5, fontWeight: "600" }
});
