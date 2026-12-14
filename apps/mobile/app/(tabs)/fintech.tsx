import React, { useState } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import {
  biometricLabel,
  requireBiometricStepUp
} from "../../src/security/biometric-gate";
import { API_BASE_URL, fetchCpaOverview } from "../../src/api/client";
import { useAuth } from "../../src/auth/AuthContext";
import { useResponsiveLayout } from "../../src/layout/useResponsiveLayout";

const LOCAL_SAMPLE_VAULT_DOCS = [
  { id: "v1", name: "Property Lease & Franchise Agreement (Sample)", meta: "Hardware Keystore · Encrypted local cache" },
  { id: "v2", name: "General Liability COI (Sample)", meta: "Hardware Keystore · Encrypted local cache" },
  { id: "v3", name: "State Health / Fire Inspection Permit (Sample)", meta: "Hardware Keystore · Encrypted local cache" }
] as const;

export default function MoreAndVaultScreen() {
  const {
    session,
    isAuthenticated,
    biometricLockEnabled,
    signOut,
    toggleBiometricLock
  } = useAuth();
  const layout = useResponsiveLayout();
  const [vaultUnlocked, setVaultUnlocked] = useState(false);
  const [vaultNote, setVaultNote] = useState(
    "Protected by hardware keystore + server-side KMS envelope encryption"
  );
  const [lockFeedback, setLockFeedback] = useState<string | null>(null);

  const bioName = biometricLabel();

  const cpaQuery = useQuery({
    queryKey: ["mobile-cpa-overview", session?.tenantSlug],
    queryFn: fetchCpaOverview,
    enabled:
      isAuthenticated &&
      Boolean(
        session &&
          ["OWNER", "CPA_ADVISOR", "CPA_READONLY", "LENDER_VIEWER", "MULTI_UNIT_DIRECTOR"].includes(
            session.role
          )
      )
  });

  async function onToggleSessionLock() {
    setLockFeedback(null);
    const res = await toggleBiometricLock(!biometricLockEnabled);
    if (res.ok) {
      setLockFeedback(
        !biometricLockEnabled
          ? `✓ ${bioName} app unlock enabled for stored Keystore session.`
          : "Biometric app unlock disabled."
      );
    } else {
      setLockFeedback(`Unable to toggle ${bioName}: ${res.error ?? "not enrolled"}`);
    }
  }

  async function onToggleVault() {
    if (vaultUnlocked) {
      setVaultUnlocked(false);
      setVaultNote("Locked with hardware keystore protection");
      return;
    }
    const bio = await requireBiometricStepUp("UNLOCK_LOCAL_VAULT", "Local Document Cache");
    if (bio.verified) {
      setVaultUnlocked(true);
      setVaultNote(`Unlocked via ${bioName} · Auto-locks when closed`);
    } else if (bio.error === "BIOMETRICS_NOT_ENROLLED_USE_TOTP" && !isAuthenticated) {
      setVaultUnlocked(true);
      setVaultNote("Sample cache preview unlocked (enroll device biometrics for hardware lock)");
    } else {
      setVaultNote(`Unlock blocked: ${bio.error}`);
    }
  }

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <ScrollView
        contentContainerStyle={[
          s.pad,
          { padding: layout.contentPadding, maxWidth: layout.maxContentWidth, alignSelf: "center", width: "100%" }
        ]}
      >
        <Text style={s.h1}>Security, CPA &amp; Vault</Text>

        <View style={layout.isTablet ? s.gridTwo : s.stack}>
          {/* Account & Hardware Keystore Card */}
          <View style={[s.card, layout.isTablet && s.gridCard]}>
            <View style={s.rowBetween}>
              <Text style={s.eyebrow}>ACCOUNT &amp; HARDWARE KEYSTORE</Text>
              <Text style={isAuthenticated ? s.badgeOk : s.badgeGuest}>
                {isAuthenticated ? "● LIVE SESSION" : "SAMPLE MODE"}
              </Text>
            </View>
            {isAuthenticated && session ? (
              <>
                <Text style={s.title}>{session.email}</Text>
                <Text style={s.sub}>
                  Tenant: {session.tenantSlug} · Role: {session.role} · Host:{" "}
                  {API_BASE_URL.replace(/^https?:\/\//, "")}
                </Text>
                <Pressable style={s.btn} onPress={() => void onToggleSessionLock()}>
                  <Text style={s.btnTxt}>
                    {biometricLockEnabled
                      ? `✓ ${bioName} App Lock: ON (Tap to Disable)`
                      : `Enable ${bioName} App Lock`}
                  </Text>
                </Pressable>
                {lockFeedback ? <Text style={s.status}>{lockFeedback}</Text> : null}
                <Pressable style={s.outlineBtn} onPress={() => void signOut()}>
                  <Text style={s.outlineTxt}>Sign Out &amp; Wipe Keystore Token</Text>
                </Pressable>
              </>
            ) : (
              <>
                <Text style={s.title}>Not signed in</Text>
                <Text style={s.sub}>
                  Sign in with your CashCall credentials + TOTP to access isolated Neon tenant
                  silos, Hotel &amp; Restaurant KPIs, and CPA exports.
                </Text>
                <Pressable style={s.btn} onPress={() => router.push("/login")}>
                  <Text style={s.btnTxt}>Sign In to cashcall.io →</Text>
                </Pressable>
              </>
            )}
          </View>

          {/* Local Encrypted Document Vault */}
          <View style={[s.card, layout.isTablet && s.gridCard]}>
            <View style={s.rowBetween}>
              <Text style={s.eyebrow}>ENCRYPTED DOCUMENT VAULT</Text>
              <Pressable onPress={() => void onToggleVault()}>
                <Text style={s.linkTxt}>
                  {vaultUnlocked ? "🔒 Lock" : `🔓 Unlock (${bioName})`}
                </Text>
              </Pressable>
            </View>
            <Text style={s.sub}>{vaultNote}</Text>
            {vaultUnlocked
              ? LOCAL_SAMPLE_VAULT_DOCS.map((d) => (
                  <View key={d.id} style={s.vaultRow}>
                    <Text style={s.vaultName}>📄 {d.name}</Text>
                    <Text style={s.sub}>{d.meta}</Text>
                  </View>
                ))
              : null}
          </View>

          {/* CPA & Lender Closed Periods (Live Read-Only Summary) */}
          <View style={[s.card, layout.isTablet && s.gridCard]}>
            <Text style={s.eyebrow}>CPA &amp; LENDER PERIOD CLOSE</Text>
            {isAuthenticated && cpaQuery.data ? (
              <>
                <Text style={s.title}>
                  {cpaQuery.data.closedPeriods.length} Closed Accounting Period
                  {cpaQuery.data.closedPeriods.length === 1 ? "" : "s"}
                </Text>
                <Text style={s.sub}>
                  Role: {cpaQuery.data.role}{" "}
                  {cpaQuery.data.readOnly ? "(Strictly Read-Only)" : "(Audit Access)"} · OpEx vs.
                  CapEx/PIP separated with SHA-256 ledger hashes.
                </Text>
                {cpaQuery.data.closedPeriods.slice(0, 3).map((p) => (
                  <View key={p.id} style={s.vaultRow}>
                    <Text style={s.vaultName}>
                      [{p.vertical}] {p.periodStart} → {p.periodEnd} ({p.status})
                    </Text>
                    <Text style={s.sub}>
                      Rev {p.revenueFormatted} · OpEx {p.opexFormatted} · PIP {p.capexPipFormatted}
                    </Text>
                  </View>
                ))}
              </>
            ) : (
              <Text style={s.sub}>
                Sign in with an Owner, CPA, or Lender role to inspect closed monthly lender P&amp;Ls
                and SHA-256 control hashes.
              </Text>
            )}
            <Pressable
              style={s.miniBtn}
              onPress={() => void Linking.openURL(`${API_BASE_URL}/dashboard/cpa`)}
            >
              <Text style={s.linkTxt}>Open Full CPA &amp; Tax CSV Portal ↗</Text>
            </Pressable>
          </View>

          {/* Honest FinTech Hooks-Only Roadmap Card (Zero Live Money Movement) */}
          <View style={[s.card, layout.isTablet && s.gridCard]}>
            <View style={s.rowBetween}>
              <Text style={s.eyebrow}>FINTECH MODULES</Text>
              <Text style={s.badgeGuest}>ROADMAP · HOOKS ONLY</Text>
            </View>
            <Text style={s.title}>Bill Pay, GPO Rebates &amp; PIP Financing</Text>
            <Text style={s.sub}>
              CashCall v2 maintains vendor W-9 metadata, invoice payable status, double-entry
              ledgers, and explicit opt-in consent hooks. Live ACH/virtual-card disbursement, GPO
              rebate payouts, and working-capital/PIP financing are roadmap modules pending licensed
              partner integration — no money moves from this app today.
            </Text>
          </View>
        </View>

        <View style={s.linkRow}>
          <Pressable
            style={s.miniBtn}
            onPress={() => void Linking.openURL(`${API_BASE_URL}/sandbox`)}
          >
            <Text style={s.miniTxt}>Web Sandbox ↗</Text>
          </Pressable>
          <Pressable
            style={s.miniBtn}
            onPress={() => void Linking.openURL(`${API_BASE_URL}/security`)}
          >
            <Text style={s.miniTxt}>Security &amp; RLS ↗</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#0B1220" },
  pad: { gap: 12, paddingBottom: 32 },
  h1: { color: "#F8FAFC", fontSize: 22, fontWeight: "900" },
  eyebrow: { color: "#34D399", fontSize: 10.5, fontWeight: "800", letterSpacing: 0.6 },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  stack: { gap: 12 },
  gridTwo: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  gridCard: { width: "48.5%" },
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
  btn: {
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: "#059669",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
    paddingHorizontal: 12
  },
  btnTxt: { color: "#FFFFFF", fontWeight: "800", fontSize: 13.5 },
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
    justifyContent: "center",
    paddingHorizontal: 10
  },
  miniTxt: { color: "#94A3B8", fontWeight: "700", fontSize: 12.5 }
});
