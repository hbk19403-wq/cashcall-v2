import React, { useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import {
  fetchMobileAnomalies,
  fetchReconciliationMismatches,
  updateAnomalyStatus
} from "../../src/api/client";
import {
  SAMPLE_HOTEL_PREVIEW,
  SAMPLE_RESTAURANT_PREVIEW
} from "../../src/api/mobile-dto";
import { useAuth } from "../../src/auth/AuthContext";
import { useResponsiveLayout } from "../../src/layout/useResponsiveLayout";

const READ_ONLY_ROLES = new Set(["CPA_READONLY", "LENDER_VIEWER", "VIEWER"]);

export default function CostsScreen() {
  const { session, isAuthenticated } = useAuth();
  const layout = useResponsiveLayout();
  const params = useLocalSearchParams<{ section?: string; vertical?: string }>();

  const [section, setSection] = useState<"anomalies" | "reconciliation">(
    params.section === "reconciliation" ? "reconciliation" : "anomalies"
  );
  const [verticalFilter, setVerticalFilter] = useState<"ALL" | "RESTAURANT" | "HOTEL">(
    params.vertical === "HOTEL"
      ? "HOTEL"
      : params.vertical === "RESTAURANT"
        ? "RESTAURANT"
        : "ALL"
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const isReadOnly = Boolean(session && READ_ONLY_ROLES.has(session.role));

  const anomaliesQuery = useQuery({
    queryKey: ["mobile-anomalies", session?.tenantSlug, verticalFilter],
    queryFn: () =>
      fetchMobileAnomalies(verticalFilter === "ALL" ? undefined : verticalFilter),
    enabled: isAuthenticated
  });

  const reconQuery = useQuery({
    queryKey: ["mobile-recon", session?.tenantSlug, verticalFilter],
    queryFn: () =>
      fetchReconciliationMismatches(verticalFilter === "ALL" ? undefined : verticalFilter),
    enabled: isAuthenticated
  });

  async function onMarkStatus(
    alertId: string,
    locationId: string,
    status: "ACKNOWLEDGED" | "DISPUTED"
  ) {
    if (isReadOnly) return;
    setBusyId(alertId);
    setStatusMsg(null);
    try {
      await updateAnomalyStatus({ alertId, locationId, status });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      setStatusMsg(`Alert marked ${status}.`);
      await anomaliesQuery.refetch();
    } catch (err) {
      setStatusMsg(`Update failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusyId(null);
    }
  }

  const refreshing = anomaliesQuery.isRefetching || reconQuery.isRefetching;
  const sampleItems = [
    ...(verticalFilter !== "HOTEL" ? SAMPLE_RESTAURANT_PREVIEW.alerts : []),
    ...(verticalFilter !== "RESTAURANT" ? SAMPLE_HOTEL_PREVIEW.alerts : [])
  ];

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <ScrollView
        contentContainerStyle={[
          s.pad,
          { padding: layout.contentPadding, maxWidth: layout.maxContentWidth, alignSelf: "center", width: "100%" }
        ]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              if (isAuthenticated) {
                void anomaliesQuery.refetch();
                void reconQuery.refetch();
              }
            }}
            tintColor="#34D399"
          />
        }
      >
        <Text style={s.h1}>Costs, Price Guard &amp; Payouts</Text>
        <Text style={s.sub}>
          Pack-size shrink, vendor creep, hotel utility $/occ-room spikes &amp; OTA/3PD payout audits
        </Text>

        {/* Section toggle */}
        <View style={s.segRow}>
          <Pressable
            style={[s.segBtn, section === "anomalies" && s.segActive]}
            onPress={() => setSection("anomalies")}
          >
            <Text style={[s.segTxt, section === "anomalies" && s.segTxtActive]}>
              Anomalies ({isAuthenticated ? (anomaliesQuery.data?.openCount ?? 0) : sampleItems.length})
            </Text>
          </Pressable>
          <Pressable
            style={[s.segBtn, section === "reconciliation" && s.segActive]}
            onPress={() => setSection("reconciliation")}
          >
            <Text style={[s.segTxt, section === "reconciliation" && s.segTxtActive]}>
              OTA &amp; 3PD Mismatches ({isAuthenticated ? (reconQuery.data?.openMismatchCount ?? 0) : 1})
            </Text>
          </Pressable>
        </View>

        {/* Vertical filter pills */}
        <View style={s.chipRow}>
          {(["ALL", "RESTAURANT", "HOTEL"] as const).map((v) => (
            <Pressable
              key={v}
              style={[s.chip, verticalFilter === v && s.chipActive]}
              onPress={() => setVerticalFilter(v)}
            >
              <Text style={[s.chipTxt, verticalFilter === v && s.chipTxtActive]}>
                {v === "ALL" ? "All Verticals" : v === "HOTEL" ? "Hotels & Motels" : "Restaurants"}
              </Text>
            </Pressable>
          ))}
        </View>

        {statusMsg ? (
          <View style={s.banner}>
            <Text style={s.bannerTxt}>{statusMsg}</Text>
          </View>
        ) : null}

        {!isAuthenticated ? (
          <>
            <View style={s.sampleHeader}>
              <Text style={s.sampleHeaderTxt}>
                SAMPLE DATA (STATIC FIXTURE) · Sign in for live tenant alerts &amp; OTA reconciliation
              </Text>
            </View>
            <View style={layout.isTablet ? s.gridTwo : s.stack}>
              {sampleItems.map((item) => (
                <View key={item.id} style={[s.card, layout.isTablet && s.gridCard]}>
                  <View style={s.rowBetween}>
                    <Text style={s.title}>{item.title}</Text>
                    <Text style={[s.badge, item.severity === "CRITICAL" ? s.badgeErr : s.badgeWarn]}>
                      {item.category}
                    </Text>
                  </View>
                  <Text style={s.sub}>{item.detail}</Text>
                  <Text style={item.severity === "CRITICAL" ? s.err : s.warn}>
                    {item.impactFormatted}
                  </Text>
                </View>
              ))}
            </View>
          </>
        ) : section === "anomalies" ? (
          <>
            <Text style={s.sectionLbl}>
              OPEN IMPACT: {anomaliesQuery.data?.totalOpenImpactFormatted ?? "$0.00"} ·{" "}
              {anomaliesQuery.data?.criticalCount ?? 0} CRITICAL
            </Text>
            {(anomaliesQuery.data?.alerts ?? []).length === 0 ? (
              <View style={s.card}>
                <Text style={s.ok}>✓ No open operational anomalies in this scope.</Text>
              </View>
            ) : (
              <View style={layout.isTablet ? s.gridTwo : s.stack}>
                {(anomaliesQuery.data?.alerts ?? []).map((al) => (
                  <View key={al.id} style={[s.card, layout.isTablet && s.gridCard]}>
                    <View style={s.rowBetween}>
                      <Text style={s.title}>{al.itemLabel}</Text>
                      <Text style={[s.badge, al.severity === "CRITICAL" ? s.badgeErr : s.badgeWarn]}>
                        {al.varianceFormatted}
                      </Text>
                    </View>
                    <Text style={s.peer}>
                      [{al.vertical}] {al.alertCategory} · {al.businessDate}
                    </Text>
                    <Text style={s.sub}>{al.summaryText}</Text>
                    <View style={s.rowBetween}>
                      <Text style={al.severity === "CRITICAL" ? s.err : s.warn}>
                        Impact: {al.estimatedImpactFormatted}
                      </Text>
                      {!isReadOnly && al.status === "OPEN" ? (
                        <Pressable
                          style={s.btn}
                          disabled={busyId === al.id}
                          onPress={() => void onMarkStatus(al.id, al.locationId, "DISPUTED")}
                        >
                          <Text style={s.btnTxt}>
                            {busyId === al.id ? "Saving…" : "Flag Dispute"}
                          </Text>
                        </Pressable>
                      ) : (
                        <Text style={s.sub}>{al.status}</Text>
                      )}
                    </View>
                  </View>
                ))}
              </View>
            )}
          </>
        ) : (
          <>
            <Text style={s.sectionLbl}>
              OPEN LEAKAGE: {reconQuery.data?.totalOpenLeakageFormatted ?? "$0.00"} ·{" "}
              {reconQuery.data?.cleanMatchCount ?? 0} CLEAN MATCHES
            </Text>
            {(reconQuery.data?.mismatches ?? []).length === 0 ? (
              <View style={s.card}>
                <Text style={s.ok}>
                  ✓ No OTA or delivery payout mismatches found. Import statements on CashCall web or
                  capture them in the Scan tab.
                </Text>
              </View>
            ) : (
              <View style={layout.isTablet ? s.gridTwo : s.stack}>
                {(reconQuery.data?.mismatches ?? []).map((m) => (
                  <View key={m.id} style={[s.card, layout.isTablet && s.gridCard]}>
                    <View style={s.rowBetween}>
                      <Text style={s.title}>
                        {m.provider} · {m.referenceId}
                      </Text>
                      <Text
                        style={[
                          s.badge,
                          m.classification === "CLEAN_MATCH"
                            ? s.badgeOk
                            : m.severity === "CRITICAL"
                              ? s.badgeErr
                              : s.badgeWarn
                        ]}
                      >
                        {m.classification}
                      </Text>
                    </View>
                    <Text style={s.sub}>
                      [{m.vertical}] {m.businessDate} · Expected {m.expectedFormatted} vs Actual{" "}
                      {m.actualFormatted}
                    </Text>
                    <Text style={s.sub}>{m.summaryText}</Text>
                    <Text style={m.severity === "CRITICAL" ? s.err : s.warn}>
                      Variance: {m.varianceFormatted}
                    </Text>
                  </View>
                ))}
              </View>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#0B1220" },
  pad: { gap: 12, paddingBottom: 32 },
  h1: { color: "#F8FAFC", fontSize: 22, fontWeight: "900" },
  sub: { color: "#94A3B8", fontSize: 12.5, lineHeight: 18 },
  segRow: { flexDirection: "row", gap: 8 },
  segBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    backgroundColor: "#111C2E",
    borderColor: "#1E293B",
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8
  },
  segActive: { backgroundColor: "#064E3B", borderColor: "#10B981" },
  segTxt: { color: "#94A3B8", fontSize: 12.5, fontWeight: "700" },
  segTxtActive: { color: "#ECFDF5" },
  chipRow: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  chip: {
    minHeight: 40,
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
  sampleHeader: {
    backgroundColor: "#1E3A8A",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8
  },
  sampleHeaderTxt: { color: "#DBEAFE", fontSize: 11.5, fontWeight: "800" },
  banner: {
    backgroundColor: "#064E3B",
    borderColor: "#10B981",
    borderWidth: 1,
    borderRadius: 10,
    padding: 10
  },
  bannerTxt: { color: "#ECFDF5", fontSize: 12.5, fontWeight: "700" },
  sectionLbl: { color: "#94A3B8", fontSize: 11, fontWeight: "800", letterSpacing: 0.6 },
  stack: { gap: 12 },
  gridTwo: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  gridCard: { width: "48.5%" },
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
  peer: { color: "#34D399", fontSize: 11.5, fontWeight: "700" },
  badge: { fontSize: 10, fontWeight: "800", paddingHorizontal: 8, paddingVertical: 3, borderRadius: 99, overflow: "hidden" },
  badgeOk: { backgroundColor: "#064E3B", color: "#6EE7B7" },
  badgeErr: { backgroundColor: "#450A0A", color: "#FCA5A5" },
  badgeWarn: { backgroundColor: "#451A03", color: "#FDE68A" },
  ok: { color: "#34D399", fontWeight: "700", fontSize: 13 },
  err: { color: "#F87171", fontWeight: "800", fontSize: 13, fontVariant: ["tabular-nums"] },
  warn: { color: "#FBBF24", fontWeight: "800", fontSize: 13, fontVariant: ["tabular-nums"] },
  btn: {
    minHeight: 42,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: "#1E293B",
    borderColor: "#34D399",
    borderWidth: 1,
    justifyContent: "center"
  },
  btnTxt: { color: "#ECFDF5", fontSize: 12, fontWeight: "800" }
});
