import type { Element, Root as HastRoot } from "hast";
import type { Plugin } from "unified";
import { visit } from "unist-util-visit";

import {
  renderMarkdownPipelineSync,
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
 * 为巴别图书馆中的图片引用生成确定性的轻量迷雾样式 SVG 占位图（data:image/svg+xml）。
 * 采用 320×180 矢量视口与单通道二阶低频分形噪声（免高斯模糊），毫秒级同步光栅化并无损响应式缩放。
 */
export const mistyImageDataUri = (seedKey: string): string => {
  const h1 = hash32(seedKey, 0x811c9dc5);
  const h2 = hash32(seedKey, 0x9e3779b9);
  const seed = (h1 % 9973) + 1;
  const angleX = (h1 % 40) + 80;
  const cx1 = 18 + (h1 % 65);
  const cy1 = 20 + ((h1 >>> 8) % 61);
  const cx2 = 18 + (h2 % 65);
  const cy2 = 20 + ((h2 >>> 8) % 61);
  const cx3 = 25 + ((h1 ^ h2) % 51);
  const cy3 = 25 + (((h1 ^ h2) >>> 8) % 51);
  const fx = (0.011 + ((h1 >>> 16) % 30) * 0.0002).toFixed(4);
  const fy = (0.022 + ((h2 >>> 16) % 40) * 0.0003).toFixed(4);

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180">`,
    `<defs>`,
    `<linearGradient id="bg" x1="0%" y1="0%" x2="${angleX}%" y2="100%">`,
    `<stop offset="0%" stop-color="#ded8d2"/>`,
    `<stop offset="52%" stop-color="#cbc4bc"/>`,
    `<stop offset="100%" stop-color="#b8b0a7"/>`,
    `</linearGradient>`,
    `<radialGradient id="g1" cx="${cx1}%" cy="${cy1}%" r="64%">`,
    `<stop offset="0%" stop-color="#f5f1ed" stop-opacity="0.82"/>`,
    `<stop offset="100%" stop-color="#cfc8c0" stop-opacity="0"/>`,
    `</radialGradient>`,
    `<radialGradient id="g2" cx="${cx2}%" cy="${cy2}%" r="60%">`,
    `<stop offset="0%" stop-color="#8b837b" stop-opacity="0.4"/>`,
    `<stop offset="100%" stop-color="#8b837b" stop-opacity="0"/>`,
    `</radialGradient>`,
    `<radialGradient id="g3" cx="${cx3}%" cy="${cy3}%" r="48%">`,
    `<stop offset="0%" stop-color="#ebe6e0" stop-opacity="0.55"/>`,
    `<stop offset="100%" stop-color="#ebe6e0" stop-opacity="0"/>`,
    `</radialGradient>`,
    `<filter id="m" x="0%" y="0%" width="100%" height="100%">`,
    `<feTurbulence type="fractalNoise" baseFrequency="${fx} ${fy}" numOctaves="2" seed="${seed}" result="n"/>`,
    `<feColorMatrix in="n" type="matrix" values="0 0 0 0 0.95  0 0 0 0 0.93  0 0 0 0 0.91  0 0 0 0.56 -0.06"/>`,
    `</filter>`,
    `</defs>`,
    `<rect width="320" height="180" fill="url(#bg)"/>`,
    `<rect width="320" height="180" fill="url(#g1)"/>`,
    `<rect width="320" height="180" fill="url(#g2)"/>`,
    `<rect width="320" height="180" fill="url(#g3)"/>`,
    `<rect width="320" height="180" filter="url(#m)"/>`,
    `<rect x="0.5" y="0.5" width="319" height="179" fill="none" stroke="#7d756d" stroke-opacity="0.22" vector-effect="non-scaling-stroke"/>`,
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

      delete node.properties["title"];
      delete node.properties["srcset"];
      delete node.properties["srcSet"];
      delete node.properties["sizes"];
      delete node.properties["loading"];
      delete node.properties["width"];
      delete node.properties["height"];

      node.properties["className"] = ["babel-misty-image"];
      node.properties["src"] = mistyImageDataUri(`${rawSrc}\u0000${rawAlt}`);
      node.properties["alt"] = "";
      node.properties["decoding"] = "sync";
    });
  };
};

/**
 * 浏览器端同步 Markdown 渲染：与博客共用同一套管线，将图片替换为确定性迷雾占位图，
 * 且不做代码高亮与 KaTeX 渲染以避免把 shiki 与 katex 打进客户端。
 */
export const renderMarkdown = (
  content: string,
  options: MarkdownRenderOptions = {},
): string => {
  return renderMarkdownPipelineSync(content, options, [rehypeBabelMistyImages]);
};
