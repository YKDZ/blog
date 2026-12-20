import {
  babelTextFingerprint,
  normalizeBlogBabelText,
} from "../../lib/babel/library";
import { blogs } from "../blog/@slug/lib";

export type KnownBabelBlog = {
  slug: string;
  time: number;
  utf16Length: number;
  fingerprint: string;
};

export const data = async (): Promise<{
  knownBlogs: KnownBabelBlog[];
}> => {
  const allBlogs = await blogs();

  return {
    knownBlogs: allBlogs.map((blog) => {
      const normalized = normalizeBlogBabelText(blog.content);

      return {
        slug: blog.slug,
        time: blog.time,
        utf16Length: normalized.length,
        fingerprint: babelTextFingerprint(normalized),
      };
    }),
  };
};

export type Data = Awaited<ReturnType<typeof data>>;
