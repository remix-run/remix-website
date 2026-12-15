import { describe, it } from "remix/test";
import { expect } from "remix/assert";
import { routes } from "../routes.ts";
import { createRouteTestRouter } from "../../test/setup.ts";
import { parseOgImageQuery } from "./blog-og-image.tsx";
import rootController from "./controller.tsx";

function createRouter() {
  let router = createRouteTestRouter();
  router.map(routes, rootController);
  return router;
}

describe("Blog OG image route", () => {
  it("rejects missing or mismatched query params with 400", async () => {
    let router = createRouter();

    let missing = await router.fetch(
      new URL(
        routes.blogOgImage.href({ slug: "remix-v2" }),
        "http://localhost:3000",
      ),
    );
    expect(missing.status).toBe(400);
    expect(await missing.json()).toEqual({ error: "Missing required params" });

    let mismatched = await router.fetch(
      new URL(
        `${routes.blogOgImage.href({ slug: "remix-v2" })}?title=Title&date=Date&authorName=Ada&authorName=Grace&authorTitle=Engineer`,
        "http://localhost:3000",
      ),
    );
    expect(mismatched.status).toBe(400);
    expect(await mismatched.json()).toEqual({
      error: "Number of authorNames must match number of authorTitles",
    });
  });

  it("returns a cacheable PNG for valid params", async (t) => {
    t.mock.method(globalThis, "fetch", async () => {
      let png = Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        "base64",
      );
      return new Response(png, { headers: { "Content-Type": "image/png" } });
    });
    let router = createRouter();

    let response = await router.fetch(
      new URL(
        `${routes.blogOgImage.href({ slug: "remix-v2" })}?title=Remix&date=April%2011%2C%202026&authorName=Ada%20Lovelace&authorTitle=Engineer`,
        "http://localhost:3000",
      ),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("image/png");
    expect(response.headers.get("Cache-Control")).toBe("max-age=86400");
    expect(
      Array.from(new Uint8Array(await response.arrayBuffer()).slice(0, 8)),
    ).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  });

  it("normalizes valid query params", () => {
    let result = parseOgImageQuery(
      new Request(
        new URL(
          `${routes.blogOgImage.href({ slug: "remix-v2" })}?title=Hello%20%F0%9F%91%8B&date=April%2011%2C%202026&authorName=Ada%20Lovelace&authorTitle=Engineer`,
          "http://localhost:3000",
        ),
      ),
    );

    expect(result.success).toBe(true);
    if (!result.success) return;

    expect(result.value).toEqual({
      title: "Hello",
      displayDate: "April 11, 2026",
      ogImage: undefined,
      authors: [
        {
          name: "Ada Lovelace",
          title: "Engineer",
          imgSrc: "http://localhost:3000/authors/profile-ada-lovelace.png",
        },
      ],
    });
  });
});
