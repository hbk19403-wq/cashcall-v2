import React, { useState } from "react";
import { View, Text, Pressable, StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";

export default function MobileSandboxScreen() {
  const [mode, setMode] = useState<"good" | "bad">("good");
  const isGood = mode === "good";
  return (
    <SafeAreaView style={s.safe}>
      <Text style={s.badge}>GUEST SANDBOX · NO LOGIN</Text>
      <View style={s.toggle}>
        <Pressable style={[s.togBtn, isGood && s.togOk]} onPress={() => setMode("good")}>
          <Text style={s.togTxt}>Good Day ✅</Text>
        </Pressable>
        <Pressable style={[s.togBtn, !isGood && s.togErr]} onPress={() => setMode("bad")}>
          <Text style={s.togTxt}>Bad Day 🔴</Text>
        </Pressable>
      </View>
      <View style={[s.card, { borderColor: isGood ? "#10B981" : "#EF4444", backgroundColor: isGood ? "#064E3B" : "#450A0A" }]}>
        <Text style={s.kpi}>{isGood ? "+$1,847.00" : "-$323.76"}</Text>
        <Text style={s.sub}>
          {isGood
            ? "Net Sales $10,038 · Food 27.4% · Labor 29.1% · Prime 56.5%"
            : "Net Sales $7,120 · Food 33.8% · Labor 35.4% · Prime 69.2%"}
        </Text>
      </View>
      <Pressable style={s.closeBtn} onPress={() => router.back()}>
        <Text style={s.togTxt}>Close Sandbox</Text>
      </Pressable>
    </SafeAreaView>
  );
}
const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#0B1220", padding: 18, gap: 14 },
  badge: { color: "#38BDF8", fontSize: 11, fontWeight: "800" },
  toggle: { flexDirection: "row", gap: 8, backgroundColor: "#111C2E", padding: 4, borderRadius: 12 },
  togBtn: { flex: 1, minHeight: 48, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  togOk: { backgroundColor: "#059669" },
  togErr: { backgroundColor: "#DC2626" },
  togTxt: { color: "#FFFFFF", fontWeight: "800", fontSize: 14 },
  card: { borderRadius: 16, borderWidth: 1, padding: 20, gap: 6 },
  kpi: { color: "#FFFFFF", fontSize: 34, fontWeight: "900", fontVariant: ["tabular-nums"] },
  sub: { color: "#E2E8F0", fontSize: 13, fontVariant: ["tabular-nums"] },
  closeBtn: { minHeight: 48, borderRadius: 12, backgroundColor: "#1E293B", alignItems: "center", justifyContent: "center" }
});
