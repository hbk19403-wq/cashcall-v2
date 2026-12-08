const useSqlCipher = process.env.EXPO_USE_SQLCIPHER !== "false";

/** @type {import('expo/config').ExpoConfig} */
module.exports = {
  name: "CashCall",
  slug: "cashcall-mobile",
  owner: "cashcall.io",
  version: "1.0.2",
  orientation: "portrait",
  scheme: "cashcall",
  userInterfaceStyle: "dark",
  icon: "./assets/icon.png",
  splash: {
    image: "./assets/splash-icon.png",
    backgroundColor: "#0B1220",
    resizeMode: "contain"
  },
  ios: {
    bundleIdentifier: "io.cashcall.app",
    supportsTablet: true,
    associatedDomains: ["applinks:cashcall.io", "applinks:portal.hbk-usa.net"],
    infoPlist: {
      NSCameraUsageDescription:
        "CashCall uses your camera to scan Sysco, US Foods, and Restaurant Depot invoices or Z-reports — even offline in walk-in coolers.",
      NSPhotoLibraryUsageDescription:
        "CashCall lets you import vendor invoice photos received via WhatsApp or email.",
      NSFaceIDUsageDescription:
        "CashCall uses Face ID to authorize B2B vendor Bill Pay disbursements and unlock your Zero-Knowledge Document Vault."
    }
  },
  android: {
    package: "io.cashcall.app",
    versionCode: 3,
    adaptiveIcon: {
      foregroundImage: "./assets/adaptive-icon.png",
      backgroundColor: "#064E3B"
    },
    permissions: [
      "android.permission.CAMERA",
      "android.permission.USE_BIOMETRIC",
      "android.permission.USE_FINGERPRINT",
      "android.permission.INTERNET",
      "android.permission.ACCESS_NETWORK_STATE"
    ],
    intentFilters: [
      {
        action: "VIEW",
        autoVerify: true,
        data: [
          { scheme: "https", host: "cashcall.io", pathPrefix: "/dashboard" },
          { scheme: "https", host: "cashcall.io", pathPrefix: "/invoices" },
          { scheme: "https", host: "cashcall.io", pathPrefix: "/dispute" },
          { scheme: "https", host: "cashcall.io", pathPrefix: "/labor" },
          { scheme: "https", host: "cashcall.io", pathPrefix: "/sandbox" },
          { scheme: "https", host: "cashcall.io", pathPrefix: "/audit-free" }
        ],
        category: ["BROWSABLE", "DEFAULT"]
      }
    ]
  },
  plugins: [
    "expo-router",
    "expo-asset",
    "expo-font",
    [
      "expo-build-properties",
      {
        android: {
          compileSdkVersion: 35,
          targetSdkVersion: 35,
          minSdkVersion: 24
        }
      }
    ],
    [
      "expo-camera",
      {
        cameraPermission:
          "Allow CashCall to capture broadliner invoices and Z-reports at receiving doors."
      }
    ],
    [
      "expo-image-picker",
      {
        photosPermission:
          "Allow CashCall to import vendor invoice images from your gallery."
      }
    ],
    "expo-secure-store",
    [
      "expo-local-authentication",
      {
        faceIDPermission:
          "Allow CashCall to authorize Bill Pay disbursements and unlock your Document Vault."
      }
    ],
    ["expo-sqlite", { useSQLCipher: useSqlCipher }]
  ],
  extra: {
    apiBaseUrl: process.env.EXPO_PUBLIC_API_BASE_URL ?? "https://cashcall.io",
    eas: {
      projectId: "29b9dcde-191e-4439-94f5-dbe4c529e1e6"
    }
  }
};
