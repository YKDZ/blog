import type { PageContextServer } from "vike/types";

import { toBase62 } from "../../../lib/babel/base62";
import { formatBookLocation } from "../../../lib/babel/display";
import { articleBabelSummary } from "../../../lib/babel/library";
import { contentHtml, getBlog, publicBlogMetadata } from "./lib";
import type { BlogPageData } from "./types";

export const data = async (ctx: PageContextServer): Promise<BlogPageData> => {
  const slug = ctx.routeParams["slug"];

  if (!slug) throw new Error("No Slug Provided in routeParams");

  const blog = await getBlog(slug);
  const summary = articleBabelSummary(blog.content);

  return {
    blog: publicBlogMetadata(blog),
    html: String(await contentHtml(blog)),
    babel: {
      shelfLabel: formatBookLocation(
        {
          hexagon: toBase62(summary.location.hexagon),
          wall: summary.location.wall,
          shelfOnWall: summary.location.shelfOnWall,
          volume: summary.location.volume,
        },
        { truncateHexagon: true },
      ),
    },
  };
};

export type Data = Awaited<ReturnType<typeof data>>;
