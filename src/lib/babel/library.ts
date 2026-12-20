import {
  assertValidCharset,
  charsetFingerprint,
  standardCharset,
} from "./charset";
import {
  BASE_CHARSET,
  BOOKS_PER_HEXAGON,
  BOOKS_PER_SHELF,
  BORGES_CHARS_PER_LINE,
  BORGES_LINES_PER_PAGE,
  SHELVES_PER_HEXAGON,
  SHELVES_PER_WALL,
} from "./config";
import { buildKmpAutomaton, type KmpAutomaton } from "./kmp";
import {
  permuteDigits,
  permuteRange,
  permuteRank,
  unpermuteDigits,
} from "./permute";

/** 一本书在巴别图书馆中的位置（房间坐标）。 */
export type BookLocation = {
  hexagon: bigint;
  /** 0..3：房间的四堵墙。 */
  wall: number;
  /** 0..19：房间内的书架序号。 */
  shelf: number;
  /** 0..4：书架在墙上的层数。 */
  shelfOnWall: number;
  /** 0..31：书在书架上的卷号。 */
  volume: number;
};

/** 书中某个字符的页码、行号与列号。 */
export type TextLocation = {
  page: number;
  line: number;
  column: number;
};

/** 枚举产物：图书编号 + 该书全文。 */
export type BookItem = {
  bookNumber: bigint;
  text: string;
};

/** 精确计数时允许的 DP 工作量上限（长度 × 模式长度）。 */
const MAX_DP_WORK = 2_000_000;

const emptyGenerator = <T>(): Generator<T> => {
  return (function* () {})();
};

export type BabelLibrary = {
  readonly charset: readonly string[];
  readonly size: number;
  /** 字符集指纹，标识该编号体系对应的图书馆版本。 */
  readonly fingerprint: string;
  /**
   * 长度严格小于 n 的所有书的数量：Σ_{k=0}^{n-1} size^k。
   * offset(L) 正是“所有长度为 L 的书”在全局编号中的起点。
   */
  offset: (length: number) => bigint;
  /** 窗口 maxLength 内（长度 0..maxLength）的书籍总数。 */
  totalBooks: (maxLength: number) => bigint;
  /**
   * 文本 → 图书编号（全局唯一非负整数，长度升序；同一长度内部经过可逆
   * 伪随机置换，使连号的书看起来互不相关）。
   */
  textToBookNumber: (text: string) => bigint;
  /** 图书编号 → 文本。 */
  bookNumberToText: (bookNumber: bigint) => string;
  /** 图书编号 → 文本长度。 */
  bookNumberToLength: (bookNumber: bigint) => number;
  bookLocation: (bookNumber: bigint) => BookLocation;
  /** 书架号（房间/墙/层/卷）→ 图书编号。 */
  bookNumberFromLocation: (location: {
    hexagon: bigint;
    wall: number;
    shelfOnWall: number;
    volume: number;
  }) => bigint;
  /** 书中字符下标 → 页码/行号/列号。 */
  textLocation: (charOffset: number) => TextLocation;
  /**
   * 精确统计：长度不超过 maxLength 的书中，包含 pattern 的书有多少本。
   * 空模式返回窗口内全部书的总数。
   */
  countBooksContaining: (pattern: string, maxLength: number) => bigint;
  /** 按长度统计：countsByLength(pattern, W)[L] 为长度为 L 且包含 pattern 的书数。 */
  countsByLength: (pattern: string, maxLength: number) => bigint[];
  /**
   * 惰性生成所有包含 pattern 的书（每本只出现一次）。顺序为：第一本
   * 是最短纯子串书，之后长度升序、同一长度内伪随机排列。空模式等价于按
   * 编号升序枚举馆内全部书。传入 maxLength 时仅枚举长度不超过该值的书。
   */
  booksContaining: (pattern: string, maxLength?: number) => Generator<BookItem>;
  /** 惰性生成全部书（传入 maxLength 时仅枚举长度 0..maxLength），按全局编号升序。 */
  allBooks: (maxLength?: number) => Generator<BookItem>;
  /**
   * 惰性枚举从指定图书编号开始的所有书（编号升序）。
   * 起始编号只做一次长度定位，后续编号递增时逐本还原置换后的文本，
   * 适合从任意书架号开始无限浏览。
   */
  booksFrom: (bookNumber: bigint) => Generator<BookItem>;
};

