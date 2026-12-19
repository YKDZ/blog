import rehypeCodeHighlight from "../pages/blog/@slug/plugins/codeHighlight.ts";
import {
  renderMarkdownPipeline,
  type MarkdownRenderOptions,
} from "./markdownShared.ts";

export type { MarkdownRenderOptions };

/**
 * 博客文章 Markdown 渲染管线（服务端 / 构建期，包含 shiki 代码高亮）。
 */
export const renderMarkdown = (
  content: string,
  options: MarkdownRenderOptions = {},
): Promise<string> => {
  return renderMarkdownPipeline(content, options, [rehypeCodeHighlight]);
};
