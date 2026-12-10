import type { ManagedHeadTag } from "../ui/public/document-head.ts";
import { assetPaths } from "./public/asset-paths.ts";
import { getCanonicalOrigin } from "./public/canonical-url.ts";
import { createSocialHeadTags } from "./public/social-head-tags.ts";

type SocialHeadTagsProps = {
  requestUrl: string | URL;
  title?: string;
  description?: string;
  url?: string;
  image?: string;
  imageAlt?: string;
  twitterCreator?: string;
  twitterSite?: string;
};

export function getSocialHeadTags(props: SocialHeadTagsProps) {
  let requestUrl = new URL(props.requestUrl);
  let canonicalOrigin = getCanonicalOrigin(requestUrl);
  let pageUrl = props.url ?? `${canonicalOrigin}${requestUrl.pathname}`;
  let imageUrl = resolveUrl(
    props.image ?? assetPaths.marketing.defaultOgImage,
    `${canonicalOrigin}${requestUrl.pathname}`,
  );

  return createSocialHeadTags({
    title: props.title,
    description: props.description,
    url: pageUrl,
    imageUrl,
    imageAlt: props.imageAlt,
    twitterCreator: props.twitterCreator,
    twitterSite: props.twitterSite,
  }) satisfies ManagedHeadTag[];
}

function resolveUrl(value: string, baseUrl: string) {
  if (/^https?:\/\//.test(value)) return value;

  return new URL(value, baseUrl).toString();
}
