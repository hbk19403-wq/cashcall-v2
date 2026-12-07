import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // AUD-009: Eliminate framework fingerprinting header X-Powered-By: Next.js
  poweredByHeader: false,
  reactStrictMode: true,
  outputFileTracingIncludes: {
    "/api/investors/srs-pdf": ["./private-docs/CashCall_SRS_SAD_v1.0_PROD.pdf"]
  },
  async headers() {
    return [
      {
        source: "/.well-known/apple-app-site-association",
        headers: [
          { key: "Content-Type", value: "application/json; charset=utf-8" },
          { key: "Cache-Control", value: "public, max-age=3600, s-maxage=3600" }
        ]
      },
      {
        source: "/.well-known/assetlinks.json",
        headers: [
          { key: "Content-Type", value: "application/json; charset=utf-8" },
          { key: "Cache-Control", value: "public, max-age=3600, s-maxage=3600" }
        ]
      }
    ];
  },
  experimental: {
    cpus: 2,
    workerThreads: false
  },
  transpilePackages: [
    "@cashcall/pricing-config",
    "@cashcall/domain-money",
    "@cashcall/domain-accounting",
    "@cashcall/control-db",
    "@cashcall/tenant-db",
    "@cashcall/security-vault",
    "@cashcall/ocr-pipeline",
    "@cashcall/integrations"
  ],
  webpack: (config) => {
    config.resolve = config.resolve ?? {};
    config.resolve.extensionAlias = {
      ".js": [".ts", ".tsx", ".js", ".jsx"],
      ".mjs": [".mts", ".mjs"]
    };
    return config;
  }
};

export default nextConfig;
