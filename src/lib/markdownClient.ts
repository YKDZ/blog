import {
  renderMarkdownPipeline,
  type MarkdownRenderOptions,
} from "./markdownShared";

export type { MarkdownRenderOptions };

/**
 * 浏览器端 Markdown 渲染：与博客共用同一套管线，但不做代码高亮，
 * 因此不会把 shiki 及其语言集打进客户端。
 */
export const renderMarkdown = (
  content: string,
  options: MarkdownRenderOptions = {},
): Promise<string> => {
  return renderMarkdownPipeline(content, options);
};
