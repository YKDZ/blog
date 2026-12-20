import { expect, test } from "vitest";

import { mistyImageDataUri, renderMarkdown } from "./markdownClient";

test("客户端渲染器保留段落并可移除第一个标题", async () => {
  const html = await renderMarkdown("# 标题\n\n正文 *强调*", {
    removeFirstHeading: true,
  });

  expect(html).toContain("<p>正文 <em>强调</em></p>");
  expect(html).not.toContain("<h1");
});

test("客户端渲染器不做代码高亮", async () => {
  const html = await renderMarkdown("```ts\nconst a = 1;\n```");

  expect(html).toContain("<pre><code");
  expect(html).not.toContain("shiki");
});

test("客户端渲染器将合法图片引用替换为确定性迷雾 SVG 占位图", async () => {
  const html = await renderMarkdown(
    '![雾中风景](./landscape.png "山雾")\n\n![](https://example.com/pic.jpg)',
  );

  expect(html).not.toContain("./landscape.png");
  expect(html).not.toContain("https://example.com/pic.jpg");
  expect(html).toContain('alt="雾中风景"');
  expect(html).toContain('title="山雾"');
  expect(html).toContain('width="1200"');
  expect(html).toContain('height="675"');
  expect(html).toContain('loading="lazy"');

  const matches = [...html.matchAll(/src="(data:image\/svg\+xml,[^"]+)"/g)];
  expect(matches).toHaveLength(2);
  expect(matches[0]?.[1]).not.toBe(matches[1]?.[1]);
  expect(decodeURIComponent(matches[0]![1]!)).not.toContain("<text");

  expect(mistyImageDataUri("a\u0000b")).toBe(mistyImageDataUri("a\u0000b"));
  expect(mistyImageDataUri("a\u0000b")).not.toBe(mistyImageDataUri("a\u0000c"));
});
