/**
 * 稀疏 KMP 自动机：给定模式串（以字符集下标表示），仅对模式串中实际出现过的
 * 唯一字符（最多 m 个）构造转移表；其余所有不在模式串中的字符在任意未匹配完成
 * 状态下均统一跳回状态 0，使构造与后续 DP 复杂度与字符集总大小彻底解耦。
 * 状态 s 表示“当前已匹配的模式前缀长度”，到达状态 m 即发生匹配。
 */
export type KmpAutomaton = {
  size: number;
  pattern: readonly number[];
  failure: readonly number[];
  /** 模式串中出现过的唯一字符集下标（严格升序，长度 u <= m）。 */
  activeChars: readonly number[];
  /** 维度 (m + 1) × u：状态 state 遇到 activeChars[k] 时的下一状态。 */
  activeDelta: Int32Array;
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

  const activeChars = [...new Set(pattern)].sort((a, b) => a - b);
  const u = activeChars.length;
  const activeDelta = new Int32Array((m + 1) * u);

  for (let state = 0; state <= m; state++) {
    for (let k = 0; k < u; k++) {
      const char = activeChars[k]!;

      if (state < m && pattern[state] === char) {
        activeDelta[state * u + k] = state + 1;
      } else if (state === 0) {
        activeDelta[state * u + k] = 0;
      } else {
        activeDelta[state * u + k] = activeDelta[failure[state - 1]! * u + k]!;
      }
    }
  }

  return {
    size,
    pattern,
    failure,
    activeChars,
    activeDelta,
  } satisfies KmpAutomaton;
};
