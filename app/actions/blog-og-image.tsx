import { readFile } from "node:fs/promises";
import path from "node:path";
import getEmojiRegex from "emoji-regex";
import * as s from "remix/data-schema";
import satori from "satori";
import sharp from "sharp";
import { createAction } from "remix/router";
import { routes } from "../routes.ts";

type ParsedOgImageQuery =
  | { success: true; value: OgImageQuery }
  | { success: false; error: string };

type OgNode = {
  type: string;
  props: {
    style?: Record<string, unknown>;
    children?: OgNode | OgNode[] | string;
    [key: string]: unknown;
  };
};

export let blogOgImageAction = createAction(
  routes.blogOgImage,
  async ({ request }) => {
    let parsedQuery = parseOgImageQuery(request);
    if (!parsedQuery.success) {
      return Response.json({ error: parsedQuery.error }, { status: 400 });
    }

    let pngData;
    try {
      let svg = await createOgImageSVG(parsedQuery.value);
      if (svg === null) {
        return new Response("Not Found", {
          status: 404,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        });
      }
      pngData = await renderSvgToPng(svg);
    } catch (error) {
      console.error(error);
      return new Response("Failed to generate image", {
        status: 500,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }

    return new Response(Uint8Array.from(pngData), {
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": `max-age=${60 * 60 * 24}`,
      },
    });
  },
);

export function parseOgImageQuery(request: Request): ParsedOgImageQuery {
  let requestUrl = new URL(request.url);
  let searchParams = requestUrl.searchParams;

  let title = searchParams.get("title");
  let displayDate = searchParams.get("date");
  let ogImage = searchParams.get("ogImage");
  let authorNames = searchParams.getAll("authorName");
  let authorTitles = searchParams.getAll("authorTitle");

  if (
    !title ||
    !displayDate ||
    authorNames.length === 0 ||
    authorTitles.length === 0
  ) {
    return { success: false, error: "Missing required params" };
  }
  if (authorNames.length !== authorTitles.length) {
    return {
      success: false,
      error: "Number of authorNames must match number of authorTitles",
    };
  }

  let authors = authorNames.map((name, i) => ({
    name,
    title: authorTitles[i],
    imgSrc: getAuthorImgSrc(name),
  }));

  let result = s.parseSafe(ogImageQuerySchema, {
    title: stripEmojis(title),
    displayDate: stripEmojis(displayDate),
    ogImage: ogImage ?? undefined,
    authors,
  });
  if (!result.success) {
    return { success: false, error: "Invalid params" };
  }

  return { success: true, value: result.value };
}

async function createOgImageSVG(data: OgImageQuery): Promise<string | null> {
  let [ogImageAssets, customBackgroundDataUri, authorAvatarDataUris] =
    await Promise.all([
      getOgImageAssets(),
      data.ogImage !== undefined
        ? loadLocalImageDataUri(
            PUBLIC_BLOG_IMAGES_DIR,
            data.ogImage.slice(BLOG_IMAGES_PREFIX.length),
          )
        : Promise.resolve(undefined),
      Promise.all(
        data.authors.map((author) =>
          author.imgSrc
            ? loadLocalImageDataUri(
                PUBLIC_AUTHORS_DIR,
                author.imgSrc.slice(AUTHORS_PREFIX.length),
              )
            : Promise.resolve(null),
        ),
      ),
    ]);

  if (data.ogImage !== undefined && customBackgroundDataUri === null) {
    return null;
  }

  let backgroundImageDataUri =
    customBackgroundDataUri ??
    `data:image/png;base64,${ogImageAssets.socialBackgroundBase64}`;
  let rootNode = createOgRootNode(
    data,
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
  data: OgImageQuery,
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
  authors: OgImageAuthor[],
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

function getAuthorImgSrc(name: string): string {
  let authorNameSlug = name
    .toLowerCase()
    .replace(/[^a-z0-9\s_-]/g, "")
    .trim()
    .replace(/[\s_-]+/g, "-");
  if (!authorNameSlug) return "";
  return `${AUTHORS_PREFIX}profile-${authorNameSlug}.png`;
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

let ogImageAuthorSchema = s.object({
  name: s.string(),
  title: s.string(),
  imgSrc: s.string(),
});

let ogImageQuerySchema = s.object({
  title: s.string(),
  displayDate: s.string(),
  ogImage: s.optional(s.string().refine(isSafeBlogOgImagePath)),
  authors: s.array(ogImageAuthorSchema),
});

type OgImageAuthor = s.InferOutput<typeof ogImageAuthorSchema>;
type OgImageQuery = s.InferOutput<typeof ogImageQuerySchema>;

type OgImageAssets = {
  interBold: ArrayBuffer;
  interRegular: ArrayBuffer;
  socialBackgroundBase64: string;
};
