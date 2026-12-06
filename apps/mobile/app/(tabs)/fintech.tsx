import React, { useState } from "react";
import { ScrollView, View, Text, Pressable, StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { requireBiometricStepUp } from "../../src/security/biometric-gate";

export default function FinTechScreen() {
  const [status, setStatus] = useState<string>("Ready · FaceID required to disburse");

  async function onPayDemo() {
    const res = await requireBiometricStepUp("APPROVE_BILL_PAY", "LinenKing $3,840.00 (V-Card)");
    setStatus(res.verified ? "✓ Biometric verified — disbursement ready" : `Blocked: ${res.error}`);
  }

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <ScrollView contentContainerStyle={s.pad}>
        <Text style={s.h1}>FinTech, GPO &amp; Vault</Text>
        <View style={s.card}>
          <Text style={s.title}>Q4 GPO Rebate Accrued: $4,890.00</Text>
          <Text style={s.sub}>72% operator credit · Smart surcharge routing enabled</Text>
        </View>
        <View style={s.card}>
          <Text style={s.title}>LinenKing #LK-40291 · $3,840.00</Text>
          <Text style={s.sub}>0% card fee · Earn +$32.64 virtual card rebate</Text>
          <Pressable style={s.btn} onPress={() => void onPayDemo()}>
            <Text style={s.btnTxt}>Pay via Virtual Card · FaceID</Text>
          </Pressable>
          <Text style={s.sub}>{status}</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#0B1220" },
  pad: { padding: 16, gap: 12 },
  h1: { color: "#F8FAFC", fontSize: 22, fontWeight: "800" },
  card: { backgroundColor: "#111C2E", borderColor: "#1E293B", borderWidth: 1, borderRadius: 14, padding: 14, gap: 8 },
  title: { color: "#F8FAFC", fontSize: 15, fontWeight: "800", fontVariant: ["tabular-nums"] },
  sub: { color: "#94A3B8", fontSize: 12.5 },
  btn: { minHeight: 48, borderRadius: 10, backgroundColor: "#059669", alignItems: "center", justifyContent: "center" },
  btnTxt: { color: "#FFFFFF", fontWeight: "800", fontSize: 14 }
});
