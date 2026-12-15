import { afterEach, describe, it } from "remix/test";
import { expect } from "remix/assert";

import rootController from "../actions/controller.tsx";
import { routes } from "../routes.ts";
import { createRouteTestRouter } from "../../test/setup.ts";

let originalNodeEnv = process.env.NODE_ENV;

afterEach(() => {
  if (originalNodeEnv === undefined) {
    delete process.env.NODE_ENV;
  } else {
    process.env.NODE_ENV = originalNodeEnv;
  }
});

describe("Document", () => {
  it("omits Cloudflare Web Analytics outside production", async () => {
    process.env.NODE_ENV = "test";
    let router = createRouteTestRouter();
    router.map(routes, rootController);

    let response = await router.fetch(
      new URL(routes.home.href(), "http://localhost:3000"),
    );
    let html = await response.text();

    expect(html).not.toContain("static.cloudflareinsights.com/beacon.min.js");
  });

  it("renders Cloudflare Web Analytics in production", async () => {
    process.env.NODE_ENV = "production";
    let router = createRouteTestRouter();
    router.map(routes, rootController);

    let response = await router.fetch(
      new URL(routes.home.href(), "http://localhost:3000"),
    );
    let html = await response.text();

    expect(html).toContain(
      'src="https://static.cloudflareinsights.com/beacon.min.js"',
    );
    expect(html).toContain('type="module"');
    expect(html).toContain(
      'data-cf-beacon="{&quot;token&quot;: &quot;28f6e3d5fd89477e9234fdac4bacc63f&quot;}"',
    );
  });
});
