const useSqlCipher = process.env.EXPO_USE_SQLCIPHER !== "false";

/** @type {import('expo/config').ExpoConfig} */
module.exports = {
  name: "CashCall",
  slug: "cashcall-mobile",
  owner: "cashcall.io",
  version: "2.0.0",
  // "default" allows portrait on phones and landscape/portrait split master-detail on >= 600dp tablets
  orientation: "default",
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
    associatedDomains: [
      "applinks:cashcall.io",
      "applinks:app.cashcall.io",
      "applinks:portal.hbk-usa.net"
    ],
    infoPlist: {
      NSCameraUsageDescription:
        "CashCall uses your camera to scan vendor invoices, hotel night audits, utility bills, and Z-reports — including offline capture.",
      NSPhotoLibraryUsageDescription:
        "CashCall lets you import vendor invoices, PMS night-audit exports, and utility bills from your photo library.",
      NSFaceIDUsageDescription:
        "CashCall uses Face ID to protect your session token and unlock locally cached encrypted documents."
    }
  },
  android: {
    package: "io.cashcall.app",
    versionCode: 4,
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
          { scheme: "https", host: "cashcall.io", pathPrefix: "/audit-free" },
          { scheme: "https", host: "app.cashcall.io", pathPrefix: "/dashboard" },
          { scheme: "https", host: "app.cashcall.io", pathPrefix: "/invoices" }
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
          minSdkVersion: 26
        }
      }
    ],
    "./plugins/withCameraXAndMlKit",
    [
      "expo-camera",
      {
        cameraPermission:
          "Allow CashCall to scan vendor invoices, hotel night-audit sheets, and utility bills at the receiving door or front desk."
      }
    ],
    [
      "expo-image-picker",
      {
        photosPermission:
          "Allow CashCall to import vendor invoice and night-audit images from your gallery."
      }
    ],
    "expo-secure-store",
    [
      "expo-local-authentication",
      {
        faceIDPermission:
          "Allow CashCall to protect your session and unlock locally cached encrypted documents."
      }
    ],
    ["expo-sqlite", { useSQLCipher: useSqlCipher }]
  ],
  extra: {
    apiBaseUrl: process.env.EXPO_PUBLIC_API_BASE_URL ?? "https://cashcall.io",
    scannerEngine: "camerax_mlkit",
    tabletBreakpointDp: 600,
    eas: {
      projectId: "29b9dcde-191e-4439-94f5-dbe4c529e1e6"
    }
  }
};
