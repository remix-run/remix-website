import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { readFile } from "node:fs/promises";
import * as os from "node:os";
import path from "node:path";
import getEmojiRegex from "emoji-regex";
import { createFsFileCache, type FileCache } from "remix/assets";
import { redirect } from "remix/response/redirect";
import { createAction } from "remix/router";
import satori from "satori";
import sharp from "sharp";
import {
  getBlogPostOgData,
  type BlogAuthor,
  type BlogPostOgData,
} from "../data/blog.ts";
import { routes } from "../routes.ts";
import { CACHE } from "../utils/cache-control.ts";

type OgNode = {
  type: string;
  props: {
    style?: Record<string, unknown>;
    children?: OgNode | OgNode[] | string;
    [key: string]: unknown;
  };
};

let ogImageCacheDirectory =
  process.env.OG_IMAGE_CACHE_DIR ?? createProcessOgImageCacheDirectory();

let defaultOgImageCache = createFsFileCache({
  directory: ogImageCacheDirectory,
  maxEntries: 256,
  maxFileSize: 4 * 1024 * 1024,
  maxTotalSize: 64 * 1024 * 1024,
});

export function createBlogOgImageAction(
  options: {
    cache?: FileCache;
    renderPng?: (post: BlogPostOgData) => Promise<Uint8Array | null>;
  } = {},
) {
  let cache = options.cache ?? defaultOgImageCache;
  let renderPng = options.renderPng ?? generateOgImagePng;
  let pendingRenders = new Map<string, Promise<Uint8Array | null>>();

  async function getOrCreatePng(
    slug: string,
    post: BlogPostOgData,
  ): Promise<Uint8Array | null> {
    let key = createOgImageCacheKey(slug, post);
    let pending = pendingRenders.get(key);
    if (pending) return pending;

    let task = loadOrRenderOgImagePng(key, post, cache, renderPng).finally(
      () => {
        pendingRenders.delete(key);
      },
    );
    pendingRenders.set(key, task);
    return task;
  }

  return createAction(routes.blogOgImage, async ({ params, request }) => {
    let slug = params.slug;
    let post = slug ? getBlogPostOgData(slug) : null;
    if (!slug || !post) {
      return new Response("Not Found", {
        status: 404,
        headers: {
          "Cache-Control": CACHE.PRIVATE,
          "Content-Type": "text/plain; charset=utf-8",
        },
      });
    }

    // Redirect query-string requests to the canonical path so cache-busting
    // params cannot force origin renders. Edge deduplication of the 301 itself
    // can be added via a Fastly `vcl_recv` query-stripping rule.
    let requestUrl = new URL(request.url);
    if (requestUrl.search !== "") {
      return redirect(routes.blogOgImage.href({ slug }), {
        status: 301,
        headers: {
          "Cache-Control": `public, max-age=${60 * 60 * 24}`,
          "Surrogate-Key": CACHE.DOCUMENT["Surrogate-Key"],
        },
      });
    }

    let pngData: Uint8Array | null;
    try {
      pngData = await getOrCreatePng(slug, post);
    } catch (error) {
      console.error(error);
      return new Response("Failed to generate image", {
        status: 500,
        headers: {
          "Cache-Control": CACHE.PRIVATE,
          "Content-Type": "text/plain; charset=utf-8",
        },
      });
    }

    if (pngData === null) {
      return new Response("Not Found", {
        status: 404,
        headers: {
          "Cache-Control": CACHE.PRIVATE,
          "Content-Type": "text/plain; charset=utf-8",
        },
      });
    }

    return new Response(Uint8Array.from(pngData), {
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": `public, max-age=${60 * 60 * 24}`,
        "Surrogate-Control": "max-age=86400, stale-while-revalidate=604800",
        "Surrogate-Key": CACHE.DOCUMENT["Surrogate-Key"],
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  });
}

export let blogOgImageAction = createBlogOgImageAction();

export async function warmBlogOgImage(slug: string): Promise<boolean> {
  let post = getBlogPostOgData(slug);
  if (!post) return false;
  let key = createOgImageCacheKey(slug, post);
  let png = await loadOrRenderOgImagePng(
    key,
    post,
    defaultOgImageCache,
    generateOgImagePng,
  );
  if (png === null) return false;
  // Confirm the cache actually retained the file (not silently skipped for size/quota).
  return (await defaultOgImageCache.get(key)) !== null;
}

async function loadOrRenderOgImagePng(
  key: string,
  post: BlogPostOgData,
  cache: FileCache,
  renderPng: (post: BlogPostOgData) => Promise<Uint8Array | null>,
): Promise<Uint8Array | null> {
  try {
    let cached = await cache.get(key);
    if (cached) {
      return new Uint8Array(await cached.arrayBuffer());
    }
  } catch (error) {
    console.error("[og-image] Failed to read cache:", error);
  }

  let pngData = await renderPng(post);
  if (pngData === null) return null;

  try {
    await cache.put(
      key,
      new File([Uint8Array.from(pngData)], `${key}.png`, { type: "image/png" }),
    );
  } catch (error) {
    console.error("[og-image] Failed to write cache:", error);
  }

  return pngData;
}

async function generateOgImagePng(
  post: BlogPostOgData,
): Promise<Uint8Array | null> {
  let svg = await createOgImageSVG(post);
  if (svg === null) return null;
  return renderSvgToPng(svg);
}

function createOgImageCacheKey(slug: string, post: BlogPostOgData): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        slug,
        title: post.title,
        dateDisplay: post.dateDisplay,
        ogImage: post.ogImage ?? null,
        authors: post.authors,
      }),
    )
    .digest("hex");
}

