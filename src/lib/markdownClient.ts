import type { Element, Root as HastRoot } from "hast";
import type { Plugin } from "unified";
import { visit } from "unist-util-visit";

import {
  renderMarkdownPipeline,
  type MarkdownRenderOptions,
} from "./markdownShared";

export type { MarkdownRenderOptions };

const hash32 = (input: string, seed: number): number => {
  let h = seed >>> 0;

  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }

  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;

  return h >>> 0;
};

/**
 * 为巴别图书馆中的图片引用生成确定性的迷雾样式 SVG 占位图（data:image/svg+xml）。
 * 不同 src/alt 对应固定且唯一的雾气层次与光晕走向，零网络请求且符合站点 CSP。
 */
export const mistyImageDataUri = (seedKey: string): string => {
  const h1 = hash32(seedKey, 0x811c9dc5);
  const h2 = hash32(seedKey, 0x9e3779b9);
  const seedA = (h1 % 9973) + 1;
  const seedB = (h2 % 9967) + 1;
  const cx1 = 20 + (h1 % 61);
  const cy1 = 22 + ((h1 >>> 8) % 57);
  const cx2 = 18 + (h2 % 65);
  const cy2 = 20 + ((h2 >>> 8) % 61);
  const fxA = (0.0035 + ((h1 >>> 16) % 25) * 0.0001).toFixed(4);
  const fyA = (0.0075 + ((h2 >>> 16) % 35) * 0.0001).toFixed(4);

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 675" width="1200" height="675">`,
    `<defs>`,
    `<linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">`,
    `<stop offset="0%" stop-color="#ded8d2"/>`,
    `<stop offset="52%" stop-color="#cbc4bc"/>`,
    `<stop offset="100%" stop-color="#b8b0a7"/>`,
    `</linearGradient>`,
    `<radialGradient id="g1" cx="${cx1}%" cy="${cy1}%" r="62%">`,
    `<stop offset="0%" stop-color="#f5f1ed" stop-opacity="0.78"/>`,
    `<stop offset="100%" stop-color="#cfc8c0" stop-opacity="0"/>`,
    `</radialGradient>`,
    `<radialGradient id="g2" cx="${cx2}%" cy="${cy2}%" r="58%">`,
    `<stop offset="0%" stop-color="#8b837b" stop-opacity="0.38"/>`,
    `<stop offset="100%" stop-color="#8b837b" stop-opacity="0"/>`,
    `</radialGradient>`,
    `<filter id="mistA" x="-10%" y="-10%" width="120%" height="120%">`,
    `<feTurbulence type="fractalNoise" baseFrequency="${fxA} ${fyA}" numOctaves="4" seed="${seedA}" result="n"/>`,
    `<feColorMatrix in="n" type="matrix" values="0 0 0 0 0.96  0 0 0 0 0.94  0 0 0 0 0.92  0 0 0 0.62 -0.08" result="f"/>`,
    `<feGaussianBlur in="f" stdDeviation="10"/>`,
    `</filter>`,
    `<filter id="mistB" x="-10%" y="-10%" width="120%" height="120%">`,
    `<feTurbulence type="fractalNoise" baseFrequency="0.011 0.021" numOctaves="3" seed="${seedB}" result="n"/>`,
    `<feColorMatrix in="n" type="matrix" values="0 0 0 0 0.34  0 0 0 0 0.31  0 0 0 0 0.28  0 0 0 0.34 -0.06" result="f"/>`,
    `<feGaussianBlur in="f" stdDeviation="6"/>`,
    `</filter>`,
    `</defs>`,
    `<rect width="1200" height="675" fill="url(#bg)"/>`,
    `<rect width="1200" height="675" fill="url(#g1)"/>`,
    `<rect width="1200" height="675" fill="url(#g2)"/>`,
    `<rect width="1200" height="675" filter="url(#mistA)"/>`,
    `<rect width="1200" height="675" filter="url(#mistB)"/>`,
    `<rect x="0.5" y="0.5" width="1199" height="674" fill="none" stroke="#7d756d" stroke-opacity="0.24"/>`,
    `</svg>`,
  ].join("");

  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
};

const rehypeBabelMistyImages: Plugin<[], HastRoot> = () => {
  return (tree) => {
    visit(tree, "element", (node: Element) => {
      if (node.tagName !== "img") return;

      const rawSrc =
        typeof node.properties["src"] === "string"
          ? node.properties["src"]
          : "";
      const rawAlt =
        typeof node.properties["alt"] === "string"
          ? node.properties["alt"]
          : "";

      delete node.properties["srcset"];
      delete node.properties["srcSet"];
      delete node.properties["sizes"];

      node.properties["src"] = mistyImageDataUri(`${rawSrc}\u0000${rawAlt}`);
      node.properties["alt"] = rawAlt;
      node.properties["width"] = 1200;
      node.properties["height"] = 675;
      node.properties["loading"] = "lazy";
      node.properties["decoding"] = "async";
    });
  };
};

/**
 * 浏览器端 Markdown 渲染：与博客共用同一套管线，将图片替换为确定性迷雾占位图，
 * 且不做代码高亮以避免把 shiki 及其语言集打进客户端。
 */
export const renderMarkdown = (
  content: string,
  options: MarkdownRenderOptions = {},
): Promise<string> => {
  return renderMarkdownPipeline(content, options, [rehypeBabelMistyImages]);
};
