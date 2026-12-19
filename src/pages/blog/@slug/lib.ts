import { execFile } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { cwd } from "node:process";
import { promisify } from "node:util";

import { renderMarkdown } from "../../../lib/markdown.ts";
import {
  descriptionWithFallback,
  metadataWithFallback,
} from "../../../lib/markdownMetadata.ts";
import remarkUrlTransform from "./plugins/urlTransform.ts";
import { BLOGS_DIR, PUBLIC_DIR, publicUrlFromPath } from "./publicPaths.ts";
import type { Blog, BlogListItem, BlogMetadata } from "./types.ts";

const execFileAsync = promisify(execFile);

export const contentHtml = async (blog: BlogFile) => {
  return renderMarkdown(blog.content, {
    removeFirstHeading: true,
    applyPlugin: (processor) => processor.use(remarkUrlTransform, { blog }),
  });
};

export type BlogFile = Omit<Blog, "description" | "markdownPath"> & {
  description?: string;
  filePath: string;
  publicPath: string;
};

export { BLOGS_DIR, PUBLIC_DIR, publicUrlFromPath };
export { normalizeMarkdownResourceUrls } from "./markdownResources.ts";

export const isValidSlug = (slug: string) => {
  const slugRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
  return slugRegex.test(slug);
};

export const slugFromDirName = (dirname: string): string => {
  return dirname.replace(/^\d+-/, "");
};

export const blogUrl = (slug: string, hash = ""): string => {
  return `/blog/${slug}/${hash}`;
};

export const dirnameFromSlug = async (
  slug: string,
): Promise<string | undefined> => {
  const i = (await readdir(BLOGS_DIR, { recursive: false })).find(
    (dirname) => slugFromDirName(dirname) === slug,
  );
  return i;
};

const blogFromFile = (options: {
  filePath: string;
  dirname: string;
  slug: string;
  content: string;
  latestModifiedAt?: string;
}): BlogFile => {
  const metadata = metadataWithFallback(options.content);
  const [timestamp = ""] = options.dirname.split("-", 1);

  return {
    filePath: options.filePath,
    publicPath: publicUrlFromPath(options.filePath),
    time: Number(timestamp),
    slug: options.slug,
    title: metadata.title,
    description: metadata.description,
    content: options.content,
    latestModifiedAt: options.latestModifiedAt,
  };
};

export const latestModifiedAt = async (
  filePath: string,
): Promise<string | undefined> => {
  try {
    const { stdout } = await execFileAsync(
      "git",
      ["log", "-1", "--format=%cI", "--", filePath],
      { cwd: cwd() },
    );
    return stdout.trim() || undefined;
  } catch {
    return undefined;
  }
};

const readBlogFromDir = async (
  dirname: string,
  slug = slugFromDirName(dirname),
): Promise<BlogFile> => {
  const filePath = resolve(BLOGS_DIR, dirname, "index.md");
  const [content, modifiedAt] = await Promise.all([
    readFile(filePath, { encoding: "utf-8" }),
    latestModifiedAt(filePath),
  ]);

  return blogFromFile({
    filePath,
    dirname,
    slug,
    content,
    latestModifiedAt: modifiedAt,
  });
};

export const getBlog = async (slug: string) => {
  const dirname = await dirnameFromSlug(slug);

  if (!dirname) throw new Error(`No blog with provided slug ${slug}`);

  return readBlogFromDir(dirname, slug);
};

export const publicBlog = (blog: BlogFile): Blog => {
  return {
    time: blog.time,
    slug: blog.slug,
    title: blog.title,
    description: blog.description || descriptionWithFallback(blog.content),
    content: blog.content,
    markdownPath: blog.publicPath,
    latestModifiedAt: blog.latestModifiedAt,
  };
};

export const publicBlogMetadata = (blog: BlogFile): BlogMetadata => {
  return {
    time: blog.time,
    slug: blog.slug,
    title: blog.title,
    description: blog.description || descriptionWithFallback(blog.content),
    markdownPath: blog.publicPath,
    latestModifiedAt: blog.latestModifiedAt,
  };
};

export const publicBlogListItem = (blog: BlogFile): BlogListItem => {
  return {
    time: blog.time,
    slug: blog.slug,
    title: blog.title,
    description: blog.description || descriptionWithFallback(blog.content),
    latestModifiedAt: blog.latestModifiedAt,
  };
};

export const blogs = async (): Promise<BlogFile[]> => {
  const entries = await readdir(BLOGS_DIR, {
    recursive: false,
    withFileTypes: true,
  });
  const allBlogs = await Promise.all(
    entries
      .filter((entry) => entry.isDirectory())
      .map((entry) => readBlogFromDir(entry.name)),
  );

  return allBlogs.sort((a, b) => b.time - a.time);
};
