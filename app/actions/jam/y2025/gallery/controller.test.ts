import { expect } from "remix/assert";
import { describe, it, type TestContext } from "remix/test";

import { routes } from "../../../../routes.ts";
import { CACHE } from "../../../../utils/cache-control.ts";
import { env } from "../../../../utils/env.ts";
import { createRouteTestRouter } from "../../../../../test/setup.ts";
import jam2025GalleryController from "./controller.tsx";

describe("Jam 2025 gallery route", () => {
  it("renders and serves full-resolution photo downloads", async (t) => {
    mockStorefrontPhotoRequests(t);

    let router = createJam2025GalleryRouter();

    let galleryResponse = await router.fetch(
      new URL(
        `${routes.jam.y2025.gallery.index.href()}?photo=0`,
        "http://localhost:3000",
      ),
    );

    expect(galleryResponse.status).toBe(200);
    let html = await galleryResponse.text();
    expect(html).toContain('aria-label="Download full resolution image"');
    expect(html).toContain('href="/jam/2025/gallery/download?photo=0"');
    expect(html).toContain('download="remix-jam-2025-photo-1.jpg"');

    let downloadResponse = await router.fetch(
      new URL(
        `${routes.jam.y2025.gallery.download.href()}?photo=0`,
        "http://localhost:3000",
      ),
    );

    expect(downloadResponse.status).toBe(200);
    expect(downloadResponse.headers.get("Cache-Control")).toBe(CACHE.RESOURCE);
    expect(downloadResponse.headers.get("Content-Type")).toBe("image/jpeg");
    expect(downloadResponse.headers.get("Content-Disposition")).toBe(
      'attachment; filename="remix-jam-2025-photo-1.jpg"',
    );
    expect(await downloadResponse.text()).toBe("fake image");
  });

  it("rejects invalid photo indexes and surfaces upstream download failures", async (t) => {
    mockStorefrontPhotoRequests(t, { imageStatus: 500 });

    let router = createJam2025GalleryRouter();

    let missing = await router.fetch(
      new URL(
        routes.jam.y2025.gallery.download.href(),
        "http://localhost:3000",
      ),
    );
    let outOfBounds = await router.fetch(
      new URL(
        `${routes.jam.y2025.gallery.download.href()}?photo=99`,
        "http://localhost:3000",
      ),
    );
    let upstreamFailure = await router.fetch(
      new URL(
        `${routes.jam.y2025.gallery.download.href()}?photo=0`,
        "http://localhost:3000",
      ),
    );

    expect(missing.status).toBe(400);
    expect(await missing.text()).toBe("Invalid photo index");
    expect(outOfBounds.status).toBe(400);
    expect(await outOfBounds.text()).toBe("Invalid photo index");
    expect(upstreamFailure.status).toBe(502);
    expect(await upstreamFailure.text()).toBe("Unable to download photo");
  });
});

function createJam2025GalleryRouter() {
  let router = createRouteTestRouter();
  router.map(routes.jam.y2025.gallery, jam2025GalleryController);
  return router;
}

function mockStorefrontPhotoRequests(
  t: TestContext,
  { imageStatus = 200 }: { imageStatus?: number } = {},
) {
  let originalToken = env.PUBLIC_STOREFRONT_API_TOKEN;

  env.PUBLIC_STOREFRONT_API_TOKEN = "test-storefront-token";
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL) => {
    let url = String(input);

    if (url === "https://jam.remix.run/api/2026-04/graphql.json") {
      return Response.json({
        data: {
          metaobject: {
            fields: [
              {
                key: "photos",
                references: {
                  edges: [
                    {
                      node: {
                        image: {
                          url: "https://cdn.shopify.com/remix-jam-photo.jpg",
                          altText: "A Remix Jam photo",
                          width: 1200,
                          height: 800,
                        },
                      },
                    },
                  ],
                },
              },
            ],
          },
        },
      });
    }

    if (url.startsWith("https://cdn.shopify.com/remix-jam-photo.jpg")) {
      return new Response(imageStatus === 200 ? "fake image" : "error", {
        status: imageStatus,
        headers: { "Content-Type": "image/jpeg" },
      });
    }

    throw new Error(`Unexpected fetch: ${url}`);
  });

  t.after(() => {
    env.PUBLIC_STOREFRONT_API_TOKEN = originalToken;
  });
}
