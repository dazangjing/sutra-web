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

import { tokenize, fieldFactor, titleLengthFactor, STOP_CHARS } from './search-spec.ts';

/** 停用词表（两端同 —— 三份实现皆从此表读） */
export const stopChars = STOP_CHARS;

/** 分词之金标准 */
export const tokenizeCases: { input: string; expect: string[] }[] = [
  // 二元组整体判定停用词 ——「般若」须存（不可逐字判）
  { input: '般若', expect: ['般', '般若'] }, // 「若」为停用单字，故不入；「般若」二元组存
  // 单字停用者不入
  { input: '的了', expect: ['的了'] }, // 二元组整体判定：「的了」非停用词，故存
  // 西文按词（小写，长度 ≥ 2）
  { input: 'T0235 Canon', expect: ['t0235', 'canon'] },
  // 单字母西文不入
  { input: 'a bc', expect: ['bc'] },
  // 混合
  { input: '心经T0235', expect: ['心', '心经', '经', 't0235'] },
];

/** 字段加权之金标准 */
export const fieldFactorCases: {
  meta: { title: string; titleTrad: string; canon: string; summary: string };
  lowered: string;
  firstLong: string;
  expect: number;
}[] = [
  {
    meta: { title: '金刚般若波罗蜜经', titleTrad: '金剛般若波羅蜜經', canon: 'T0235', summary: '' },
    lowered: '金刚般若波罗蜜经',
    firstLong: '金刚',
    expect: 40.0,
  },
  {
    meta: { title: '金刚般若波罗蜜经', titleTrad: '金剛般若波羅蜜經', canon: 'T0235', summary: '' },
    lowered: '般若',
    firstLong: '般若',
    expect: 8.0,
  },
  {
    // 繁体题名**全等**（故取 12.0）
    meta: { title: '金刚般若波罗蜜经', titleTrad: '金剛般若', canon: 'T0235', summary: '' },
    lowered: '金剛般若',
    firstLong: '金剛',
    expect: 12.0,
  },
  {
    // 繁体题名**含**查询串（故取 6.0）
    meta: { title: '金刚般若波罗蜜经', titleTrad: '金剛般若波羅蜜經', canon: 'T0235', summary: '' },
    lowered: '金剛般若',
    firstLong: '金剛',
    expect: 6.0,
  },
  {
    meta: { title: '某经', titleTrad: '某經', canon: 'T0235', summary: '' },
    lowered: 't0235',
    firstLong: 't0235',
    expect: 10.0,
  },
  {
    meta: { title: '某经', titleTrad: '某經', canon: 'T0235', summary: '含提要之文' },
    lowered: '提要',
    firstLong: '提要',
    expect: 2.5,
  },
  {
    meta: { title: '某经', titleTrad: '某經', canon: 'T0999', summary: '' },
    lowered: '不存在',
    firstLong: '不存',
    expect: 1.0,
  },
];

/** 题名长度归一之金标准 */
export const titleLengthCases: { len: number; expect: number }[] = [
  { len: 1, expect: 3.0 },
  { len: 4, expect: 3.0 },
  { len: 8, expect: 1.5 },
  { len: 12, expect: 1.0 },
  { len: 24, expect: 0.5 },
];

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
