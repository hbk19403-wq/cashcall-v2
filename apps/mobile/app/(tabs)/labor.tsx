import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";

interface DayLabor {
  readonly key: string;
  readonly short: string;
  readonly label: string;
  readonly pct: number;
  readonly total: string;
  readonly burdenTax: string;
  readonly otHours: number;
  readonly shifts: readonly { name: string; hrs: string; cost: string }[];
}

const TARGET_PCT = 29.0;

const DAYS: readonly DayLabor[] = [
  {
    key: "mon",
    short: "M",
    label: "Mon Nov 16",
    pct: 27.2,
    total: "$2,118.40",
    burdenTax: "$260.15",
    otHours: 0,
    shifts: [
      { name: "Prep (06:00–11:00)", hrs: "18.0h reg · 0 OT", cost: "$352.80" },
      { name: "Lunch (11:00–16:00)", hrs: "44.0h reg · 0 OT", cost: "$802.56" },
      { name: "Dinner (16:00–22:30)", hrs: "52.0h reg · 0 OT", cost: "$963.04" }
    ]
  },
  {
    key: "tue",
    short: "T",
    label: "Tue Nov 17",
    pct: 31.8,
    total: "$2,390.12",
    burdenTax: "$293.52",
    otHours: 2.1,
    shifts: [
      { name: "Prep (06:00–11:00)", hrs: "20.0h reg · 0 OT", cost: "$392.00" },
      { name: "Lunch (11:00–16:00)", hrs: "48.0h reg · 0 OT", cost: "$875.52" },
      { name: "Dinner (16:00–22:30)", hrs: "58.0h reg + 2.1h OT ⚠", cost: "$1,122.60" }
    ]
  },
  {
    key: "wed",
    short: "W",
    label: "Wed Nov 18",
    pct: 28.4,
    total: "$2,285.90",
    burdenTax: "$280.72",
    otHours: 0,
    shifts: [
      { name: "Prep (06:00–11:00)", hrs: "20.0h reg · 0 OT", cost: "$392.00" },
      { name: "Lunch (11:00–16:00)", hrs: "46.0h reg · 0 OT", cost: "$839.04" },
      { name: "Dinner (16:00–22:30)", hrs: "56.0h reg · 0 OT", cost: "$1,054.86" }
    ]
  },
  {
    key: "thu",
    short: "T",
    label: "Thu Nov 19",
    pct: 28.1,
    total: "$2,442.10",
    burdenTax: "$299.91",
    otHours: 0,
    shifts: [
      { name: "Prep (06:00–11:00)", hrs: "22.0h reg · 0 OT", cost: "$426.36" },
      { name: "Lunch (11:00–16:00)", hrs: "50.0h reg · 0 OT", cost: "$912.00" },
      { name: "Dinner (16:00–23:00)", hrs: "60.0h reg · 0 OT", cost: "$1,103.74" }
    ]
  },
  {
    key: "fri",
    short: "F",
    label: "Fri Nov 20",
    pct: 29.1,
    total: "$2,923.87",
    burdenTax: "$359.07",
    otHours: 3.2,
    shifts: [
      { name: "Prep (06:00–11:00)", hrs: "24.0h reg · 0 OT", cost: "$465.12" },
      { name: "Lunch (11:00–16:00)", hrs: "56.0h reg · 0 OT", cost: "$1,021.44" },
      { name: "Dinner (16:00–23:30)", hrs: "74.0h reg + 3.2h OT ⚠", cost: "$1,437.31" }
    ]
  },
  {
    key: "sat",
    short: "S",
    label: "Sat Nov 21",
    pct: 26.8,
    total: "$3,012.55",
    burdenTax: "$369.96",
    otHours: 1.4,
    shifts: [
      { name: "Prep (06:00–11:00)", hrs: "26.0h reg · 0 OT", cost: "$503.88" },
      { name: "Lunch (11:00–16:00)", hrs: "58.0h reg · 0 OT", cost: "$1,057.92" },
      { name: "Dinner (16:00–23:30)", hrs: "76.0h reg + 1.4h OT", cost: "$1,450.75" }
    ]
  },
  {
    key: "sun",
    short: "S",
    label: "Sun Nov 22",
    pct: 27.9,
    total: "$2,540.30",
    burdenTax: "$311.97",
    otHours: 0,
    shifts: [
      { name: "Prep (07:00–11:00)", hrs: "20.0h reg · 0 OT", cost: "$392.00" },
      { name: "Lunch (11:00–16:00)", hrs: "54.0h reg · 0 OT", cost: "$984.96" },
      { name: "Dinner (16:00–22:00)", hrs: "62.0h reg · 0 OT", cost: "$1,163.34" }
    ]
  }
];

