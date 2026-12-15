import { describe, it } from "remix/test";
import { expect } from "remix/assert";
import { catchallHandler } from "./catchall.tsx";
import type { AppRenderer } from "../middleware/render.ts";

function createContext(pathname: string) {
  return {
    request: new Request(`https://remix.run${pathname}`),
    render: {} as AppRenderer,
  };
}

describe("catchall route", () => {
  it("normalizes trailing slashes without dropping queries or adding extra hops", () => {
    let cases: Array<[string, string]> = [
      ["/blog/?q=routes", "https://remix.run/blog?q=routes"],
      ["/docs/en/main/guides/", "https://v2.remix.run/docs/guides/"],
    ];

    for (let [pathname, expectedLocation] of cases) {
      let response = catchallHandler(createContext(pathname));
      expect(response.status).toBe(302);
      expect(response.headers.get("Location")).toBe(expectedLocation);
    }
  });

  it("redirects docs root, legacy refs, and v2 sections to their target hosts", () => {
    let cases: Array<[string, string]> = [
      ["/docs", "https://docs.remix.run/"],
      [
        "/docs/en/main/guides/spa-mode",
        "https://v2.remix.run/docs/guides/spa-mode/",
      ],
      [
        "/docs/en/release-next/guides/spa-mode",
        "https://v2.remix.run/docs/guides/spa-mode/",
      ],
      [
        "/docs/en/2/guides/spa-mode",
        "https://v2.remix.run/docs/guides/spa-mode/",
      ],
      [
        "/docs/main/guides/spa-mode",
        "https://v2.remix.run/docs/guides/spa-mode/",
      ],
      [
        "/docs/hooks/use-fetcher",
        "https://v2.remix.run/docs/hooks/use-fetcher/",
      ],
      ["/docs/getting-started", "https://docs.remix.run/"],
    ];

    for (let [pathname, expectedLocation] of cases) {
      let response = catchallHandler(createContext(pathname));
      expect(response.status).toBe(302);
      expect(response.headers.get("Location")).toBe(expectedLocation);
    }
  });

  it("redirects v1 and semver docs paths to their matching GitHub tags", () => {
    let cases: Array<[string, string]> = [
      [
        "/docs/en/v1/guides/data-loading",
        "https://github.com/remix-run/remix/blob/remix%401.19.3/docs/guides/data-loading.md",
      ],
      [
        "/docs/v1/guides/data-loading",
        "https://github.com/remix-run/remix/blob/remix%401.19.3/docs/guides/data-loading.md",
      ],
      [
        "/docs/en/1.19.2/guides/data-loading",
        "https://github.com/remix-run/remix/blob/remix%401.19.2/docs/guides/data-loading.md",
      ],
      [
        "/docs/en/1.6.4/guides/data-loading",
        "https://github.com/remix-run/remix/blob/v1.6.4/docs/guides/data-loading.md",
      ],
    ];

    for (let [pathname, expectedLocation] of cases) {
      let response = catchallHandler(createContext(pathname));
      expect(response.status).toBe(302);
      expect(response.headers.get("Location")).toBe(expectedLocation);
    }
  });

  it("redirects resources paths to v2 with the query intact", () => {
    let response = catchallHandler(createContext("/resources?q=sessions"));
    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe(
      "https://v2.remix.run/resources?q=sessions",
    );
  });

  it("returns a blank 404 for missing static assets", async () => {
    let response = catchallHandler(createContext("/missing.js"));
    expect(response.status).toBe(404);
    expect(response.statusText).toBe("Not Found");
    expect(await response.text()).toBe("");
  });
});
