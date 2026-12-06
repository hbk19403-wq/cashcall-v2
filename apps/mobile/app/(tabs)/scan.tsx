import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

/** Mount react-native-vision-camera + src/offline/scan-queue.ts inside EAS dev build. */
export default function ScanScreen() {
  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <View style={s.box}>
        <Text style={s.badge}>OFFLINE-FIRST · SQLCIPHER ENCRYPTED QUEUE</Text>
        <Text style={s.h1}>Batch Invoice &amp; Z-Report Scanner</Text>
        <Text style={s.sub}>
          Supports multi-page Sysco, US Foods, Restaurant Depot, GFS &amp; Costco invoices with SHA-256 local dedup and automatic background upload once connectivity returns.
        </Text>
      </View>
    </SafeAreaView>
  );
}
const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#020617", padding: 18, justifyContent: "center" },
  box: { borderWidth: 2, borderStyle: "dashed", borderColor: "#10B981", borderRadius: 18, padding: 24, gap: 10, alignItems: "center" },
  badge: { color: "#FDE68A", fontSize: 11, fontWeight: "800" },
  h1: { color: "#F8FAFC", fontSize: 20, fontWeight: "900", textAlign: "center" },
  sub: { color: "#94A3B8", fontSize: 13.5, textAlign: "center", lineHeight: 20 }
});
