import type { Root as HastRoot } from "hast";
import type { Root, RootContent } from "mdast";
import rehypeSanitize, {
  defaultSchema,
  type Options as SanitizeSchema,
} from "rehype-sanitize";
import rehypeStringify from "rehype-stringify";
import remarkCjkFriendly from "remark-cjk-friendly/parseOnly";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified, type Plugin, type Processor } from "unified";

import { normalizeMarkdownResourceUrls } from "../pages/blog/@slug/markdownResources.ts";
import rehypeHeadingId from "../pages/blog/@slug/plugins/headingId.ts";
import rehypeLinkTarget from "../pages/blog/@slug/plugins/linkTarget.ts";

export type MarkdownRenderOptions = {
  /** 移除第一个标题（标题由外层组件单独展示）。 */
  removeFirstHeading?: boolean;
  /**
   * 额外挂载的处理器（例如博客文章专用的资源路径转换）。
   * 巴别图书馆等纯文本场景不需要传。
   */
  applyPlugin?: (processor: Processor<Root>) => void;
};

export const sanitizeSchema: SanitizeSchema = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
    a: [
      ...(defaultSchema.attributes?.["a"] ?? []),
      ["target", "_blank"],
      ["rel", "noopener", "noreferrer"],
    ],
    code: [
      ...(defaultSchema.attributes?.["code"] ?? []).filter(
        (entry) =>
          !(Array.isArray(entry) && entry[0] === "className") &&
          entry !== "className",
      ),
      ["className", /^language-./, "math-inline", "math-display"],
    ],
    img: [
      ...(defaultSchema.attributes?.["img"] ?? []),
      "height",
      "loading",
      "sizes",
      "srcset",
      "srcSet",
      "width",
    ],
  },
  clobberPrefix: "",
};

export const remarkRemoveFirstHeading: Plugin<[], Root> = () => {
  return function (tree) {
    const index = tree.children.findIndex((child) => child.type === "heading");

    if (index !== -1) tree.children.splice(index, 1);
  };
};

const createMarkdownProcessor = (
  options: MarkdownRenderOptions,
  postSanitizePlugins: readonly Plugin<[], HastRoot>[],
) => {
  const remarkProcessor = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkMath);

  if (options.removeFirstHeading) remarkProcessor.use(remarkRemoveFirstHeading);
  options.applyPlugin?.(remarkProcessor);

  const rehypeProcessor = remarkProcessor
    .use(remarkCjkFriendly)
    .use(remarkRehype)
    .use(rehypeLinkTarget)
    .use(rehypeSanitize, sanitizeSchema)
    .use(rehypeHeadingId);

  for (const plugin of postSanitizePlugins) {
    rehypeProcessor.use(plugin);
  }

  return rehypeProcessor.use(rehypeStringify);
};

/**
 * 博客与巴别图书馆共用的 Markdown 渲染管线（异步，供服务端挂载 shiki 代码高亮）。
 */
export const renderMarkdownPipeline = async (
  content: string,
  options: MarkdownRenderOptions = {},
  postSanitizePlugins: readonly Plugin<[], HastRoot>[] = [],
): Promise<string> => {
  return String(
    await createMarkdownProcessor(options, postSanitizePlugins).process(
      normalizeMarkdownResourceUrls(content),
    ),
  );
};

/**
 * 浏览器端同步 Markdown 渲染管线，首帧直接产出 HTML，无异步等待闪烁。
 */
export const renderMarkdownPipelineSync = (
  content: string,
  options: MarkdownRenderOptions = {},
  postSanitizePlugins: readonly Plugin<[], HastRoot>[] = [],
): string => {
  return String(
    createMarkdownProcessor(options, postSanitizePlugins).processSync(
      normalizeMarkdownResourceUrls(content),
    ),
  );
};

export const textContent = (node: RootContent): string => {
  if ("value" in node && typeof node.value === "string") return node.value;
  if ("children" in node && Array.isArray(node.children)) {
    return node.children.map(textContent).join("");
  }

  return "";
};

/** 取文本最开头的 n 个 Unicode 字符（跳过前导空白）。 */
export const firstCharacters = (text: string, count: number): string => {
  return Array.from(text.trimStart()).slice(0, count).join("");
};
