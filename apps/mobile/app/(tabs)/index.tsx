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
import { Link, router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import {
  SAMPLE_HOTEL_PREVIEW,
  SAMPLE_RESTAURANT_PREVIEW
} from "../../src/api/mobile-dto";
import {
  fetchDashboardSummary,
  fetchHotelSnapshots,
  fetchMobileAnomalies,
  fetchPublicSandbox,
  fetchReconciliationMismatches,
  type DashboardStore
} from "../../src/api/client";
import { useAuth } from "../../src/auth/AuthContext";
import { useResponsiveLayout } from "../../src/layout/useResponsiveLayout";
import { countPendingScans, openOfflineScanDb } from "../../src/offline/db";

export default function TodayScreen() {
  const { session, isAuthenticated } = useAuth();
  const layout = useResponsiveLayout();
  const routeParams = useLocalSearchParams<{ locationId?: string; vertical?: string }>();

  const [selectedStoreId, setSelectedStoreId] = useState<string>("");
  const [sampleVertical, setSampleVertical] = useState<"RESTAURANT" | "HOTEL">("RESTAURANT");
  const [pendingScans, setPendingScans] = useState(0);

  useEffect(() => {
    if (routeParams.vertical === "HOTEL" || routeParams.vertical === "RESTAURANT") {
      setSampleVertical(routeParams.vertical);
    }
    if (typeof routeParams.locationId === "string" && routeParams.locationId.length > 0) {
      setSelectedStoreId(routeParams.locationId);
    }
  }, [routeParams.locationId, routeParams.vertical]);

  const summaryQuery = useQuery({
    queryKey: ["dashboard-summary", session?.tenantSlug],
    queryFn: fetchDashboardSummary,
    enabled: isAuthenticated
  });

  const hotelQuery = useQuery({
    queryKey: ["hotel-snapshots", session?.tenantSlug],
    queryFn: () => fetchHotelSnapshots(),
    enabled: isAuthenticated
  });

  const anomaliesQuery = useQuery({
    queryKey: ["mobile-anomalies-summary", session?.tenantSlug],
    queryFn: () => fetchMobileAnomalies(),
    enabled: isAuthenticated
  });

  const reconQuery = useQuery({
    queryKey: ["mobile-recon-summary", session?.tenantSlug],
    queryFn: () => fetchReconciliationMismatches(),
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

  const liveStores: DashboardStore[] = summaryQuery.data?.stores ?? [];
  const activeStore =
    liveStores.find((st) => st.id === selectedStoreId) ?? liveStores[0] ?? null;

  const activeHotelSnapshot =
    activeStore?.vertical === "HOTEL"
      ? (hotelQuery.data?.snapshots.find((sn) => sn.locationId === activeStore.id) ??
          hotelQuery.data?.snapshots[0] ??
          null)
      : null;

  const refreshing =
    summaryQuery.isRefetching ||
    hotelQuery.isRefetching ||
    anomaliesQuery.isRefetching ||
    reconQuery.isRefetching ||
    sandboxQuery.isRefetching;

  function handleRefresh() {
    void loadPendingCount();
    if (isAuthenticated) {
      void summaryQuery.refetch();
      void hotelQuery.refetch();
      void anomaliesQuery.refetch();
      void reconQuery.refetch();
    } else {
      void sandboxQuery.refetch();
    }
  }

  function cycleStore() {
    if (liveStores.length <= 1 || !activeStore) return;
    const idx = liveStores.findIndex((st) => st.id === activeStore.id);
    const next = liveStores[(idx + 1) % liveStores.length];
    if (next) setSelectedStoreId(next.id);
  }

  const liveAlerts = (anomaliesQuery.data?.alerts ?? []).slice(0, 4);
  const openMismatchCount = reconQuery.data?.openMismatchCount ?? 0;
  const openLeakage = reconQuery.data?.totalOpenLeakageFormatted ?? "$0.00";

  const masterPane = (
    <View style={[styles.paneCol, layout.isTablet && { flex: 38 }]}>
      {/* Top Bar */}
      <View style={styles.topRow}>
        <Pressable style={styles.storePill} onPress={cycleStore}>
          <Text style={styles.storeText} numberOfLines={1}>
            {isAuthenticated && activeStore
              ? `[${activeStore.vertical === "HOTEL" ? "HOTEL" : "REST"}] ${activeStore.name}`
              : sampleVertical === "HOTEL"
                ? "Sample Hotel · 80 Keys (Fixture)"
                : "Sample Restaurant (Fixture)"}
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

      <Text style={styles.syncText}>
        {isAuthenticated
          ? summaryQuery.isLoading
            ? "● Connecting to isolated Neon tenant silo…"
            : summaryQuery.isError
              ? "⚠ Offline / session expired — pull to refresh"
              : `● Live silo: ${summaryQuery.data?.siloSchema ?? "connected"} · ${liveStores.length} location${liveStores.length === 1 ? "" : "s"}`
          : `● SAMPLE DATA (Static Fixture) · ${sandboxQuery.data ? `cashcall.io reachable` : "Offline preview"}`}
      </Text>

      {!isAuthenticated ? (
        <View style={styles.segRow}>
          <Pressable
            style={[styles.segBtn, sampleVertical === "RESTAURANT" && styles.segActive]}
            onPress={() => setSampleVertical("RESTAURANT")}
          >
            <Text style={[styles.segTxt, sampleVertical === "RESTAURANT" && styles.segTxtActive]}>
              Restaurant Sample
            </Text>
          </Pressable>
          <Pressable
            style={[styles.segBtn, sampleVertical === "HOTEL" && styles.segActive]}
            onPress={() => setSampleVertical("HOTEL")}
          >
            <Text style={[styles.segTxt, sampleVertical === "HOTEL" && styles.segTxtActive]}>
              Hotel / Motel Sample
            </Text>
          </Pressable>
        </View>
      ) : null}

      {pendingScans > 0 ? (
        <Pressable style={styles.queueBanner} onPress={() => router.push("/(tabs)/scan")}>
          <Text style={styles.queueBannerTxt}>
            📷 {pendingScans} capture{pendingScans > 1 ? "s" : ""} in offline encrypted queue · Tap to sync →
          </Text>
        </Pressable>
      ) : null}

      {/* Location selector list (stacked on tablet master pane, horizontal strip on phones) */}
      {isAuthenticated && liveStores.length > 0 ? (
        layout.isTablet ? (
          <View style={styles.tabletList}>
            <Text style={styles.sectionLbl}>PROPERTIES &amp; RESTAURANTS ({liveStores.length})</Text>
            {liveStores.map((st) => {
              const selected = activeStore?.id === st.id;
              return (
                <Pressable
                  key={st.id}
                  style={[styles.tabletLocRow, selected && styles.miniStoreActive]}
                  onPress={() => setSelectedStoreId(st.id)}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={styles.miniName}>{st.name}</Text>
                    <Text style={styles.tabletMeta}>
                      {st.vertical} · {st.dayState ?? "SYNCED"}
                    </Text>
                  </View>
                  <Text style={[styles.miniVal, styles.tabular]}>
                    {st.vertical === "HOTEL"
                      ? (hotelQuery.data?.snapshots.find((sn) => sn.locationId === st.id)
                          ?.revparFormatted ?? "No data")
                      : (st.netSalesFormatted ?? st.foodPct)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : liveStores.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.storeStrip}>
            {liveStores.map((st) => {
              const selected = activeStore?.id === st.id;
              return (
                <Pressable
                  key={st.id}
                  style={[styles.miniStore, selected && styles.miniStoreActive]}
                  onPress={() => setSelectedStoreId(st.id)}
                >
                  <Text style={styles.miniBadge}>{st.vertical}</Text>
                  <Text style={styles.miniName}>{st.name}</Text>
                  <Text style={[styles.miniVal, styles.tabular]}>
                    {st.vertical === "HOTEL"
                      ? (hotelQuery.data?.snapshots.find((sn) => sn.locationId === st.id)
                          ?.revparFormatted ?? "No data")
                      : (st.netSalesFormatted ?? st.foodPct)}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null
      ) : null}

      {/* Quick Actions */}
      <View style={styles.quickRow}>
        <Pressable style={styles.quickBtn} onPress={() => router.push("/(tabs)/scan")}>
          <Text style={styles.quickBtnTxt}>📷 Quick Scan</Text>
        </Pressable>
        <Link href="/sandbox" asChild>
          <Pressable style={styles.quickBtn}>
            <Text style={styles.quickBtnTxt}>⚡ Sample Sandbox</Text>
          </Pressable>
        </Link>
      </View>
    </View>
  );

  const detailPane = (
    <View style={[styles.paneCol, layout.isTablet && { flex: 62 }]}>
      {/* Live Authenticated Hero Card */}
      {isAuthenticated ? (
        !activeStore ? (
          <View style={styles.emptyHero}>
            <Text style={styles.eyebrow}>LIVE TENANT · {session?.tenantSlug.toUpperCase()}</Text>
            <Text style={styles.emptyTitle}>No Synced Locations Yet</Text>
            <Text style={styles.netSales}>
              Import a PMS night audit, POS sync, or verified vendor invoice from CashCall web or
              the Scan tab to populate daily snapshots. No placeholder figures are fabricated.
            </Text>
          </View>
        ) : activeStore.vertical === "HOTEL" ? (
          <View style={styles.heroCard}>
            <View style={styles.heroRow}>
              <Text style={styles.eyebrow}>
                HOTEL COMMAND · {activeHotelSnapshot?.businessDate ?? "AWAITING NIGHT AUDIT"}
              </Text>
              <View style={styles.okBadge}>
                <Text style={styles.okBadgeTxt}>
                  {activeHotelSnapshot?.dayState ?? "UNSYNCED"}
                </Text>
              </View>
            </View>
            <View style={styles.heroRow}>
              <Text style={[styles.heroNum, styles.tabular]}>
                {activeHotelSnapshot?.netRevparOperatingFormatted ?? "No data"}
              </Text>
              <Text style={styles.heroUnit}>Net RevPAR (Op)</Text>
            </View>
            <Text style={styles.netSales}>
              {activeStore.name} ·{" "}
              {activeHotelSnapshot
                ? `${activeHotelSnapshot.occupiedRooms}/${activeHotelSnapshot.availableRooms} rooms · Room Rev ${activeHotelSnapshot.effectiveRoomRevenueFormatted}`
                : "No night-audit snapshot imported yet"}
            </Text>
            {activeHotelSnapshot && activeHotelSnapshot.missingInputs.length > 0 ? (
              <Text style={styles.missingNote}>
                Partial day — missing: {activeHotelSnapshot.missingInputs.join(", ")}
              </Text>
            ) : null}

            <View style={styles.kpiGrid}>
              <View style={styles.kpiCell}>
                <Text style={styles.kpiLbl}>OCCUPANCY</Text>
                <Text style={[styles.kpiVal, styles.tabular]}>
                  {activeHotelSnapshot?.occupancyFormatted ?? "No data"}
                </Text>
              </View>
              <View style={styles.kpiCell}>
                <Text style={styles.kpiLbl}>ADR</Text>
                <Text style={[styles.kpiVal, styles.tabular]}>
                  {activeHotelSnapshot?.adrFormatted ?? "No data"}
                </Text>
              </View>
              <View style={styles.kpiCell}>
                <Text style={styles.kpiLbl}>REVPAR</Text>
                <Text style={[styles.kpiVal, styles.tabular]}>
                  {activeHotelSnapshot?.revparFormatted ?? "No data"}
                </Text>
              </View>
              <View style={styles.kpiCell}>
                <Text style={styles.kpiLbl}>CPOR (OPEX)</Text>
                <Text style={[styles.kpiVal, styles.tabular]}>
                  {activeHotelSnapshot?.cporFormatted ?? "No data"}
                </Text>
              </View>
              <View style={styles.kpiCell}>
                <Text style={styles.kpiLbl}>POST-OTA NET REVPAR</Text>
                <Text style={[styles.kpiVal, styles.tabular]}>
                  {activeHotelSnapshot?.netRevparPostOtaFormatted ?? "No data"}
                </Text>
              </View>
              <View style={styles.kpiCell}>
                <Text style={styles.kpiLbl}>OTA MISMATCHES</Text>
                <Text style={[styles.kpiVal, styles.tabular, { color: "#FDE68A" }]}>
                  {openMismatchCount > 0 ? `${openMismatchCount} (${openLeakage})` : "Clean"}
                </Text>
              </View>
            </View>
          </View>
        ) : (
          <View style={styles.heroCard}>
            <View style={styles.heroRow}>
              <Text style={styles.eyebrow}>
                RESTAURANT · {session?.tenantSlug.toUpperCase()}
              </Text>
              <View style={styles.okBadge}>
                <Text style={styles.okBadgeTxt}>
                  {activeStore.payrollPiiRedacted
                    ? "FOOD ONLY (CHEF)"
                    : `PRIME ${activeStore.primePct ?? "No data"}`}
                </Text>
              </View>
            </View>
            <View style={styles.heroRow}>
              <Text style={[styles.heroNum, styles.tabular]}>
                {activeStore.payrollPiiRedacted
                  ? activeStore.foodPct
                  : activeStore.netSalesFormatted ?? "No data"}
              </Text>
            </View>
            <Text style={styles.netSales}>
              {activeStore.name} · State: {activeStore.dayState ?? "SYNCED"}
            </Text>
            {activeStore.missingInputs.length > 0 ? (
              <Text style={styles.missingNote}>
                Partial — missing: {activeStore.missingInputs.join(", ")}
              </Text>
            ) : null}

            <View style={styles.kpiGrid}>
              <View style={styles.kpiCell}>
                <Text style={styles.kpiLbl}>FOOD (7D)</Text>
                <Text style={[styles.kpiVal, styles.tabular]}>{activeStore.foodPct}</Text>
              </View>
              <View style={styles.kpiCell}>
                <Text style={styles.kpiLbl}>LABOR</Text>
                <Text style={[styles.kpiVal, styles.tabular, { color: "#FDE68A" }]}>
                  {activeStore.payrollPiiRedacted ? "Redacted" : activeStore.laborPct ?? "No data"}
                </Text>
              </View>
              <View style={styles.kpiCell}>
                <Text style={styles.kpiLbl}>SALARIED</Text>
                <Text style={[styles.kpiVal, styles.tabular]}>
                  {activeStore.salariedPayrollFormatted ?? "Redacted"}
                </Text>
              </View>
            </View>
          </View>
        )
      ) : sampleVertical === "HOTEL" ? (
        <View style={styles.heroCard}>
          <View style={styles.heroRow}>
            <Text style={styles.eyebrow}>
              SAMPLE HOTEL FIXTURE · {SAMPLE_HOTEL_PREVIEW.businessDate}
            </Text>
            <View style={styles.samplePill}>
              <Text style={styles.samplePillTxt}>SAMPLE DATA</Text>
            </View>
          </View>
          <View style={styles.heroRow}>
            <Text style={[styles.heroNum, styles.tabular]}>
              {SAMPLE_HOTEL_PREVIEW.netRevparOperatingFormatted}
            </Text>
            <Text style={styles.heroUnit}>Net RevPAR (Op)</Text>
          </View>
          <Text style={styles.netSales}>
            {SAMPLE_HOTEL_PREVIEW.propertyName} · {SAMPLE_HOTEL_PREVIEW.occupiedRoomsLabel}
          </Text>
          <View style={styles.kpiGrid}>
            <View style={styles.kpiCell}>
              <Text style={styles.kpiLbl}>OCCUPANCY</Text>
              <Text style={[styles.kpiVal, styles.tabular]}>{SAMPLE_HOTEL_PREVIEW.occupancyFormatted}</Text>
            </View>
            <View style={styles.kpiCell}>
              <Text style={styles.kpiLbl}>ADR</Text>
              <Text style={[styles.kpiVal, styles.tabular]}>{SAMPLE_HOTEL_PREVIEW.adrFormatted}</Text>
            </View>
            <View style={styles.kpiCell}>
              <Text style={styles.kpiLbl}>REVPAR</Text>
              <Text style={[styles.kpiVal, styles.tabular]}>{SAMPLE_HOTEL_PREVIEW.revparFormatted}</Text>
            </View>
            <View style={styles.kpiCell}>
              <Text style={styles.kpiLbl}>CPOR</Text>
              <Text style={[styles.kpiVal, styles.tabular]}>{SAMPLE_HOTEL_PREVIEW.cporFormatted}</Text>
            </View>
            <View style={styles.kpiCell}>
              <Text style={styles.kpiLbl}>POST-OTA NET</Text>
              <Text style={[styles.kpiVal, styles.tabular]}>{SAMPLE_HOTEL_PREVIEW.netRevparPostOtaFormatted}</Text>
            </View>
          </View>
        </View>
      ) : (
        <View style={styles.heroCard}>
          <View style={styles.heroRow}>
            <Text style={styles.eyebrow}>
              SAMPLE RESTAURANT FIXTURE · {SAMPLE_RESTAURANT_PREVIEW.businessDate}
            </Text>
            <View style={styles.samplePill}>
              <Text style={styles.samplePillTxt}>SAMPLE DATA</Text>
            </View>
          </View>
          <View style={styles.heroRow}>
            <Text style={[styles.heroNum, styles.tabular]}>
              {SAMPLE_RESTAURANT_PREVIEW.netSalesFormatted}
            </Text>
            <View style={styles.okBadge}>
              <Text style={styles.okBadgeTxt}>PRIME {SAMPLE_RESTAURANT_PREVIEW.primeCostFormatted}</Text>
            </View>
          </View>
          <Text style={styles.netSales}>
            {SAMPLE_RESTAURANT_PREVIEW.locationName} · {SAMPLE_RESTAURANT_PREVIEW.syncLabel}
          </Text>
          <View style={styles.kpiGrid}>
            <View style={styles.kpiCell}>
              <Text style={styles.kpiLbl}>FOOD (7D)</Text>
              <Text style={[styles.kpiVal, styles.tabular]}>{SAMPLE_RESTAURANT_PREVIEW.foodCost7dFormatted}</Text>
              <Text style={styles.kpiSubOk}>{SAMPLE_RESTAURANT_PREVIEW.foodTargetFormatted}</Text>
            </View>
            <View style={styles.kpiCell}>
              <Text style={styles.kpiLbl}>LABOR</Text>
              <Text style={[styles.kpiVal, styles.tabular, { color: "#FDE68A" }]}>
                {SAMPLE_RESTAURANT_PREVIEW.laborCostFormatted}
              </Text>
              <Text style={styles.kpiSubWarn}>{SAMPLE_RESTAURANT_PREVIEW.laborTargetFormatted}</Text>
            </View>
            <View style={styles.kpiCell}>
              <Text style={styles.kpiLbl}>PRIME COST</Text>
              <Text style={[styles.kpiVal, styles.tabular]}>{SAMPLE_RESTAURANT_PREVIEW.primeCostFormatted}</Text>
            </View>
          </View>
        </View>
      )}

      {/* Alerts Section — Strictly live when authenticated, clearly labeled sample when signed out */}
      {isAuthenticated ? (
        <>
          <Text style={styles.sectionLbl}>
            LIVE OPERATIONAL ALERTS ({anomaliesQuery.data?.openCount ?? 0} OPEN ·{" "}
            {openMismatchCount} PAYOUT MISMATCHES)
          </Text>
          {liveAlerts.length === 0 ? (
            <View style={styles.cleanCard}>
              <Text style={styles.cleanTxt}>
                ✓ No open price-creep, pack-size shrink, utility-leak, or overtime alerts.
              </Text>
            </View>
          ) : (
            liveAlerts.map((a) => (
              <Pressable
                key={a.id}
                style={[styles.alertCard, a.severity === "CRITICAL" ? styles.alertErr : styles.alertWarn]}
                onPress={() => router.push("/(tabs)/costs")}
              >
                <View style={styles.heroRow}>
                  <Text style={styles.alertTitle}>
                    [{a.alertCategory}] {a.itemLabel}
                  </Text>
                  <Text style={[styles.alertImpact, styles.tabular]}>
                    {a.estimatedImpactFormatted}
                  </Text>
                </View>
                <Text style={styles.alertSub}>{a.summaryText}</Text>
                <Text style={styles.alertAction}>Inspect &amp; Dispute →</Text>
              </Pressable>
            ))
          )}
        </>
      ) : (
        <>
          <Text style={styles.sectionLbl}>SAMPLE ALERTS (STATIC FIXTURE)</Text>
          {(sampleVertical === "HOTEL"
            ? SAMPLE_HOTEL_PREVIEW.alerts
            : SAMPLE_RESTAURANT_PREVIEW.alerts
          ).map((a) => (
            <Pressable
              key={a.id}
              style={[styles.alertCard, a.severity === "CRITICAL" ? styles.alertErr : styles.alertWarn]}
              onPress={() => router.push("/(tabs)/costs")}
            >
              <View style={styles.heroRow}>
                <Text style={styles.alertTitle}>{a.title}</Text>
                <Text style={[styles.alertImpact, styles.tabular]}>{a.impactFormatted}</Text>
              </View>
              <Text style={styles.alertSub}>{a.detail}</Text>
              <Text style={styles.alertAction}>Preview Costs &amp; Reconciliation →</Text>
            </Pressable>
          ))}
        </>
      )}
    </View>
  );

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <ScrollView
        contentContainerStyle={[
          styles.container,
          { padding: layout.contentPadding, maxWidth: layout.maxContentWidth, alignSelf: "center", width: "100%" }
        ]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor="#34D399"
            colors={["#10B981"]}
          />
        }
      >
        {layout.isTablet ? (
          <View style={styles.tabletSplit}>
            {masterPane}
            {detailPane}
          </View>
        ) : (
          <>
            {masterPane}
            {detailPane}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#0B1220" },
  container: { gap: 12, paddingBottom: 32 },
  tabletSplit: { flexDirection: "row", gap: 18, alignItems: "flex-start" },
  paneCol: { gap: 12 },
  tabular: { fontVariant: ["tabular-nums"] },
  topRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  storePill: {
    flex: 1,
    backgroundColor: "#1E293B",
    borderRadius: 99,
    paddingHorizontal: 14,
    paddingVertical: 10,
    minHeight: 48,
    justifyContent: "center"
  },
  storeText: { color: "#F8FAFC", fontWeight: "700", fontSize: 13 },
  signInPill: {
    backgroundColor: "#059669",
    borderRadius: 99,
    paddingHorizontal: 14,
    minHeight: 48,
    justifyContent: "center"
  },
  signInTxt: { color: "#FFFFFF", fontWeight: "800", fontSize: 13 },
  livePill: {
    backgroundColor: "#064E3B",
    borderColor: "#10B981",
    borderWidth: 1,
    borderRadius: 99,
    paddingHorizontal: 12,
    minHeight: 48,
    justifyContent: "center"
  },
  livePillTxt: { color: "#6EE7B7", fontWeight: "800", fontSize: 11.5 },
  syncText: { color: "#34D399", fontWeight: "700", fontSize: 12 },
  segRow: { flexDirection: "row", gap: 8 },
  segBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    backgroundColor: "#111C2E",
    borderColor: "#1E293B",
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center"
  },
  segActive: { backgroundColor: "#064E3B", borderColor: "#10B981" },
  segTxt: { color: "#94A3B8", fontWeight: "700", fontSize: 12.5 },
  segTxtActive: { color: "#ECFDF5" },
  queueBanner: {
    backgroundColor: "#451A03",
    borderColor: "#F59E0B",
    borderWidth: 1,
    borderRadius: 12,
    padding: 12
  },
  queueBannerTxt: { color: "#FDE68A", fontSize: 12.5, fontWeight: "700" },
  heroCard: { backgroundColor: "#064E3B", borderColor: "#10B981", borderWidth: 1, borderRadius: 16, padding: 18 },
  emptyHero: { backgroundColor: "#111C2E", borderColor: "#334155", borderWidth: 1, borderRadius: 16, padding: 18, gap: 6 },
  emptyTitle: { color: "#F8FAFC", fontSize: 20, fontWeight: "900" },
  eyebrow: { color: "#A7F3D0", fontSize: 11, fontWeight: "800", letterSpacing: 0.6 },
  heroRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 6, gap: 8 },
  heroNum: { fontSize: 32, fontWeight: "900", color: "#ECFDF5", flexShrink: 1 },
  heroUnit: { color: "#A7F3D0", fontSize: 12, fontWeight: "800" },
  okBadge: { backgroundColor: "#DCFCE7", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 99 },
  okBadgeTxt: { color: "#166534", fontSize: 10.5, fontWeight: "800" },
  samplePill: { backgroundColor: "#1E3A8A", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 99 },
  samplePillTxt: { color: "#BFDBFE", fontSize: 10, fontWeight: "800" },
  netSales: { color: "#D1FAE5", fontSize: 12.5, marginTop: 4, marginBottom: 12 },
  missingNote: { color: "#FDE68A", fontSize: 11.5, fontWeight: "700", marginBottom: 10 },
  kpiGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    borderTopColor: "rgba(167,243,208,0.3)",
    borderTopWidth: 1,
    paddingTop: 12
  },
  kpiCell: { minWidth: "30%", flexGrow: 1 },
  kpiLbl: { color: "#A7F3D0", fontSize: 10, fontWeight: "700" },
  kpiVal: { color: "#FFFFFF", fontSize: 16.5, fontWeight: "800", marginTop: 2 },
  kpiSubOk: { color: "#6EE7B7", fontSize: 10.5, marginTop: 2 },
  kpiSubWarn: { color: "#FCD34D", fontSize: 10.5, marginTop: 2 },
  storeStrip: { gap: 8 },
  tabletList: { gap: 8 },
  tabletLocRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#111C2E",
    borderColor: "#1E293B",
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    minHeight: 56
  },
  tabletMeta: { color: "#94A3B8", fontSize: 11, marginTop: 2 },
  miniStore: {
    backgroundColor: "#111C2E",
    borderColor: "#1E293B",
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minWidth: 136
  },
  miniStoreActive: { borderColor: "#34D399", backgroundColor: "#0F2924" },
  miniBadge: { color: "#6EE7B7", fontSize: 9.5, fontWeight: "800" },
  miniName: { color: "#E2E8F0", fontSize: 12.5, fontWeight: "700" },
  miniVal: { color: "#34D399", fontSize: 13.5, fontWeight: "900", marginTop: 2 },
  sectionLbl: { color: "#94A3B8", fontSize: 11, fontWeight: "800", letterSpacing: 0.6, marginTop: 4 },
  cleanCard: {
    backgroundColor: "#0F2924",
    borderColor: "#10B981",
    borderWidth: 1,
    borderRadius: 12,
    padding: 14
  },
  cleanTxt: { color: "#A7F3D0", fontSize: 12.5, fontWeight: "700" },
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
  quickBtnTxt: { color: "#34D399", fontWeight: "800", fontSize: 13 }
});
