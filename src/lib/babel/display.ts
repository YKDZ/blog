import { toBase62 } from "./base62";
import type { BookLocation } from "./library";

const ellipsize = (code: string, head: number, tail: number): string => {
  if (code.length <= head + tail + 1) return code;

  return `${code.slice(0, head)}...${code.slice(-tail)}`;
};

/** 图书位置的友好描述（base62 房间号超长时自动按前 4 后 4 省略）。 */
export const formatBookLocation = (
  location: Pick<BookLocation, "hexagon" | "wall" | "shelfOnWall" | "volume">,
): string => {
  const hexagon = ellipsize(toBase62(location.hexagon), 4, 4);

  return (
    `${hexagon}-` +
    `w${location.wall + 1}-` +
    `s${location.shelfOnWall + 1}-` +
    `v${location.volume + 1}`
  );
};
