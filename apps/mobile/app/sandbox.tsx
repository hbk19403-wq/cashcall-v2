import React, { useState } from "react";
import { View, Text, Pressable, StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";

/**
 * Static Sample Fixture Sandbox (Dual-Vertical: Restaurant + Hotel 80-Key).
 * Opens no database connection and sends no messages.
 */
export default function MobileSandboxScreen() {
  const params = useLocalSearchParams<{ vertical?: string }>();
  const [vertical, setVertical] = useState<"RESTAURANT" | "HOTEL">(
    params.vertical === "HOTEL" ? "HOTEL" : "RESTAURANT"
  );
  const [mode, setMode] = useState<"good" | "bad">("good");
  const isGood = mode === "good";

  return (
    <SafeAreaView style={s.safe}>
      <Text style={s.badge}>STATIC SAMPLE FIXTURE · NO LOGIN · NO DB CONNECTION</Text>

      <View style={s.toggle}>
        <Pressable
          style={[s.togBtn, vertical === "RESTAURANT" && s.togVert]}
          onPress={() => setVertical("RESTAURANT")}
        >
          <Text style={s.togTxt}>Restaurant</Text>
        </Pressable>
        <Pressable
          style={[s.togBtn, vertical === "HOTEL" && s.togVert]}
          onPress={() => setVertical("HOTEL")}
        >
          <Text style={s.togTxt}>Hotel / Motel (80 Keys)</Text>
        </Pressable>
      </View>

      <View style={s.toggle}>
        <Pressable style={[s.togBtn, isGood && s.togOk]} onPress={() => setMode("good")}>
          <Text style={s.togTxt}>Good Day ✅</Text>
        </Pressable>
        <Pressable style={[s.togBtn, !isGood && s.togErr]} onPress={() => setMode("bad")}>
          <Text style={s.togTxt}>Bad Day 🔴</Text>
        </Pressable>
      </View>

      <View
        style={[
          s.card,
          {
            borderColor: isGood ? "#10B981" : "#EF4444",
            backgroundColor: isGood ? "#064E3B" : "#450A0A"
          }
        ]}
      >
        {vertical === "HOTEL" ? (
          <>
            <Text style={s.kpi}>{isGood ? "$73.11 Net RevPAR" : "$41.20 Net RevPAR"}</Text>
            <Text style={s.sub}>
              {isGood
                ? "Occ 82.05% · ADR $118.50 · RevPAR $97.23 · CPOR $29.40 · Housekeeping 30.8 min/rm"
                : "Occ 61.54% · ADR $104.00 · RevPAR $64.00 · CPOR $37.05 · 1 Uncharged Expedia VCC ($412.80)"}
            </Text>
          </>
        ) : (
          <>
            <Text style={s.kpi}>{isGood ? "+$1,847.00" : "-$323.76"}</Text>
            <Text style={s.sub}>
              {isGood
                ? "Net Sales $10,038.00 · Food 27.4% · Labor 29.1% · Prime 56.5%"
                : "Net Sales $7,120.00 · Food 33.8% · Labor 35.4% · Prime 69.2% · Pack-Size Shrink +11.1%"}
            </Text>
          </>
        )}
      </View>

      <Pressable style={s.closeBtn} onPress={() => router.back()}>
        <Text style={s.togTxt}>Close Sample Sandbox</Text>
      </Pressable>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#0B1220", padding: 18, gap: 14 },
  badge: { color: "#38BDF8", fontSize: 11, fontWeight: "800" },
  toggle: { flexDirection: "row", gap: 8, backgroundColor: "#111C2E", padding: 4, borderRadius: 12 },
  togBtn: { flex: 1, minHeight: 48, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  togVert: { backgroundColor: "#1D4ED8" },
  togOk: { backgroundColor: "#059669" },
  togErr: { backgroundColor: "#DC2626" },
  togTxt: { color: "#FFFFFF", fontWeight: "800", fontSize: 14 },
  card: { borderRadius: 16, borderWidth: 1, padding: 20, gap: 6 },
  kpi: { color: "#FFFFFF", fontSize: 30, fontWeight: "900", fontVariant: ["tabular-nums"] },
  sub: { color: "#E2E8F0", fontSize: 13, lineHeight: 19, fontVariant: ["tabular-nums"] },
  closeBtn: { minHeight: 48, borderRadius: 12, backgroundColor: "#1E293B", alignItems: "center", justifyContent: "center" }
});
