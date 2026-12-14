import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as ImagePicker from "expo-image-picker";
import * as FileSystem from "expo-file-system";
import * as Haptics from "expo-haptics";
import NetInfo from "@react-native-community/netinfo";
import { router } from "expo-router";
import { useAuth } from "../../src/auth/AuthContext";
import { useResponsiveLayout } from "../../src/layout/useResponsiveLayout";
import {
  deleteQueuedScan,
  listQueuedScans,
  openOfflineScanDb,
  type OfflineScanDisplayRow
} from "../../src/offline/db";
import {
  enqueueCapturedInvoice,
  type OfflineScanDocType,
  type OfflineScanVertical
} from "../../src/offline/scan-queue";
import {
  isNativeMlKitScannerLinked,
  launchMlKitDocumentScanner
} from "../../src/scanner/document-scanner";

const DOC_TYPES: ReadonlyArray<{
  readonly id: OfflineScanDocType;
  readonly label: string;
  readonly vertical: OfflineScanVertical;
}> = [
  { id: "invoice", label: "Vendor Invoice", vertical: "RESTAURANT" },
  { id: "hotel_night_audit", label: "Hotel Night Audit", vertical: "HOTEL" },
  { id: "hotel_utility_bill", label: "Utility / CapEx Bill", vertical: "HOTEL" },
  { id: "ota_statement", label: "OTA / 3PD Statement", vertical: "HOTEL" },
  { id: "z_report", label: "POS Z-Report", vertical: "RESTAURANT" }
];

