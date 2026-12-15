import { createController } from "remix/router";
import { Accept } from "remix/headers/accept";

import { routes } from "../routes.ts";
import { assetPaths } from "../utils/public/asset-paths.ts";
import { assets } from "../utils/assets.ts";
import { CACHE } from "../utils/cache-control.ts";
import {
  getCanonicalOrigin,
  getCanonicalUrl,
} from "../utils/public/canonical-url.ts";
import { getNewsletterSubscriptionStatus } from "./newsletter/subscription.tsx";
import { LandingNewsletterSubscribeForm } from "./public/remix-landing/components/feature-section.tsx";
import { blogOgImageAction } from "./blog-og-image.tsx";
import { BrandPage } from "./brand.tsx";
import { HomePage } from "./home.tsx";
import { renderHomeMarkdown } from "./home-markdown.ts";
import { getStackExplorerCodeHighlights } from "./stack-explorer-highlighting.ts";

export default createController(routes, {
  actions: {
    async assets({ request }) {
      let response = await assets.fetch(request);
      // During a rolling deploy, one machine can 404 a fingerprint that the
      // other machine just rendered. Keep that 404 out of Fastly.
      return (
        response ??
        new Response("Not found", {
          status: 404,
          headers: { "Cache-Control": CACHE.PRIVATE },
        })
      );
    },

    blogOgImage: blogOgImageAction,

    brand({ render, request }) {
      return render(<BrandPage requestUrl={request.url} />);
    },

    homeMarkdown({ request }) {
      return homeMarkdownResponse("text/markdown", {
        Link: `${homeCanonicalLink(request)}, <${routes.llms.href()}>; rel="describedby"`,
      });
    },

    async home({ render, request }) {
      let discoveryLinks = `<${routes.homeMarkdown.href()}>; rel="alternate"; type="text/markdown", <${routes.llms.href()}>; rel="describedby"`;
      let accept = Accept.from(request.headers.get("Accept"));
      let markdownQuality = accept.get("text/markdown") ?? 0;
      let htmlQuality =
        accept.get("text/html") ??
        accept.get("text/*") ??
        accept.get("*/*") ??
        0;

      // Wildcards alone keep the browser experience. Explicit Markdown wins
      // equal quality, while a higher HTML preference still gets HTML.
      if (
        markdownQuality > 0 &&
        markdownQuality <= 1 &&
        markdownQuality >= htmlQuality
      ) {
        return homeMarkdownResponse("text/markdown", {
          Link: discoveryLinks,
          Vary: "Accept",
        });
      }

      let requestUrl = new URL(request.url);
      let canonicalOrigin = getCanonicalOrigin(requestUrl);
      let pageUrl = `${canonicalOrigin}${routes.home.href()}`;
      let previewImage = `${canonicalOrigin}${assetPaths.marketing.defaultOgImage}`;
      let explorerCodeHighlights = await getStackExplorerCodeHighlights();

      return render(
        <HomePage
          explorerCodeHighlights={explorerCodeHighlights}
          pageUrl={pageUrl}
          previewImage={previewImage}
        />,
        { headers: { Link: discoveryLinks, Vary: "Accept" } },
      );
    },

    homeNewsletterSignup({ render, request }) {
      return render(
        <LandingNewsletterSubscribeForm
          status={getNewsletterSubscriptionStatus(request)}
        />,
        { headers: { "Cache-Control": CACHE.PRIVATE } },
      );
    },

    // The llms.txt index is the homepage Markdown at the conventional URL.
    llms({ request }) {
      return homeMarkdownResponse("text/plain", {
        Link: homeCanonicalLink(request),
      });
    },

    // Keep healthcheck on a stable path so deploy checks never depend on the
    // rest of the route tree.
    healthcheck() {
      return new Response("OK", {
        headers: {
          "Cache-Control": CACHE.PRIVATE,
          "Content-Type": "text/plain; charset=utf-8",
        },
      });
    },
  },
});

function homeMarkdownResponse(
  contentType: "text/markdown" | "text/plain",
  headers: Record<string, string> = {},
) {
  return new Response(renderHomeMarkdown(), {
    headers: {
      "Content-Type": `${contentType}; charset=utf-8`,
      ...headers,
      ...(process.env.NODE_ENV === "development"
        ? { "Cache-Control": "no-store" }
        : CACHE.DOCUMENT),
    },
  });
}

function homeCanonicalLink(request: Request) {
  return `<${getCanonicalUrl(new URL(request.url), routes.home.href())}>; rel="canonical"`;
}
