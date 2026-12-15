import { describe, it } from "remix/test";
import { expect } from "remix/assert";
import { createRouter } from "remix/router";

import { rateLimit } from "./rate-limit.ts";

describe("rateLimit", () => {
  it("blocks a client after its quota and reports the deterministic reset", async (t) => {
    let timers = t.useFakeTimers({
      now: new Date("2026-01-01T00:00:00.000Z"),
    });
    let router = createRateLimitedRouter({ max: 2, windowMs: 60_000 });

    expect((await request(router, "10.0.0.1")).status).toBe(200);
    expect((await request(router, "10.0.0.1")).status).toBe(200);

    let blocked = await request(router, "10.0.0.1");
    expect(blocked.status).toBe(429);
    expect(await blocked.text()).toBe("Too Many Requests");
    expect(blocked.headers.get("Content-Type")).toBe(
      "text/plain; charset=utf-8",
    );
    expect(blocked.headers.get("Retry-After")).toBe("60");
    expect(blocked.headers.get("Cache-Control")).toBe("private, no-store");
    expect(blocked.headers.get("X-Remix-Response")).toBe("yes");

    timers.advance(1_000);
    expect((await request(router, "10.0.0.1")).headers.get("Retry-After")).toBe(
      "59",
    );
  });

  it("isolates quotas by normalized client address and header precedence", async () => {
    let normalizations: Array<
      [Record<string, string>, Record<string, string>]
    > = [
      [
        { "x-forwarded-for": "203.0.113.1, 70.41.3.18" },
        { "x-forwarded-for": "203.0.113.1, 192.0.2.1" },
      ],
      [{ "x-real-ip": '"198.51.100.2"' }, { "x-real-ip": "198.51.100.2" }],
      [
        {
          "fly-client-ip": "192.0.2.3",
          "fastly-client-ip": "10.0.0.1",
          "x-real-ip": "10.0.0.2",
          "x-forwarded-for": "10.0.0.3",
        },
        {
          "fly-client-ip": "192.0.2.3",
          "fastly-client-ip": "10.0.0.4",
          "x-real-ip": "10.0.0.5",
          "x-forwarded-for": "10.0.0.6",
        },
      ],
      [
        {
          "fastly-client-ip": "[2001:db8::1]:443",
          "x-real-ip": "10.0.0.1",
          "x-forwarded-for": "10.0.0.2",
        },
        {
          "fastly-client-ip": "2001:db8::1",
          "x-real-ip": "10.0.0.3",
          "x-forwarded-for": "10.0.0.4",
        },
      ],
      [
        { "x-forwarded-for": "::ffff:203.0.113.4" },
        { "x-forwarded-for": "203.0.113.4:8080" },
      ],
    ];

    for (let [firstHeaders, equivalentHeaders] of normalizations) {
      let router = createRateLimitedRouter({ max: 1, windowMs: 60_000 });
      expect((await request(router, undefined, firstHeaders)).status).toBe(200);
      expect((await request(router, undefined, equivalentHeaders)).status).toBe(
        429,
      );
    }

    // Untrusted CDN headers are ignored in favor of trusted/standard headers.
    let untrustedHeaderRouter = createRateLimitedRouter({
      max: 1,
      windowMs: 60_000,
    });
    expect(
      (
        await request(untrustedHeaderRouter, "192.0.2.20", {
          "cf-connecting-ip": "198.51.100.1",
          "true-client-ip": "198.51.100.2",
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await request(untrustedHeaderRouter, "192.0.2.20", {
          "cf-connecting-ip": "198.51.100.3",
          "true-client-ip": "198.51.100.4",
        })
      ).status,
    ).toBe(429);

    let router = createRateLimitedRouter({ max: 1, windowMs: 60_000 });
    expect((await request(router, "192.0.2.10")).status).toBe(200);
    expect((await request(router, "192.0.2.11")).status).toBe(200);
  });

  it("bounds tracked client entries with maxEntries", async (t) => {
    let timers = t.useFakeTimers({ now: 1_000 });

    let router = createRateLimitedRouter({
      max: 1,
      windowMs: 1_000,
      maxEntries: 2,
    });

    // Fill capacity with two active clients.
    expect((await request(router, "10.0.0.1")).status).toBe(200);
    timers.advance(500);
    expect((await request(router, "10.0.0.2")).status).toBe(200);

    // Adding a third client while both are active evicts the oldest entry (10.0.0.1).
    expect((await request(router, "10.0.0.3")).status).toBe(200);
    expect((await request(router, "10.0.0.2")).status).toBe(429);
    expect((await request(router, "10.0.0.1")).status).toBe(200);

    // Expired entries are purged before evicting active entries.
    let expiryRouter = createRateLimitedRouter({
      max: 1,
      windowMs: 1_000,
      maxEntries: 2,
    });
    timers.advance(8_500);
    expect((await request(expiryRouter, "10.0.1.1")).status).toBe(200);
    timers.advance(500);
    expect((await request(expiryRouter, "10.0.1.2")).status).toBe(200);
    timers.advance(501); // 10.0.1.1 expired; 10.0.1.2 still active.
    expect((await request(expiryRouter, "10.0.1.3")).status).toBe(200);
    expect((await request(expiryRouter, "10.0.1.2")).status).toBe(429);
  });

  it("opens a fresh quota window after the reset time", async (t) => {
    let timers = t.useFakeTimers({ now: 1_000 });
    let router = createRateLimitedRouter({ max: 1, windowMs: 1_000 });

    expect((await request(router, "10.0.0.5")).status).toBe(200);
    expect((await request(router, "10.0.0.5")).status).toBe(429);

    timers.advance(1_001);
    expect((await request(router, "10.0.0.5")).status).toBe(200);
  });

  it("skips configured paths and loopback requests only", async () => {
    let router = createRateLimitedRouter({
      max: 1,
      windowMs: 60_000,
      skip: (context) => context.url.pathname === "/healthcheck",
      skipLocalhost: true,
    });

    expect((await request(router, "10.0.0.5", {}, "/healthcheck")).status).toBe(
      200,
    );
    expect((await request(router, "10.0.0.5", {}, "/healthcheck")).status).toBe(
      200,
    );
    expect(
      (await request(router, undefined, {}, "/", "localhost")).status,
    ).toBe(200);
    expect(
      (await request(router, undefined, {}, "/", "localhost")).status,
    ).toBe(200);
    expect(
      (await request(router, undefined, {}, "/", "example.com")).status,
    ).toBe(200);
    expect(
      (await request(router, undefined, {}, "/", "example.com")).status,
    ).toBe(429);
  });

  it("rejects unusable limits", () => {
    expect(() => rateLimit({ max: 0 })).toThrow(
      "rateLimit options `windowMs`, `max`, and `maxEntries` must be > 0",
    );
    expect(() => rateLimit({ windowMs: 0 })).toThrow(
      "rateLimit options `windowMs`, `max`, and `maxEntries` must be > 0",
    );
    expect(() => rateLimit({ maxEntries: 0 })).toThrow(
      "rateLimit options `windowMs`, `max`, and `maxEntries` must be > 0",
    );
  });
});

function createRateLimitedRouter(options: Parameters<typeof rateLimit>[0]) {
  let router = createRouter({ middleware: [rateLimit(options)] });
  router.map("*", (context) => new Response(`ok:${context.url.pathname}`));
  return router;
}

function request(
  router: ReturnType<typeof createRateLimitedRouter>,
  forwardedFor?: string,
  extraHeaders: Record<string, string> = {},
  pathname = "/",
  hostname = "example.com",
) {
  let headers = new Headers(extraHeaders);
  if (forwardedFor) headers.set("x-forwarded-for", forwardedFor);
  return router.fetch(
    new Request(`http://${hostname}${pathname}`, { headers }),
  );
}
