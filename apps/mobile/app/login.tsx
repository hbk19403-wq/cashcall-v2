import React, { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import * as Haptics from "expo-haptics";
import { API_BASE_URL, ApiError } from "../src/api/client";
import { useAuth } from "../src/auth/AuthContext";

export default function LoginScreen() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [needsMfa, setNeedsMfa] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleSubmit() {
    if (!email.trim() || !password) {
      setErrorMsg("Enter your CashCall work email and password.");
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      await signIn({
        email,
        password,
        totpCode: needsMfa ? totpCode : undefined
      });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      router.replace("/(tabs)");
    } catch (err) {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined);
      if (err instanceof ApiError && err.code === "MFA_REQUIRED") {
        setNeedsMfa(true);
        setErrorMsg("Enter the 6-digit code from your authenticator app.");
      } else if (err instanceof ApiError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg("Sign-in failed. Check your connection and try again.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={s.safe}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
          <View style={s.topRow}>
            <Text style={s.badge}>ENCRYPTED KEYSTORE SESSION</Text>
            <Pressable style={s.closeBtn} onPress={() => router.back()}>
              <Text style={s.closeTxt}>✕ Close</Text>
            </Pressable>
          </View>

          <Text style={s.h1}>Sign in to CashCall</Text>
          <Text style={s.sub}>
            Connects directly to {API_BASE_URL.replace(/^https?:\/\//, "")} with hardware-backed session storage.
          </Text>

          <View style={s.card}>
            <View style={s.field}>
              <Text style={s.label}>WORK EMAIL</Text>
              <TextInput
                value={email}
                onChangeText={setEmail}
                placeholder="owner@restaurantgroup.com"
                placeholderTextColor="#64748B"
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                textContentType="emailAddress"
                style={s.input}
                editable={!busy}
              />
            </View>

            <View style={s.field}>
              <Text style={s.label}>PASSWORD</Text>
              <TextInput
                value={password}
                onChangeText={setPassword}
                placeholder="••••••••••••"
                placeholderTextColor="#64748B"
                secureTextEntry
                textContentType="password"
                style={s.input}
                editable={!busy}
              />
            </View>

            {needsMfa ? (
              <View style={s.field}>
                <Text style={s.label}>6-DIGIT AUTHENTICATOR CODE (TOTP)</Text>
                <TextInput
                  value={totpCode}
                  onChangeText={(t) => setTotpCode(t.replace(/\D/g, "").slice(0, 6))}
                  placeholder="123456"
                  placeholderTextColor="#64748B"
                  keyboardType="number-pad"
                  maxLength={6}
                  style={[s.input, s.totpInput]}
                  editable={!busy}
                />
              </View>
            ) : null}

            {errorMsg ? (
              <View style={s.errBox}>
                <Text style={s.errTxt}>{errorMsg}</Text>
              </View>
            ) : null}

            <Pressable
              style={[s.primaryBtn, busy && s.disabled]}
              onPress={() => void handleSubmit()}
              disabled={busy}
            >
              {busy ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={s.primaryTxt}>
                  {needsMfa ? "Verify Code & Sign In" : "Sign In Securely"}
                </Text>
              )}
            </Pressable>
          </View>

          <Pressable style={s.ghostBtn} onPress={() => router.replace("/sandbox")}>
            <Text style={s.ghostTxt}>Explore 30-Second Guest Sandbox Instead →</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#0B1220" },
  pad: { padding: 18, gap: 14, flexGrow: 1, justifyContent: "center" },
  topRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  badge: {
    color: "#34D399",
    backgroundColor: "#064E3B",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 99,
    fontSize: 10.5,
    fontWeight: "800",
    letterSpacing: 0.5
  },
  closeBtn: { minHeight: 40, paddingHorizontal: 12, justifyContent: "center" },
  closeTxt: { color: "#94A3B8", fontWeight: "700", fontSize: 13.5 },
  h1: { color: "#F8FAFC", fontSize: 26, fontWeight: "900", marginTop: 6 },
  sub: { color: "#94A3B8", fontSize: 13.5, lineHeight: 20 },
  card: {
    backgroundColor: "#111C2E",
    borderColor: "#1E293B",
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    gap: 14
  },
  field: { gap: 6 },
  label: { color: "#94A3B8", fontSize: 11, fontWeight: "800", letterSpacing: 0.6 },
  input: {
    minHeight: 48,
    backgroundColor: "#0B1220",
    borderColor: "#334155",
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    color: "#F8FAFC",
    fontSize: 15
  },
  totpInput: {
    letterSpacing: 8,
    fontSize: 20,
    fontWeight: "800",
    textAlign: "center",
    fontVariant: ["tabular-nums"]
  },
  errBox: {
    backgroundColor: "#450A0A",
    borderColor: "#EF4444",
    borderWidth: 1,
    borderRadius: 10,
    padding: 10
  },
  errTxt: { color: "#FECACA", fontSize: 13, fontWeight: "600" },
  primaryBtn: {
    minHeight: 52,
    borderRadius: 12,
    backgroundColor: "#059669",
    alignItems: "center",
    justifyContent: "center"
  },
  disabled: { opacity: 0.65 },
  primaryTxt: { color: "#FFFFFF", fontSize: 15.5, fontWeight: "800" },
  ghostBtn: {
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: "#1E293B",
    borderColor: "#334155",
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center"
  },
  ghostTxt: { color: "#34D399", fontWeight: "800", fontSize: 13.5 }
});
