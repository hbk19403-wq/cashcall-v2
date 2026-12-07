import React, { useCallback, useEffect, useState } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Link, router, useFocusEffect } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { DEMO_TODAY_SNAPSHOT, formatCentsUsd } from "../../src/api/mobile-dto";
import {
  fetchDashboardSummary,
  fetchPublicSandbox,
  type DashboardStore
} from "../../src/api/client";
import { useAuth } from "../../src/auth/AuthContext";
import { countPendingScans, openOfflineScanDb } from "../../src/offline/db";

function parsePct(raw?: string): number {
  if (!raw) return 0;
  const n = Number(raw.replace(/[^0-9.-]/g, ""));
  return Number.isFinite(n) ? n : 0;
}

export default function TodayScreen() {
  const { session, isAuthenticated } = useAuth();
  const [selectedStoreIdx, setSelectedStoreIdx] = useState(0);
  const [pendingScans, setPendingScans] = useState(0);

  const summaryQuery = useQuery({
    queryKey: ["dashboard-summary", session?.tenantSlug],
    queryFn: fetchDashboardSummary,
    enabled: isAuthenticated
  });

  const sandboxQuery = useQuery({
    queryKey: ["public-sandbox-meta"],
    queryFn: fetchPublicSandbox,
    enabled: !isAuthenticated
  });

  const loadPendingCount = useCallback(async () => {
    try {
      const db = await openOfflineScanDb();
      setPendingScans(await countPendingScans(db));
    } catch {
      setPendingScans(0);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadPendingCount();
    }, [loadPendingCount])
  );

  useEffect(() => {
    setSelectedStoreIdx(0);
  }, [session?.tenantSlug]);

  const liveStores: DashboardStore[] = summaryQuery.data?.stores ?? [];
  const activeStore = liveStores[selectedStoreIdx] ?? liveStores[0] ?? null;
  const demo = DEMO_TODAY_SNAPSHOT;
  const refreshing = summaryQuery.isRefetching || sandboxQuery.isRefetching;

  function handleRefresh() {
    void loadPendingCount();
    if (isAuthenticated) {
      void summaryQuery.refetch();
    } else {
      void sandboxQuery.refetch();
    }
  }

  function cycleStore() {
    if (liveStores.length <= 1) return;
    setSelectedStoreIdx((i) => (i + 1) % liveStores.length);
  }

  const liveFoodPct = parsePct(activeStore?.foodPct);
  const liveLaborPct = parsePct(activeStore?.laborPct);
  const livePrimePct = liveFoodPct + liveLaborPct;

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor="#34D399"
            colors={["#10B981"]}
          />
        }
      >
        {/* Top switcher + auth pill */}
        <View style={styles.topRow}>
          <Pressable style={styles.storePill} onPress={cycleStore}>
            <Text style={styles.storeText} numberOfLines={1}>
              {isAuthenticated && activeStore
                ? `${activeStore.name} (${selectedStoreIdx + 1}/${liveStores.length}) ▾`
                : `${demo.locationName} (Demo · ${demo.activeLocationCount}) ▾`}
            </Text>
          </Pressable>

          {isAuthenticated && session ? (
            <Pressable style={styles.livePill} onPress={() => router.push("/(tabs)/fintech")}>
              <Text style={styles.livePillTxt}>● {session.role}</Text>
            </Pressable>
          ) : (
            <Pressable style={styles.signInPill} onPress={() => router.push("/login")}>
              <Text style={styles.signInTxt}>Sign In →</Text>
            </Pressable>
          )}
        </View>

        {/* Sync health subtitle */}
        <Text style={styles.syncText}>
          {isAuthenticated
            ? summaryQuery.isLoading
              ? "● Connecting to isolated Neon silo…"
              : summaryQuery.isError
                ? "⚠ Offline / session expired — pull to refresh"
                : `● Live silo: ${summaryQuery.data?.siloSchema ?? "connected"} (${summaryQuery.data?.dataSource ?? "ok"})`
            : sandboxQuery.data
              ? `● cashcall.io live · ${sandboxQuery.data.dailyFlashCount}d flash · ${sandboxQuery.data.weeklyAlertTotalUsd}/wk alerts`
              : `● ${demo.posSyncHealth.lastSyncedLabel}`}
        </Text>

        {/* Offline scan queue alert pill */}
        {pendingScans > 0 ? (
          <Pressable style={styles.queueBanner} onPress={() => router.push("/(tabs)/scan")}>
            <Text style={styles.queueBannerTxt}>
              📷 {pendingScans} invoice capture{pendingScans > 1 ? "s" : ""} waiting in offline queue · Tap to sync →
            </Text>
          </Pressable>
        ) : null}

        {/* Live Authenticated Store Hero OR Demo Hero */}
        {isAuthenticated && activeStore ? (
          <View style={styles.heroCard}>
            <Text style={styles.eyebrow}>
              LIVE TENANT · {session?.tenantSlug.toUpperCase()}
            </Text>
            <View style={styles.heroRow}>
              <Text style={[styles.heroNum, styles.tabular]}>
                {activeStore.payrollPiiRedacted
                  ? activeStore.foodPct
                  : activeStore.netSalesFormatted ?? "$0.00"}
              </Text>
              <View style={[styles.okBadge, livePrimePct > 62 && styles.warnBadge]}>
                <Text style={[styles.okBadgeTxt, livePrimePct > 62 && styles.warnBadgeTxt]}>
                  {activeStore.payrollPiiRedacted
                    ? "FOOD ONLY (CHEF)"
                    : `PRIME ${livePrimePct.toFixed(1)}%`}
                </Text>
              </View>
            </View>
            <Text style={styles.netSales}>
              {activeStore.name} · Pull down to refresh live POS &amp; invoice totals
            </Text>

            <View style={styles.kpiRow}>
              <View style={styles.kpiCell}>
                <Text style={styles.kpiLbl}>FOOD COST</Text>
                <Text style={[styles.kpiVal, styles.tabular]}>{activeStore.foodPct}</Text>
                <Text style={styles.kpiSubOk}>Target ≤ 28.0%</Text>
              </View>
              <View style={styles.kpiCell}>
                <Text style={styles.kpiLbl}>LABOR</Text>
                <Text style={[styles.kpiVal, styles.tabular, { color: "#FDE68A" }]}>
                  {activeStore.payrollPiiRedacted ? "Redacted" : activeStore.laborPct ?? "0.0%"}
                </Text>
                <Text style={styles.kpiSubWarn}>Target ≤ 29.0%</Text>
              </View>
              <View style={styles.kpiCell}>
                <Text style={styles.kpiLbl}>SALARIED</Text>
                <Text style={[styles.kpiVal, styles.tabular]}>
                  {activeStore.salariedPayrollFormatted ?? "Hidden"}
                </Text>
                <Text style={styles.kpiSubOk}>Prorated</Text>
              </View>
            </View>
          </View>
        ) : (
          <View style={styles.heroCard}>
            <Text style={styles.eyebrow}>YESTERDAY · {demo.businessDate} (DEMO)</Text>
            <View style={styles.heroRow}>
              <Text style={[styles.heroNum, styles.tabular]}>
                {formatCentsUsd(demo.pnl.netProfitCents, { showPlus: true, whole: true })}
              </Text>
              <View style={styles.okBadge}>
                <Text style={styles.okBadgeTxt}>{demo.pnl.netMarginPct.toFixed(1)}% MARGIN</Text>
              </View>
            </View>
            <Text style={[styles.netSales, styles.tabular]}>
              True Net Sales: {formatCentsUsd(demo.pnl.netSalesCents)} · Prime: {demo.pnl.primeCostPct.toFixed(1)}%
            </Text>
            <View style={styles.kpiRow}>
              <View style={styles.kpiCell}>
                <Text style={styles.kpiLbl}>FOOD (7D)</Text>
                <Text style={[styles.kpiVal, styles.tabular]}>{demo.pnl.foodCost7dPct.toFixed(1)}%</Text>
                <Text style={styles.kpiSubOk}>✓ ≤ {demo.pnl.foodTargetPct}%</Text>
              </View>
              <View style={styles.kpiCell}>
                <Text style={styles.kpiLbl}>LABOR (1.14×)</Text>
                <Text style={[styles.kpiVal, styles.tabular, { color: "#FDE68A" }]}>{demo.pnl.laborCostPct.toFixed(1)}%</Text>
                <Text style={styles.kpiSubWarn}>⚠ ≤ {demo.pnl.laborTargetPct}%</Text>
              </View>
              <View style={styles.kpiCell}>
                <Text style={styles.kpiLbl}>OVERHEAD</Text>
                <Text style={[styles.kpiVal, styles.tabular]}>{formatCentsUsd(demo.pnl.overheadCents, { whole: true })}</Text>
                <Text style={styles.kpiSubOk}>Allocated</Text>
              </View>
            </View>
          </View>
        )}

        {/* Horizontal multi-unit strip when signed in with >1 store */}
        {isAuthenticated && liveStores.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.storeStrip}>
            {liveStores.map((st, idx) => (
              <Pressable
                key={st.id}
                style={[styles.miniStore, idx === selectedStoreIdx && styles.miniStoreActive]}
                onPress={() => setSelectedStoreIdx(idx)}
              >
                <Text style={styles.miniName}>{st.name}</Text>
                <Text style={[styles.miniVal, styles.tabular]}>
                  {st.netSalesFormatted ?? st.foodPct}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        ) : null}

        {/* Actionable Alerts */}
        <Text style={styles.sectionLbl}>ACTIONABLE ALERTS ({demo.alerts.length})</Text>
        {demo.alerts.map((a) => (
          <Pressable
            key={a.id}
            style={[styles.alertCard, a.kind === "price_spike" ? styles.alertErr : styles.alertWarn]}
            onPress={() => router.push(a.kind === "price_spike" ? "/(tabs)/costs" : "/(tabs)/labor")}
          >
            {a.kind === "price_spike" ? (
              <>
                <View style={styles.heroRow}>
                  <Text style={styles.alertTitle}>🔴 {a.canonicalSkuName} +{a.variancePct}%</Text>
                  <Text style={[styles.alertImpact, styles.tabular]}>+{formatCentsUsd(a.weeklyImpactCents, { whole: true })}/wk</Text>
                </View>
                <Text style={styles.alertSub}>
                  {a.vendorName} {formatCentsUsd(a.currentUnitCents)}/{a.uom} vs {formatCentsUsd(a.baselineUnitCents)} · {a.peerBestVendor}: {a.peerBestUnitCents ? formatCentsUsd(a.peerBestUnitCents) : "N/A"}
                </Text>
                <Text style={styles.alertAction}>Compare Vendors &amp; Dispute →</Text>
              </>
            ) : (
              <>
                <View style={styles.heroRow}>
                  <Text style={styles.alertTitle}>⚠️ Friday Dinner +{a.overtimeHours} hrs OT</Text>
                  <Text style={[styles.alertImpact, styles.tabular]}>+{formatCentsUsd(a.overtimePremiumCents, { whole: true })} prem</Text>
                </View>
                <Text style={styles.alertSub}>{a.affectedStaffCount} BOH staff exceeded 40.0 hrs/wk</Text>
                <Text style={styles.alertAction}>Inspect Shift Breakdown →</Text>
              </>
            )}
          </Pressable>
        ))}

        {/* Quick Actions */}
        <View style={styles.quickRow}>
          <Pressable style={styles.quickBtn} onPress={() => router.push("/(tabs)/scan")}>
            <Text style={styles.quickBtnTxt}>📷 Quick Scan</Text>
          </Pressable>
          <Link href="/sandbox" asChild>
            <Pressable style={styles.quickBtn}>
              <Text style={styles.quickBtnTxt}>⚡ Good / Bad Day</Text>
            </Pressable>
          </Link>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#0B1220" },
  container: { padding: 16, gap: 12, paddingBottom: 32 },
  tabular: { fontVariant: ["tabular-nums"] },
  topRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  storePill: {
    flex: 1,
    backgroundColor: "#1E293B",
    borderRadius: 99,
    paddingHorizontal: 14,
    paddingVertical: 10,
    minHeight: 44,
    justifyContent: "center"
  },
  storeText: { color: "#F8FAFC", fontWeight: "700", fontSize: 13 },
  signInPill: {
    backgroundColor: "#059669",
    borderRadius: 99,
    paddingHorizontal: 14,
    minHeight: 44,
    justifyContent: "center"
  },
  signInTxt: { color: "#FFFFFF", fontWeight: "800", fontSize: 13 },
  livePill: {
    backgroundColor: "#064E3B",
    borderColor: "#10B981",
    borderWidth: 1,
    borderRadius: 99,
    paddingHorizontal: 12,
    minHeight: 44,
    justifyContent: "center"
  },
  livePillTxt: { color: "#6EE7B7", fontWeight: "800", fontSize: 11.5 },
  syncText: { color: "#34D399", fontWeight: "700", fontSize: 12 },
  queueBanner: {
    backgroundColor: "#451A03",
    borderColor: "#F59E0B",
    borderWidth: 1,
    borderRadius: 12,
    padding: 12
  },
  queueBannerTxt: { color: "#FDE68A", fontSize: 12.5, fontWeight: "700" },
  heroCard: { backgroundColor: "#064E3B", borderColor: "#10B981", borderWidth: 1, borderRadius: 16, padding: 18 },
  eyebrow: { color: "#A7F3D0", fontSize: 11, fontWeight: "800", letterSpacing: 0.6 },
  heroRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 6, gap: 8 },
  heroNum: { fontSize: 34, fontWeight: "900", color: "#ECFDF5", flexShrink: 1 },
  okBadge: { backgroundColor: "#DCFCE7", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 99 },
  okBadgeTxt: { color: "#166534", fontSize: 10.5, fontWeight: "800" },
  warnBadge: { backgroundColor: "#FEE2E2" },
  warnBadgeTxt: { color: "#991B1B" },
  netSales: { color: "#D1FAE5", fontSize: 12.5, marginTop: 4, marginBottom: 14 },
  kpiRow: { flexDirection: "row", gap: 8, borderTopColor: "rgba(167,243,208,0.3)", borderTopWidth: 1, paddingTop: 12 },
  kpiCell: { flex: 1 },
  kpiLbl: { color: "#A7F3D0", fontSize: 10, fontWeight: "700" },
  kpiVal: { color: "#FFFFFF", fontSize: 17.5, fontWeight: "800", marginTop: 2 },
  kpiSubOk: { color: "#6EE7B7", fontSize: 10.5, marginTop: 2 },
  kpiSubWarn: { color: "#FCD34D", fontSize: 10.5, marginTop: 2 },
  storeStrip: { gap: 8 },
  miniStore: {
    backgroundColor: "#111C2E",
    borderColor: "#1E293B",
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minWidth: 124
  },
  miniStoreActive: { borderColor: "#34D399", backgroundColor: "#0F2924" },
  miniName: { color: "#E2E8F0", fontSize: 12, fontWeight: "700" },
  miniVal: { color: "#34D399", fontSize: 13.5, fontWeight: "900", marginTop: 2 },
  sectionLbl: { color: "#94A3B8", fontSize: 11, fontWeight: "800", letterSpacing: 0.6, marginTop: 4 },
  alertCard: { borderRadius: 14, padding: 14, borderWidth: 1, gap: 4 },
  alertErr: { backgroundColor: "#450A0A", borderColor: "#EF4444" },
  alertWarn: { backgroundColor: "#451A03", borderColor: "#F59E0B" },
  alertTitle: { color: "#FFFFFF", fontWeight: "800", fontSize: 13.5, flex: 1 },
  alertImpact: { color: "#FECACA", fontWeight: "800", fontSize: 13 },
  alertSub: { color: "#E2E8F0", fontSize: 12.5, lineHeight: 18 },
  alertAction: { color: "#34D399", fontWeight: "800", fontSize: 12, marginTop: 4 },
  quickRow: { flexDirection: "row", gap: 10, marginTop: 4 },
  quickBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: "#1E293B",
    borderWidth: 1,
    borderColor: "#334155",
    alignItems: "center",
    justifyContent: "center"
  },
  quickBtnTxt: { color: "#34D399", fontWeight: "800", fontSize: 13.5 }
});
