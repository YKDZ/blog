import { expect, test } from "vitest";

import { renderMarkdown } from "./markdown";
import { descriptionFromMarkdown } from "./markdownMetadata";

test("renderMarkdown 渲染段落并可移除第一个标题", async () => {
  const html = await renderMarkdown("# 标题\n\n正文 *强调*", {
    removeFirstHeading: true,
  });

  expect(html).toContain("<p>正文 <em>强调</em></p>");
  expect(html).not.toContain("<h1");
});

test("renderMarkdown 默认保留标题", async () => {
  const html = await renderMarkdown("# 标题\n正文");

  expect(html).toContain("<h1");
  expect(html).toContain(">标题<");
});

test("renderMarkdown 代码块经过高亮", async () => {
  const html = await renderMarkdown("```ts\nconst a = 1;\n```");

  expect(html).toContain('<pre class="shiki');
  expect(html).toContain(">const<");
});

test("renderMarkdown 渲染行内与块级数学公式（含中文与 CJK 混排）", async () => {
  const html = await renderMarkdown(
    [
      "质能方程$E = mc^2$用于描述质量与能量的关系。",
      "",
      "$$",
      "\\sqrt{\\text{中文}^2 + 1}",
      "$$",
      "",
      "```math",
      "\\frac{a}{b}",
      "```",
    ].join("\n"),
  );

  expect(html).toContain('class="katex"');
  expect(html).toContain('class="katex-display"');
  expect(html).toContain('class="katex-html"');
  expect(html).toContain('<math xmlns="http://www.w3.org/1998/Math/MathML">');
  expect(html).toContain(
    '<math xmlns="http://www.w3.org/1998/Math/MathML" display="block">',
  );
  expect(html).toContain('class="mord cjk_fallback">中文</span>');
  expect(html).not.toContain('class="shiki');
});

test("renderMarkdown 含数学公式的标题生成干净的章节 id", async () => {
  const html = await renderMarkdown("## $O(n)$ 复杂度");

  expect(html).toContain('<h2 id="o(n)-复杂度">');
  expect(html).toContain('href="#o(n)-复杂度"');
  expect(html).toContain('class="katex"');
});

test("renderMarkdown 禁用 KaTeX 不信任命令并容错非法语法", async () => {
  const html = await renderMarkdown(
    "$\\href{javascript:alert(1)}{click}$ 与 $\\unknownCommand$",
  );

  expect(html).not.toMatch(/<a\b/);
  expect(html).not.toContain('href="javascript:');
  expect(html).toContain('style="color:#cc0000;">\\href</span>');
  expect(html).toContain('style="color:#cc0000;">\\unknownCommand</span>');
});

test("descriptionFromMarkdown 取第一个标题后的第一个段落", () => {
  expect(
    descriptionFromMarkdown("# 标题\n\n第一段 *强调* 内容。\n\n第二段。"),
  ).toBe("第一段 强调 内容。");
  expect(descriptionFromMarkdown("没有标题\n直接正文。")).toBe(
    "没有标题 直接正文。",
  );
  expect(descriptionFromMarkdown("# 只有标题")).toBeUndefined();
});

test("descriptionFromMarkdown 跳过块级公式并保留行内公式文本", () => {
  expect(
    descriptionFromMarkdown(
      "# 标题\n\n$$\nE = mc^2\n$$\n\n讨论 $E = mc^2$ 的含义。",
    ),
  ).toBe("讨论 E = mc^2 的含义。");
});

test("descriptionFromMarkdown 归一化空白并截断到 160 字符", () => {
  const longParagraph = `${"字".repeat(180)}`;
  const description = descriptionFromMarkdown(`# 标题\n\n${longParagraph}`);

  expect(description?.endsWith("...")).toBe(true);
  expect(description?.length).toBe(160 + 3);
});