function createProcessOgImageCacheDirectory(): string {
  let directory = mkdtempSync(path.join(os.tmpdir(), "remix-website-og-"));
  process.once("exit", () => {
    rmSync(directory, { recursive: true, force: true });
  });
  return directory;
}

async function createOgImageSVG(post: BlogPostOgData): Promise<string | null> {
  let ogImage = post.ogImage;
  if (ogImage !== undefined && !isSafeBlogOgImagePath(ogImage)) {
    return null;
  }

  let [ogImageAssets, customBackgroundDataUri, authorAvatarDataUris] =
    await Promise.all([
      getOgImageAssets(),
      ogImage !== undefined
        ? loadLocalImageDataUri(
            PUBLIC_BLOG_IMAGES_DIR,
            ogImage.slice(BLOG_IMAGES_PREFIX.length),
          )
        : Promise.resolve(undefined),
      Promise.all(
        post.authors.map((author) =>
          author.avatar.startsWith(AUTHORS_PREFIX)
            ? loadLocalImageDataUri(
                PUBLIC_AUTHORS_DIR,
                author.avatar.slice(AUTHORS_PREFIX.length),
              )
            : Promise.resolve(null),
        ),
      ),
    ]);

  if (ogImage !== undefined && customBackgroundDataUri === null) {
    return null;
  }

  let backgroundImageDataUri =
    customBackgroundDataUri ??
    `data:image/png;base64,${ogImageAssets.socialBackgroundBase64}`;
  let rootNode = createOgRootNode(
    {
      title: stripEmojis(post.title),
      displayDate: stripEmojis(post.dateDisplay),
      authors: post.authors,
    },
    backgroundImageDataUri,
    authorAvatarDataUris,
  );
  return satori(rootNode, {
    width: 2400,
    height: 1256,
    fonts: [
      {
        name: PRIMARY_FONT,
        data: ogImageAssets.interRegular,
        weight: 400,
        style: "normal",
      },
      {
        name: PRIMARY_FONT,
        data: ogImageAssets.interBold,
        weight: 700,
        style: "normal",
      },
    ],
  });
}

function createOgRootNode(
  data: {
    title: string;
    displayDate: string;
    authors: BlogAuthor[];
  },
  backgroundImageDataUri: string,
  authorAvatarDataUris: Array<string | null>,
): OgNode {
  let titleSize = data.title.length > 50 ? 110 : 144;
  let backgroundStyles = {
    backgroundImage: `url("${backgroundImageDataUri}")`,
    backgroundSize: "100% 100%",
    backgroundRepeat: "no-repeat",
  };

  return {
    type: "div",
    props: {
      style: {
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        width: "100%",
        height: "100%",
        fontFamily: PRIMARY_FONT,
        color: PRIMARY_TEXT_COLOR,
        padding: "144px",
        ...backgroundStyles,
      },
      children: [
        {
          type: "div",
          props: {
            style: {
              display: "flex",
              flexDirection: "column",
              width: 1800,
            },
            children: [
              {
                type: "div",
                props: {
                  style: {
                    fontSize: 48,
                    ...PAGE_BODY_TYPOGRAPHY,
                    margin: 0,
                    textTransform: "uppercase",
                  },
                  children: data.displayDate,
                },
              },
              {
                type: "div",
                props: {
                  style: {
                    ...PAGE_TITLE_TYPOGRAPHY,
                    fontSize: titleSize,
                    margin: 0,
                  },
                  children: data.title,
                },
              },
            ],
          },
        },
        createAuthorsNode(data.authors, authorAvatarDataUris),
      ],
    },
  };
}

function createAuthorsNode(
  authors: BlogAuthor[],
  authorAvatarDataUris: Array<string | null>,
): OgNode {
  let picDimensions = authors.length * -40 + 280;
  return {
    type: "div",
    props: {
      style: { display: "flex", flexDirection: "column", gap: 48 },
      children: authors.map(({ name, title }, index) => {
        let avatarDataUri = authorAvatarDataUris[index];
        let children: OgNode[] = [];
        if (avatarDataUri) {
          children.push({
            type: "img",
            props: {
              width: picDimensions,
              height: picDimensions,
              alt: "",
              src: avatarDataUri,
              style: {
                marginLeft: 0,
                borderRadius: 9999,
              },
            },
          });
        }
        children.push({
          type: "div",
          props: {
            style: {
              display: "flex",
              flexDirection: "column",
              marginLeft: avatarDataUri ? 48 : 0,
            },
            children: [
              {
                type: "div",
                props: {
                  style: {
                    ...PAGE_TITLE_TYPOGRAPHY,
                    fontSize: authors.length * -8 + 80,
                  },
                  children: name,
                },
              },
              {
                type: "div",
                props: {
                  style: {
                    ...PAGE_BODY_TYPOGRAPHY,
                    fontSize: 40,
                  },
                  children: title,
                },
              },
            ],
          },
        });
        return {
          type: "div",
          props: {
            style: {
              display: "flex",
              width: 1600,
              alignItems: "center",
            },
            children,
          },
        };
      }),
    },
  };
}

