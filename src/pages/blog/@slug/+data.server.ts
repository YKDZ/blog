import type { PageContextServer } from "vike/types";

import { formatBookLocation } from "../../../lib/babel/display";
import { articleBabelSummary } from "../../../lib/babel/library";
import { contentHtml, getBlog, publicBlogMetadata } from "./lib";
import type { BlogPageData } from "./types";

export const data = async (ctx: PageContextServer): Promise<BlogPageData> => {
  const slug = ctx.routeParams["slug"];

  if (!slug) throw new Error("No Slug Provided in routeParams");

  const blog = await getBlog(slug);
  const { location } = articleBabelSummary(blog.content);

  return {
    blog: publicBlogMetadata(blog),
    html: String(await contentHtml(blog)),
    babel: {
      shelfLabel: formatBookLocation(location),
    },
  };
};

export type Data = Awaited<ReturnType<typeof data>>;
