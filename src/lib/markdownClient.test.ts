import { expect, test } from "vitest";

import { mistyImageDataUri, renderMarkdown } from "./markdownClient";

test("客户端渲染器同步保留段落并可移除第一个标题", () => {
  const html = renderMarkdown("# 标题\n\n正文 *强调*", {
    removeFirstHeading: true,
  });

  expect(html).toContain("<p>正文 <em>强调</em></p>");
  expect(html).not.toContain("<h1");
});

test("客户端渲染器不做代码高亮", () => {
  const html = renderMarkdown("```ts\nconst a = 1;\n```");

  expect(html).toContain("<pre><code");
  expect(html).not.toContain("shiki");
});

test("客户端渲染器保留数学语法标记且不运行 KaTeX", () => {
  const html = renderMarkdown("行内 $x^2$\n\n$$\ny^2\n$$");

  expect(html).toContain('<code class="language-math math-inline">x^2</code>');
  expect(html).toContain(
    '<pre><code class="language-math math-display">y^2</code></pre>',
  );
  expect(html).not.toContain('class="katex"');
});

test("客户端渲染器将合法图片引用替换为无文字提示的响应式迷雾 SVG 占位图", () => {
  const html = renderMarkdown(
    '![雾中风景](./landscape.png "山雾")\n\n![](https://example.com/pic.jpg)',
  );

  expect(html).not.toContain("./landscape.png");
  expect(html).not.toContain("https://example.com/pic.jpg");
  expect(html).not.toContain("雾中风景");
  expect(html).not.toContain("山雾");
  expect(html).not.toContain("loading=");
  expect(html).toContain('class="babel-misty-image"');
  expect(html).toContain('alt=""');
  expect(html).toContain('decoding="sync"');

  const matches = [...html.matchAll(/src="(data:image\/svg\+xml,[^"]+)"/g)];
  expect(matches).toHaveLength(2);
  expect(matches[0]?.[1]).not.toBe(matches[1]?.[1]);
  expect(decodeURIComponent(matches[0]![1]!)).toContain(
    'viewBox="0 0 320 180"',
  );
  expect(decodeURIComponent(matches[0]![1]!)).not.toContain("<text");

  expect(mistyImageDataUri("a\u0000b")).toBe(mistyImageDataUri("a\u0000b"));
  expect(mistyImageDataUri("a\u0000b")).not.toBe(mistyImageDataUri("a\u0000c"));
});