function toArrayBuffer(buffer: Buffer): ArrayBuffer {
  return buffer.buffer.slice(
    buffer.byteOffset,
    buffer.byteOffset + buffer.byteLength,
  ) as ArrayBuffer;
}

// satori draws text as paths and inlines images as data URIs, so sharp can
// rasterize and compress the SVG in one pass.
async function renderSvgToPng(svg: string): Promise<Uint8Array> {
  return sharp(Buffer.from(svg))
    .png({ compressionLevel: 9, effort: 6 })
    .toBuffer();
}

async function getOgImageAssets(): Promise<OgImageAssets> {
  if (!ogImageAssetsPromise) {
    ogImageAssetsPromise = loadOgImageAssets();
  }
  return ogImageAssetsPromise;
}

async function loadOgImageAssets(): Promise<OgImageAssets> {
  let [interBoldBuffer, interRegularBuffer, socialBackgroundBuffer] =
    await Promise.all([
      readFile(
        path.join(
          process.cwd(),
          "public/blog-images/og-fonts/inter-bold-basic-latin.woff",
        ),
      ),
      readFile(
        path.join(
          process.cwd(),
          "public/blog-images/og-fonts/inter-regular-basic-latin.woff",
        ),
      ),
      readFile(
        path.join(process.cwd(), "public/blog-images/social-background.png"),
      ),
    ]);

  return {
    interBold: toArrayBuffer(interBoldBuffer),
    interRegular: toArrayBuffer(interRegularBuffer),
    socialBackgroundBase64: socialBackgroundBuffer.toString("base64"),
  };
}

function stripEmojis(value: string): string {
  return value.replace(getEmojiRegex(), "").replace(/\s+/g, " ").trim();
}

function isSafeBlogOgImagePath(value: string): boolean {
  if (!/^\/blog-images\/[a-zA-Z0-9._/-]+\.(?:png|jpe?g|webp)$/i.test(value)) {
    return false;
  }
  let segments = value.slice(BLOG_IMAGES_PREFIX.length).split("/");
  return segments.every(
    (segment) => segment !== "" && segment !== "." && segment !== "..",
  );
}

function resolveContainedPath(
  baseDir: string,
  relativePath: string,
): string | null {
  let resolved = path.resolve(baseDir, relativePath);
  let relative = path.relative(baseDir, resolved);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    return null;
  }
  return resolved;
}

function getLocalImageMimeType(filePath: string): string | null {
  switch (path.extname(filePath).toLowerCase()) {
    case ".png":
      return "image/png";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".webp":
      return "image/webp";
    default:
      return null;
  }
}

async function loadLocalImageDataUri(
  baseDir: string,
  relativePath: string,
): Promise<string | null> {
  let resolvedPath = resolveContainedPath(baseDir, relativePath);
  if (!resolvedPath) return null;
  let mimeType = getLocalImageMimeType(resolvedPath);
  if (!mimeType) return null;

  try {
    let buffer = await readFile(resolvedPath);
    return `data:${mimeType};base64,${buffer.toString("base64")}`;
  } catch (error) {
    let code = (error as NodeJS.ErrnoException | null)?.code;
    if (code === "ENOENT" || code === "EISDIR") {
      return null;
    }
    throw error;
  }
}

let BLOG_IMAGES_PREFIX = "/blog-images/";
let AUTHORS_PREFIX = "/authors/";
let PUBLIC_BLOG_IMAGES_DIR = path.resolve(process.cwd(), "public/blog-images");
let PUBLIC_AUTHORS_DIR = path.resolve(process.cwd(), "public/authors");
let PRIMARY_TEXT_COLOR = "#ffffff";
let PRIMARY_FONT = "Inter";

let PAGE_TITLE_TYPOGRAPHY = {
  fontWeight: 700,
  lineHeight: 1,
  letterSpacing: "-0.02em",
  color: PRIMARY_TEXT_COLOR,
};
let PAGE_BODY_TYPOGRAPHY = {
  fontWeight: 400,
  lineHeight: 1.4,
  letterSpacing: "-0.008px",
  color: PRIMARY_TEXT_COLOR,
};
let ogImageAssetsPromise: Promise<OgImageAssets> | undefined;

type OgImageAssets = {
  interBold: ArrayBuffer;
  interRegular: ArrayBuffer;
  socialBackgroundBase64: string;
};
