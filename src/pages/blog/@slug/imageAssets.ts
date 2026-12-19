import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, rm, rmdir, stat } from "node:fs/promises";
import path, { dirname, extname, resolve } from "node:path";

import type { Image, Root } from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import sharp from "sharp";
import { unified } from "unified";
import { visit } from "unist-util-visit";

import { normalizeMarkdownResourceUrls } from "./markdownResources.ts";
import {
  BLOGS_DIR,
  decodePathname,
  PUBLIC_DIR,
  publicUrlFromPath,
  resolvePublicReference,
  splitUrl,
  URL_WITH_SCHEME,
} from "./publicPaths.ts";

export { PUBLIC_DIR, publicUrlFromPath };

const OPTIMIZED_IMAGES_DIR = resolve(PUBLIC_DIR, "optimized-images");
const OPTIMIZE_CACHE_VERSION = "v2-auto-orient";
const rasterImageExtensions = new Set([".jpg", ".jpeg", ".png"]);
const responsiveImageWidths = [480, 640, 672, 768, 1024, 1280, 1600, 1920];
const imageSizes = "(max-width: 767px) 100vw, 672px";
const fallbackImageWidth = 672;

export type BlogImageAsset = {
  srcUrl: string;
  width?: number;
  height?: number;
  srcSet?: string;
  sizes?: string;
};

const isRasterImagePath = (filePath: string) => {
  return rasterImageExtensions.has(extname(filePath).toLowerCase());
};

const optimizedImagePath = (
  filePath: string,
  content: Buffer,
  width: number,
) => {
  const relativePath = path.relative(PUBLIC_DIR, filePath);
  const parsed = path.parse(relativePath);
  const hash = createHash("sha256")
    .update(OPTIMIZE_CACHE_VERSION)
    .update("\0")
    .update(content)
    .digest("hex")
    .slice(0, 12);

  return resolve(OPTIMIZED_IMAGES_DIR, parsed.dir, `${hash}.${width}w.webp`);
};

const outputWidths = (width: number) => {
  const widths = responsiveImageWidths.filter((candidate) => candidate < width);
  return [...widths, width];
};

export const orientedDimensions = (metadata: {
  width?: number;
  height?: number;
  orientation?: number;
}) => {
  const width = metadata.width;
  const height = metadata.height;

  if (!width || !height) return { width, height };

  // EXIF Orientation 5..8 表示图像旋转了 90°/270°，自动纠偏后宽高需对调。
  const swapped =
    metadata.orientation !== undefined &&
    metadata.orientation >= 5 &&
    metadata.orientation <= 8;

  return swapped ? { width: height, height: width } : { width, height };
};

const buildImageAsset = async (
  filePath: string,
  generatedPaths?: Set<string>,
): Promise<BlogImageAsset | undefined> => {
  if (!existsSync(filePath)) return;

  const content = await readFile(filePath);
  const metadata = await sharp(content).metadata();
  const { width, height } = orientedDimensions(metadata);

  if (!isRasterImagePath(filePath) || !width || !height) {
    return {
      srcUrl: publicUrlFromPath(filePath),
      width,
      height,
    };
  }

  const variants = await Promise.all(
    outputWidths(width).map(async (variantWidth) => {
      const outputPath = optimizedImagePath(filePath, content, variantWidth);
      generatedPaths?.add(outputPath);

      if (!existsSync(outputPath)) {
        await mkdir(dirname(outputPath), { recursive: true });
        await sharp(content)
          .rotate()
          .resize({
            width: variantWidth,
            withoutEnlargement: true,
          })
          .webp({ quality: 80 })
          .toFile(outputPath);
      }

      return {
        width: variantWidth,
        url: publicUrlFromPath(outputPath),
      };
    }),
  );
  const fallback =
    variants.find((variant) => variant.width >= fallbackImageWidth) ??
    variants.at(-1);

  if (!fallback) return;

  return {
    srcUrl: fallback.url,
    width,
    height,
    srcSet: variants
      .map((variant) => `${variant.url} ${variant.width}w`)
      .join(", "),
    sizes: imageSizes,
  };
};

export const imageAssetForPath = async (
  filePath: string,
): Promise<BlogImageAsset | undefined> => {
  return buildImageAsset(filePath);
};

const referencedImagePaths = (fromFilePath: string, content: string) => {
  const imagePaths = new Set<string>();
  const tree = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .parse(normalizeMarkdownResourceUrls(content)) as Root;

  visit(tree, "image", (node: Image) => {
    const url = node.url.trimEnd();

    const { pathname } = splitUrl(url);

    if (!pathname || URL_WITH_SCHEME.test(pathname)) return;
    if (
      pathname.startsWith("#") ||
      pathname.startsWith("/") ||
      pathname.startsWith("//")
    ) {
      return;
    }

    imagePaths.add(
      resolvePublicReference(fromFilePath, decodePathname(pathname)),
    );
  });

  return imagePaths;
};

const pruneStaleOptimizedImages = async (
  dir: string,
  keepPaths: ReadonlySet<string>,
  isRoot = true,
): Promise<boolean> => {
  if (!existsSync(dir)) return true;

  const entries = await readdir(dir, { withFileTypes: true });
  let remaining = 0;

  for (const entry of entries) {
    const entryPath = resolve(dir, entry.name);

    if (entry.isDirectory()) {
      const removed = await pruneStaleOptimizedImages(
        entryPath,
        keepPaths,
        false,
      );
      if (!removed) remaining += 1;
    } else if (!keepPaths.has(entryPath)) {
      await rm(entryPath, { force: true });
    } else {
      remaining += 1;
    }
  }

  if (!isRoot && remaining === 0) {
    await rmdir(dir);
    return true;
  }

  return remaining === 0;
};

export const optimizeBlogImages = async () => {
  if (!existsSync(BLOGS_DIR)) return;

  const generatedPaths = new Set<string>();
  const blogDirs = await readdir(BLOGS_DIR, {
    recursive: false,
    withFileTypes: true,
  });

  await Promise.all(
    blogDirs
      .filter((entry) => entry.isDirectory())
      .map(async (entry) => {
        const filePath = resolve(BLOGS_DIR, entry.name, "index.md");

        if (!existsSync(filePath)) return;

        const content = await readFile(filePath, "utf-8");
        await Promise.all(
          [...referencedImagePaths(filePath, content)].map(
            async (imagePath) => {
              if (!existsSync(imagePath)) return;
              if (!(await stat(imagePath)).isFile()) return;
              await buildImageAsset(imagePath, generatedPaths);
            },
          ),
        );
      }),
  );

  await pruneStaleOptimizedImages(OPTIMIZED_IMAGES_DIR, generatedPaths);
};