const assertNonNegative = (value: bigint): void => {
  if (value < 0n) throw new RangeError("图书编号不能为负数");
};

const assertValidWindow = (maxLength: number): void => {
  if (!Number.isInteger(maxLength) || maxLength < 0) {
    throw new RangeError("窗口大小必须是非负整数");
  }
};

const missingCharsetError = (char: string): RangeError => {
  return new RangeError(
    `字符 ${JSON.stringify(char)}（U+${char
      .codePointAt(0)
      ?.toString(16)
      .toUpperCase()}）不在图书馆字符集中`,
  );
};

/**
 * 创建一座巴别图书馆（字符集上所有有限长度文本 Σ* 与自然数 ℕ 的双射）。
 *
 * 编号规则：全局编号为单个非负整数（0 号为空书）。长度更短的书编号更小；
 * 同一长度内部按可逆伪随机置换排列，让连号的书看起来互不相关；
 * 每个长度的第一本（全为字符集首个字符）仍固定为该长度区间的第一本。
 */
export const createLibrary = (
  charset: readonly string[] = BASE_CHARSET,
): BabelLibrary => {
  assertValidCharset(charset);

  const size = charset.length;
  const charToIndex = new Map(charset.map((char, index) => [char, index]));
  const radix = BigInt(size);
  const offsetCache = new Map<number, bigint>();
  const permuteZeroCache = new Map<
    number,
    { zeroDigits: number[]; shiftDigits: number[] }
  >();

  const digitsToRank = (digits: readonly number[]): bigint => {
    let rank = 0n;

    for (const digit of digits) {
      rank = rank * radix + BigInt(digit);
    }

    return rank;
  };

  const addDigitsMod = (
    left: readonly number[],
    right: readonly number[],
  ): number[] => {
    const out = new Array<number>(left.length);
    let carry = 0;

    for (let i = left.length - 1; i >= 0; i--) {
      const sum = left[i]! + right[i]! + carry;
      out[i] = sum % size;
      carry = Math.floor(sum / size);
    }

    return out;
  };

  const digitsOfRank = (rank: bigint, length: number): number[] => {
    const digits: number[] = [];

    for (let i = 0; i < length; i++) {
      digits.push(Number(rank % radix));
      rank /= radix;
    }

    return digits.reverse();
  };

  /**
   * 每个长度的置换零元与平移量（数字串形式）。
   * 平移保证排名 0 仍映射到 0，即每个长度的第一本书不变。
   */
  const permuteZero = (
    length: number,
  ): { zeroDigits: number[]; shiftDigits: number[] } => {
    const cached = permuteZeroCache.get(length);

    if (cached !== undefined) return cached;

    const zeroRank = permuteRank(0n, length, size);
    const domain = radix ** BigInt(length);
    const shift = (domain - zeroRank) % domain;
    const entry = {
      zeroDigits: digitsOfRank(zeroRank, length),
      shiftDigits: digitsOfRank(shift, length),
    };

    permuteZeroCache.set(length, entry);

    return entry;
  };

  /** 长度内部原始排名（数字串）→ 置换后排名（数字串）。 */
  const rankDigitsToPermutedDigits = (
    length: number,
    rankDigits: readonly number[],
  ): number[] => {
    if (length <= 1 || size === 1) return [...rankDigits];

    return addDigitsMod(
      permuteDigits(rankDigits, size),
      permuteZero(length).shiftDigits,
    );
  };

  /** 置换后排名（数字串）→ 长度内部原始排名（数字串）。 */
  const permutedDigitsToRankDigits = (
    length: number,
    permutedDigits: readonly number[],
  ): number[] => {
    if (length <= 1 || size === 1) return [...permutedDigits];

    return unpermuteDigits(
      addDigitsMod(permutedDigits, permuteZero(length).zeroDigits),
      size,
    );
  };

  const offset = (length: number): bigint => {
    if (length <= 0) return 0n;

    const cached = offsetCache.get(length);

    if (cached !== undefined) return cached;

    const value =
      size === 1
        ? BigInt(length)
        : (radix ** BigInt(length) - 1n) / BigInt(size - 1);
    offsetCache.set(length, value);

    return value;
  };

  const totalBooks = (maxLength: number): bigint => {
    assertValidWindow(maxLength);

    return offset(maxLength + 1);
  };

  const patternIndices = (pattern: string): number[] => {
    const indices: number[] = [];

    for (const char of Array.from(pattern)) {
      const index = charToIndex.get(char);

      if (index === undefined) throw missingCharsetError(char);

      indices.push(index);
    }

    return indices;
  };

  const digitsToBookNumber = (digits: readonly number[]): bigint => {
    return (
      offset(digits.length) +
      digitsToRank(rankDigitsToPermutedDigits(digits.length, digits))
    );
  };

  const textToBookNumber = (text: string): bigint => {
    const rankDigits = patternIndices(text);

    return digitsToBookNumber(rankDigits);
  };

  const bookNumberToLength = (number: bigint): number => {
    assertNonNegative(number);

    if (size === 1) return Number(number);

    let low = 0;
    let high = 1;

    while (offset(high) <= number) {
      low = high;
      high *= 2;
    }

    while (low + 1 < high) {
      const mid = Math.floor((low + high) / 2);

      if (offset(mid) <= number) low = mid;
      else high = mid;
    }

    return low;
  };

  const bookNumberToText = (number: bigint): string => {
    const length = bookNumberToLength(number);

    return permutedDigitsToRankDigits(
      length,
      digitsOfRank(number - offset(length), length),
    )
      .map((digit) => charset[digit])
      .join("");
  };

  /** 数字串加一；发生进位回绕（已到该长度尽头）时返回 true。 */
  const incrementDigits = (digits: number[]): boolean => {
    let index = digits.length - 1;

    while (index >= 0 && digits[index] === size - 1) {
      digits[index] = 0;
      index--;
    }

    if (index < 0) return true;

    digits[index] = digits[index]! + 1;

    return false;
  };

  const bookLocation = (number: bigint): BookLocation => {
    assertNonNegative(number);
    const booksPerHexagon = BigInt(BOOKS_PER_HEXAGON);
    const hexagon = number / booksPerHexagon;
    const inHexagon = Number(number % booksPerHexagon);
    const shelf = Math.floor(inHexagon / BOOKS_PER_SHELF);

    return {
      hexagon,
      wall: Math.floor(shelf / SHELVES_PER_WALL),
      shelf,
      shelfOnWall: shelf % SHELVES_PER_WALL,
      volume: inHexagon % BOOKS_PER_SHELF,
    };
  };

  const bookNumberFromLocation = (location: {
    hexagon: bigint;
    wall: number;
    shelfOnWall: number;
    volume: number;
  }): bigint => {
    const { hexagon, wall, shelfOnWall, volume } = location;
    const walls = SHELVES_PER_HEXAGON / SHELVES_PER_WALL;

    if (!Number.isInteger(wall) || wall < 0 || wall >= walls) {
      throw new RangeError(`墙必须在 0..${walls - 1} 之间`);
    }

    if (
      !Number.isInteger(shelfOnWall) ||
      shelfOnWall < 0 ||
      shelfOnWall >= SHELVES_PER_WALL
    ) {
      throw new RangeError(`层必须在 0..${SHELVES_PER_WALL - 1} 之间`);
    }

    if (!Number.isInteger(volume) || volume < 0 || volume >= BOOKS_PER_SHELF) {
      throw new RangeError(`卷必须在 0..${BOOKS_PER_SHELF - 1} 之间`);
    }

    assertNonNegative(hexagon);
    const shelf = wall * SHELVES_PER_WALL + shelfOnWall;

    return (
      hexagon * BigInt(BOOKS_PER_HEXAGON) +
      BigInt(shelf * BOOKS_PER_SHELF + volume)
    );
  };

  const textLocation = (charOffset: number): TextLocation => {
    const charsPerPage = BORGES_LINES_PER_PAGE * BORGES_CHARS_PER_LINE;

    return {
      page: Math.floor(charOffset / charsPerPage),
      line: Math.floor((charOffset % charsPerPage) / BORGES_CHARS_PER_LINE),
      column: charOffset % BORGES_CHARS_PER_LINE,
    };
  };

  /**
   * 逐步扩展“从各 KMP 状态出发、剩余 stepNum 个字符里出现模式”的后缀计数。
   * - 当 state + stepNum < m 时不可能到达状态 m，计数恒为 0n；
   * - 当 state + stepNum === m 时只有唯一路径补齐剩余后缀，计数恒为 1n；
   * - 其余状态仅遍历该状态的非零转移边，其余字符统一回状态 0。
   */
  const extendContainingSuffix = (
    suffix: bigint[][],
    automaton: KmpAutomaton,
    patternLength: number,
    maxStep: number,
  ): void => {
    const { rowOffsets, transNext } = automaton;

    while (suffix.length <= maxStep) {
      const stepNum = suffix.length;
      const prev = suffix[stepNum - 1]!;
      const step = new Array<bigint>(patternLength + 1).fill(0n);
      step[patternLength] = prev[patternLength]! * radix;

      const minState = Math.max(0, patternLength - stepNum);
      let firstLoopState = minState;

      if (stepNum <= patternLength) {
        step[minState] = 1n;
        firstLoopState = minState + 1;
      }

      const prevZero = prev[0]!;

      for (let state = firstLoopState; state < patternLength; state++) {
        const startEdge = rowOffsets[state]!;
        const endEdge = rowOffsets[state + 1]!;
        let sum =
          prevZero === 0n
            ? 0n
            : BigInt(size - (endEdge - startEdge)) * prevZero;

        for (let e = startEdge; e < endEdge; e++) {
          sum += prev[transNext[e]!]!;
        }

        step[state] = sum;
      }

      suffix.push(step);
    }
  };

  const countsByLength = (pattern: string, maxLength: number): bigint[] => {
    assertValidWindow(maxLength);

    if (maxLength > 5_000) {
      throw new RangeError("按长度统计仅支持不超过 5000 的窗口");
    }

    const indices = patternIndices(pattern);
    const m = indices.length;

    if (m === 0) {
      const powers: bigint[] = [];

      for (let length = 0; length <= maxLength; length++) {
        powers.push(radix ** BigInt(length));
      }

      return powers;
    }

    if (m > maxLength) return new Array<bigint>(maxLength + 1).fill(0n);

    if (m * maxLength > MAX_DP_WORK) {
      throw new RangeError(
        `计数工作量过大（模式长度 ${m} × 窗口 ${maxLength}）` +
          "，请缩小窗口或使用更短的模式",
      );
    }

    const automaton = buildKmpAutomaton(indices, size);
    const suffix: bigint[][] = [
      (() => {
        const zero = new Array<bigint>(m + 1).fill(0n);
        zero[m] = 1n;
        return zero;
      })(),
    ];
    extendContainingSuffix(suffix, automaton, m, maxLength);
    const counts = new Array<bigint>(maxLength + 1).fill(0n);

    for (let length = 0; length <= maxLength; length++) {
      counts[length] = suffix[length]![0]!;
    }

    return counts;
  };

  const countBooksContaining = (pattern: string, maxLength: number): bigint => {
    assertValidWindow(maxLength);

    const indices = patternIndices(pattern);
    const m = indices.length;

    if (m === 0) return offset(maxLength + 1);

    if (m > maxLength) return 0n;

    if (m === 1) {
      const total = offset(maxLength + 1) - offset(1);
      const other = size - 1;
      const sumOther =
        other === 0
          ? 0n
          : other === 1
            ? BigInt(maxLength)
            : (BigInt(other) ** BigInt(maxLength + 1) - BigInt(other)) /
              BigInt(other - 1);

      return total - sumOther;
    }

    return countsByLength(pattern, maxLength).reduce(
      (sum, count) => sum + count,
      0n,
    );
  };

  const containingSeed = (
    indices: readonly number[],
    length: number,
  ): bigint => {
    let seed = 0x6a09e667bb67ae85n;

    for (const index of indices) {
      seed = ((seed ^ BigInt(index)) * 0x100000001b3n) & 0xffffffffffffffffn;
    }

    return seed ^ (BigInt(length) * 0x9e3779b97f4a7c15n);
  };

  const unrankContaining = (
    length: number,
    rank: bigint,
    automaton: KmpAutomaton,
    patternLength: number,
    suffix: bigint[][],
  ): number[] => {
    const digits = new Array<number>(length);
    const { rowOffsets, transChars, transNext } = automaton;
    let state = 0;

    for (let pos = 0; pos < length; pos++) {
      const remaining = length - pos - 1;

      if (state === patternLength) {
        const block = suffix[remaining]![patternLength]!;
        digits[pos] = Number(rank / block);
        rank %= block;
        continue;
      }

      const defaultBlock = suffix[remaining]![0]!;
      const startEdge = rowOffsets[state]!;
      const endEdge = rowOffsets[state + 1]!;
      let cursor = 0;
      let chosen = -1;

      for (let e = startEdge; e < endEdge; e++) {
        const edgeChar = transChars[e]!;
        const gapLen = edgeChar - cursor;

        if (gapLen > 0 && defaultBlock > 0n) {
          const gapTotal = BigInt(gapLen) * defaultBlock;

          if (rank < gapTotal) {
            chosen = cursor + Number(rank / defaultBlock);
            rank %= defaultBlock;
            state = 0;
            break;
          }

          rank -= gapTotal;
        }

        const next = transNext[e]!;
        const block = suffix[remaining]![next]!;

        if (rank < block) {
          chosen = edgeChar;
          state = next;
          break;
        }

        rank -= block;
        cursor = edgeChar + 1;
      }

      if (chosen === -1 && cursor < size && defaultBlock > 0n) {
        const gapTotal = BigInt(size - cursor) * defaultBlock;

        if (rank < gapTotal) {
          chosen = cursor + Number(rank / defaultBlock);
          rank %= defaultBlock;
          state = 0;
        }
      }

      if (chosen === -1) {
        throw new RangeError(`无法在长度 ${length} 中定位包含书的排名`);
      }

      digits[pos] = chosen;
    }

    return digits;
  };

  const booksFrom = (start: bigint): Generator<BookItem> => {
    const initialLength = bookNumberToLength(start);

    return (function* () {
      let number = start;
      let length = initialLength;
      let permutedDigits = digitsOfRank(number - offset(length), length);

      for (;;) {
        const text = permutedDigitsToRankDigits(length, permutedDigits)
          .map((digit) => charset[digit])
          .join("");

        yield { bookNumber: number, text };
        number++;

        if (incrementDigits(permutedDigits)) {
          length++;
          permutedDigits = new Array<number>(length).fill(0);
        }
      }
    })();
  };

  const allBooks = (maxLength?: number): Generator<BookItem> => {
    if (maxLength !== undefined) assertValidWindow(maxLength);

    const end = maxLength !== undefined ? offset(maxLength + 1) : undefined;

    return (function* () {
      for (const book of booksFrom(0n)) {
        if (end !== undefined && book.bookNumber >= end) return;

        yield book;
      }
    })();
  };

  const booksContaining = (
    pattern: string,
    maxLength?: number,
  ): Generator<BookItem> => {
    if (maxLength !== undefined) assertValidWindow(maxLength);

    const indices = patternIndices(pattern);
    const m = indices.length;

    if (maxLength !== undefined && maxLength < m) {
      return emptyGenerator<BookItem>();
    }

    if (m === 0) return allBooks(maxLength);

    const automaton = buildKmpAutomaton(indices, size);
    const suffix: bigint[][] = [
      (() => {
        const zero = new Array<bigint>(m + 1).fill(0n);
        zero[m] = 1n;
        return zero;
      })(),
    ];

    const makeBook = (digits: readonly number[]): BookItem => {
      return {
        bookNumber: digitsToBookNumber(digits),
        text: digits.map((digit) => charset[digit]).join(""),
      };
    };

    return (function* () {
      yield makeBook(indices);

      for (
        let length = m + 1;
        maxLength === undefined || length <= maxLength;
        length++
      ) {
        extendContainingSuffix(suffix, automaton, m, length);
        const total = suffix[length]![0]!;
        const seed = containingSeed(indices, length);

        for (let index = 0n; index < total; index++) {
          const lexRank = permuteRange(index, total, seed);

          yield makeBook(
            unrankContaining(length, lexRank, automaton, m, suffix),
          );
        }
      }
    })();
  };

  return {
    charset,
    size,
    fingerprint: charsetFingerprint(charset),
    offset,
    totalBooks,
    textToBookNumber,
    bookNumberToText,
    bookNumberToLength,
    bookLocation,
    bookNumberFromLocation,
    textLocation,
    countBooksContaining,
    countsByLength,
    booksContaining,
    allBooks,
    booksFrom,
  };
};

