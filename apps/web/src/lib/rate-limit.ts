/**
 * CashCall v2 — Distributed Upstash Redis / Vercel KV Rate Limiter
 *
 * Uses Upstash REST API (`KV_REST_API_URL` + `KV_REST_API_TOKEN`, already provisioned on Vercel)
 * with atomic `INCR` + `EXPIRE` fixed-window counters so rate limits hold across all serverless
 * instances. Gracefully falls back to an in-memory map in local dev/unit tests when Redis is unset.
 */

import { NextResponse } from "next/server";

export interface RateLimitResult {
  readonly allowed: boolean;
  readonly limit: number;
  readonly remaining: number;
  readonly resetSeconds: number;
  readonly backend: "upstash_redis" | "memory_fallback";
}

const memoryWindows = new Map<string, { count: number; expiresAtMs: number }>();

function getUpstashConfig(): { url: string; token: string } | null {
  const url = (
    process.env["UPSTASH_REDIS_REST_URL"] ||
    process.env["KV_REST_API_URL"] ||
    ""
  ).trim();
  const token = (
    process.env["UPSTASH_REDIS_REST_TOKEN"] ||
    process.env["KV_REST_API_TOKEN"] ||
    ""
  ).trim();
  return url && token ? { url: url.replace(/\/$/, ""), token } : null;
}

export async function checkRateLimit(params: {
  readonly scope: string;
  readonly identifier: string;
  readonly limit: number;
  readonly windowSeconds: number;
}): Promise<RateLimitResult> {
  const safeId = params.identifier.replace(/[^a-zA-Z0-9._:@-]/g, "_").slice(0, 120);
  const windowBucket = Math.floor(Date.now() / 1000 / params.windowSeconds);
  const redisKey = `cc:rl:${params.scope}:${safeId}:${windowBucket}`;
  const resetSeconds =
    params.windowSeconds - (Math.floor(Date.now() / 1000) % params.windowSeconds);

  const upstash = getUpstashConfig();
  if (upstash) {
    try {
      const res = await fetch(`${upstash.url}/pipeline`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${upstash.token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify([
          ["INCR", redisKey],
          ["EXPIRE", redisKey, params.windowSeconds + 5]
        ]),
        cache: "no-store"
      });
      if (res.ok) {
        const data = (await res.json()) as Array<{ result?: number }>;
        const count = Number(data[0]?.result ?? 1);
        return {
          allowed: count <= params.limit,
          limit: params.limit,
          remaining: Math.max(0, params.limit - count),
          resetSeconds,
          backend: "upstash_redis"
        };
      }
    } catch {
      /* fail open to local fallback so Redis hiccup never breaks live restaurant ops */
    }
  }

  const now = Date.now();
  const existing = memoryWindows.get(redisKey);
  if (!existing || existing.expiresAtMs <= now) {
    memoryWindows.set(redisKey, {
      count: 1,
      expiresAtMs: now + params.windowSeconds * 1000
    });
    return {
      allowed: true,
      limit: params.limit,
      remaining: Math.max(0, params.limit - 1),
      resetSeconds,
      backend: "memory_fallback"
    };
  }
  existing.count += 1;
  return {
    allowed: existing.count <= params.limit,
    limit: params.limit,
    remaining: Math.max(0, params.limit - existing.count),
    resetSeconds,
    backend: "memory_fallback"
  };
}

export function buildRateLimitDeniedResponse(rl: RateLimitResult): NextResponse {
  const res = NextResponse.json(
    {
      error: "RATE_LIMIT_EXCEEDED",
      message: "Too many requests. Please wait a moment and try again.",
      retryAfterSeconds: rl.resetSeconds
    },
    { status: 429 }
  );
  res.headers.set("Retry-After", String(rl.resetSeconds));
  res.headers.set("X-RateLimit-Limit", String(rl.limit));
  res.headers.set("X-RateLimit-Remaining", "0");
  res.headers.set("Cache-Control", "no-store");
  return res;
}
