/**
 * 检索分词与打分之**金标准（golden test）**
 *
 * 分词与打分三份实现（Python 写索引／Rust 检索／JS 检索）须严格一致，
 * 然语言不同，难以共用一份代码 —— 故以**测试夹具**为准绳：
 * 同一输入必得同一输出。
 *
 * 本夹具之期望值即**规范**；改算法则改此处，
 * 且三端之测试须俱过（桌面端 Rust 侧之对应断言见
 * `sutra-desktop/src-tauri/tests/search_test.rs`）。
 */

import { readFileSync } from 'node:fs';
import { tokenize, fieldFactor, titleLengthFactor, STOP_CHARS } from './search-spec.ts';

/**
 * 读金标准夹具（`search-golden.json` —— 与 Rust、Python 共读之同一档）。
 *
 * ⚠ **以 `fs` 读之，不以 `import ... with { type: 'json' }`** ——
 * 后者须 Node 之 JSON modules 支持（各版之支持情形不一，
 * CI 固定 Node 22 者尤须留意），而本档须在**任何** Node 下皆可直跑。
 * 故取文件读取（`import.meta.url` 定位，与本档同目录）。
 */
const golden = JSON.parse(
  readFileSync(new URL('./search-golden.json', import.meta.url), 'utf8'),
) as {
  stopChars: string;
  tokenizeCases: { input: string; expect: string[] }[];
  fieldFactorCases: {
    title: string;
    titleTrad: string;
    canon: string;
    summary: string;
    lowered: string;
    firstLong: string;
    expect: number;
  }[];
  titleLengthCases: { len: number; expect: number }[];
};

/**
 * 停用词表（三端同 —— 三份实现皆从此读）
 *
 * ⚠ **真源在 `search-golden.json`**（`stopChars`）——
 * 曩者 TS／Rust／Python 各存一份字面量，三者无从互校；
 * 改其一而忘其余者，索引与检索遂相左（此坑已踩，勿复）。
 * 故停用词表与分词用例皆归此一档，三端共读（见该档之注）。
 */
export const stopChars = STOP_CHARS;

/**
 * 分词之金标准 —— **真源在 `search-golden.json`**（`tokenizeCases`）。
 *
 * ⚠ **改分词之规范（`search-spec.ts`）则改 `search-golden.json`**，
 * 且三端之测试须俱过：
 * - JS（本档）；
 * - Rust（`sutra-desktop/src-tauri/tests/export_test.rs` 之
 *   `test_tokenize_golden_cases`，自同档以 `include_str!` 读之）；
 * - Python（`packages/sutra-shared/scripts/test_tokenize.py`）。
 *
 * 新增之例（变音拉丁与扩展区汉字）皆因**实测复现之三端相左**而设：
 * JS 侧旧用 `/[a-zA-Z0-9]/`（纯 ASCII），Python／Rust 则含变音字母，
 * 故 `āḥ`、`nāmo` 三端分词相左；扩展 C+ 之汉字（U+2B128「𫄨」）
 * 又因 CJK 区间止于扩展 B 而被当作西文字符。
 */
export const tokenizeCases: { input: string; expect: string[] }[] = golden.tokenizeCases;

/** 字段加权之金标准（真源同在 `search-golden.json`） */
export const fieldFactorCases: {
  meta: { title: string; titleTrad: string; canon: string; summary: string };
  lowered: string;
  firstLong: string;
  expect: number;
}[] = golden.fieldFactorCases.map((c) => ({
  meta: { title: c.title, titleTrad: c.titleTrad, canon: c.canon, summary: c.summary },
  lowered: c.lowered,
  firstLong: c.firstLong,
  expect: c.expect,
}));

/** 题名长度归一之金标准（真源同在 `search-golden.json`） */
export const titleLengthCases: { len: number; expect: number }[] = golden.titleLengthCases;

/** 便捷断言：分词 */
export function checkTokenize(): string[] {
  const failures: string[] = [];
  for (const { input, expect } of tokenizeCases) {
    const got = tokenize(input);
    if (JSON.stringify(got) !== JSON.stringify(expect)) {
      failures.push(`tokenize(${JSON.stringify(input)}) = ${JSON.stringify(got)}，期望 ${JSON.stringify(expect)}`);
    }
  }
  return failures;
}

/** 便捷断言：字段加权 */
export function checkFieldFactor(): string[] {
  const failures: string[] = [];
  for (const { meta, lowered, firstLong, expect } of fieldFactorCases) {
    const got = fieldFactor(meta, lowered, firstLong);
    if (got !== expect) {
      failures.push(`fieldFactor(${meta.title}, ${lowered}) = ${got}，期望 ${expect}`);
    }
  }
  return failures;
}

/** 便捷断言：题名长度归一 */
export function checkTitleLength(): string[] {
  const failures: string[] = [];
  for (const { len, expect } of titleLengthCases) {
    const got = titleLengthFactor(len);
    if (Math.abs(got - expect) > 1e-9) {
      failures.push(`titleLengthFactor(${len}) = ${got}，期望 ${expect}`);
    }
  }
  return failures;
}

/** 一次核尽（返回全部不符者） */
export function checkAll(): string[] {
  return [...checkTokenize(), ...checkFieldFactor(), ...checkTitleLength()];
}

// ── 直跑（node --experimental-strip-types 本档）──────────────────
const g = globalThis as unknown as {
  process?: { exit(code: number): void };
  console: Console;
};
const failures = checkAll();
if (failures.length) {
  g.console.error(`✗ 检索分词与打分金标准测试失败（${failures.length} 项）：\n`);
  for (const f of failures) g.console.error(`  · ${f}`);
  g.process?.exit(1);
} else {
  g.console.log(
    `✓ 检索分词与打分金标准测试通过（分词 ${tokenizeCases.length} 例／` +
      `字段加权 ${fieldFactorCases.length} 例／题名归一 ${titleLengthCases.length} 例）`,
  );
}
