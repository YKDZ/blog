import type { Root as HastRoot } from "hast";
import rehypeKatex, { type Options as RehypeKatexOptions } from "rehype-katex";
import type { Plugin } from "unified";

import rehypeCodeHighlight from "../pages/blog/@slug/plugins/codeHighlight.ts";
import {
  renderMarkdownPipeline,
  type MarkdownRenderOptions,
} from "./markdownShared.ts";

export type { MarkdownRenderOptions };

const katexOptions: Readonly<RehypeKatexOptions> = {
  strict: (errorCode: string) =>
    errorCode === "unicodeTextInMathMode" ? "ignore" : "warn",
};

const rehypeMathRender: Plugin<[], HastRoot> = () => rehypeKatex(katexOptions);

/**
 * 博客文章 Markdown 渲染管线（服务端 / 构建期，包含 KaTeX 数学公式与 shiki 代码高亮）。
 */
export const renderMarkdown = (
  content: string,
  options: MarkdownRenderOptions = {},
): Promise<string> => {
  return renderMarkdownPipeline(content, options, [
    rehypeMathRender,
    rehypeCodeHighlight,
  ]);
};
