import { mkdtempSync, rmSync } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createFsFileCache } from "remix/assets";
import { describe, it } from "remix/test";
import { expect } from "remix/assert";
import { routes } from "../routes.ts";
import { CACHE } from "../utils/cache-control.ts";
import { createRouteTestRouter } from "../../test/setup.ts";
import { createBlogOgImageAction } from "./blog-og-image.tsx";
import rootController from "./controller.tsx";

function createRouter() {
  let router = createRouteTestRouter();
  router.map(routes, rootController);
  return router;
}

describe("Blog OG image route", () => {
  it("returns a cacheable sandboxed PNG for a valid slug without outbound fetches", async (t) => {
    let fetchMock = t.mock.method(globalThis, "fetch", async () => {
      throw new Error("Unexpected outbound fetch");
    });
    let router = createRouter();

    let response = await router.fetch(
      new URL(
        routes.blogOgImage.href({ slug: "remix-v2" }),
        "https://remix.run",
      ),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("image/png");
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=86400");
    expect(response.headers.get("Surrogate-Control")).toBe(
      "max-age=86400, stale-while-revalidate=604800",
    );
    expect(response.headers.get("Surrogate-Key")).toBe(
      CACHE.DOCUMENT["Surrogate-Key"],
    );
    expect(response.headers.get("Content-Security-Policy")).toBe(
      "default-src 'none'; sandbox",
    );
    expect(fetchMock.mock.callCount()).toBe(0);
    expect(
      Array.from(new Uint8Array(await response.arrayBuffer()).slice(0, 8)),
    ).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  });

  it("renders a post with a custom local ogImage from disk without outbound fetches", async (t) => {
    let fetchMock = t.mock.method(globalThis, "fetch", async () => {
      throw new Error("Unexpected outbound fetch");
    });
    let router = createRouter();

    let response = await router.fetch(
      new URL(
        routes.blogOgImage.href({ slug: "brand-new" }),
        "http://localhost:3000",
      ),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("image/png");
    expect(response.headers.get("Content-Security-Policy")).toBe(
      "default-src 'none'; sandbox",
    );
    expect(fetchMock.mock.callCount()).toBe(0);
    expect(
      Array.from(new Uint8Array(await response.arrayBuffer()).slice(0, 8)),
    ).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  });

  it("returns an uncacheable 404 for an unknown slug even with query params", async (t) => {
    let fetchMock = t.mock.method(globalThis, "fetch", async () => {
      throw new Error("Unexpected outbound fetch");
    });
    let router = createRouter();

    let response = await router.fetch(
      new URL(
        `${routes.blogOgImage.href({ slug: "does-not-exist" })}?cachebust=1`,
        "http://localhost:3000",
      ),
      { redirect: "manual" },
    );

    expect(response.status).toBe(404);
    expect(response.headers.get("Cache-Control")).toBe(CACHE.PRIVATE);
    expect(fetchMock.mock.callCount()).toBe(0);
  });

  it("strips extra query params with a permanent redirect to the canonical image URL", async (t) => {
    let fetchMock = t.mock.method(globalThis, "fetch", async () => {
      throw new Error("Unexpected outbound fetch");
    });
    let renderCalls = 0;
    let cacheDir = mkdtempSync(path.join(os.tmpdir(), "og-image-query-test-"));
    t.after(() => {
      rmSync(cacheDir, { recursive: true, force: true });
    });

    let router = createRouteTestRouter();
    router.map(
      routes.blogOgImage,
      createBlogOgImageAction({
        cache: createFsFileCache({ directory: cacheDir }),
        renderPng: async () => {
          renderCalls++;
          return new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
        },
      }),
    );

    let canonicalPath = routes.blogOgImage.href({ slug: "remix-v2" });
    let redirected = await router.fetch(
      new URL(
        `${canonicalPath}?title=Custom&authorName=OnlyOne&ogImage=https%3A%2F%2Fexample.com%2Fremote.png`,
        "http://localhost:3000",
      ),
      { redirect: "manual" },
    );

    expect(redirected.status).toBe(301);
    expect(redirected.headers.get("Location")).toBe(canonicalPath);
    expect(redirected.headers.get("Cache-Control")).toBe(
      "public, max-age=86400",
    );
    expect(redirected.headers.get("Surrogate-Key")).toBe(
      CACHE.DOCUMENT["Surrogate-Key"],
    );
    expect(renderCalls).toBe(0);
    expect(fetchMock.mock.callCount()).toBe(0);

    let finalResponse = await router.fetch(
      new URL(redirected.headers.get("Location")!, "http://localhost:3000"),
    );
    expect(finalResponse.status).toBe(200);
    expect(finalResponse.headers.get("Content-Type")).toBe("image/png");
    expect(renderCalls).toBe(1);
  });

  it("deduplicates concurrent renders, retries after failure, and reuses persisted PNGs", async (t) => {
    let errorSpy = t.mock.method(console, "error", () => {});
    let cacheDir = mkdtempSync(path.join(os.tmpdir(), "og-image-cache-test-"));
    t.after(() => {
      rmSync(cacheDir, { recursive: true, force: true });
    });

    let pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
    let resolveStarted!: () => void;
    let renderStarted = new Promise<void>((resolve) => {
      resolveStarted = resolve;
    });
    let resolveRender!: (bytes: Uint8Array) => void;
    let renderPromise = new Promise<Uint8Array>((resolve) => {
      resolveRender = resolve;
    });
    let renderCalls = 0;

    let firstRouter = createRouteTestRouter();
    firstRouter.map(
      routes.blogOgImage,
      createBlogOgImageAction({
        cache: createFsFileCache({ directory: cacheDir }),
        renderPng: () => {
          renderCalls++;
          if (renderCalls === 1) {
            return Promise.reject(new Error("transient render failure"));
          }
          resolveStarted();
          return renderPromise;
        },
      }),
    );

    let url = new URL(
      routes.blogOgImage.href({ slug: "remix-v2" }),
      "https://remix.run",
    );

    // Failed renders return an uncacheable 500 and do not wedge subsequent requests.
    let failed = await firstRouter.fetch(url);
    expect(failed.status).toBe(500);
    expect(failed.headers.get("Cache-Control")).toBe(CACHE.PRIVATE);
    expect(errorSpy).toHaveBeenCalledTimes(1);

    let firstRequest = firstRouter.fetch(url);
    await renderStarted;
    let secondRequest = firstRouter.fetch(url);
    resolveRender(pngBytes);

    let [firstResponse, secondResponse] = await Promise.all([
      firstRequest,
      secondRequest,
    ]);
    expect(firstResponse.status).toBe(200);
    expect(secondResponse.status).toBe(200);
    expect(new Uint8Array(await firstResponse.arrayBuffer())).toEqual(pngBytes);
    expect(new Uint8Array(await secondResponse.arrayBuffer())).toEqual(
      pngBytes,
    );
    expect(renderCalls).toBe(2);

    // A fresh router pointed at the same directory serves from disk without rendering.
    let restartedRouter = createRouteTestRouter();
    restartedRouter.map(
      routes.blogOgImage,
      createBlogOgImageAction({
        cache: createFsFileCache({ directory: cacheDir }),
        renderPng: async () => {
          renderCalls++;
          throw new Error("Expected file cache hit");
        },
      }),
    );

    let cachedResponse = await restartedRouter.fetch(url);
    expect(cachedResponse.status).toBe(200);
    expect(new Uint8Array(await cachedResponse.arrayBuffer())).toEqual(
      pngBytes,
    );
    expect(renderCalls).toBe(2);
  });
});
