import zlib from "node:zlib";

import { asyncContext } from "remix/middleware/async-context";
import { compression } from "remix/middleware/compression";
import { cop } from "remix/middleware/cop";
import {
  createMiddleware,
  createRouter,
  type Middleware,
  type MiddlewareContext,
} from "remix/router";
import {
  FormDataParseError,
  MaxFilesExceededError,
  MaxFileSizeExceededError,
  MaxHeaderSizeExceededError,
  MaxPartsExceededError,
  MaxTotalSizeExceededError,
} from "remix/form-data-parser";
import { formData } from "remix/middleware/form-data";
import { logger } from "remix/middleware/logger";

import { rateLimit } from "./middleware/rate-limit.ts";
import { loadAssetEntry } from "./middleware/asset-entry.ts";
import { renderMiddleware } from "./middleware/render.ts";
import { rootPublicFiles } from "./middleware/root-public-files.ts";
import { securityHeaders } from "./middleware/security-headers.ts";
import { createRedirectRoutes, loadRedirectsFromFile } from "./redirects.ts";
import { routes } from "./routes.ts";
import { CACHE } from "./utils/cache-control.ts";

import rootController from "./actions/controller.tsx";
import blogController from "./actions/blog/controller.tsx";
import { catchallHandler } from "./actions/catchall.tsx";
import jamController from "./actions/jam/controller.ts";
import jam2025Controller from "./actions/jam/y2025/controller.tsx";
import jam2025GalleryController from "./actions/jam/y2025/gallery/controller.tsx";
import jam2025TicketController from "./actions/jam/y2025/ticket/controller.tsx";
import jam2026Controller from "./actions/jam/y2026/controller.tsx";
import jam2026PhotosController from "./actions/jam/y2026/photos/controller.tsx";
import jam2026TicketController from "./actions/jam/y2026/ticket/controller.tsx";
import { createNewsletterController } from "./actions/newsletter/controller.tsx";
import {
  liveNewsletterRepository,
  type NewsletterRepository,
} from "./actions/newsletter/archive.ts";
import remixHistoryController from "./actions/remix-history/controller.tsx";

let isDev = process.env.NODE_ENV !== "production";
let isTest = process.env.NODE_ENV === "test";
let shouldBypassLoopbackRateLimit = isDev;

function shouldSkipRateLimit(pathname: string) {
  return (
    pathname === "/healthcheck" ||
    pathname === "/assets" ||
    pathname.startsWith("/assets/")
  );
}

let ignoreChromeDevToolsRequest: Middleware = (context, next) => {
  if (
    isDev &&
    context.request.method === "GET" &&
    context.url.pathname === "/.well-known/appspecific/com.chrome.devtools.json"
  ) {
    return new Response(null, { status: 204 });
  }
  return next();
};

let handleFormDataErrors: Middleware = async (_context, next) => {
  try {
    return await next();
  } catch (error) {
    if (
      error instanceof MaxTotalSizeExceededError ||
      error instanceof MaxFileSizeExceededError ||
      error instanceof MaxFilesExceededError ||
      error instanceof MaxPartsExceededError ||
      error instanceof MaxHeaderSizeExceededError
    ) {
      return new Response("Payload Too Large", {
        status: 413,
        headers: {
          "Cache-Control": CACHE.PRIVATE,
          "Content-Type": "text/plain; charset=utf-8",
        },
      });
    }
    if (error instanceof FormDataParseError) {
      return new Response("Bad Request", {
        status: 400,
        headers: {
          "Cache-Control": CACHE.PRIVATE,
          "Content-Type": "text/plain; charset=utf-8",
        },
      });
    }
    throw error;
  }
};

function createAppMiddleware() {
  return createMiddleware(
    securityHeaders(),
    compression({
      // Node's default Brotli quality (11) took ~160 ms per streamed HTML
      // response; 4 costs about the same as gzip. Cached assets keep 11.
      brotli: (response) => ({
        params: {
          [zlib.constants.BROTLI_PARAM_QUALITY]: response.headers
            .get("Content-Type")
            ?.startsWith("text/html")
            ? 4
            : 11,
        },
      }),
    }),
    ignoreChromeDevToolsRequest,
    rootPublicFiles(),
    cop(),
    rateLimit({
      windowMs: 2 * 60 * 1000,
      max: 1000,
      skipLocalhost: shouldBypassLoopbackRateLimit,
      skip: (context) => shouldSkipRateLimit(context.url.pathname),
    }),
    handleFormDataErrors,
    // Forms on this site only submit small text fields; disallow file uploads
    // and bound total body memory well below the 41 MiB parser default.
    formData({
      maxFiles: 0,
      maxFileSize: 4 * 1024,
      maxHeaderSize: 4 * 1024,
      maxParts: 32,
      maxTotalSize: 16 * 1024,
    }),
    asyncContext(),
    loadAssetEntry(),
    renderMiddleware,
    isTest ? logger({ log() {} }) : logger(),
  );
}

export type AppContext = MiddlewareContext<
  ReturnType<typeof createAppMiddleware>
>;

declare module "remix" {
  interface RouterTypes {
    context: AppContext;
  }
}

export function createAppRouter(
  options: {
    newsletterRepository?: NewsletterRepository;
  } = {},
) {
  let appRouter = createRouter({
    middleware: createAppMiddleware(),
    defaultHandler: catchallHandler,
  });

  appRouter.map(routes, rootController);
  appRouter.map(routes.blog, blogController);
  appRouter.map(routes.remixHistory, remixHistoryController);
  appRouter.map(routes.jam, jamController);
  appRouter.map(routes.jam.y2025, jam2025Controller);
  appRouter.map(routes.jam.y2025.gallery, jam2025GalleryController);
  appRouter.map(routes.jam.y2025.ticket, jam2025TicketController);
  appRouter.map(routes.jam.y2026, jam2026Controller);
  appRouter.map(routes.jam.y2026.ticket, jam2026TicketController);
  appRouter.map(routes.jam.y2026.photos, jam2026PhotosController);
  appRouter.map(
    routes.newsletter,
    createNewsletterController(
      options.newsletterRepository ?? liveNewsletterRepository,
    ),
  );

  let redirects = loadRedirectsFromFile();
  let { redirectRoutes, redirectController } = createRedirectRoutes(redirects);
  appRouter.map(redirectRoutes, redirectController);

  return appRouter;
}

export let router = createAppRouter();
