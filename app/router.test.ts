import { expect } from "remix/assert";
import { createTestServer } from "remix/node-fetch-server/test";
import { beforeEach, describe, it } from "remix/test";

import { getBlogPostListings } from "./data/blog.ts";
import { createAppRouter } from "./router.ts";
import { routes } from "./routes.ts";

describe("app router", () => {
  let router: ReturnType<typeof createAppRouter>;

  beforeEach(() => {
    router = createAppRouter();
  });

  it(
    "flushes gzip, deflate, and br HTML before the response stream finishes",
    { timeout: 5_000 },
    async (t) => {
      let finish = () => {};
      let pending = Promise.resolve();
      let encoder = new TextEncoder();
      router.get(
        "/streamed-html",
        () =>
          new Response(
            new ReadableStream({
              async start(controller) {
                controller.enqueue(encoder.encode("<main>"));
                await pending;
                controller.enqueue(encoder.encode("</main>"));
                controller.close();
              },
            }),
            { headers: { "Content-Type": "text/html; charset=utf-8" } },
          ),
      );
      let server = await createTestServer((request) => router.fetch(request));
      t.after(() => {
        finish();
        return server.close();
      });

      // Exercise the HTTP adapter and real decompression, not just headers.
      for (let encoding of ["gzip", "deflate", "br"]) {
        pending = new Promise<void>((resolve) => {
          finish = resolve;
        });

        let response = await fetch(new URL("/streamed-html", server.baseUrl), {
          headers: { "Accept-Encoding": encoding },
          signal: t.signal,
        });
        expect(response.headers.get("Content-Encoding")).toBe(encoding);
        let reader = response
          .body!.pipeThrough(new TextDecoderStream())
          .getReader();
        let html = "";
        while (!html.includes("<main>")) {
          let { value, done } = await reader.read();
          expect(done).toBe(false);
          html += value;
        }
        // We must receive the first chunk before allowing the rest to exist.
        finish();
        while (true) {
          let { value, done } = await reader.read();
          if (done) break;
          html += value;
        }
        expect(html).toBe("<main></main>");
      }
    },
  );

  it("serves the healthcheck route", async () => {
    let response = await router.fetch(
      new URL(routes.healthcheck.href(), "http://localhost"),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe(
      "text/plain; charset=utf-8",
    );
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("Cross-Origin-Opener-Policy")).toBe(
      "same-origin",
    );
    expect(response.headers.get("Referrer-Policy")).toBe(
      "strict-origin-when-cross-origin",
    );
    expect(response.headers.get("Permissions-Policy")).toBe(
      "camera=(), geolocation=(), microphone=()",
    );
    expect(response.headers.has("Strict-Transport-Security")).toBe(false);
    expect(response.headers.get("Surrogate-Key")).toBe(null);
    expect(await response.text()).toBe("OK");
  });

  it("tags root public files for targeted CDN purging", async () => {
    let response = await router.fetch("http://localhost/favicon.ico");

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe(
      "no-store, must-revalidate",
    );
    expect(response.headers.get("Surrogate-Key")).toBe("static-assets");
  });

  it("does not serve shared assets outside the asset server", async () => {
    for (let pathname of ["/font/inter-roman-latin-var.woff2", "/icons.svg"]) {
      let response = await router.fetch(`http://localhost${pathname}`);
      expect(response.status).toBe(404);
    }
  });

  it("keeps missing assets out of shared caches", async () => {
    let response = await router.fetch(
      "http://localhost/assets/blog-images/headers/missing.@abc123.png?transform=webp-480",
    );

    expect(response.status).toBe(404);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("Surrogate-Key")).toBe(null);
  });

  it("serves the blog RSS route", async () => {
    let response = await router.fetch(
      new URL(routes.blog.rss.href(), "http://localhost"),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/xml");

    let xml = await response.text();
    expect(xml).toContain("<rss");
    expect(xml).toContain("<title>Remix Blog</title>");
    expect(xml).toContain("<link>https://remix.run/blog</link>");
  });

  it("redirects the Jam index to the 2026 archive", async () => {
    let response = await router.fetch(
      new URL(routes.jam.index.href(), "http://localhost"),
      { redirect: "manual" },
    );

    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe(
      routes.jam.y2026.index.href(),
    );
  });

  it("redirects a trailing slash to the canonical page URL", async () => {
    let response = await router.fetch(
      `http://localhost${routes.jam.index.href()}/`,
      { redirect: "manual" },
    );

    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe(routes.jam.index.href());
  });

  it("rejects protocol-relative paths and unmatched mutations without redirecting", async () => {
    let protocolRelative = await router.fetch(
      "https://remix.run//attacker.example/",
      { redirect: "manual" },
    );
    expect(protocolRelative.status).toBe(404);
    expect(protocolRelative.headers.has("Location")).toBe(false);

    let unmatchedPost = await router.fetch(
      `http://localhost${routes.jam.index.href()}/`,
      {
        method: "POST",
        redirect: "manual",
      },
    );
    expect(unmatchedPost.status).toBe(404);
    expect(unmatchedPost.headers.has("Location")).toBe(false);
  });

  it("maps legacy redirects from the redirects file", async () => {
    let response = await router.fetch("http://localhost/discord", {
      redirect: "manual",
    });

    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe(
      "https://discord.com/invite/xwx7mMzVkA",
    );
  });

  it("renders the branded fallback for unmatched routes", async () => {
    let response = await router.fetch("http://localhost/not-a-route");

    expect(response.status).toBe(404);
    expect(response.headers.get("Content-Type")?.toLowerCase()).toBe(
      "text/html; charset=utf-8",
    );
    expect(await response.text()).toMatch(/<main[ >]/);
  });

  it("enforces cross-origin protection on form posts", async () => {
    let postTheme = (headers?: HeadersInit) => {
      let formData = new FormData();
      formData.set("theme", "dark");
      return router.fetch(
        new Request(
          new URL(routes.jam.y2026.theme.href(), "http://localhost"),
          {
            body: formData,
            headers,
            method: "POST",
            redirect: "manual",
          },
        ),
      );
    };

    let sameOrigin = await postTheme({ "Sec-Fetch-Site": "same-origin" });
    expect(sameOrigin.status).toBe(303);
    expect(sameOrigin.headers.get("Set-Cookie")).toContain(
      "remix_jam_2026_theme",
    );

    let nonBrowser = await postTheme();
    expect(nonBrowser.status).toBe(303);

    let crossSite = await postTheme({ "Sec-Fetch-Site": "cross-site" });
    expect(crossSite.status).toBe(403);

    let crossOrigin = await postTheme({ Origin: "https://example.com" });
    expect(crossOrigin.status).toBe(403);
  });

  it("rejects oversized form payloads and file uploads with 413", async () => {
    let oversized = await router.fetch(
      new Request(new URL(routes.jam.y2026.theme.href(), "http://localhost"), {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "Sec-Fetch-Site": "same-origin",
        },
        body: `theme=${"a".repeat(20 * 1024)}`,
      }),
    );
    expect(oversized.status).toBe(413);
    expect(oversized.headers.get("Cache-Control")).toBe("private, no-store");

    let fileBody = new FormData();
    fileBody.set(
      "upload",
      new File(["hello"], "test.txt", { type: "text/plain" }),
    );
    let fileUpload = await router.fetch(
      new Request(new URL(routes.jam.y2026.theme.href(), "http://localhost"), {
        method: "POST",
        headers: { "Sec-Fetch-Site": "same-origin" },
        body: fileBody,
      }),
    );
    expect(fileUpload.status).toBe(413);
    expect(fileUpload.headers.get("Cache-Control")).toBe("private, no-store");

    let malformed = await router.fetch(
      new Request(new URL(routes.jam.y2026.theme.href(), "http://localhost"), {
        method: "POST",
        headers: {
          "Content-Type": "multipart/form-data; boundary=broken",
          "Sec-Fetch-Site": "same-origin",
        },
        body: "--broken\r\nnot-a-valid-multipart-body",
      }),
    );
    expect(malformed.status).toBe(400);
    expect(malformed.headers.get("Cache-Control")).toBe("private, no-store");
  });
});

