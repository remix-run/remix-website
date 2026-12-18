import { rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "remix/test";
import { expect } from "remix/assert";

import {
  getBlogPost,
  getBlogPostListings,
  getRawBlogPostMarkdown,
} from "./blog.ts";

describe("blog data", () => {
  it("formats date-only frontmatter in UTC", async () => {
    expect((await getBlogPost("brand-new")).dateDisplay).toBe("May 6, 2026");
  });

  it("lists published posts newest first", () => {
    let timestamps = getBlogPostListings().map(({ dateDisplay }) =>
      Date.parse(`${dateDisplay} UTC`),
    );

    expect(timestamps.length).toBeGreaterThan(1);
    expect(timestamps).toEqual([...timestamps].sort((a, b) => b - a));
  });

  it("reloads changed posts outside production and excludes drafts from listings", async (t) => {
    let slug = `test-live-blog-${process.pid}`;
    let postPath = path.join(process.cwd(), "data", "posts", `${slug}.md`);
    let post = (title: string) => `---
title: ${title}
summary: Test post for live blog data.
date: 2026-08-27
draft: true
authors:
  - Brooks Lybrand
image: /blog-images/headers/remix-3-beta-preview.png
imageAlt: Test image
---
`;

    t.after(() => {
      rmSync(postPath, { force: true });
    });

    writeFileSync(postPath, post("Before edit"));
    expect((await getBlogPost(slug)).title).toBe("Before edit");
    expect(getBlogPostListings().some((listing) => listing.slug === slug)).toBe(
      false,
    );

    writeFileSync(postPath, post("After edit"));
    expect((await getBlogPost(slug)).title).toBe("After edit");
  });

  it("treats Object.prototype property names as missing posts", async () => {
    for (let slug of ["toString", "constructor", "__proto__"]) {
      let postError = await getBlogPost(slug).catch((error) => error);
      expect(postError).toBeInstanceOf(Response);
      expect((postError as Response).status).toBe(404);

      let rawError: unknown;
      try {
        getRawBlogPostMarkdown(slug);
      } catch (error) {
        rawError = error;
      }
      expect(rawError).toBeInstanceOf(Response);
      expect((rawError as Response).status).toBe(404);
    }
  });
});
