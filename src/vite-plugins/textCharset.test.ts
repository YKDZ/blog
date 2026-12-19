import { EventEmitter } from "node:events";
import type {
  OutgoingHttpHeader,
  OutgoingHttpHeaders,
  ServerResponse,
} from "node:http";

import { expect, test } from "vitest";

import { ensureTextUtf8Charset, withUtf8Charset } from "./textCharset.ts";

type WriteHeadHeaders = OutgoingHttpHeaders | OutgoingHttpHeader[];

test("为缺少 charset 的 text/* 类型补齐 UTF-8", () => {
  expect(withUtf8Charset("text/markdown")).toBe("text/markdown; charset=utf-8");
  expect(withUtf8Charset("text/plain")).toBe("text/plain; charset=utf-8");
  expect(withUtf8Charset("TEXT/CSS")).toBe("TEXT/CSS; charset=utf-8");
});

test("保留已有 charset 或非 text/* 的 Content-Type", () => {
  expect(withUtf8Charset("text/html;charset=utf-8")).toBe(
    "text/html;charset=utf-8",
  );
  expect(withUtf8Charset("text/markdown; charset=utf-8")).toBe(
    "text/markdown; charset=utf-8",
  );
  expect(withUtf8Charset("application/json")).toBe("application/json");
  expect(withUtf8Charset("image/webp")).toBe("image/webp");
});

const createMockResponse = () => {
  const bufferedHeaders = new Map<string, string>();
  const written: {
    statusCode: number;
    statusMessage?: string;
    headers?: WriteHeadHeaders;
  }[] = [];

  const mock = Object.assign(new EventEmitter(), {
    getHeader(name: string) {
      return bufferedHeaders.get(name.toLowerCase());
    },
    setHeader(name: string, value: string) {
      bufferedHeaders.set(name.toLowerCase(), value);
      return mock;
    },
    writeHead(
      statusCode: number,
      statusMessageOrHeaders?: string | WriteHeadHeaders,
      maybeHeaders?: WriteHeadHeaders,
    ) {
      if (typeof statusMessageOrHeaders === "string") {
        written.push({
          statusCode,
          statusMessage: statusMessageOrHeaders,
          headers: maybeHeaders,
        });
      } else {
        written.push({
          statusCode,
          headers: statusMessageOrHeaders,
        });
      }

      return mock;
    },
  });

  return {
    bufferedHeaders,
    response: mock as unknown as ServerResponse,
    written,
  };
};

test("拦截 writeHead 传入的 text/markdown 响应头并补齐 charset", () => {
  const { response, written } = createMockResponse();
  ensureTextUtf8Charset(response);

  response.writeHead(200, { "Content-Type": "text/markdown" });

  expect(written).toEqual([
    {
      statusCode: 200,
      headers: { "Content-Type": "text/markdown; charset=utf-8" },
    },
  ]);
});

test("拦截 writeHead 数组响应头并补齐 charset", () => {
  const { response, written } = createMockResponse();
  ensureTextUtf8Charset(response);

  response.writeHead(200, ["Content-Type", "text/plain", "X-Demo", "1"]);

  expect(written).toEqual([
    {
      statusCode: 200,
      headers: ["Content-Type", "text/plain; charset=utf-8", "X-Demo", "1"],
    },
  ]);
});

test("通过 setHeader 缓冲的 text/markdown 在 writeHead 时自动补齐 charset", () => {
  const { bufferedHeaders, response, written } = createMockResponse();
  ensureTextUtf8Charset(response);

  response.setHeader("Content-Type", "text/markdown");
  response.writeHead(200);

  expect(bufferedHeaders.get("content-type")).toBe(
    "text/markdown; charset=utf-8",
  );
  expect(written).toEqual([{ statusCode: 200, headers: undefined }]);
});
