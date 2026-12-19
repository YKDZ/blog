import path, { dirname, resolve, sep } from "node:path";
import { cwd } from "node:process";

export const PUBLIC_DIR = resolve(cwd(), "public");
export const BLOGS_DIR = resolve(PUBLIC_DIR, "blogs");
export const URL_WITH_SCHEME = /^[a-z][a-z\d+.-]*:/i;

export const encodeUrlPath = (urlPath: string): string => {
  return urlPath
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");
};

export const publicUrlFromPath = (filePath: string): string => {
  const relativePath = path.relative(PUBLIC_DIR, filePath);

  if (
    relativePath === "" ||
    relativePath.startsWith(`..${sep}`) ||
    relativePath === ".." ||
    path.isAbsolute(relativePath)
  ) {
    throw new Error(`Referenced file is outside public: ${filePath}`);
  }

  return `/${encodeUrlPath(relativePath.split(sep).join("/"))}`;
};

export const splitUrl = (url: string) => {
  const match = /^(?<pathname>[^?#]*)(?<query>\?[^#]*)?(?<hash>#.*)?$/.exec(
    url,
  );

  return {
    pathname: match?.groups?.["pathname"] ?? url,
    query: match?.groups?.["query"] ?? "",
    hash: match?.groups?.["hash"] ?? "",
  };
};

export const decodePathname = (pathname: string) => {
  try {
    return decodeURI(pathname);
  } catch {
    return pathname;
  }
};

export const resolvePublicReference = (
  fromFilePath: string,
  pathname: string,
) => {
  if (pathname === "public") {
    return PUBLIC_DIR;
  }

  if (pathname.startsWith("public/")) {
    return resolve(PUBLIC_DIR, pathname.slice("public/".length));
  }

  return resolve(dirname(fromFilePath), pathname);
};
