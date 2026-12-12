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
 *     （共享层 `search.test.ts` ／ 桌面端 `tests/export_test.rs`）。
 *
 * **检索三则**（改此须两端同改，且改金标准）：
 *
 * 1. 二元组**整体**判定停用词，不可逐字判 —— 否则「般若」因含「若」被弃；
 * 2. 标识类词（字母+数字，如 `T0235`）天生只命中一篇，索引构建时网开一面；
 * 3. 长词主导、字段加权（题名 > 繁体题名 > 编号 > 提要 > 正文）、
 *    题名长度归一（短题优先）。
 */

/**
 * ## 分词之规范（三端唯一真源）
 *
 * 「何为西文字符」与「CJK 区间」二者**定于此** ——
 * Python（写索引）、Rust（桌面检索）、JS（移动检索）三端皆从此读，
 * 勿于别处另立一份（三份实现相左之弊，见下）。
 *
 * ### 一、西文（单词）之字符
 *
 * **Unicode 字母类（general category `L*`）或数字类（`N*`）**。
 *
 * | 端 | 判法 |
 * | --- | --- |
 * | JS | `/[\p{L}\p{N}]/u.test(ch)` |
 * | Python | `ch.isalnum()`（其语义恰为 L ∪ N） |
 * | Rust | `ch.is_alphabetic() \|\| ch.is_numeric()` |
 *
 * ⚠ **Rust 之 `is_alphabetic()` 为 Unicode 之 `Alphabetic` 属性**
 * （L ∪ Nl ∪ Other_Alphabetic），较 JS 之 `\p{L}` 多 Other_Alphabetic
 * 之组合记号（如 U+0345、U+200C ZWNJ）—— 于本语料不出现，
 * 故三端一致。Rust 无原生 regex（无 `\p{L}` 之支持），故以
 * `char` 属性判定之。
 *
 * ⚠ **旧版之缺陷（已实测复现）** —— JS 侧用 `/[a-zA-Z0-9]/`
 * （**纯 ASCII**），而 Python 与 Rust 用 `isalnum()`／`is_alphanumeric()`
 * （含变音字母）：故三端分词相左 ——
 * `tokenize('āḥ')` 得 `['āḥ']`（Python／Rust）对 `[]`（JS）；
 * `tokenize('nāmo')` 得 `['nāmo']` 对 `['mo']`；
 * `tokenize('12𫄨')` 得 `['12𫄨']` 对 `['12']`。
 * 语料前 1,500 篇含 8,832 个不同的变音拉丁词
 * （`oṃ` 786 次、`hūṃ` 412 次、`svāhā` 379 次、
 * `namaḥsamantabuddhānāṃ` 140 次），故此非小事。
 *
 * ### 二、CJK（汉字及扩展区）之码位区间
 *
 * 见 `CJK_RANGES`（下）。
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

/**
 * CJK（汉字及扩展区）之码位区间 —— **三端唯一真源**。
 *
 * | 区间 | 内容 |
 * | --- | --- |
 * | U+3400–U+4DBF | 扩展 A |
 * | U+4E00–U+9FFF | 基本区 |
 * | U+F900–U+FAFF | 兼容汉字 |
 * | U+20000–U+2FA1F | 扩展 B–F ＋ 兼容补充 |
 * | U+30000–U+323AF | 扩展 G、H |
 *
 * ⚠ **旧版止于扩展 B（U+2A6DF）** —— 故扩展 C+ 之生僻字
 * （如 U+2B128「𫄨」，语料中 2,124 次；U+2F835，303 次）
 * 不入 CJK 区，反被当作「西文字符」—— 与 JS 侧之 ASCII 限定相左，
 * 三端分词遂不一致。今扩至扩展 G、H。
 *
 * Python 侧之 `CJK_RANGES`（`build-corpus.py`）与 Rust 侧之 `is_cjk`
 * （`corpus.rs`）皆须与此**逐区间相同**。
 */
export const CJK_RANGES: readonly (readonly [number, number])[] = [
  [0x3400, 0x4dbf], // 扩展 A
  [0x4e00, 0x9fff], // 基本区
  [0xf900, 0xfaff], // 兼容汉字
  [0x20000, 0x2fa1f], // 扩展 B–F ＋ 兼容补充
  [0x30000, 0x323af], // 扩展 G、H
];

/** 该码位是否为 CJK（汉字及扩展区） */
export function isCjk(cp: number): boolean {
  for (const [lo, hi] of CJK_RANGES) {
    if (cp >= lo && cp <= hi) return true;
  }
  return false;
}

/**
 * 该字符是否为「西文（字母或数字）」—— 见本文件头部之规范。
 *
 * 即 Unicode 字母类（`L*`）或数字类（`N*`）——
 * 含变音拉丁字母（`ā`、`ḥ`、`ṃ` 等），故咒音与梵文音译可被检索。
 */
export function isWordChar(ch: string): boolean {
  return /[\p{L}\p{N}]/u.test(ch);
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
    } else if (isWordChar(ch)) {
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
