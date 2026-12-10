import { describe, it } from "remix/test";
import { expect } from "remix/assert";
import { routes } from "../routes.ts";
import { createRouteTestRouter } from "../../test/setup.ts";
import rootController from "./controller.tsx";

describe("Blog OG image route", () => {
  it("returns a cacheable sandboxed PNG for a valid slug without outbound fetches", async (t) => {
    let fetchMock = t.mock.method(globalThis, "fetch", async () => {
      throw new Error("Unexpected outbound fetch");
    });
    let router = createRouteTestRouter();
    router.map(routes, rootController);

    let response = await router.fetch(
      new URL(
        routes.blogOgImage.href({ slug: "remix-v2" }),
        "https://remix.run",
      ),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("image/png");
    expect(response.headers.get("Cache-Control")).toBe("max-age=86400");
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
    let router = createRouteTestRouter();
    router.map(routes, rootController);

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

  it("returns 404 for an unknown slug without outbound fetches", async (t) => {
    let fetchMock = t.mock.method(globalThis, "fetch", async () => {
      throw new Error("Unexpected outbound fetch");
    });
    let router = createRouteTestRouter();
    router.map(routes, rootController);

    let response = await router.fetch(
      new URL(
        routes.blogOgImage.href({ slug: "does-not-exist" }),
        "http://localhost:3000",
      ),
    );

    expect(response.status).toBe(404);
    expect(fetchMock.mock.callCount()).toBe(0);
  });

  it("ignores extra and malformed query params for valid slugs", async (t) => {
    let fetchMock = t.mock.method(globalThis, "fetch", async () => {
      throw new Error("Unexpected outbound fetch");
    });
    let router = createRouteTestRouter();
    router.map(routes, rootController);

    let response = await router.fetch(
      new URL(
        `${routes.blogOgImage.href({ slug: "remix-v2" })}?title=Custom&authorName=OnlyOne&ogImage=https%3A%2F%2Fexample.com%2Fremote.png`,
        "http://localhost:3000",
      ),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("image/png");
    expect(fetchMock.mock.callCount()).toBe(0);
    expect(
      Array.from(new Uint8Array(await response.arrayBuffer()).slice(0, 8)),
    ).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  });
});
