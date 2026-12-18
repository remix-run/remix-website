import { expect } from "remix/assert";
import { describe, it } from "remix/test";
import { getBlogImageAsset } from "../utils/blog-image-assets.ts";
import { processMarkdown } from "./md.ts";

describe("Untrusted Markdown", () => {
  it("removes unsafe URL schemes while preserving safe links and images", async () => {
    let { html } = await processMarkdown(
      `
[JavaScript](javascript:alert(1))
[Data](data:text/html,<script>alert(1)</script>)
[VBScript](vbscript:msgbox(1))
[Website](https://remix.run)
[Email](mailto:hello@remix.run)
[Relative](/newsletter)

![JavaScript image](javascript:alert(1))
![Insecure image](http://example.com/image.png)
![Secure image](https://example.com/image.png)
![Relative image](/newsletter/1/image/cover.png)
`,
      { allowHtml: false },
    );

    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("data:text/html");
    expect(html).not.toContain("vbscript:");
    expect(html).not.toContain('src="http://example.com/image.png"');
    expect(html).toContain('href="https://remix.run"');
    expect(html).toContain('href="mailto:hello@remix.run"');
    expect(html).toContain('href="/newsletter"');
    expect(html).toContain('src="https://example.com/image.png"');
    expect(html).toContain('src="/newsletter/1/image/cover.png"');
  });

  it("prefixes generated heading IDs to prevent DOM clobbering", async () => {
    let { html } = await processMarkdown("## Current", { allowHtml: false });

    expect(html).toContain('id="newsletter-content-current"');
    expect(html).toContain('href="#newsletter-content-current"');
  });

  it("preserves trusted syntax-highlighting output", async () => {
    let { html } = await processMarkdown("```js\nlet answer = 42\n```", {
      allowHtml: false,
    });

    expect(html).toContain('data-code-block=""');
    expect(html).toContain('class="codeblock-line"');
    expect(html).toContain("color: var(--base");
  });

  it("drops raw HTML instead of parsing it", async () => {
    let { html } = await processMarkdown(
      '<img src="https://example.com/a.png" onerror="alert(1)"><script>alert(1)</script>\n\nText',
      { allowHtml: false },
    );

    expect(html).not.toContain("<img");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("onerror");
    expect(html).toContain("<p>Text</p>");
  });

  it("ignores oversized code-fence line ranges while highlighting normal ranges", async () => {
    let oversized = await processMarkdown(
      "```js lines=[1-100000000]\nlet a = 1\n```\n\n```js lines=[1..100000000]\nlet b = 2\n```",
      { allowHtml: false },
    );
    expect(oversized.html).not.toContain('data-highlight="true"');

    let normal = await processMarkdown(
      "```js lines=[1…3]\nlet a = 1\nlet b = 2\nlet c = 3\n```",
      { allowHtml: false },
    );
    expect(normal.html).toContain('data-highlight="true"');
  });
});

describe("Markdown images", () => {
  it("uses the current request's image resolver with a cached processor", async () => {
    let first = await processMarkdown("![First](cover.png)", {
      allowHtml: false,
      resolveImageUrl: () => "/newsletter/1/image/cover.png",
    });
    let second = await processMarkdown("![Second](cover.png)", {
      allowHtml: false,
      resolveImageUrl: () => "/newsletter/2/image/cover.png",
    });

    expect(first.html).toContain('src="/newsletter/1/image/cover.png"');
    expect(second.html).toContain('src="/newsletter/2/image/cover.png"');
  });

  it("optimizes Markdown, reference, and nested raw HTML images identically without touching code blocks", async () => {
    let { html } = await processMarkdown(`
![Alt](/blog-images/social-background.png)

![Alt][reference]

[reference]: /blog-images/social-background.png

<figure>
  <p><img src="/blog-images/social-background.png" alt="Alt"></p>
</figure>

\`\`\`ts
let image = "<img src='/blog-images/social-background.png'>";
\`\`\`
`);

    let imageAsset = await getBlogImageAsset(
      "/blog-images/social-background.png",
    );
    expect(imageAsset.fullSrc).not.toContain("transform=");

    let images = [...html.matchAll(/<img\b[^>]*>/g)].map((match) =>
      Object.fromEntries(
        [...match[0].matchAll(/([\w-]+)="([^"]*)"/g)].map(([, name, value]) => [
          name,
          value,
        ]),
      ),
    );

    expect(images.length).toBe(3);
    expect(images[0]).toEqual({
      alt: "Alt",
      "data-full-src": imageAsset.fullSrc!,
      decoding: "async",
      height: "1256",
      loading: "lazy",
      sizes: "(min-width: 768px) 768px, 100vw",
      src: imageAsset.src,
      srcset: imageAsset.srcSet!,
      width: "2400",
    });
    expect(images[1]).toEqual(images[0]);
    expect(images[2]).toEqual(images[0]);
    expect(html).toContain('data-code-block=""');
  });
});
