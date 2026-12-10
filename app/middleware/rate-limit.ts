import type { Middleware } from "remix/router";

import { CACHE } from "../utils/cache-control.ts";

interface RateLimitOptions {
  windowMs?: number;
  max?: number;
  maxEntries?: number;
  keyGenerator?: (context: Parameters<Middleware>[0]) => string;
  skip?: (context: Parameters<Middleware>[0]) => boolean;
  skipLocalhost?: boolean;
}

interface RateLimitEntry {
  count: number;
  resetTime: number;
}

export function rateLimit({
  windowMs = 2 * 60 * 1000,
  max = 1000,
  maxEntries = 10_000,
  keyGenerator = getClientIp,
  skip,
  skipLocalhost = false,
}: RateLimitOptions = {}): Middleware {
  if (windowMs <= 0 || max <= 0 || maxEntries <= 0) {
    throw new Error(
      "rateLimit options `windowMs`, `max`, and `maxEntries` must be > 0",
    );
  }

  let hits = new Map<string, RateLimitEntry>();
  let requestsSinceCleanup = 0;

  return (context, next) => {
    if (skip?.(context) || (skipLocalhost && isLoopbackRequest(context))) {
      return next();
    }

    let ip = keyGenerator(context)?.trim() || "unknown";
    let now = Date.now();
    requestsSinceCleanup++;
    if (requestsSinceCleanup >= 100) {
      cleanupExpiredEntries(hits, now);
      requestsSinceCleanup = 0;
    }

    let data = hits.get(ip);
    if (!data || now > data.resetTime) {
      if (!data && hits.size >= maxEntries) {
        cleanupExpiredEntries(hits, now);
        if (hits.size >= maxEntries) {
          let oldestKey = hits.keys().next().value;
          if (oldestKey !== undefined) {
            hits.delete(oldestKey);
          }
        }
      }
      data = { count: 0, resetTime: now + windowMs };
      hits.delete(ip);
      hits.set(ip, data);
    }

    data.count++;

    if (data.count > max) {
      let retryAfterSeconds = Math.max(
        1,
        Math.ceil((data.resetTime - now) / 1000),
      );
      return new Response("Too Many Requests", {
        status: 429,
        headers: {
          "Cache-Control": CACHE.PRIVATE,
          "Content-Type": "text/plain; charset=utf-8",
          "Retry-After": String(retryAfterSeconds),
          "X-Remix-Response": "yes",
        },
      });
    }

    return next();
  };
}

function cleanupExpiredEntries(hits: Map<string, RateLimitEntry>, now: number) {
  for (let [key, data] of hits) {
    if (now > data.resetTime) {
      hits.delete(key);
    }
  }
}

function getClientIp(context: Parameters<Middleware>[0]) {
  let headers = [
    "fly-client-ip",
    "fastly-client-ip",
    "x-real-ip",
    "x-forwarded-for",
  ];

  for (let headerName of headers) {
    let rawValue = context.headers.get(headerName);
    if (!rawValue) continue;

    let firstValue = rawValue.split(",")[0]?.trim();
    if (!firstValue) continue;

    let normalizedValue = normalizeClientIp(firstValue);
    if (normalizedValue) return normalizedValue;
  }

  return "unknown";
}

function normalizeClientIp(ip: string) {
  let unquotedIp = ip.replace(/^"(.*)"$/, "$1").trim();
  if (!unquotedIp) return "";

  if (unquotedIp.startsWith("[") && unquotedIp.includes("]")) {
    return unquotedIp.slice(1, unquotedIp.indexOf("]"));
  }

  if (unquotedIp.startsWith("::ffff:")) {
    return unquotedIp.slice("::ffff:".length);
  }

  if (unquotedIp.includes(".") && unquotedIp.includes(":")) {
    return unquotedIp.split(":")[0];
  }

  return unquotedIp;
}

function isLoopbackRequest(context: Parameters<Middleware>[0]) {
  let hostname = context.url.hostname.toLowerCase();
  return (
    hostname === "localhost" ||
    hostname === "::1" ||
    hostname === "[::1]" ||
    hostname.startsWith("127.")
  );
}