function makeBatchId(): string {
  return `scan_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

async function persistToAppStorage(sourceUri: string, batchId: string): Promise<string> {
  const dir = `${FileSystem.documentDirectory ?? FileSystem.cacheDirectory ?? ""}scans/`;
  const info = await FileSystem.getInfoAsync(dir);
  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
  }
  const dest = `${dir}${batchId}.jpg`;
  await FileSystem.copyAsync({ from: sourceUri, to: dest });
  return dest;
}

export default function ScanScreen() {
  const { session, isAuthenticated } = useAuth();
  const layout = useResponsiveLayout();
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView | null>(null);

  const [docType, setDocType] = useState<OfflineScanDocType>("invoice");
  const [scannerEngine, setScannerEngine] = useState<
    "mlkit_doc_scanner" | "camerax" | "gallery"
  >("camerax");
  const [torchOn, setTorchOn] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [pages, setPages] = useState<string[]>([]);
  const [queue, setQueue] = useState<OfflineScanDisplayRow[]>([]);
  const [banner, setBanner] = useState<string | null>(null);

  const activeDocMeta = DOC_TYPES.find((d) => d.id === docType) ?? DOC_TYPES[0]!;
  const mlKitReady = isNativeMlKitScannerLinked();

  const refreshQueue = useCallback(async () => {
    try {
      const db = await openOfflineScanDb();
      const rows = await listQueuedScans(db);
      setQueue(rows);
    } catch (err) {
      setBanner(`Local encrypted queue unavailable: ${String(err)}`);
    }
  }, []);

  useEffect(() => {
    void refreshQueue();
    const unsub = NetInfo.addEventListener((state) => {
      const online = Boolean(state.isConnected) && state.isInternetReachable !== false;
      setIsOnline(online);
    });
    return () => unsub();
  }, [refreshQueue]);

  async function handleMlKitScan() {
    setBanner(null);
    try {
      const res = await launchMlKitDocumentScanner(12 - pages.length);
      if (res.pages.length > 0) {
        setScannerEngine("mlkit_doc_scanner");
        setPages((prev) => [...prev, ...res.pages].slice(0, 12));
      }
      setBanner(res.message);
    } catch (err) {
      setBanner(`ML Kit scanner error: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async function handleCapturePage() {
    if (!cameraRef.current || capturing || pages.length >= 12) return;
    setCapturing(true);
    setBanner(null);
    try {
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.78,
        skipProcessing: false
      });
      if (photo?.uri) {
        await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
        setScannerEngine("camerax");
        setPages((prev) => [...prev, photo.uri]);
      }
    } catch (err) {
      setBanner(`Camera capture failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setCapturing(false);
    }
  }

  async function handlePickFromGallery() {
    if (pages.length >= 12) return;
    setBanner(null);
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsMultipleSelection: true,
      selectionLimit: 12 - pages.length,
      quality: 0.8
    });
    if (!res.canceled && res.assets.length > 0) {
      setScannerEngine("gallery");
      const uris = res.assets.map((a) => a.uri);
      setPages((prev) => [...prev, ...uris].slice(0, 12));
    }
  }

  /**
   * Persists the captured pages into the encrypted SQLCipher local queue with
   * SHA-256 deduplication. Never fabricates line-item dollar figures on-device:
   * captured batches await verified server-side OCR + arithmetic verification.
   */
  async function handleQueueBatch() {
    if (pages.length === 0) return;
    setBanner(null);
    try {
      const batchId = makeBatchId();
      const firstUri = pages[0];
      if (!firstUri) return;
      const savedUri = await persistToAppStorage(firstUri, batchId);
      const db = await openOfflineScanDb();
      const orgId = session?.tenantSlug ?? "local-device";
      const locationId = session?.locations[0] ?? "unassigned";

      const result = await enqueueCapturedInvoice({
        batchId,
        orgId,
        locationId,
        vertical: activeDocMeta.vertical,
        docType,
        scannerEngine,
        localFileUri: savedUri,
        pageCount: pages.length,
        db
      });

      if (!result.queued) {
        setBanner(
          result.reason === "LOCAL_DUPLICATE"
            ? "Duplicate blocked locally — identical SHA-256 already queued."
            : "Invalid capture batch."
        );
        return;
      }

      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      setPages([]);
      await refreshQueue();
      setBanner(
        `✓ Saved to encrypted SQLCipher queue (${result.sha256.slice(0, 12)}…) for verified server OCR & arithmetic check.`
      );
    } catch (err) {
      setBanner(`Queue save failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async function handleRemoveRow(row: OfflineScanDisplayRow) {
    const db = await openOfflineScanDb();
    await deleteQueuedScan(db, row.id);
    await FileSystem.deleteAsync(row.merged_file_uri, { idempotent: true }).catch(() => undefined);
    await refreshQueue();
  }

  const cameraPane = (
    <View style={[s.col, layout.isTablet && { flex: 55 }]}>
      <View style={s.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={s.h1}>Document Scanner</Text>
          <Text style={s.sub}>
            CameraX + ML Kit offline capture · SHA-256 local dedup · SQLCipher encrypted
          </Text>
        </View>
        <View style={[s.netPill, isOnline ? s.netOk : s.netOff]}>
          <Text style={s.netTxt}>{isOnline ? "● ONLINE" : "● OFFLINE"}</Text>
        </View>
      </View>

      {/* Dual-vertical document type chips */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chipRow}>
        {DOC_TYPES.map((d) => (
          <Pressable
            key={d.id}
            style={[s.chip, docType === d.id && s.chipActive]}
            onPress={() => setDocType(d.id)}
          >
            <Text style={[s.chipTxt, docType === d.id && s.chipTxtActive]}>
              [{d.vertical === "HOTEL" ? "HOTEL" : "REST"}] {d.label}
            </Text>
          </Pressable>
        ))}
      </ScrollView>

      {/* ML Kit Auto-Crop Trigger */}
      <Pressable style={s.mlkitBtn} onPress={() => void handleMlKitScan()}>
        <Text style={s.mlkitBtnTxt}>
          {mlKitReady
            ? "✨ Launch ML Kit Auto-Crop Document Scanner (Offline)"
            : "✨ ML Kit Document Scanner (CameraX Active in Preview)"}
        </Text>
      </Pressable>

      {/* Live CameraX Viewfinder */}
      <View style={s.camFrame}>
        {!permission ? (
          <View style={s.camCenter}>
            <ActivityIndicator color="#34D399" />
          </View>
        ) : !permission.granted ? (
          <View style={s.camCenter}>
            <Text style={s.camPromptTitle}>Camera Permission Needed</Text>
            <Text style={s.camPromptSub}>
              Capture vendor invoices, hotel night-audit reports, utility bills, or Z-reports —
              even offline in walk-in coolers or back offices.
            </Text>
            <Pressable style={s.permBtn} onPress={() => void requestPermission()}>
              <Text style={s.permBtnTxt}>Enable Camera</Text>
            </Pressable>
          </View>
        ) : (
          <CameraView
            ref={cameraRef}
            style={s.camera}
            facing="back"
            enableTorch={torchOn}
          >
            <View style={s.overlayTop}>
              <Text style={s.overlayBadge}>
                {pages.length > 0
                  ? `${pages.length} PAGE${pages.length > 1 ? "S" : ""} · ${activeDocMeta.label.toUpperCase()}`
                  : `ALIGN ${activeDocMeta.label.toUpperCase()}`}
              </Text>
              <Pressable
                style={[s.torchBtn, torchOn && s.torchOn]}
                onPress={() => setTorchOn((v) => !v)}
              >
                <Text style={s.torchTxt}>{torchOn ? "🔦 ON" : "🔦 Torch"}</Text>
              </Pressable>
            </View>
            <View style={s.reticle} pointerEvents="none" />
            <View style={s.overlayBottom}>
              <Pressable style={s.sideBtn} onPress={() => void handlePickFromGallery()}>
                <Text style={s.sideBtnTxt}>Gallery</Text>
              </Pressable>
              <Pressable
                style={[s.shutter, capturing && { opacity: 0.5 }]}
                onPress={() => void handleCapturePage()}
                disabled={capturing}
                accessibilityLabel="Capture document page"
              >
                <View style={s.shutterInner} />
              </Pressable>
              <Pressable
                style={[s.sideBtn, pages.length === 0 && { opacity: 0.4 }]}
                disabled={pages.length === 0}
                onPress={() => setPages([])}
              >
                <Text style={s.sideBtnTxt}>Clear</Text>
              </Pressable>
            </View>
          </CameraView>
        )}
      </View>
    </View>
  );

  const queuePane = (
    <View style={[s.col, layout.isTablet && { flex: 45 }]}>
      {pages.length > 0 ? (
        <View style={s.card}>
          <Text style={s.cardTitle}>
            Captured Batch ({pages.length} / 12 pages · {activeDocMeta.label})
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.thumbRow}>
            {pages.map((uri, i) => (
              <View key={`${uri}-${i}`} style={s.thumbWrap}>
                <Image source={{ uri }} style={s.thumb} />
                <Text style={s.thumbBadge}>P{i + 1}</Text>
              </View>
            ))}
          </ScrollView>
          <Pressable style={s.primaryBtn} onPress={() => void handleQueueBatch()}>
            <Text style={s.primaryTxt}>Save to Encrypted Offline Queue ({pages.length}p)</Text>
          </Pressable>
        </View>
      ) : null}

      {banner ? (
        <View style={s.banner}>
          <Text style={s.bannerTxt}>{banner}</Text>
        </View>
      ) : null}

      <View style={s.card}>
        <Text style={s.cardTitle}>Arithmetic Verification Policy</Text>
        <Text style={s.sub}>
          No scanned invoice or night audit reaches your P&amp;L until server OCR verifies line-by-line
          quantity × unit price and printed total reconciliation. Unverified or low-confidence scans
          route strictly to Human-in-the-Loop review.
        </Text>
      </View>

      <View style={s.queueHeader}>
        <Text style={s.sectionLbl}>ENCRYPTED OFFLINE QUEUE ({queue.length})</Text>
        {!isAuthenticated ? (
          <Pressable onPress={() => router.push("/login")}>
            <Text style={s.linkTxt}>Sign in to upload →</Text>
          </Pressable>
        ) : null}
      </View>

      {queue.length === 0 ? (
        <View style={s.emptyCard}>
          <Text style={s.sub}>
            No queued captures yet. Snap a delivery invoice, hotel night-audit sheet, or utility bill
            with CameraX / ML Kit.
          </Text>
        </View>
      ) : (
        queue.map((row) => (
          <View key={row.id} style={s.qRow}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={s.qTitle}>
                [{row.vertical}] {row.doc_type} · {row.page_count}p · {(row.file_bytes / 1024).toFixed(0)} KB
              </Text>
              <Text style={s.qMeta}>
                {row.scanner_engine} · SHA {row.file_sha256_hex.slice(0, 12)}…
              </Text>
              {row.last_error ? <Text style={s.qErr}>{row.last_error}</Text> : null}
            </View>
            <View style={s.qRight}>
              <Text
                style={[
                  s.statePill,
                  row.state === "OCR_PROCESSING" || row.state === "AUTO_VERIFIED"
                    ? s.stateOk
                    : row.state === "DUPLICATE_409" || row.state === "FAILED_PERM"
                      ? s.stateErr
                      : s.stateWait
                ]}
              >
                {row.state}
              </Text>
              <Pressable onPress={() => void handleRemoveRow(row)} hitSlop={8}>
                <Text style={s.delTxt}>Remove</Text>
              </Pressable>
            </View>
          </View>
        ))
      )}
    </View>
  );

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <ScrollView
        contentContainerStyle={[
          s.pad,
          { padding: layout.contentPadding, maxWidth: layout.maxContentWidth, alignSelf: "center", width: "100%" }
        ]}
      >
        {layout.isTablet ? (
          <View style={s.tabletSplit}>
            {cameraPane}
            {queuePane}
          </View>
        ) : (
          <>
            {cameraPane}
            {queuePane}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#0B1220" },
  pad: { gap: 12, paddingBottom: 32 },
  tabletSplit: { flexDirection: "row", gap: 18, alignItems: "flex-start" },
  col: { gap: 12 },
  headerRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  h1: { color: "#F8FAFC", fontSize: 21, fontWeight: "900" },
  sub: { color: "#94A3B8", fontSize: 12.5, lineHeight: 18 },
  netPill: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 99, borderWidth: 1 },
  netOk: { backgroundColor: "#064E3B", borderColor: "#10B981" },
  netOff: { backgroundColor: "#451A03", borderColor: "#F59E0B" },
  netTxt: { color: "#F8FAFC", fontSize: 10.5, fontWeight: "800" },
  chipRow: { gap: 8 },
  chip: {
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: 99,
    backgroundColor: "#111C2E",
    borderWidth: 1,
    borderColor: "#1E293B",
    justifyContent: "center"
  },
  chipActive: { backgroundColor: "#064E3B", borderColor: "#10B981" },
  chipTxt: { color: "#94A3B8", fontSize: 12, fontWeight: "700" },
  chipTxtActive: { color: "#ECFDF5" },
  mlkitBtn: {
    minHeight: 46,
    borderRadius: 12,
    backgroundColor: "#1E293B",
    borderColor: "#34D399",
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12
  },
  mlkitBtnTxt: { color: "#34D399", fontWeight: "800", fontSize: 12.5 },
  camFrame: {
    height: 360,
    borderRadius: 18,
    overflow: "hidden",
    backgroundColor: "#020617",
    borderWidth: 1,
    borderColor: "#1E293B"
  },
  camera: { flex: 1, justifyContent: "space-between", padding: 12 },
  camCenter: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 12 },
  camPromptTitle: { color: "#F8FAFC", fontSize: 18, fontWeight: "800", textAlign: "center" },
  camPromptSub: { color: "#94A3B8", fontSize: 13, textAlign: "center", lineHeight: 19 },
  permBtn: {
    minHeight: 48,
    paddingHorizontal: 20,
    borderRadius: 12,
    backgroundColor: "#059669",
    alignItems: "center",
    justifyContent: "center"
  },
  permBtnTxt: { color: "#FFFFFF", fontWeight: "800", fontSize: 14 },
  overlayTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  overlayBadge: {
    color: "#ECFDF5",
    backgroundColor: "rgba(2,6,23,0.72)",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    fontSize: 10.5,
    fontWeight: "800"
  },
  torchBtn: {
    backgroundColor: "rgba(2,6,23,0.72)",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: "#334155"
  },
  torchOn: { backgroundColor: "#78350F", borderColor: "#FBBF24" },
  torchTxt: { color: "#F8FAFC", fontSize: 12, fontWeight: "700" },
  reticle: {
    flex: 1,
    marginVertical: 14,
    marginHorizontal: 12,
    borderWidth: 2,
    borderColor: "rgba(52,211,153,0.75)",
    borderStyle: "dashed",
    borderRadius: 12
  },
  overlayBottom: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12
  },
  sideBtn: {
    minWidth: 74,
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: "rgba(2,6,23,0.78)",
    borderWidth: 1,
    borderColor: "#334155",
    alignItems: "center",
    justifyContent: "center"
  },
  sideBtnTxt: { color: "#F8FAFC", fontSize: 12.5, fontWeight: "700" },
  shutter: {
    width: 68,
    height: 68,
    borderRadius: 34,
    borderWidth: 4,
    borderColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center"
  },
  shutterInner: { width: 52, height: 52, borderRadius: 26, backgroundColor: "#10B981" },
  card: {
    backgroundColor: "#111C2E",
    borderColor: "#1E293B",
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    gap: 10
  },
  cardTitle: { color: "#F8FAFC", fontSize: 14.5, fontWeight: "800" },
  thumbRow: { gap: 8 },
  thumbWrap: { position: "relative" },
  thumb: { width: 64, height: 84, borderRadius: 8, backgroundColor: "#020617" },
  thumbBadge: {
    position: "absolute",
    bottom: 4,
    right: 4,
    backgroundColor: "rgba(2,6,23,0.85)",
    color: "#34D399",
    fontSize: 10,
    fontWeight: "800",
    paddingHorizontal: 4,
    borderRadius: 4
  },
  primaryBtn: {
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: "#059669",
    alignItems: "center",
    justifyContent: "center"
  },
  primaryTxt: { color: "#FFFFFF", fontWeight: "800", fontSize: 14 },
  banner: {
    backgroundColor: "#064E3B",
    borderColor: "#10B981",
    borderWidth: 1,
    borderRadius: 12,
    padding: 12
  },
  bannerTxt: { color: "#ECFDF5", fontSize: 12.5, fontWeight: "700", lineHeight: 18 },
  queueHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 4
  },
  sectionLbl: { color: "#94A3B8", fontSize: 11, fontWeight: "800", letterSpacing: 0.6 },
  linkTxt: { color: "#34D399", fontSize: 12.5, fontWeight: "800" },
  emptyCard: {
    backgroundColor: "#111C2E",
    borderColor: "#1E293B",
    borderWidth: 1,
    borderRadius: 12,
    padding: 14
  },
  qRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#111C2E",
    borderColor: "#1E293B",
    borderWidth: 1,
    borderRadius: 12,
    padding: 12
  },
  qTitle: { color: "#F8FAFC", fontSize: 13.5, fontWeight: "800" },
  qMeta: { color: "#94A3B8", fontSize: 11.5, fontVariant: ["tabular-nums"] },
  qErr: { color: "#FCA5A5", fontSize: 11 },
  qRight: { alignItems: "flex-end", gap: 6 },
  statePill: {
    fontSize: 9.5,
    fontWeight: "800",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 99,
    overflow: "hidden"
  },
  stateOk: { backgroundColor: "#064E3B", color: "#6EE7B7" },
  stateErr: { backgroundColor: "#450A0A", color: "#FCA5A5" },
  stateWait: { backgroundColor: "#451A03", color: "#FDE68A" },
  delTxt: { color: "#94A3B8", fontSize: 11, fontWeight: "700" }
});
