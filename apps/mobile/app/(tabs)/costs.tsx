import React from "react";
import { ScrollView, View, Text, StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export default function CostsScreen() {
  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <ScrollView contentContainerStyle={s.pad}>
        <Text style={s.h1}>Food &amp; Vendor Costs</Text>
        <View style={s.card}>
          <Text style={s.title}>Chicken Breast Bnls Sknls · +18.3%</Text>
          <Text style={s.sub}>Sysco $3.42/lb vs 30d avg $2.89/lb · US Foods peer $2.94/lb</Text>
          <Text style={s.err}>+$307.40 / wk impact (580 lb/wk)</Text>
        </View>
        <View style={s.card}>
          <Text style={s.title}>Basmati Rice Ex-Long 40lb · +8.3%</Text>
          <Text style={s.sub}>Sysco $49.80/bg vs Rest. Depot peer $44.90/bg</Text>
          <Text style={s.warn}>+$38.00 / wk impact</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#0B1220" },
  pad: { padding: 16, gap: 12 },
  h1: { color: "#F8FAFC", fontSize: 22, fontWeight: "800" },
  card: { backgroundColor: "#111C2E", borderColor: "#1E293B", borderWidth: 1, borderRadius: 14, padding: 14, gap: 4 },
  title: { color: "#F8FAFC", fontSize: 15, fontWeight: "800" },
  sub: { color: "#94A3B8", fontSize: 13 },
  err: { color: "#F87171", fontWeight: "800", fontSize: 13, fontVariant: ["tabular-nums"] },
  warn: { color: "#FBBF24", fontWeight: "800", fontSize: 13, fontVariant: ["tabular-nums"] }
});
