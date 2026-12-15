import { describe, it } from "remix/test";
import { expect } from "remix/assert";
import { createRouter } from "remix/router";
import {
  createRedirectRoutes,
  loadRedirectsFromFile,
  parseRedirectsFile,
} from "./redirects.ts";

describe("redirects", () => {
  it("skips comments and malformed lines and defaults invalid status codes to 302", () => {
    let redirects = parseRedirectsFile(`
      # comment
      /one /target 301
      /two /target-two not-a-code
      /three /target-three 301oops
      /four /target-four 200
      /broken-only-one-token
    `);

    expect(redirects.map(({ from, status }) => ({ from, status }))).toEqual([
      { from: "/one", status: 301 },
      { from: "/two", status: 302 },
      { from: "/three", status: 302 },
      { from: "/four", status: 302 },
    ]);
  });

  it("redirects exact matches with their configured status", async () => {
    let configuredRouter = createRedirectRouter(
      parseRedirectsFile("/permanent /new-home 301"),
    );
    let permanent = await configuredRouter.fetch(
      "https://example.com/permanent",
    );
    expect(permanent.status).toBe(301);
    expect(permanent.headers.get("Location")).toBe("/new-home");

    let fileRouter = createRedirectRouter(loadRedirectsFromFile());
    let features = await fileRouter.fetch("https://example.com/features");
    expect(features.status).toBe(302);
    expect(features.headers.get("Location")).toBe("/");
  });

  it("preserves multi-segment wildcards and single-segment encoded :splat params", async () => {
    let splatRouter = createRedirectRouter(
      parseRedirectsFile(
        "/conf/2023/* https://v2.remix.run/conf/2023/:splat 302",
      ),
    );
    let nested = await splatRouter.fetch(
      "https://example.com/conf/2023/any/nested/path",
    );
    expect(nested.status).toBe(302);
    expect(nested.headers.get("Location")).toBe(
      "https://v2.remix.run/conf/2023/any/nested/path",
    );

    let segmentRouter = createRedirectRouter(
      parseRedirectsFile("/:splat /docs/:splat 302"),
    );
    let encoded = await segmentRouter.fetch("https://example.com/a%2Fb");
    expect(encoded.status).toBe(302);
    expect(encoded.headers.get("Location")).toBe("/docs/a%2Fb");
  });

  it("leaves unmatched paths for the app fallback", async () => {
    let fileRouter = createRedirectRouter(loadRedirectsFromFile());
    let response = await fileRouter.fetch(
      "https://example.com/some/random/path",
    );

    expect(response.status).toBe(404);
    expect(response.headers.get("Location")).toBe(null);
  });
});

function createRedirectRouter(configs: ReturnType<typeof parseRedirectsFile>) {
  let { redirectController, redirectRoutes } = createRedirectRoutes(configs);
  let router = createRouter();
  router.map(redirectRoutes, redirectController);
  return router;
}
