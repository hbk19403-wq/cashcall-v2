import React, { useState } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import * as Haptics from "expo-haptics";
import {
  biometricLabel,
  requireBiometricStepUp
} from "../../src/security/biometric-gate";
import { API_BASE_URL, submitApPayment } from "../../src/api/client";
import { useAuth } from "../../src/auth/AuthContext";

const VAULT_DOCS = [
  { id: "v1", name: "Lease Agreement — HBK Atlanta", meta: "AES-256-GCM · Renews 2029" },
  { id: "v2", name: "General Liability COI (2026)", meta: "AES-256-GCM · Active" },
  { id: "v3", name: "Georgia Dept. Health Permit", meta: "AES-256-GCM · Score 98/A" }
];

export default function FinTechScreen() {
  const { session, isAuthenticated, signOut } = useAuth();
  const [rail, setRail] = useState<"ACH_FREE" | "VIRTUAL_CARD">("VIRTUAL_CARD");
  const [payStatus, setPayStatus] = useState<string>(
    `Ready · ${biometricLabel()} required to disburse`
  );
  const [paying, setPaying] = useState(false);
  const [vaultUnlocked, setVaultUnlocked] = useState(false);
  const [vaultNote, setVaultNote] = useState<string>("Locked with hardware-backed AES-256-GCM");

  const bioName = biometricLabel();

  async function onAuthorizePay() {
    setPaying(true);
    try {
      const label =
        rail === "VIRTUAL_CARD"
          ? "LinenKing $1,840.00 (Virtual Card)"
          : "LinenKing $1,840.00 ($0 ACH)";
      const bio = await requireBiometricStepUp("APPROVE_BILL_PAY", label);
      if (!bio.verified) {
        if (bio.error === "BIOMETRICS_NOT_ENROLLED_USE_TOTP" && !isAuthenticated) {
          setPayStatus("Demo preview approved (enroll Android fingerprint/face for hardware gate).");
          return;
        }
        setPayStatus(`Blocked: ${bio.error}`);
        return;
      }

      if (isAuthenticated && session) {
        const res = await submitApPayment({
          invoiceId: "inv_lk_40291",
          vendorId: "vnd_linenking",
          vendorW9Verified: true,
          rail,
          grossInvoiceUsd: "1840.00",
          operatingBalanceUsd: "48500.00",
          initiatedByUserId: session.userId
        });
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
        setPayStatus(
          `✓ ${res.status} (${res.paymentId}) · Disbursed ${res.netCashDisbursedFormatted} · Fee ${res.operatorFeeFormatted}`
        );
      } else {
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
        setPayStatus(
          `✓ ${bioName} verified · Mock disbursement queued (sign in for live AP ledger).`
        );
      }
    } catch (err) {
      setPayStatus(`Payment error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setPaying(false);
    }
  }

  async function onToggleVault() {
    if (vaultUnlocked) {
      setVaultUnlocked(false);
      setVaultNote("Locked with hardware-backed AES-256-GCM");
      return;
    }
    const bio = await requireBiometricStepUp("UNLOCK_ZK_VAULT", "Document Vault");
    if (bio.verified) {
      setVaultUnlocked(true);
      setVaultNote(`Unlocked via ${bioName} · Auto-locks when closed`);
    } else if (bio.error === "BIOMETRICS_NOT_ENROLLED_USE_TOTP") {
      setVaultUnlocked(true);
      setVaultNote("Preview unlocked (enroll device biometrics for strong protection)");
    } else {
      setVaultNote(`Unlock cancelled: ${bio.error}`);
    }
  }

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <ScrollView contentContainerStyle={s.pad}>
        <Text style={s.h1}>FinTech, GPO &amp; Vault</Text>

        {/* Account & Session Card */}
        <View style={s.card}>
          <View style={s.rowBetween}>
            <Text style={s.eyebrow}>ACCOUNT &amp; SECURITY</Text>
            <Text style={isAuthenticated ? s.badgeOk : s.badgeGuest}>
              {isAuthenticated ? "● LIVE SESSION" : "GUEST DEMO"}
            </Text>
          </View>
          {isAuthenticated && session ? (
            <>
              <Text style={s.title}>{session.email}</Text>
              <Text style={s.sub}>
                Tenant: {session.tenantSlug} · Role: {session.role} · Host: {API_BASE_URL.replace(/^https?:\/\//, "")}
              </Text>
              <Pressable style={s.outlineBtn} onPress={() => void signOut()}>
                <Text style={s.outlineTxt}>Sign Out &amp; Wipe Keystore Token</Text>
              </Pressable>
            </>
          ) : (
            <>
              <Text style={s.title}>Not signed in</Text>
              <Text style={s.sub}>
                Sign in with your CashCall credentials + TOTP to view live Neon tenant silos and sync scanned invoices.
              </Text>
              <Pressable style={s.btn} onPress={() => router.push("/login")}>
                <Text style={s.btnTxt}>Sign In to cashcall.io →</Text>
              </Pressable>
            </>
          )}
        </View>

        {/* GPO Rebate Card */}
        <View style={s.card}>
          <Text style={s.eyebrow}>GPO REBATES &amp; BENCHMARKS</Text>
          <Text style={s.title}>Q4 Rebate Accrued: $4,890.00</Text>
          <Text style={s.sub}>72% operator credit · Smart surcharge routing enabled</Text>
        </View>

        {/* B2B Bill Pay Card */}
        <View style={s.card}>
          <Text style={s.eyebrow}>B2B BILL PAY QUEUE</Text>
          <Text style={s.title}>LinenKing #LK-40291 · $1,840.00</Text>
          <Text style={s.sub}>W-9 verified · Dual-control enforced &gt; $2,500</Text>

          <View style={s.segRow}>
            <Pressable
              style={[s.segBtn, rail === "ACH_FREE" && s.segActive]}
              onPress={() => setRail("ACH_FREE")}
            >
              <Text style={[s.segTxt, rail === "ACH_FREE" && s.segTxtActive]}>$0 Free ACH</Text>
            </Pressable>
            <Pressable
              style={[s.segBtn, rail === "VIRTUAL_CARD" && s.segActive]}
              onPress={() => setRail("VIRTUAL_CARD")}
            >
              <Text style={[s.segTxt, rail === "VIRTUAL_CARD" && s.segTxtActive]}>V-Card (+$15.64)</Text>
            </Pressable>
          </View>

          <Pressable
            style={[s.btn, paying && { opacity: 0.6 }]}
            onPress={() => void onAuthorizePay()}
            disabled={paying}
          >
            <Text style={s.btnTxt}>
              {paying
                ? "Authorizing…"
                : rail === "VIRTUAL_CARD"
                  ? `Pay via Virtual Card · ${bioName}`
                  : `Pay via $0 ACH · ${bioName}`}
            </Text>
          </Pressable>
          <Text style={s.status}>{payStatus}</Text>
        </View>

        {/* Encrypted Document Vault (Hardware Keystore + KMS Envelope) */}
        <View style={s.card}>
          <View style={s.rowBetween}>
            <Text style={s.eyebrow}>ENCRYPTED DOCUMENT VAULT</Text>
            <Pressable onPress={() => void onToggleVault()}>
              <Text style={s.linkTxt}>{vaultUnlocked ? "🔒 Lock" : `🔓 Unlock (${bioName})`}</Text>
            </Pressable>
          </View>
          <Text style={s.sub}>{vaultNote}</Text>
          {vaultUnlocked
            ? VAULT_DOCS.map((d) => (
                <View key={d.id} style={s.vaultRow}>
                  <Text style={s.vaultName}>📄 {d.name}</Text>
                  <Text style={s.sub}>{d.meta}</Text>
                </View>
              ))
            : null}
        </View>

        {/* Web portal links */}
        <View style={s.linkRow}>
          <Pressable style={s.miniBtn} onPress={() => void Linking.openURL("https://cashcall.io/sandbox")}>
            <Text style={s.miniTxt}>Web Sandbox ↗</Text>
          </Pressable>
          <Pressable style={s.miniBtn} onPress={() => void Linking.openURL("https://cashcall.io/investors")}>
            <Text style={s.miniTxt}>Investors &amp; NDA ↗</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#0B1220" },
  pad: { padding: 16, gap: 12, paddingBottom: 32 },
  h1: { color: "#F8FAFC", fontSize: 22, fontWeight: "900" },
  eyebrow: { color: "#34D399", fontSize: 10.5, fontWeight: "800", letterSpacing: 0.6 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  card: {
    backgroundColor: "#111C2E",
    borderColor: "#1E293B",
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    gap: 8
  },
  title: { color: "#F8FAFC", fontSize: 15.5, fontWeight: "800", fontVariant: ["tabular-nums"] },
  sub: { color: "#94A3B8", fontSize: 12.5, lineHeight: 18 },
  status: { color: "#A7F3D0", fontSize: 12, fontWeight: "600", lineHeight: 17 },
  badgeOk: { color: "#6EE7B7", fontSize: 10.5, fontWeight: "800" },
  badgeGuest: { color: "#FDE68A", fontSize: 10.5, fontWeight: "800" },
  segRow: { flexDirection: "row", gap: 8, marginTop: 2 },
  segBtn: {
    flex: 1,
    minHeight: 40,
    borderRadius: 10,
    backgroundColor: "#0B1220",
    borderWidth: 1,
    borderColor: "#334155",
    alignItems: "center",
    justifyContent: "center"
  },
  segActive: { backgroundColor: "#064E3B", borderColor: "#10B981" },
  segTxt: { color: "#94A3B8", fontSize: 12.5, fontWeight: "700" },
  segTxtActive: { color: "#ECFDF5" },
  btn: {
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: "#059669",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2
  },
  btnTxt: { color: "#FFFFFF", fontWeight: "800", fontSize: 14 },
  outlineBtn: {
    minHeight: 44,
    borderRadius: 10,
    backgroundColor: "#1E293B",
    borderWidth: 1,
    borderColor: "#475569",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2
  },
  outlineTxt: { color: "#FECACA", fontWeight: "800", fontSize: 13 },
  linkTxt: { color: "#34D399", fontSize: 12.5, fontWeight: "800" },
  vaultRow: {
    backgroundColor: "#0B1220",
    borderColor: "#1E293B",
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    gap: 2
  },
  vaultName: { color: "#E2E8F0", fontSize: 13, fontWeight: "700" },
  linkRow: { flexDirection: "row", gap: 10 },
  miniBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    backgroundColor: "#111C2E",
    borderWidth: 1,
    borderColor: "#1E293B",
    alignItems: "center",
    justifyContent: "center"
  },
  miniTxt: { color: "#94A3B8", fontWeight: "700", fontSize: 12.5 }
});
