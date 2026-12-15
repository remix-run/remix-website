import { expect } from "remix/assert";
import { createTestServer } from "remix/node-fetch-server/test";
import { describe, it } from "remix/test";

import rootController from "./controller.tsx";
import {
  landingContent,
  packageRunners,
} from "./public/remix-landing/landing-content.ts";
import { createAppRouter } from "../router.ts";
import { routes } from "../routes.ts";
import { CACHE } from "../utils/cache-control.ts";
import { createRouteTestRouter } from "../../test/setup.ts";

function createRouter() {
  let router = createRouteTestRouter();
  router.map(routes, rootController);
  return router;
}

describe("homepage representations", () => {
  async function expectNegotiatedFormat(
    router: ReturnType<typeof createRouter>,
    accept: string | null,
    format: "html" | "markdown",
  ) {
    let response = await router.fetch("http://localhost/", {
      headers: accept === null ? {} : { Accept: accept },
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")?.toLowerCase()).toBe(
      `text/${format}; charset=utf-8`,
    );
    expect(response.headers.get("Vary")).toBe("Accept");
    for (let [name, value] of Object.entries(CACHE.DOCUMENT)) {
      expect(response.headers.get(name)).toBe(value);
    }
    let body = await response.text();
    expect(body.startsWith("# ")).toBe(format === "markdown");
  }

  it("serves HTML by default and when HTML, wildcards, or invalid q-values win Accept negotiation", async () => {
    let router = createRouter();

    for (let accept of [
      null,
      "*/*",
      "text/*",
      "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "text/markdown;q=0.5,text/html;q=0.9",
      "text/markdown;q=0,*/*;q=1",
      "text/markdown;q=0.5,text/*;q=0.9",
      "text/markdown;q=invalid",
      "text/markdown;q=2",
    ]) {
      await expectNegotiatedFormat(router, accept, "html");
    }
  });

  it("serves Markdown when text/markdown is explicitly preferred or tied in Accept", async () => {
    let router = createRouter();

    for (let accept of [
      "text/markdown",
      "Text/Markdown; charset=utf-8",
      "text/markdown,text/html",
      "text/markdown;q=0.8,text/html;q=0.2",
      "text/markdown;q=0.6,text/html;q=0.4,*/*;q=1",
    ]) {
      await expectNegotiatedFormat(router, accept, "markdown");
    }
  });

  it("serves the same Markdown at /index.md and /llms.txt regardless of Accept", async () => {
    let router = createRouter();
    let negotiated = await router.fetch("http://localhost/", {
      headers: { Accept: "text/markdown" },
    });
    let markdown = await negotiated.text();

    for (let [route, contentType] of [
      [routes.homeMarkdown, "text/markdown; charset=utf-8"],
      [routes.llms, "text/plain; charset=utf-8"],
    ] as const) {
      for (let accept of ["text/html", "text/markdown;q=0", "*/*"]) {
        let response = await router.fetch(
          new URL(route.href(), "http://localhost"),
          { headers: { Accept: accept } },
        );
        expect(response.status).toBe(200);
        expect(response.headers.get("Content-Type")).toBe(contentType);
        expect(response.headers.has("Vary")).toBe(false);
        for (let [name, value] of Object.entries(CACHE.DOCUMENT)) {
          expect(response.headers.get(name)).toBe(value);
        }
        expect(await response.text()).toBe(markdown);
      }
    }
  });

  it("opens like an llms.txt index and stays compact without page markup", async () => {
    let router = createRouter();
    let response = await router.fetch(
      new URL(routes.llms.href(), "http://localhost"),
    );
    let markdown = await response.text();

    expect(markdown).toMatch(/^# .+\n\n> /);
    expect(markdown).toContain(packageRunners[0].command);
    expect(markdown.length).toBeLessThan(5_000);
    expect(markdown).not.toContain("<script");
    expect(markdown).not.toContain("<form");
  });

  it("renders inline code from shared copy as code elements in HTML", async () => {
    let router = createRouter();
    let html = await (await router.fetch("http://localhost/")).text();
    let codeElements = [
      ...html.matchAll(/<code\b[^>]*>([\s\S]*?)<\/code>/g),
    ].map((match) => match[1]);
    for (let item of landingContent.differentiators.items) {
      for (let match of item.body.matchAll(/`([^`]+)`/g)) {
        expect(codeElements).toContain(escapeHtml(match[1]!));
      }
    }
  });

  it("advertises Markdown and llms.txt discovery and canonical Link headers", async () => {
    let router = createRouter();
    let expectedDiscovery = `<${routes.homeMarkdown.href()}>; rel="alternate"; type="text/markdown", <${routes.llms.href()}>; rel="describedby"`;

    for (let accept of ["text/html", "text/markdown"]) {
      let homepage = await router.fetch(
        new URL(routes.home.href(), "http://localhost"),
        { headers: { Accept: accept } },
      );
      expect(homepage.headers.get("Link")).toBe(expectedDiscovery);
      let body = await homepage.text();
      if (accept === "text/html") {
        expect(body).toContain(`href="${routes.homeMarkdown.href()}"`);
        expect(body).toContain(`href="${routes.llms.href()}"`);
      }
    }

    let indexMd = await router.fetch(
      new URL(routes.homeMarkdown.href(), "http://localhost"),
    );
    expect(indexMd.headers.get("Link")).toBe(
      `<http://localhost/>; rel="canonical", <${routes.llms.href()}>; rel="describedby"`,
    );

    let llms = await router.fetch(
      new URL(routes.llms.href(), "http://localhost"),
    );
    expect(llms.headers.get("Link")).toBe(
      '<http://localhost/>; rel="canonical"',
    );
  });

  it("preserves the representation cache dimension alongside compression through HTTP", async (t) => {
    let router = createAppRouter();
    let server = await createTestServer((request) => router.fetch(request));
    t.after(() => server.close());

    for (let format of ["markdown", "html", "markdown"]) {
      let response = await fetch(new URL(routes.home.href(), server.baseUrl), {
        headers: { Accept: `text/${format}`, "Accept-Encoding": "gzip" },
        signal: t.signal,
      });
      expect(response.status).toBe(200);
      expect(response.headers.get("Content-Type")?.toLowerCase()).toBe(
        `text/${format}; charset=utf-8`,
      );
      expect(response.headers.get("Content-Encoding")).toBe("gzip");
      let vary = response.headers.get("Vary")!.toLowerCase().split(/,\s*/);
      expect(vary).toContain("accept");
      expect(vary).toContain("accept-encoding");
      expect(response.headers.get("Surrogate-Key")).toBe(
        CACHE.DOCUMENT["Surrogate-Key"],
      );
      expect((await response.text()).startsWith("# ")).toBe(
        format === "markdown",
      );
    }
  });
});

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
