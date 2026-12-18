import assert from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { LRUCache } from "lru-cache";
import yaml from "yaml";
import { parseFrontmatter } from "./frontmatter.ts";
import { processMarkdown } from "./md.ts";

const DATA_DIRECTORY = path.join(process.cwd(), "data");
const POSTS_DIRECTORY = path.join(DATA_DIRECTORY, "posts");
const AUTHORS_FILE_PATH = path.join(DATA_DIRECTORY, "authors.yml");

const shouldCacheBlogData = process.env.NODE_ENV === "production";
const cachedPostContentsBySlug = shouldCacheBlogData
  ? readPostContentsBySlug()
  : undefined;

const AUTHORS: BlogAuthor[] = yaml.parse(
  readFileSync(AUTHORS_FILE_PATH, "utf8"),
);
const AUTHOR_NAMES = AUTHORS.map((a) => a.name);

const postsCache = new LRUCache<string, BlogPost>({
  maxSize: 1024 * 1024 * 12,
  sizeCalculation(value, key) {
    return JSON.stringify(value).length + (key ? key.length : 0);
  },
});

export async function getBlogPost(slug: string): Promise<BlogPost> {
  if (shouldCacheBlogData) {
    let cached = postsCache.get(slug);
    if (cached) return cached;
  }

  let posts = getPostContentsBySlug();
  if (!Object.hasOwn(posts, slug)) {
    throw new Response("Not Found", { status: 404, statusText: "Not Found" });
  }
  let contents = posts[slug];

  let result = await processMarkdown(contents);
  let { attributes, html } = result;
  assert(
    isMarkdownPostFrontmatter(attributes),
    `Invalid post frontmatter in ${slug}`,
  );

  let validatedAuthors = getValidAuthorNames(attributes.authors);
  if (validatedAuthors.length === 0) {
    console.warn(
      "The author info in `%s` is incorrect and should be fixed to match what’s in the `authors.yaml` file.",
      slug,
    );
  }
  attributes.authors = validatedAuthors;

  assert(
    isMarkdownPostFrontmatter(attributes),
    `Invalid post frontmatter in ${slug}`,
  );

  let post: BlogPost = {
    ...attributes,
    authors: attributes.authors
      .map(getAuthor)
      .filter((a): a is BlogAuthor => !!a),
    dateDisplay: formatDate(attributes.date),
    html,
  };
  if (shouldCacheBlogData) postsCache.set(slug, post);
  return post;
}

let postListings: Array<MarkdownPostListing> | undefined;

/**
 * The listing only renders frontmatter, so it parses frontmatter instead of
 * running every post through the markdown/Shiki pipeline. Rendering all posts
 * just to read their titles cost ~1.1s on the first request to /blog.
 */
export function getBlogPostListings(): Array<MarkdownPostListing> {
  if (shouldCacheBlogData && postListings) return postListings;

  let listings: Array<MarkdownPostListing & { date: Date }> = [];
  for (let [slug, contents] of Object.entries(getPostContentsBySlug())) {
    let { attributes } = parseFrontmatter(contents);
    assert(
      isMarkdownPostFrontmatter(attributes),
      `Invalid post frontmatter in ${slug}`,
    );
    if (attributes.draft) continue;

    listings.push({
      slug,
      title: attributes.title,
      summary: attributes.summary,
      date: attributes.date,
      dateDisplay: formatDate(attributes.date),
      image: attributes.image,
      imageAlt: attributes.imageAlt,
      featured: attributes.featured,
    });
  }

  let sortedListings = listings
    .sort((a, b) => b.date.getTime() - a.date.getTime())
    .map(({ date: _date, ...listing }) => listing);

  if (shouldCacheBlogData) postListings = sortedListings;
  return sortedListings;
}

export function getBlogPostOgData(slug: string): BlogPostOgData | null {
  let posts = getPostContentsBySlug();
  if (!Object.hasOwn(posts, slug)) return null;

  let { attributes } = parseFrontmatter(posts[slug]);
  assert(
    isMarkdownPostFrontmatter(attributes),
    `Invalid post frontmatter in ${slug}`,
  );

  return {
    title: attributes.title,
    dateDisplay: formatDate(attributes.date),
    ogImage: attributes.ogImage,
    authors: getValidAuthorNames(attributes.authors)
      .map(getAuthor)
      .filter((a): a is BlogAuthor => !!a),
  };
}

export function getRawBlogPostMarkdown(slug: string): string {
  let posts = getPostContentsBySlug();
  if (!Object.hasOwn(posts, slug)) {
    throw new Response("Not Found", { status: 404, statusText: "Not Found" });
  }
  let contents = posts[slug];
  return contents;
}

function getPostContentsBySlug(): Record<string, string> {
  return cachedPostContentsBySlug ?? readPostContentsBySlug();
}

function readPostContentsBySlug(): Record<string, string> {
  return Object.fromEntries(
    readdirSync(POSTS_DIRECTORY, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
      .map((entry) => [
        entry.name.replace(/\.md$/, ""),
        readFileSync(path.join(POSTS_DIRECTORY, entry.name), "utf8"),
      ]),
  );
}

function getAuthor(name: string): BlogAuthor | undefined {
  return AUTHORS.find((a) => a.name === name);
}

function getValidAuthorNames(authorNames: string[]) {
  return authorNames.filter((authorName) => AUTHOR_NAMES.includes(authorName));
}

function formatDate(date: Date) {
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(date);
}

function isMarkdownPostFrontmatter(obj: any): obj is MarkdownPost {
  return (
    typeof obj === "object" &&
    obj.title &&
    obj.summary &&
    obj.date instanceof Date &&
    (typeof obj.draft === "boolean" || typeof obj.draft === "undefined") &&
    (typeof obj.featured === "boolean" ||
      typeof obj.featured === "undefined") &&
    obj.image &&
    obj.imageAlt &&
    Array.isArray(obj.authors)
  );
}

interface MarkdownPostListing {
  title: string;
  slug: string;
  summary: string;
  dateDisplay: string;
  image: string;
  imageAlt: string;
  featured?: boolean;
}

interface MarkdownPost {
  title: string;
  summary: string;
  date: Date;
  dateDisplay: string;
  draft?: boolean;
  featured?: boolean;
  image: string;
  imageAlt: string;
  ogImage?: string;
  imageDisableOverlay?: boolean;
  authors: string[];
  html: string;
}

export interface BlogAuthor {
  name: string;
  title: string;
  avatar: string;
}

export interface BlogPostOgData {
  title: string;
  dateDisplay: string;
  ogImage?: string;
  authors: BlogAuthor[];
}

interface BlogPost extends Omit<MarkdownPost, "authors"> {
  authors: BlogAuthor[];
}
