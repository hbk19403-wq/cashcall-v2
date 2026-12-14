import { NativeModules, Platform } from "react-native";

export interface DocumentScanResult {
  readonly engine: "mlkit_doc_scanner" | "camerax_fallback";
  readonly pages: readonly string[];
  readonly message: string;
}

interface NativeMlKitScannerModule {
  scanDocument(options: {
    pageLimit: number;
    galleryImportAllowed: boolean;
    scannerMode: "FULL" | "BASE_WITH_FILTER";
  }): Promise<{ pages?: string[] }>;
}

/**
 * CashCall v2.0 — Android ML Kit Document Scanner + CameraX Native Bridge
 *
 * When running inside an EAS `.aab` / `.apk` build compiled with
 * `plugins/withCameraXAndMlKit.js`, invokes Google Play Services ML Kit
 * Document Scanner (auto edge detection, perspective deskew, shadow cleanup)
 * completely offline on-device. When running in Expo Go or iOS without the
 * native ML Kit module linked, falls back cleanly to the built-in CameraX
 * multi-page viewfinder.
 */
export function isNativeMlKitScannerLinked(): boolean {
  if (Platform.OS !== "android") return false;
  const mod = NativeModules.CashCallMlKitScanner as NativeMlKitScannerModule | undefined;
  return Boolean(mod && typeof mod.scanDocument === "function");
}

export async function launchMlKitDocumentScanner(
  maxPages = 12
): Promise<DocumentScanResult> {
  const mod = NativeModules.CashCallMlKitScanner as NativeMlKitScannerModule | undefined;
  if (Platform.OS === "android" && mod && typeof mod.scanDocument === "function") {
    const res = await mod.scanDocument({
      pageLimit: Math.min(12, Math.max(1, maxPages)),
      galleryImportAllowed: true,
      scannerMode: "FULL"
    });
    const pages = Array.isArray(res?.pages) ? res.pages.filter((p) => typeof p === "string") : [];
    return {
      engine: "mlkit_doc_scanner",
      pages,
      message:
        pages.length > 0
          ? `ML Kit deskewed ${pages.length} page${pages.length > 1 ? "s" : ""} offline.`
          : "ML Kit scan cancelled."
    };
  }

  return {
    engine: "camerax_fallback",
    pages: [],
    message:
      Platform.OS === "android"
        ? "Using CameraX batch viewfinder (ML Kit Document Scanner activates in signed EAS .aab builds)."
        : "Using iOS multi-page document viewfinder."
  };
}
