import { describe, it } from "remix/test";
import { expect } from "remix/assert";
import { routes } from "../routes.ts";
import { createRouteTestRouter } from "../../test/setup.ts";
import { parseOgImageQuery } from "./blog-og-image.tsx";
import rootController from "./controller.tsx";

describe("Blog OG image route", () => {
  it("returns 400 when required params are missing", async () => {
    let router = createRouteTestRouter();
    router.map(routes, rootController);

    let response = await router.fetch(
      new URL(
        routes.blogOgImage.href({ slug: "remix-v2" }),
        "http://localhost:3000",
      ),
    );
    let body = await response.json();

    expect(response.status).toBe(400);
    expect(body).toEqual({ error: "Missing required params" });
  });

  it("returns 400 when author params are mismatched", async () => {
    let router = createRouteTestRouter();
    router.map(routes, rootController);

    let response = await router.fetch(
      new URL(
        `${routes.blogOgImage.href({ slug: "remix-v2" })}?title=Title&date=Date&authorName=Ada&authorName=Grace&authorTitle=Engineer`,
        "http://localhost:3000",
      ),
    );
    let body = await response.json();

    expect(response.status).toBe(400);
    expect(body).toEqual({
      error: "Number of authorNames must match number of authorTitles",
    });
  });

  it("returns a cacheable PNG for valid params without outbound fetches", async (t) => {
    let fetchMock = t.mock.method(globalThis, "fetch", async () => {
      throw new Error("Unexpected outbound fetch");
    });
    let router = createRouteTestRouter();
    router.map(routes, rootController);

    let response = await router.fetch(
      new URL(
        `${routes.blogOgImage.href({ slug: "remix-v2" })}?title=Remix&date=April%2011%2C%202026&authorName=Brooks%20Lybrand&authorTitle=Engineer`,
        "https://attacker.example",
      ),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("image/png");
    expect(response.headers.get("Cache-Control")).toBe("max-age=86400");
    expect(fetchMock.mock.callCount()).toBe(0);
    expect(
      Array.from(new Uint8Array(await response.arrayBuffer()).slice(0, 8)),
    ).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  });

  it("renders a valid local ogImage from disk without outbound fetches", async (t) => {
    let fetchMock = t.mock.method(globalThis, "fetch", async () => {
      throw new Error("Unexpected outbound fetch");
    });
    let router = createRouteTestRouter();
    router.map(routes, rootController);

    let response = await router.fetch(
      new URL(
        `${routes.blogOgImage.href({ slug: "brand-new" })}?title=Remix&date=April%2011%2C%202026&authorName=Brooks%20Lybrand&authorTitle=Engineer&ogImage=%2Fblog-images%2Fheaders%2Fbrand-new.jpg`,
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

  it("returns 404 when a valid-format ogImage does not exist on disk", async (t) => {
    let fetchMock = t.mock.method(globalThis, "fetch", async () => {
      throw new Error("Unexpected outbound fetch");
    });
    let router = createRouteTestRouter();
    router.map(routes, rootController);

    let response = await router.fetch(
      new URL(
        `${routes.blogOgImage.href({ slug: "missing" })}?title=Remix&date=April%2011%2C%202026&authorName=Brooks%20Lybrand&authorTitle=Engineer&ogImage=%2Fblog-images%2Fheaders%2Fdoes-not-exist.png`,
        "http://localhost:3000",
      ),
    );

    expect(response.status).toBe(404);
    expect(fetchMock.mock.callCount()).toBe(0);
  });

  it("rejects untrusted or traversal ogImage values with 400", async (t) => {
    let fetchMock = t.mock.method(globalThis, "fetch", async () => {
      throw new Error("Unexpected outbound fetch");
    });
    let router = createRouteTestRouter();
    router.map(routes, rootController);

    let invalidOgImages = [
      "@attacker.example/evil.png",
      "),url(http://169.254.169.254/latest/meta-data/)",
      "https://attacker.example/evil.png",
      "//attacker.example/evil.png",
      "/blog-images/../authors/profile-brooks-lybrand.png",
      "/blog-images/../../etc/passwd.png",
      "/blog-images/headers/evil.svg",
      "/authors/profile-brooks-lybrand.png",
      "/blog-images/headers/brand-new.jpg?foo=bar",
    ];

    for (let ogImage of invalidOgImages) {
      let url = new URL(
        routes.blogOgImage.href({ slug: "remix-v2" }),
        "http://localhost:3000",
      );
      url.searchParams.set("title", "Remix");
      url.searchParams.set("date", "April 11, 2026");
      url.searchParams.set("authorName", "Brooks Lybrand");
      url.searchParams.set("authorTitle", "Engineer");
      url.searchParams.set("ogImage", ogImage);

      let response = await router.fetch(url);
      let body = await response.json();

      expect(response.status).toBe(400);
      expect(body).toEqual({ error: "Invalid params" });
    }

    expect(fetchMock.mock.callCount()).toBe(0);
  });

  it("normalizes valid query params", () => {
    let result = parseOgImageQuery(
      new Request(
        new URL(
          `${routes.blogOgImage.href({ slug: "remix-v2" })}?title=Hello%20%F0%9F%91%8B&date=April%2011%2C%202026&authorName=Ada%20Lovelace&authorTitle=Engineer&ogImage=%2Fblog-images%2Fheaders%2Fbrand-new.jpg`,
          "http://localhost:3000",
        ),
      ),
    );

    expect(result.success).toBe(true);
    if (!result.success) return;

    expect(result.value.title).toBe("Hello");
    expect(result.value.displayDate).toBe("April 11, 2026");
    expect(result.value.ogImage).toBe("/blog-images/headers/brand-new.jpg");
    expect(result.value.authors).toHaveLength(1);
    expect(result.value.authors[0]).toEqual({
      name: "Ada Lovelace",
      title: "Engineer",
      imgSrc: "/authors/profile-ada-lovelace.png",
    });
  });
});
