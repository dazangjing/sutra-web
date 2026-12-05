/**
 * 检索之**规范**（分词与打分）
 *
 * 分词与打分之算法有三份实现 —— Python（`build-corpus.py`，写入索引时）、
 * Rust（`corpus.rs`，桌面端检索）、JS（`search.ts`，移动端检索）。
 * 三者须**严格一致**，否则两端检索结果相左（读者所见排序不同）。
 *
 * 然三者语言不同，难以共用一份代码 —— 故：
 *   * **停用词表**与**打分权重表**居此（共享数据表，两端读取，
 *     杜绝「改一漏二」）；
 *   * **分词与打分之算法**以**金标准测试**为准绳
 *     （共享层 `search.test.ts` ／ 桌面端 `tests/search_test.rs`）。
 *
 * **检索三则**（改此须两端同改，且改金标准）：
 *
 * 1. 二元组**整体**判定停用词，不可逐字判 —— 否则「般若」因含「若」被弃；
 * 2. 标识类词（字母+数字，如 `T0235`）天生只命中一篇，索引构建时网开一面；
 * 3. 长词主导、字段加权（题名 > 繁体题名 > 编号 > 提要 > 正文）、
 *    题名长度归一（短题优先）。
 */

/** 停用字表（单字） */
export const STOP_CHARS =
  '的了是在和与及或而之其此则为以于乎者也矣焉哉邪耶耳而已又亦且夫盖凡若诸彼其中之者一二三四五六七八九十百千万亿零〇';

/** 停用字之集合（查用） */
export const STOP_CHAR_SET: ReadonlySet<string> = new Set(STOP_CHARS);

/**
 * 该二元组是否为停用词。
 *
 * 停用表所收皆为单字，故二元组整体比对，几乎皆非停用词 ——
 * 不可改为一字一字判，否则「般若」等词会被误弃。
 */
export function isStopBigram(bg: string): boolean {
  return STOP_CHAR_SET.has(bg);
}

/** 该字符是否为停用字 */
export function isStopChar(ch: string): boolean {
  return STOP_CHAR_SET.has(ch);
}

/** 该码位是否为 CJK（汉字及扩展区） */
export function isCjk(cp: number): boolean {
  return (
    (cp >= 0x3400 && cp <= 0x4dbf) ||
    (cp >= 0x4e00 && cp <= 0x9fff) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0x20000 && cp <= 0x2a6df)
  );
}

/**
 * 分词：CJK 取单字与二元组，西文取词。
 *
 * 与 Python `build-corpus.py` 之 `tokenize()`、
 * Rust `corpus.rs` 之 `tokenize()` **严格同法**。
 */
export function tokenize(text: string): string[] {
  const tokens: string[] = [];
  let cjk = '';
  let latin = '';

  const flushLatin = (): void => {
    if (!latin) return;
    const word = latin.toLowerCase();
    if ([...word].length >= 2) tokens.push(word);
    latin = '';
  };

  const flushCjk = (): void => {
    if (!cjk) return;
    const chars = [...cjk];
    for (let i = 0; i < chars.length; i += 1) {
      const ch = chars[i];
      if (!isStopChar(ch)) tokens.push(ch);
      if (i + 1 < chars.length) {
        const bg = ch + chars[i + 1];
        if (!isStopBigram(bg)) tokens.push(bg);
      }
    }
    cjk = '';
  };

  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    if (isCjk(cp)) {
      flushLatin();
      cjk += ch;
    } else if (/[a-zA-Z0-9]/.test(ch)) {
      flushCjk();
      latin += ch;
    } else {
      flushCjk();
      flushLatin();
    }
  }
  flushCjk();
  flushLatin();
  return tokens;
}

/* ── 打分权重表 ───────────────────────────────────────────────── */

/**
 * 词长之权重（长词远较单字具体）。
 *
 * 单字极轻（几乎只作兜底），否则「不存在的词xyzzy」会因
 * 「不」「存」「在」等字命中数千篇。
 */
export const TERM_WEIGHTS: Record<number, number> = {
  1: 0.05,
  2: 4.0,
  3: 6.0,
  4: 8.0,
};

/** 词长 ≥ 此值者为长词 */
export const LONG_TERM_MIN = 2;

/** 字段加权（命中于何字段） */
export const FIELD_WEIGHTS = {
  /** 题名完全相同 */
  titleExact: 40.0,
  /** 题名含查询串 */
  titleContains: 8.0,
  /** 繁体题名完全相同 */
  titleTradExact: 12.0,
  /** 繁体题名含查询串 */
  titleTradContains: 6.0,
  /** 藏经编号完全相同 */
  canonExact: 10.0,
  /** 藏经编号含查询串 */
  canonContains: 5.0,
  /** 提要含查询串 */
  summaryContains: 2.5,
  /** 题名含首个长词 */
  titleFirstLong: 1.8,
} as const;

/** 题名长度归一之系数与封顶 */
export const TITLE_LENGTH_FACTOR = 12.0;
export const TITLE_LENGTH_CAP = 3.0;

/** 覆盖率加成之系数（命中长词越多者越前） */
export const COVERAGE_FACTOR = 2.0;

/**
 * 计算命中之字段加权因子。
 *
 * 与 Rust `corpus.rs` 之打分、JS `search.ts` 之打分**逐字同法**。
 */
export function fieldFactor(
  meta: { title: string; titleTrad: string; canon: string; summary: string },
  lowered: string,
  firstLong: string,
): number {
  const title = meta.title.toLowerCase();
  const trad = meta.titleTrad.toLowerCase();
  const canon = meta.canon.toLowerCase();

  if (title === lowered) return FIELD_WEIGHTS.titleExact;
  if (title.includes(lowered)) return FIELD_WEIGHTS.titleContains;
  if (trad === lowered) return FIELD_WEIGHTS.titleTradExact;
  if (trad.includes(lowered)) return FIELD_WEIGHTS.titleTradContains;
  if (canon === lowered) return FIELD_WEIGHTS.canonExact;
  if (canon.includes(lowered)) return FIELD_WEIGHTS.canonContains;
  if (meta.summary.toLowerCase().includes(lowered)) return FIELD_WEIGHTS.summaryContains;
  if (title.includes(firstLong)) return FIELD_WEIGHTS.titleFirstLong;
  return 1.0;
}

/**
 * 题名长度归一：题名愈短愈切题。
 *
 * @param titleLen 题名之字数（字符数，非字节数）
 */
export function titleLengthFactor(titleLen: number): number {
  return Math.min(TITLE_LENGTH_FACTOR / Math.max(titleLen, 1), TITLE_LENGTH_CAP);
}