describe("canonical URLs", () => {
  let router: ReturnType<typeof createAppRouter>;

  beforeEach(() => {
    router = createAppRouter();
  });

  it("canonicalizes pages to remix.run without the query string", async () => {
    let response = await router.fetch(
      "https://staging.example/blog?utm_source=test",
    );

    expect(response.status).toBe(200);
    expect(getCanonicalLinks(await response.text())).toEqual([
      "https://remix.run/blog",
    ]);
  });

  it("keeps the local origin during development", async () => {
    let response = await router.fetch("http://localhost:44100/brand");

    expect(getCanonicalLinks(await response.text())).toEqual([
      "http://localhost:44100/brand",
    ]);
  });

  it("does not canonicalize not-found pages", async () => {
    let response = await router.fetch("https://remix.run/not-a-route");

    expect(response.status).toBe(404);
    expect(getCanonicalLinks(await response.text())).toEqual([]);
  });

  it("points Markdown representations at their HTML pages", async () => {
    let [post] = getBlogPostListings();

    let postMarkdown = await router.fetch(
      new URL(
        routes.blog.post.href({ slug: post.slug, ext: "md" }),
        "https://remix.run",
      ),
    );
    expect(postMarkdown.headers.get("Link")).toBe(
      `<https://remix.run${routes.blog.post.href({ slug: post.slug })}>; rel="canonical"`,
    );

    let homeMarkdown = await router.fetch(
      new URL(routes.homeMarkdown.href(), "https://remix.run"),
    );
    expect(homeMarkdown.headers.get("Link")).toBe(
      `<https://remix.run/>; rel="canonical", <${routes.llms.href()}>; rel="describedby"`,
    );

    let llms = await router.fetch(
      new URL(routes.llms.href(), "https://remix.run"),
    );
    expect(llms.headers.get("Link")).toBe(
      '<https://remix.run/>; rel="canonical"',
    );
  });
});

function getCanonicalLinks(html: string) {
  return Array.from(
    html.matchAll(/<link\b[^>]*\brel="canonical"[^>]*>/g),
    (match) => match[0].match(/\bhref="([^"]+)"/)?.[1],
  );
}