export default function LaborScreen() {
  const [selectedIdx, setSelectedIdx] = useState(4); // Friday default
  const day = DAYS[selectedIdx] ?? DAYS[4]!;
  const over = day.pct > TARGET_PCT;

  function selectDay(idx: number) {
    setSelectedIdx(idx);
    void Haptics.selectionAsync().catch(() => undefined);
  }

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <ScrollView contentContainerStyle={s.pad}>
        <Text style={s.h1}>Labor Pulse · Burden 1.14×</Text>
        <Text style={s.sub}>Tap any day to inspect Prep / Lunch / Dinner shifts &amp; OT</Text>

        {/* Interactive 7-day bar chart */}
        <View style={s.chartCard}>
          <View style={s.chartHeader}>
            <Text style={s.chartTitle}>7-DAY BURDENED LABOR %</Text>
            <Text style={s.targetLbl}>Target ≤ {TARGET_PCT.toFixed(1)}%</Text>
          </View>
          <View style={s.barsRow}>
            {DAYS.map((d, idx) => {
              const active = idx === selectedIdx;
              const barH = Math.max(24, Math.min(110, Math.round(((d.pct - 20) / 16) * 100)));
              const barColor =
                d.pct > 30 ? "#EF4444" : d.pct > TARGET_PCT ? "#F59E0B" : "#10B981";
              return (
                <Pressable
                  key={d.key}
                  style={s.barCol}
                  onPress={() => selectDay(idx)}
                  accessibilityLabel={`${d.label}: ${d.pct}% labor`}
                >
                  <Text style={[s.barPct, active && { color: "#FFFFFF" }]}>{d.pct.toFixed(1)}</Text>
                  <View style={s.barTrack}>
                    <View
                      style={[
                        s.bar,
                        {
                          height: barH,
                          backgroundColor: barColor,
                          opacity: active ? 1 : 0.45
                        }
                      ]}
                    />
                  </View>
                  <View style={[s.dayDot, active && s.dayDotActive]}>
                    <Text style={[s.dayTxt, active && s.dayTxtActive]}>{d.short}</Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Selected day header */}
        <View style={[s.summaryCard, over ? s.sumWarn : s.sumOk]}>
          <View style={{ flex: 1 }}>
            <Text style={s.sumDate}>{day.label}</Text>
            <Text style={s.sub}>
              Employer tax burden accrual (FICA/FUTA/WC): {day.burdenTax}
            </Text>
          </View>
          <View style={{ alignItems: "flex-end", flexShrink: 0 }}>
            <Text style={s.sumTotal}>{day.total}</Text>
            <Text style={[s.sumPct, over ? { color: "#FDE68A" } : { color: "#6EE7B7" }]}>
              {day.pct.toFixed(1)}% {day.otHours > 0 ? `· ${day.otHours}h OT` : "· On Target"}
            </Text>
          </View>
        </View>

        {day.shifts.map((sh) => (
          <View key={sh.name} style={s.row}>
            <View style={{ flex: 1, gap: 2 }}>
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
  pad: { padding: 16, gap: 12, paddingBottom: 32 },
  h1: { color: "#F8FAFC", fontSize: 22, fontWeight: "900" },
  sub: { color: "#94A3B8", fontSize: 12.5 },
  chartCard: {
    backgroundColor: "#111C2E",
    borderColor: "#1E293B",
    borderWidth: 1,
    borderRadius: 16,
    padding: 14,
    gap: 12
  },
  chartHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  chartTitle: { color: "#94A3B8", fontSize: 10.5, fontWeight: "800", letterSpacing: 0.6 },
  targetLbl: { color: "#34D399", fontSize: 11, fontWeight: "700" },
  barsRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", gap: 6 },
  barCol: { flex: 1, alignItems: "center", gap: 6, minHeight: 155, justifyContent: "flex-end" },
  barPct: { color: "#94A3B8", fontSize: 10, fontWeight: "700", fontVariant: ["tabular-nums"] },
  barTrack: { height: 110, justifyContent: "flex-end", width: "100%", alignItems: "center" },
  bar: { width: "78%", borderRadius: 7 },
  dayDot: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center"
  },
  dayDotActive: { backgroundColor: "#059669" },
  dayTxt: { color: "#94A3B8", fontSize: 12, fontWeight: "800" },
  dayTxtActive: { color: "#FFFFFF" },
  summaryCard: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    gap: 10
  },
  sumOk: { backgroundColor: "#064E3B", borderColor: "#10B981" },
  sumWarn: { backgroundColor: "#451A03", borderColor: "#F59E0B" },
  sumDate: { color: "#F8FAFC", fontSize: 16, fontWeight: "900" },
  sumTotal: { color: "#FFFFFF", fontSize: 18, fontWeight: "900", fontVariant: ["tabular-nums"] },
  sumPct: { fontSize: 11.5, fontWeight: "800", fontVariant: ["tabular-nums"] },
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: "#111C2E",
    borderColor: "#1E293B",
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    minHeight: 62
  },
  title: { color: "#F8FAFC", fontWeight: "800", fontSize: 14 },
  cost: { color: "#34D399", fontWeight: "900", fontSize: 16, fontVariant: ["tabular-nums"] }
});
