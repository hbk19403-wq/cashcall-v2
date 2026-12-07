import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { submitPriceDispute } from "../../src/api/client";
import { useAuth } from "../../src/auth/AuthContext";

type Category = "All" | "Protein" | "Dry Goods" | "Dairy" | "Produce";

const BUDGETS: Array<{ cat: Exclude<Category, "All">; pct: number; target: number }> = [
  { cat: "Protein", pct: 11.8, target: 10.5 },
  { cat: "Produce", pct: 5.2, target: 5.5 },
  { cat: "Dairy", pct: 4.9, target: 5.0 },
  { cat: "Dry Goods", pct: 5.5, target: 7.0 }
];

const SPIKES = [
  {
    id: "spk-1",
    category: "Protein" as const,
    item: "Chicken Breast Bnls Sknls",
    vendor: "Sysco Atlanta",
    invoiceNumber: "SYS-8849201",
    current: "3.42",
    baseline: "2.89",
    uom: "lb",
    variancePct: "+18.3%",
    varianceBps: 1830,
    weeklyUsd: "307.40",
    peer: "US Foods $2.94/lb",
    severity: "err" as const
  },
  {
    id: "spk-2",
    category: "Dry Goods" as const,
    item: "Basmati Rice Ex-Long 40lb",
    vendor: "Sysco Atlanta",
    invoiceNumber: "SYS-8849201",
    current: "49.80",
    baseline: "46.00",
    uom: "bg",
    variancePct: "+8.3%",
    varianceBps: 830,
    weeklyUsd: "136.80",
    peer: "Rest. Depot $44.90/bg",
    severity: "warn" as const
  },
  {
    id: "spk-3",
    category: "Dairy" as const,
    item: "Heavy Whipping Cream 36%",
    vendor: "US Foods",
    invoiceNumber: "USF-519044",
    current: "64.30",
    baseline: "60.60",
    uom: "cs",
    variancePct: "+6.1%",
    varianceBps: 610,
    weeklyUsd: "96.80",
    peer: "GFS $59.95/cs",
    severity: "warn" as const
  },
  {
    id: "spk-4",
    category: "Produce" as const,
    item: "Roma Tomatoes #1 25lb",
    vendor: "FreshPoint",
    invoiceNumber: "FPT-22019",
    current: "28.50",
    baseline: "27.20",
    uom: "cs",
    variancePct: "+4.8%",
    varianceBps: 480,
    weeklyUsd: "39.00",
    peer: "Local Market $26.00/cs",
    severity: "ok" as const
  }
];

const CATEGORIES: Category[] = ["All", "Protein", "Produce", "Dairy", "Dry Goods"];