let cachedStandardLibrary: BabelLibrary | undefined;

/** 获取基于标准化 Unicode 可打印字符集的全局巴别图书馆实例（前后端同构）。 */
export const standardLibrary = (): BabelLibrary => {
  cachedStandardLibrary ??= createLibrary(standardCharset());
  return cachedStandardLibrary;
};

export type ArticleBabelSummary = {
  bookNumber: bigint;
  location: BookLocation;
};

/**
 * 将正式博客 Markdown 文件内容归一化为巴别图书馆馆藏文本：
 * 统一换行符为 LF，并剥离 POSIX 文件末尾的单个换行终止符。
 */
export const normalizeBlogBabelText = (content: string): string => {
  return content.replace(/\r\n?/g, "\n").replace(/\n$/, "");
};

/** 计算馆藏文本的 128 位确定性指纹（前后端同构，用于零开销匹配已知正式博客）。 */
export const babelTextFingerprint = (text: string): string => {
  let h1 = 0xcbf29ce484222325n;
  let h2 = 0x84222325cbf29ce4n;

  for (let i = 0; i < text.length; i++) {
    const code = BigInt(text.charCodeAt(i));
    h1 = ((h1 ^ code) * 0x100000001b3n) & 0xffffffffffffffffn;
    h2 = ((h2 + code + 1n) * 0x9e3779b97f4a7c15n) & 0xffffffffffffffffn;
    h2 ^= h2 >> 29n;
  }

  return `${h1.toString(16).padStart(16, "0")}${h2.toString(16).padStart(16, "0")}`;
};

/** 计算一篇文章在标准化巴别图书馆中的恒定编号与书架坐标。 */
export const articleBabelSummary = (content: string): ArticleBabelSummary => {
  const library = standardLibrary();
  const bookNumber = library.textToBookNumber(normalizeBlogBabelText(content));

  return {
    bookNumber,
    location: library.bookLocation(bookNumber),
  };
};
