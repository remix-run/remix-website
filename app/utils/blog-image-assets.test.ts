import { expect } from "remix/assert";
import { describe, it } from "remix/test";

import { getAuthorImageAsset, getBlogImageAsset } from "./blog-image-assets.ts";

describe("Blog image assets", () => {
  it("optimizes local blog and author images and ignores non-matching sources", async () => {
    let blogAsset = await getBlogImageAsset(
      "/blog-images/social-background.png",
    );
    expect(blogAsset.width).toBe(2400);
    expect(blogAsset.height).toBe(1256);
    expect(blogAsset.src).toContain("transform=webp-1600");
    expect(blogAsset.fullSrc).toBe("/assets/blog-images/social-background.png");
    expect(blogAsset.srcSet).toContain("transform=webp-480 480w");

    let authorAsset = await getAuthorImageAsset(
      "/authors/profile-jacob-ebey.png",
    );
    expect(authorAsset.width).toBeGreaterThan(0);
    expect(authorAsset.height).toBeGreaterThan(0);
    expect(authorAsset.src).toContain("transform=webp");
    expect(authorAsset.fullSrc).toBe(undefined);

    expect(await getBlogImageAsset("https://example.com/photo.png")).toEqual({
      src: "https://example.com/photo.png",
    });
  });

  it("falls back to the original source when optimization fails", async (t) => {
    let errorSpy = t.mock.method(console, "error", () => {});
    let source = "/blog-images/does-not-exist.png";

    expect(await getBlogImageAsset(source)).toEqual({ src: source });
    expect(errorSpy.mock.calls.length).toBe(1);
  });
});