export default function CostsScreen() {
  const { session, isAuthenticated } = useAuth();
  const [selectedCat, setSelectedCat] = useState<Category>("All");
  const [disputedIds, setDisputedIds] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const visible = selectedCat === "All" ? SPIKES : SPIKES.filter((sp) => sp.category === selectedCat);

  async function handleDispute(sp: (typeof SPIKES)[number]) {
    setBusyId(sp.id);
    try {
      if (isAuthenticated && session) {
        const res = await submitPriceDispute({
          restaurantName: session.tenantSlug,
          vendorName: sp.vendor,
          vendorRepEmail: "ar-rep@vendor.example",
          ownerEmail: session.email,
          invoiceNumber: sp.invoiceNumber,
          itemDescription: sp.item,
          currentUnitCostUsd: sp.current,
          baselineUnitCostUsd: sp.baseline,
          varianceBps: sp.varianceBps,
          weeklyImpactUsd: sp.weeklyUsd,
          croppedInvoiceS3Key: `tenants/${session.tenantSlug}/snippets/${sp.invoiceNumber}.png`
        });
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
        setDisputedIds((prev) => ({
          ...prev,
          [sp.id]: res.dispatched ? "✓ Credit request drafted via API" : "Queued"
        }));
      } else {
        await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
        setDisputedIds((prev) => ({
          ...prev,
          [sp.id]: "✓ Demo credit memo prepared (sign in to send live)"
        }));
      }
    } catch (err) {
      setDisputedIds((prev) => ({
        ...prev,
        [sp.id]: `Error: ${err instanceof Error ? err.message : String(err)}`
      }));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <ScrollView contentContainerStyle={s.pad}>
        <Text style={s.h1}>Food &amp; Vendor Costs</Text>
        <Text style={s.sub}>Rolling 7-day category budgets &amp; cross-vendor Price Guard</Text>

        {/* Category filter pills */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chipRow}>
          {CATEGORIES.map((cat) => (
            <Pressable
              key={cat}
              style={[s.chip, selectedCat === cat && s.chipActive]}
              onPress={() => setSelectedCat(cat)}
            >
              <Text style={[s.chipTxt, selectedCat === cat && s.chipTxtActive]}>{cat}</Text>
            </Pressable>
          ))}
        </ScrollView>

        {/* Budget progress bars */}
        <View style={s.budgetCard}>
          {BUDGETS.map((b) => {
            const ratio = Math.min(1, b.pct / (b.target * 1.3));
            const over = b.pct > b.target;
            return (
              <View key={b.cat} style={s.bRow}>
                <View style={s.bLabelRow}>
                  <Text style={s.bName}>{b.cat}</Text>
                  <Text style={[s.bNums, over ? s.err : s.ok]}>
                    {b.pct.toFixed(1)}% / {b.target.toFixed(1)}%
                  </Text>
                </View>
                <View style={s.track}>
                  <View
                    style={[
                      s.fill,
                      { width: `${Math.round(ratio * 100)}%`, backgroundColor: over ? "#EF4444" : "#10B981" }
                    ]}
                  />
                </View>
              </View>
            );
          })}
        </View>

        <Text style={s.sectionLbl}>PRICE SPIKE TRACKER ({visible.length})</Text>
        {visible.map((sp) => {
          const sent = disputedIds[sp.id];
          return (
            <View key={sp.id} style={s.card}>
              <View style={s.rowBetween}>
                <Text style={s.title}>{sp.item}</Text>
                <Text style={[s.badge, sp.severity === "err" ? s.badgeErr : s.badgeWarn]}>
                  {sp.variancePct}
                </Text>
              </View>
              <Text style={s.sub}>
                {sp.vendor} ${sp.current}/{sp.uom} vs 30d avg ${sp.baseline}/{sp.uom}
              </Text>
              <Text style={s.peer}>Peer Best: {sp.peer}</Text>
              <View style={s.rowBetween}>
                <Text style={sp.severity === "err" ? s.err : s.warn}>
                  +${sp.weeklyUsd} / wk impact
                </Text>
                <Pressable
                  style={[s.btn, Boolean(sent) && s.btnDone]}
                  disabled={busyId === sp.id}
                  onPress={() => void handleDispute(sp)}
                >
                  <Text style={s.btnTxt}>
                    {busyId === sp.id ? "Sending…" : sent ? "Disputed ✓" : "Dispute Price"}
                  </Text>
                </Pressable>
              </View>
              {sent ? <Text style={s.sentTxt}>{sent}</Text> : null}
            </View>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#0B1220" },
  pad: { padding: 16, gap: 12, paddingBottom: 32 },
  h1: { color: "#F8FAFC", fontSize: 22, fontWeight: "900" },
  sub: { color: "#94A3B8", fontSize: 12.5 },
  chipRow: { gap: 8 },
  chip: {
    minHeight: 38,
    paddingHorizontal: 14,
    borderRadius: 99,
    backgroundColor: "#111C2E",
    borderColor: "#1E293B",
    borderWidth: 1,
    justifyContent: "center"
  },
  chipActive: { backgroundColor: "#064E3B", borderColor: "#10B981" },
  chipTxt: { color: "#94A3B8", fontSize: 12.5, fontWeight: "700" },
  chipTxtActive: { color: "#ECFDF5" },
  budgetCard: {
    backgroundColor: "#111C2E",
    borderColor: "#1E293B",
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    gap: 10
  },
  bRow: { gap: 4 },
  bLabelRow: { flexDirection: "row", justifyContent: "space-between" },
  bName: { color: "#E2E8F0", fontSize: 12.5, fontWeight: "700" },
  bNums: { fontSize: 12, fontWeight: "800", fontVariant: ["tabular-nums"] },
  track: { height: 7, borderRadius: 99, backgroundColor: "#1E293B", overflow: "hidden" },
  fill: { height: 7, borderRadius: 99 },
  sectionLbl: { color: "#94A3B8", fontSize: 11, fontWeight: "800", letterSpacing: 0.6, marginTop: 2 },
  card: {
    backgroundColor: "#111C2E",
    borderColor: "#1E293B",
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    gap: 6
  },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  title: { color: "#F8FAFC", fontSize: 14.5, fontWeight: "800", flex: 1 },
  peer: { color: "#34D399", fontSize: 12.5, fontWeight: "700" },
  badge: { fontSize: 11, fontWeight: "800", paddingHorizontal: 8, paddingVertical: 3, borderRadius: 99, overflow: "hidden" },
  badgeErr: { backgroundColor: "#450A0A", color: "#FCA5A5" },
  badgeWarn: { backgroundColor: "#451A03", color: "#FDE68A" },
  ok: { color: "#34D399" },
  err: { color: "#F87171", fontWeight: "800", fontSize: 13, fontVariant: ["tabular-nums"] },
  warn: { color: "#FBBF24", fontWeight: "800", fontSize: 13, fontVariant: ["tabular-nums"] },
  btn: {
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: "#1E293B",
    borderColor: "#34D399",
    borderWidth: 1,
    justifyContent: "center"
  },
  btnDone: { backgroundColor: "#064E3B", borderColor: "#10B981" },
  btnTxt: { color: "#ECFDF5", fontSize: 12, fontWeight: "800" },
  sentTxt: { color: "#6EE7B7", fontSize: 11.5, fontWeight: "600" }
});
