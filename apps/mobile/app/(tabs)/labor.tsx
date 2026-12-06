import React from "react";
import { ScrollView, View, Text, StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const SHIFTS = [
  { name: "Prep (06:00–11:00)", hrs: "24.0h reg · 0 OT", cost: "$465.12" },
  { name: "Lunch (11:00–16:00)", hrs: "56.0h reg · 0 OT", cost: "$1,021.44" },
  { name: "Dinner (16:00–23:30)", hrs: "74.0h reg + 3.2h OT ⚠", cost: "$1,437.31" }
];

export default function LaborScreen() {
  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <ScrollView contentContainerStyle={s.pad}>
        <Text style={s.h1}>Labor Pulse · Burden 1.14×</Text>
        <Text style={s.sub}>Fri Nov 20 · Total $2,923.87 (29.1% vs 29.0% target)</Text>
        {SHIFTS.map((sh) => (
          <View key={sh.name} style={s.row}>
            <View>
              <Text style={s.title}>{sh.name}</Text>
              <Text style={s.sub}>{sh.hrs}</Text>
            </View>
            <Text style={s.cost}>{sh.cost}</Text>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}
const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#0B1220" },
  pad: { padding: 16, gap: 12 },
  h1: { color: "#F8FAFC", fontSize: 22, fontWeight: "800" },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", backgroundColor: "#111C2E", borderColor: "#1E293B", borderWidth: 1, borderRadius: 14, padding: 14, minHeight: 60 },
  title: { color: "#F8FAFC", fontWeight: "800", fontSize: 14.5 },
  sub: { color: "#94A3B8", fontSize: 12.5 },
  cost: { color: "#34D399", fontWeight: "900", fontSize: 16, fontVariant: ["tabular-nums"] }
});
