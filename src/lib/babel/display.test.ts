import { expect, test } from "vitest";

import { fromBase62 } from "./base62";
import { formatBookLocation } from "./display";

test("房间较短时完整显示 base62 书架号", () => {
  expect(
    formatBookLocation({
      hexagon: fromBase62("12345678"),
      wall: 1,
      shelfOnWall: 2,
      volume: 3,
    }),
  ).toBe("12345678-w2-s3-v4");
});

test("超长 base62 房间号按前 4 位与后 4 位省略显示", () => {
  const long = fromBase62("aBcDeFgHiJkLmNoPqRsTuVwXyZ123456");

  expect(
    formatBookLocation({
      hexagon: long,
      wall: 0,
      shelfOnWall: 0,
      volume: 0,
    }),
  ).toBe("aBcD...3456-w1-s1-v1");
});
