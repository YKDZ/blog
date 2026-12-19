import type {
  OutgoingHttpHeader,
  OutgoingHttpHeaders,
  ServerResponse,
} from "node:http";

import type { Connect, Plugin } from "vite";

type WriteHeadHeaders = OutgoingHttpHeaders | OutgoingHttpHeader[];

const isTextContentType = (value: string) => /^text\//i.test(value.trimStart());
const hasCharsetParameter = (value: string) => /;\s*charset\s*=/i.test(value);

/**
 * 为缺少 charset 参数的 text/* Content-Type 补齐 UTF-8 编码声明，
 * 修正 Vite 内置 sirv 仅对 text/html 追加 charset 导致的 .md / .txt 乱码问题。
 */
export const withUtf8Charset = (contentType: string): string => {
  if (!isTextContentType(contentType) || hasCharsetParameter(contentType)) {
    return contentType;
  }

  return `${contentType}; charset=utf-8`;
};

const normalizeRawHeaderList = (
  headers: OutgoingHttpHeader[],
): { headers: OutgoingHttpHeader[]; hasContentType: boolean } => {
  const next = [...headers];
  let hasContentType = false;

  for (let index = 0; index + 1 < next.length; index += 2) {
    const name = next[index];
    const value = next[index + 1];

    if (
      typeof name !== "string" ||
      name.toLowerCase() !== "content-type" ||
      typeof value !== "string"
    ) {
      continue;
    }

    hasContentType = true;
    next[index + 1] = withUtf8Charset(value);
  }

  return { headers: next, hasContentType };
};

const normalizeHeaderObject = (
  headers: OutgoingHttpHeaders,
): { headers: OutgoingHttpHeaders; hasContentType: boolean } => {
  const next: OutgoingHttpHeaders = { ...headers };
  let hasContentType = false;

  for (const [key, value] of Object.entries(next)) {
    if (key.toLowerCase() !== "content-type") continue;

    hasContentType = true;
    if (typeof value === "string") {
      next[key] = withUtf8Charset(value);
    }
  }

  return { headers: next, hasContentType };
};

const ensureBufferedContentTypeUtf8 = (response: ServerResponse) => {
  const current = response.getHeader("content-type");

  if (typeof current !== "string") return;

  const normalized = withUtf8Charset(current);
  if (normalized !== current) {
    response.setHeader("Content-Type", normalized);
  }
};

const normalizeWriteHeadHeaders = (
  headers: WriteHeadHeaders | undefined,
  response: ServerResponse,
): WriteHeadHeaders | undefined => {
  if (headers === undefined) {
    ensureBufferedContentTypeUtf8(response);
    return undefined;
  }

  const result = Array.isArray(headers)
    ? normalizeRawHeaderList(headers)
    : normalizeHeaderObject(headers);

  if (!result.hasContentType) {
    ensureBufferedContentTypeUtf8(response);
  }

  return result.headers;
};

export const ensureTextUtf8Charset = (response: ServerResponse) => {
  const originalWriteHead = response.writeHead.bind(response);

  function writeHeadWithUtf8(
    statusCode: number,
    statusMessage?: string,
    headers?: WriteHeadHeaders,
  ): ServerResponse;
  function writeHeadWithUtf8(
    statusCode: number,
    headers?: WriteHeadHeaders,
  ): ServerResponse;
  function writeHeadWithUtf8(
    statusCode: number,
    statusMessageOrHeaders?: string | WriteHeadHeaders,
    maybeHeaders?: WriteHeadHeaders,
  ): ServerResponse {
    if (typeof statusMessageOrHeaders === "string") {
      const normalized = normalizeWriteHeadHeaders(maybeHeaders, response);

      return normalized !== undefined
        ? originalWriteHead(statusCode, statusMessageOrHeaders, normalized)
        : originalWriteHead(statusCode, statusMessageOrHeaders);
    }

    const normalized = normalizeWriteHeadHeaders(
      statusMessageOrHeaders,
      response,
    );

    return normalized !== undefined
      ? originalWriteHead(statusCode, normalized)
      : originalWriteHead(statusCode);
  }

  response.writeHead = writeHeadWithUtf8;
};

const textCharsetMiddleware: Connect.NextHandleFunction = (
  _request,
  response,
  next,
) => {
  ensureTextUtf8Charset(response);
  next();
};

export const textCharsetPlugin = (): Plugin => {
  return {
    name: "vite-plugin-text-charset",
    configureServer(server) {
      server.middlewares.use(textCharsetMiddleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(textCharsetMiddleware);
    },
  };
};
