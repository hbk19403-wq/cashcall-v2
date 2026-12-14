import * as Crypto from "expo-crypto";
import * as FileSystem from "expo-file-system";
import NetInfo from "@react-native-community/netinfo";
import {
  computeNextRetryMs,
  enqueueCapturedDocumentCore,
  flushOfflineScanQueueCore,
  OFFLINE_SCAN_SCHEMA_SQL,
  type OfflineScanDocType,
  type OfflineScanRow,
  type OfflineScanVertical,
  type SqlDbAdapter
} from "./scan-queue-core";

export {
  computeNextRetryMs,
  OFFLINE_SCAN_SCHEMA_SQL,
  type OfflineScanDocType,
  type OfflineScanRow,
  type OfflineScanVertical,
  type SqlDbAdapter
};

export async function enqueueCapturedInvoice(params: {
  batchId: string;
  orgId: string;
  locationId: string;
  vertical?: OfflineScanVertical;
  docType: OfflineScanDocType;
  scannerEngine?: "mlkit_doc_scanner" | "camerax" | "gallery";
  localFileUri: string;
  pageCount: number;
  db: SqlDbAdapter;
}): Promise<
  | { readonly queued: true; readonly sha256: string }
  | { readonly queued: false; readonly reason: "LOCAL_DUPLICATE" | "INVALID_BATCH" }
> {
  const b64 = await FileSystem.readAsStringAsync(params.localFileUri, {
    encoding: FileSystem.EncodingType.Base64
  });
  const sha256Hex = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, b64);
  const info = await FileSystem.getInfoAsync(params.localFileUri);
  const fileBytes = info.exists && "size" in info ? info.size : 0;

  return enqueueCapturedDocumentCore({
    batchId: params.batchId,
    orgId: params.orgId,
    locationId: params.locationId,
    vertical: params.vertical ?? "RESTAURANT",
    docType: params.docType,
    scannerEngine: params.scannerEngine ?? "camerax",
    localFileUri: params.localFileUri,
    pageCount: params.pageCount,
    sha256Hex,
    fileBytes,
    db: params.db
  });
}

export async function flushOfflineScanQueue(
  db: SqlDbAdapter,
  uploader: (row: OfflineScanRow) => Promise<{ ok: boolean; status: number; invoiceId?: string }>
): Promise<number> {
  const net = await NetInfo.fetch();
  const isOnline = Boolean(net.isConnected) && net.isInternetReachable !== false;
  return flushOfflineScanQueueCore({ db, isOnline, uploader });
}
