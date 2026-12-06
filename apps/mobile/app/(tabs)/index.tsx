import React from "react";
import { ScrollView, View, Text, Pressable, StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Link } from "expo-router";
import { DEMO_TODAY_SNAPSHOT, formatCentsUsd } from "../../src/api/mobile-dto";

export default function TodayScreen() {
  const s = DEMO_TODAY_SNAPSHOT;
  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.topRow}>
          <View style={styles.storePill}>
            <Text style={styles.storeText}>{s.locationName} (1 of {s.activeLocationCount}) ▾</Text>
          </View>
          <Text style={styles.syncText}>● {s.posSyncHealth.lastSyncedLabel}</Text>
        </View>

        {/* Hero Yesterday Daily P&L Card */}
        <View style={styles.heroCard}>
          <Text style={styles.eyebrow}>YESTERDAY · {s.businessDate}</Text>
          <View style={styles.heroRow}>
            <Text style={[styles.heroNum, styles.tabular]}>
              {formatCentsUsd(s.pnl.netProfitCents, { showPlus: true, whole: true })}
            </Text>
            <View style={styles.okBadge}>
              <Text style={styles.okBadgeTxt}>{s.pnl.netMarginPct.toFixed(1)}% MARGIN</Text>
            </View>
          </View>
          <Text style={[styles.netSales, styles.tabular]}>
            True Net Sales: {formatCentsUsd(s.pnl.netSalesCents)} · Prime: {s.pnl.primeCostPct.toFixed(1)}%
          </Text>
          <View style={styles.kpiRow}>
            <View style={styles.kpiCell}>
              <Text style={styles.kpiLbl}>FOOD (7D)</Text>
              <Text style={[styles.kpiVal, styles.tabular]}>{s.pnl.foodCost7dPct.toFixed(1)}%</Text>
              <Text style={styles.kpiSubOk}>✓ ≤ {s.pnl.foodTargetPct}%</Text>
            </View>
            <View style={styles.kpiCell}>
              <Text style={styles.kpiLbl}>LABOR (1.14×)</Text>
              <Text style={[styles.kpiVal, styles.tabular, { color: "#FDE68A" }]}>{s.pnl.laborCostPct.toFixed(1)}%</Text>
              <Text style={styles.kpiSubWarn}>⚠ ≤ {s.pnl.laborTargetPct}%</Text>
            </View>
            <View style={styles.kpiCell}>
              <Text style={styles.kpiLbl}>OVERHEAD</Text>
              <Text style={[styles.kpiVal, styles.tabular]}>{formatCentsUsd(s.pnl.overheadCents, { whole: true })}</Text>
              <Text style={styles.kpiSubOk}>Allocated</Text>
            </View>
          </View>
        </View>

        <Text style={styles.sectionLbl}>ACTIONABLE ALERTS ({s.alerts.length})</Text>
        {s.alerts.map((a) => (
          <View key={a.id} style={[styles.alertCard, a.kind === "price_spike" ? styles.alertErr : styles.alertWarn]}>
            {a.kind === "price_spike" ? (
              <>
                <View style={styles.heroRow}>
                  <Text style={styles.alertTitle}>🔴 {a.canonicalSkuName} +{a.variancePct}%</Text>
                  <Text style={[styles.alertImpact, styles.tabular]}>+{formatCentsUsd(a.weeklyImpactCents, { whole: true })}/wk</Text>
                </View>
                <Text style={styles.alertSub}>
                  {a.vendorName} {formatCentsUsd(a.currentUnitCents)}/{a.uom} vs {formatCentsUsd(a.baselineUnitCents)} · {a.peerBestVendor}: {a.peerBestUnitCents ? formatCentsUsd(a.peerBestUnitCents) : "N/A"}
                </Text>
              </>
            ) : (
              <>
                <View style={styles.heroRow}>
                  <Text style={styles.alertTitle}>⚠️ Friday Dinner +{a.overtimeHours} hrs OT</Text>
                  <Text style={[styles.alertImpact, styles.tabular]}>+{formatCentsUsd(a.overtimePremiumCents, { whole: true })} prem</Text>
                </View>
                <Text style={styles.alertSub}>{a.affectedStaffCount} BOH staff exceeded 40.0 hrs/wk</Text>
              </>
            )}
          </View>
        ))}

        <Link href="/sandbox" asChild>
          <Pressable style={styles.sandboxBtn}>
            <Text style={styles.sandboxBtnTxt}>Open Good Day / Bad Day Sandbox →</Text>
          </Pressable>
        </Link>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#0B1220" },
  container: { padding: 16, gap: 12 },
  tabular: { fontVariant: ["tabular-nums"] },
  topRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  storePill: { backgroundColor: "#1E293B", borderRadius: 99, paddingHorizontal: 12, paddingVertical: 8, minHeight: 40, justifyContent: "center" },
  storeText: { color: "#F8FAFC", fontWeight: "700", fontSize: 13 },
  syncText: { color: "#34D399", fontWeight: "700", fontSize: 12 },
  heroCard: { backgroundColor: "#064E3B", borderColor: "#10B981", borderWidth: 1, borderRadius: 16, padding: 18 },
  eyebrow: { color: "#A7F3D0", fontSize: 11, fontWeight: "800", letterSpacing: 0.6 },
  heroRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 6 },
  heroNum: { fontSize: 36, fontWeight: "900", color: "#ECFDF5" },
  okBadge: { backgroundColor: "#DCFCE7", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 99 },
  okBadgeTxt: { color: "#166534", fontSize: 11, fontWeight: "800" },
  netSales: { color: "#D1FAE5", fontSize: 13, marginTop: 4, marginBottom: 14 },
  kpiRow: { flexDirection: "row", gap: 8, borderTopColor: "rgba(167,243,208,0.3)", borderTopWidth: 1, paddingTop: 12 },
  kpiCell: { flex: 1 },
  kpiLbl: { color: "#A7F3D0", fontSize: 10, fontWeight: "700" },
  kpiVal: { color: "#FFFFFF", fontSize: 19, fontWeight: "800", marginTop: 2 },
  kpiSubOk: { color: "#6EE7B7", fontSize: 11, marginTop: 2 },
  kpiSubWarn: { color: "#FCD34D", fontSize: 11, marginTop: 2 },
  sectionLbl: { color: "#94A3B8", fontSize: 11, fontWeight: "800", letterSpacing: 0.6, marginTop: 4 },
  alertCard: { borderRadius: 14, padding: 14, borderWidth: 1, gap: 4 },
  alertErr: { backgroundColor: "#450A0A", borderColor: "#EF4444" },
  alertWarn: { backgroundColor: "#451A03", borderColor: "#F59E0B" },
  alertTitle: { color: "#FFFFFF", fontWeight: "800", fontSize: 14 },
  alertImpact: { color: "#FECACA", fontWeight: "800", fontSize: 13 },
  alertSub: { color: "#E2E8F0", fontSize: 12.5 },
  sandboxBtn: { minHeight: 48, borderRadius: 12, backgroundColor: "#1E293B", borderWidth: 1, borderColor: "#334155", alignItems: "center", justifyContent: "center", marginTop: 6 },
  sandboxBtnTxt: { color: "#34D399", fontWeight: "800", fontSize: 14 }
});
