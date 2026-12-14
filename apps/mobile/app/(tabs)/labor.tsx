import React, { useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import { fetchHotelCostSummary } from "../../src/api/client";
import {
  SAMPLE_HOUSEKEEPING_DAYS,
  SAMPLE_RESTAURANT_LABOR_DAYS
} from "../../src/api/mobile-dto";
import { useAuth } from "../../src/auth/AuthContext";
import { useResponsiveLayout } from "../../src/layout/useResponsiveLayout";

export default function LaborScreen() {
  const { session, isAuthenticated } = useAuth();
  const layout = useResponsiveLayout();
  const params = useLocalSearchParams<{ vertical?: string }>();

  const [vertical, setVertical] = useState<"HOTEL" | "RESTAURANT">(
    params.vertical === "HOTEL" ? "HOTEL" : "RESTAURANT"
  );
  const [selectedRestIdx, setSelectedRestIdx] = useState(0);

  const hotelCostsQuery = useQuery({
    queryKey: ["hotel-costs-labor", session?.tenantSlug],
    queryFn: () => fetchHotelCostSummary(),
    enabled: isAuthenticated && vertical === "HOTEL"
  });

  const liveHkDays = hotelCostsQuery.data?.housekeepingDays ?? [];
  const sampleDay =
    SAMPLE_RESTAURANT_LABOR_DAYS[selectedRestIdx] ?? SAMPLE_RESTAURANT_LABOR_DAYS[0]!;

  function selectSampleDay(idx: number) {
    setSelectedRestIdx(idx);
    void Haptics.selectionAsync().catch(() => undefined);
  }

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <ScrollView
        contentContainerStyle={[
          s.pad,
          { padding: layout.contentPadding, maxWidth: layout.maxContentWidth, alignSelf: "center", width: "100%" }
        ]}
        refreshControl={
          <RefreshControl
            refreshing={hotelCostsQuery.isRefetching}
            onRefresh={() => {
              if (isAuthenticated && vertical === "HOTEL") void hotelCostsQuery.refetch();
            }}
            tintColor="#34D399"
          />
        }
      >
        <Text style={s.h1}>Labor &amp; Housekeeping Pulse</Text>
        <Text style={s.sub}>
          Restaurant shift overtime drift &amp; Hotel housekeeping minutes per cleaned room (25–35 min target)
        </Text>

        {/* Vertical Toggle */}
        <View style={s.segRow}>
          <Pressable
            style={[s.segBtn, vertical === "RESTAURANT" && s.segActive]}
            onPress={() => setVertical("RESTAURANT")}
          >
            <Text style={[s.segTxt, vertical === "RESTAURANT" && s.segTxtActive]}>
              Restaurant Shifts
            </Text>
          </Pressable>
          <Pressable
            style={[s.segBtn, vertical === "HOTEL" && s.segActive]}
            onPress={() => setVertical("HOTEL")}
          >
            <Text style={[s.segTxt, vertical === "HOTEL" && s.segTxtActive]}>
              Hotel Housekeeping
            </Text>
          </Pressable>
        </View>

        {vertical === "HOTEL" ? (
          isAuthenticated ? (
            <>
              <View style={s.summaryCard}>
                <View style={{ flex: 1 }}>
                  <Text style={s.eyebrow}>LIVE HOTEL COST &amp; HOUSEKEEPING SUMMARY</Text>
                  <Text style={s.sumDate}>
                    OpEx {hotelCostsQuery.data?.opexTotalFormatted ?? "No data"} · CapEx/PIP{" "}
                    {hotelCostsQuery.data?.capexPipTotalFormatted ?? "No data"}
                  </Text>
                  <Text style={s.sub}>
                    Verified invoices: {hotelCostsQuery.data?.verifiedInvoiceCount ?? 0} · HITL
                    pending: {hotelCostsQuery.data?.hitlPendingCount ?? 0}
                  </Text>
                </View>
              </View>

              {liveHkDays.length === 0 ? (
                <View style={s.row}>
                  <Text style={s.sub}>
                    No housekeeping payroll/timeclock imports recorded yet. Upload a payroll CSV on
                    CashCall web to track minutes per checkout room.
                  </Text>
                </View>
              ) : (
                <View style={layout.isTablet ? s.gridTwo : s.stack}>
                  {liveHkDays.map((hk) => (
                    <View
                      key={hk.businessDate}
                      style={[
                        s.row,
                        hk.isOverThreshold ? s.rowWarn : s.rowOk,
                        layout.isTablet && s.gridCard
                      ]}
                    >
                      <View style={{ flex: 1, gap: 3 }}>
                        <Text style={s.title}>
                          {hk.businessDate} · {hk.checkoutsCount} C/O + {hk.stayoversCount} stayovers
                        </Text>
                        <Text style={s.sub}>
                          Worked {hk.workedMinutes}m · OT {hk.overtimeMinutes}m · Target ≤{" "}
                          {hk.alertThresholdMin}m/C-O
                        </Text>
                      </View>
                      <View style={{ alignItems: "flex-end" }}>
                        <Text style={hk.isOverThreshold ? s.costWarn : s.cost}>
                          {hk.minutesPerCheckoutEqFormatted}
                        </Text>
                        <Text style={s.sub}>{hk.burdenedLaborFormatted}</Text>
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </>
          ) : (
            <>
              <View style={s.sampleBanner}>
                <Text style={s.sampleTxt}>
                  SAMPLE DATA (STATIC FIXTURE) · Sign in for live Hotel Housekeeping minutes/room
                </Text>
              </View>
              <View style={layout.isTablet ? s.gridTwo : s.stack}>
                {SAMPLE_HOUSEKEEPING_DAYS.map((hk) => (
                  <View
                    key={hk.businessDate}
                    style={[
                      s.row,
                      hk.isOverThreshold ? s.rowWarn : s.rowOk,
                      layout.isTablet && s.gridCard
                    ]}
                  >
                    <View style={{ flex: 1, gap: 3 }}>
                      <Text style={s.title}>
                        {hk.businessDate} · {hk.checkoutsCount} C/O + {hk.stayoversCount} stayovers
                      </Text>
                      <Text style={s.sub}>
                        Worked {hk.workedMinutes}m · OT {hk.overtimeMinutes}m · Target ≤{" "}
                        {hk.alertThresholdMin}m/C-O
                      </Text>
                    </View>
                    <View style={{ alignItems: "flex-end" }}>
                      <Text style={hk.isOverThreshold ? s.costWarn : s.cost}>
                        {hk.minutesPerCheckoutEqFormatted}
                      </Text>
                      <Text style={s.sub}>{hk.burdenedLaborFormatted}</Text>
                    </View>
                  </View>
                ))}
              </View>
            </>
          )
        ) : (
          <>
            <View style={s.sampleBanner}>
              <Text style={s.sampleTxt}>
                {isAuthenticated
                  ? "LIVE SHIFT BREAKDOWN REQUIRES ADP / POS TIMECLOCK IMPORT · SHOWING SAMPLE SHIFT STRUCTURE"
                  : "SAMPLE DATA (STATIC FIXTURE) · Sign in for live burdened labor tracking"}
              </Text>
            </View>
            <View style={s.chipRow}>
              {SAMPLE_RESTAURANT_LABOR_DAYS.map((d, idx) => (
                <Pressable
                  key={d.key}
                  style={[s.chip, idx === selectedRestIdx && s.chipActive]}
                  onPress={() => selectSampleDay(idx)}
                >
                  <Text style={[s.chipTxt, idx === selectedRestIdx && s.chipTxtActive]}>
                    {d.short} · {d.pctFormatted}
                  </Text>
                </Pressable>
              ))}
            </View>

            <View style={[s.summaryCard, sampleDay.overTarget ? s.sumWarn : s.sumOk]}>
              <View style={{ flex: 1 }}>
                <Text style={s.sumDate}>{sampleDay.label}</Text>
                <Text style={s.sub}>
                  Employer tax burden accrual (FICA/FUTA/WC): {sampleDay.burdenTaxFormatted}
                </Text>
              </View>
              <View style={{ alignItems: "flex-end" }}>
                <Text style={s.sumTotal}>{sampleDay.totalFormatted}</Text>
                <Text style={[s.sumPct, sampleDay.overTarget ? { color: "#FDE68A" } : { color: "#6EE7B7" }]}>
                  {sampleDay.pctFormatted} · {sampleDay.otLabel}
                </Text>
              </View>
            </View>

            <View style={layout.isTablet ? s.gridTwo : s.stack}>
              {sampleDay.shifts.map((sh) => (
                <View key={sh.name} style={[s.row, layout.isTablet && s.gridCard]}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={s.title}>{sh.name}</Text>
                    <Text style={s.sub}>{sh.hrs}</Text>
                  </View>
                  <Text style={s.cost}>{sh.cost}</Text>
                </View>
              ))}
            </View>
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
  eyebrow: { color: "#6EE7B7", fontSize: 10.5, fontWeight: "800", letterSpacing: 0.6 },
  segRow: { flexDirection: "row", gap: 8 },
  segBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    backgroundColor: "#111C2E",
    borderColor: "#1E293B",
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center"
  },
  segActive: { backgroundColor: "#064E3B", borderColor: "#10B981" },
  segTxt: { color: "#94A3B8", fontSize: 12.5, fontWeight: "700" },
  segTxtActive: { color: "#ECFDF5" },
  sampleBanner: { backgroundColor: "#1E3A8A", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 },
  sampleTxt: { color: "#DBEAFE", fontSize: 11.5, fontWeight: "800" },
  chipRow: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  chip: {
    minHeight: 42,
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
  summaryCard: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: "#1E293B",
    backgroundColor: "#111C2E",
    gap: 10
  },
  sumOk: { backgroundColor: "#064E3B", borderColor: "#10B981" },
  sumWarn: { backgroundColor: "#451A03", borderColor: "#F59E0B" },
  sumDate: { color: "#F8FAFC", fontSize: 15.5, fontWeight: "900" },
  sumTotal: { color: "#FFFFFF", fontSize: 18, fontWeight: "900", fontVariant: ["tabular-nums"] },
  sumPct: { fontSize: 11.5, fontWeight: "800", fontVariant: ["tabular-nums"] },
  stack: { gap: 10 },
  gridTwo: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  gridCard: { width: "48.5%" },
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: "#111C2E",
    borderColor: "#1E293B",
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    minHeight: 64,
    gap: 10
  },
  rowOk: { borderColor: "#10B981" },
  rowWarn: { borderColor: "#F59E0B", backgroundColor: "#2A1806" },
  title: { color: "#F8FAFC", fontWeight: "800", fontSize: 14 },
  cost: { color: "#34D399", fontWeight: "900", fontSize: 15.5, fontVariant: ["tabular-nums"] },
  costWarn: { color: "#FDE68A", fontWeight: "900", fontSize: 15.5, fontVariant: ["tabular-nums"] }
});
