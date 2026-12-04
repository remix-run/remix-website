import type { AppContext } from "../../../../router.ts";
import { CACHE } from "../../../../utils/cache-control.ts";
import { transformShopifyImageUrl } from "../public/shared.tsx";
import { getGalleryPhotos, getSelectedPhotoIndex } from "./controller.tsx";

export async function jam2025GalleryDownloadHandler({ request }: AppContext) {
  let requestUrl = new URL(request.url);
  let photos = await getGalleryPhotos();
  let selectedPhotoIndex = getSelectedPhotoIndex(
    requestUrl.searchParams.get("photo"),
    photos.length,
  );

  if (selectedPhotoIndex === null) {
    return new Response("Invalid photo index", {
      status: 400,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  let selectedPhoto = photos[selectedPhotoIndex];
  let downloadSrc = transformShopifyImageUrl(selectedPhoto.url, {
    width: 1920,
    format: "jpg",
    quality: 90,
  });

  let upstreamResponse = await fetch(downloadSrc, { signal: request.signal });
  if (!upstreamResponse.ok || !upstreamResponse.body) {
    return new Response("Unable to download photo", {
      status: 502,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  let contentType =
    upstreamResponse.headers.get("Content-Type") ?? "image/jpeg";
  let extension = getFileExtensionFromContentType(contentType);

  return new Response(upstreamResponse.body, {
    headers: {
      "Cache-Control": CACHE.RESOURCE,
      "Content-Type": contentType,
      "Content-Disposition": `attachment; filename="remix-jam-2025-photo-${selectedPhotoIndex + 1}.${extension}"`,
    },
  });
}

function getFileExtensionFromContentType(contentType: string) {
  if (contentType.includes("image/png")) return "png";
  if (contentType.includes("image/webp")) return "webp";
  return "jpg";
}
