/**
 * 稀疏 KMP 自动机（按状态压缩非零转移表）：
 * 对于状态 state (0..m-1)，只有沿 KMP failure 链出现的前缀后继字符才会转移到 > 0 的状态
 * （自然语言文本中平均每个状态仅 ~2 条非零边），其余所有字符均跳回状态 0。
 * 借此使构造、后缀计数 DP 与按排名还原的耗时既与字符集总大小解耦，也与长模式串的唯一字符数解耦。
 */
export type KmpAutomaton = {
  size: number;
  pattern: readonly number[];
  failure: readonly number[];
  /** 长度 m + 1：状态 state (0..m-1) 的非零转移区间为 [rowOffsets[state], rowOffsets[state + 1])。 */
  rowOffsets: Int32Array;
  /** 按字符下标严格升序排列的非零转移字符。 */
  transChars: Int32Array;
  /** 对应的下一状态（均在 1..m 之间）。 */
  transNext: Int32Array;
};

export const buildKmpAutomaton = (
  pattern: readonly number[],
  size: number,
): KmpAutomaton => {
  const m = pattern.length;
  const failure = new Array<number>(m).fill(0);

  for (let i = 1; i < m; i++) {
    let j = failure[i - 1]!;

    while (j > 0 && pattern[i] !== pattern[j]) {
      j = failure[j - 1]!;
    }

    if (pattern[i] === pattern[j]) j++;

    failure[i] = j;
  }

  const rows: Array<Array<[number, number]>> = [];
  let totalEdges = 0;

  if (m > 0) {
    rows.push([[pattern[0]!, 1]]);
    totalEdges += 1;

    for (let state = 1; state < m; state++) {
      const fallback = rows[failure[state - 1]!]!;
      const targetChar = pattern[state]!;
      const targetNext = state + 1;
      const row: Array<[number, number]> = [];
      let inserted = false;

      for (const [ch, nxt] of fallback) {
        if (!inserted && targetChar < ch) {
          row.push([targetChar, targetNext]);
          inserted = true;
        }

        if (ch === targetChar) {
          row.push([targetChar, targetNext]);
          inserted = true;
        } else {
          row.push([ch, nxt]);
        }
      }

      if (!inserted) row.push([targetChar, targetNext]);

      rows.push(row);
      totalEdges += row.length;
    }
  }

  const rowOffsets = new Int32Array(m + 1);
  const transChars = new Int32Array(totalEdges);
  const transNext = new Int32Array(totalEdges);
  let offset = 0;

  for (let state = 0; state < m; state++) {
    rowOffsets[state] = offset;

    for (const [ch, nxt] of rows[state]!) {
      transChars[offset] = ch;
      transNext[offset] = nxt;
      offset++;
    }
  }

  rowOffsets[m] = offset;

  return {
    size,
    pattern,
    failure,
    rowOffsets,
    transChars,
    transNext,
  } satisfies KmpAutomaton;
};
