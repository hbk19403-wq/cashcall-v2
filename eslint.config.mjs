import js from "@eslint/js";
import tseslint from "@typescript-eslint/eslint-plugin";
import tsparser from "@typescript-eslint/parser";

/**
 * CashCall v2 Architectural ESLint Guardrails (AUD-039, AUD-044):
 * 1. Strictly forbids importing any database driver, ORM, Supabase client, or AWS SDK
 *    inside client-side UI components (`apps/web/src/components/**` and `"use client"` modules).
 * 2. Bans legacy v1 anti-patterns (`@supabase/supabase-js`).
 */
export default [
  {
    ignores: [
      "**/node_modules/**",
      "**/.next/**",
      "**/dist/**",
      "**/coverage/**",
      "infra/**",
      "apps/mobile/**"
    ]
  },
  js.configs.recommended,
  {
    files: ["**/*.ts", "**/*.tsx"],
    languageOptions: {
      parser: tsparser,
      parserOptions: {
        ecmaVersion: 2022,
        sourceType: "module",
        ecmaFeatures: { jsx: true }
      },
      globals: {
        console: "readonly",
        process: "readonly",
        Buffer: "readonly",
        URL: "readonly",
        TextEncoder: "readonly",
        TextDecoder: "readonly",
        fetch: "readonly",
        Request: "readonly",
        Response: "readonly",
        Headers: "readonly",
        crypto: "readonly",
        setTimeout: "readonly",
        clearTimeout: "readonly",
        window: "readonly",
        document: "readonly",
        FormData: "readonly",
        File: "readonly",
        Blob: "readonly",
        HTMLInputElement: "readonly",
        btoa: "readonly",
        structuredClone: "readonly",
        __dirname: "readonly"
      }
    },
    plugins: {
      "@typescript-eslint": tseslint
    },
    rules: {
      "no-unused-vars": "off",
      "@typescript-eslint/no-unused-vars": ["error", { "argsIgnorePattern": "^_", "varsIgnorePattern": "^_" }],
      "no-restricted-imports": [
        "error",
        {
          "paths": [
            {
              "name": "@supabase/supabase-js",
              "message": "CashCall v2 forbids direct Supabase client imports (AUD-039)."
            }
          ]
        }
      ]
    }
  },
  {
    files: ["apps/web/src/components/**/*.ts", "apps/web/src/components/**/*.tsx"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          "patterns": [
            {
              "group": [
                "@neondatabase/*",
                "pg",
                "drizzle-orm",
                "drizzle-orm/*",
                "@aws-sdk/*",
                "@supabase/*",
                "@cashcall/control-db",
                "@cashcall/tenant-db",
                "@cashcall/security-vault"
              ],
              "message": "Client components cannot import database drivers, ORMs, or AWS SDKs (AUD-039, AUD-044). Route through Server Components or BFF API endpoints."
            }
          ]
        }
      ]
    }
  }
];
