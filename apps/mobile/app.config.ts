import type { ExpoConfig } from "expo/config";

const config: ExpoConfig = {
  name: "CashCall",
  slug: "cashcall-mobile",
  version: "1.0.0",
  orientation: "portrait",
  scheme: "cashcall",
  userInterfaceStyle: "automatic",
  newArchEnabled: true,
  splash: {
    backgroundColor: "#0B1220",
    resizeMode: "contain"
  },
  ios: {
    bundleIdentifier: "io.cashcall.app",
    supportsTablet: true,
    associatedDomains: [
      "applinks:cashcall.io",
      "applinks:portal.hbk-usa.net"
    ],
    infoPlist: {
      NSCameraUsageDescription:
        "CashCall uses your camera to scan Sysco, US Foods, and Restaurant Depot invoices or Z-reports — even offline in walk-in coolers.",
      NSFaceIDUsageDescription:
        "CashCall uses Face ID to authorize B2B vendor Bill Pay disbursements and unlock your Zero-Knowledge Document Vault."
    }
  },
  android: {
    package: "io.cashcall.app",
    adaptiveIcon: {
      backgroundColor: "#059669"
    },
    permissions: [
      "android.permission.CAMERA",
      "android.permission.USE_BIOMETRIC",
      "android.permission.USE_FINGERPRINT"
    ],
    intentFilters: [
      {
        action: "VIEW",
        autoVerify: true,
        data: [
          { scheme: "https", host: "cashcall.io", pathPrefix: "/dashboard" },
          { scheme: "https", host: "cashcall.io", pathPrefix: "/invoices" },
          { scheme: "https", host: "cashcall.io", pathPrefix: "/dispute" },
          { scheme: "https", host: "cashcall.io", pathPrefix: "/sandbox" },
          { scheme: "https", host: "portal.hbk-usa.net", pathPrefix: "/" }
        ],
        category: ["BROWSABLE", "DEFAULT"]
      }
    ]
  },
  plugins: [
    "expo-router",
    "expo-secure-store",
    "expo-local-authentication",
    "expo-notifications",
    ["expo-sqlite", { useSQLCipher: true }]
  ],
  extra: {
    apiBaseUrl: process.env.EXPO_PUBLIC_API_BASE_URL ?? "https://cashcall.io"
  }
};

export default config;
