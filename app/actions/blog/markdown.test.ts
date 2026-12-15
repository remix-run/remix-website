import { describe, it } from "remix/test";
import { expect } from "remix/assert";
import blogController from "./controller.tsx";
import { routes } from "../../routes.ts";
import { createRouteTestRouter } from "../../../test/setup.ts";

function createRouter() {
  let router = createRouteTestRouter();
  router.map(routes.blog, blogController);
  return router;
}

describe("Blog markdown routes", () => {
  it("serves source markdown for a valid slug at /blog/:slug.md", async () => {
    let router = createRouter();

    let response = await router.fetch(
      new URL(
        routes.blog.post.href({ slug: "remix-v2", ext: "md" }),
        "http://localhost:3000",
      ),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe(
      "text/markdown; charset=utf-8",
    );
    expect(response.headers.get("Cache-Control")).toBe(
      "max-age=300, stale-while-revalidate=604800",
    );
    expect(response.headers.get("Link")).toBe(
      `<http://localhost:3000${routes.blog.post.href({ slug: "remix-v2" })}>; rel="canonical"`,
    );

    let markdown = await response.text();
    expect(markdown.startsWith("---\n")).toBe(true);
  });

  it("returns 404 for missing markdown slug", async () => {
    let router = createRouter();

    let response = await router.fetch(
      new URL(
        routes.blog.post.href({
          slug: "this-slug-does-not-exist",
          ext: "md",
        }),
        "http://localhost:3000",
      ),
    );

    expect(response.status).toBe(404);
  });
});
