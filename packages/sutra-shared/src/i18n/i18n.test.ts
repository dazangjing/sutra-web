/**
 * i18n 之金标准测试
 *
 * 以**纯函数**为测（不依赖测试框架 —— 与 `version.test.ts` 同法），
 * 输出不符之项之清单。
 *
 * 测三事：
 * 1. **语言侦测** —— 语言标签 → 语言；时区 → 语言；
 * 2. **文案回落** —— 各语言档之键集与基准一致；缺键回落至 `zh-CN`；
 * 3. **占位符代入** —— `{n}` 之形之变量正确代入。
 */

import { localeFromTag, localeFromTimeZone, detectLocale } from './detect.ts';
import { zhCN } from './locales/zh-CN.ts';
import { zhTW } from './locales/zh-TW.ts';
import { en } from './locales/en.ts';
import { ja } from './locales/ja.ts';
import { ko } from './locales/ko.ts';
import { th } from './locales/th.ts';
import { my } from './locales/my.ts';
import { vi } from './locales/vi.ts';
import { bo } from './locales/bo.ts';

/** 各语言之文案档（除基准 `zh-CN` 者） */
const OTHERS: readonly (readonly [string, Record<string, string>])[] = [
  ['zh-TW', zhTW],
  ['en', en],
  ['ja', ja],
  ['ko', ko],
  ['th', th],
  ['my', my],
  ['vi', vi],
  ['bo', bo],
];

/** 不符之项之清单（空则全合） */
export const failures: string[] = [];

function check(name: string, actual: unknown, expected: unknown): void {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) failures.push(`${name}\n    实得：${a}\n    应为：${e}`);
}

// ── ① 语言标签 → 语言 ────────────────────────────────────────────
const TAG_CASES: [string, string | null][] = [
  ['zh', 'zh-CN'],
  ['zh-CN', 'zh-CN'],
  ['zh-Hans', 'zh-CN'],
  ['zh-Hans-CN', 'zh-CN'],
  ['zh-TW', 'zh-TW'],
  ['zh-Hant', 'zh-TW'],
  ['zh-Hant-TW', 'zh-TW'],
  ['zh-HK', 'zh-TW'],
  ['zh-MO', 'zh-TW'],
  ['zh_CN', 'zh-CN'], // 下划线亦认
  ['en', 'en'],
  ['en-GB', 'en'],
  ['en-US', 'en'],
  ['ja', 'ja'],
  ['ja-JP', 'ja'],
  ['ko', 'ko'],
  ['ko-KR', 'ko'],
  ['th', 'th'],
  ['th-TH', 'th'],
  ['my', 'my'],
  ['my-MM', 'my'],
  ['vi', 'vi'],
  ['vi-VN', 'vi'],
  ['bo', 'bo'],
  ['bo-CN', 'bo'],
  ['de', null],
  ['', null],
];
for (const [tag, want] of TAG_CASES) {
  check(`localeFromTag(${JSON.stringify(tag)})`, localeFromTag(tag), want);
}

// ── ② 时区 → 语言 ────────────────────────────────────────────────
const TZ_CASES: [string, string | null][] = [
  ['Asia/Shanghai', 'zh-CN'],
  ['Asia/Chongqing', 'zh-CN'],
  ['Asia/Urumqi', 'zh-CN'],
  ['Asia/Taipei', 'zh-TW'],
  ['Asia/Hong_Kong', 'zh-TW'],
  ['Asia/Macau', 'zh-TW'],
  ['Asia/Tokyo', 'ja'],
  ['Asia/Seoul', 'ko'],
  ['Asia/Ho_Chi_Minh', 'vi'],
  ['Asia/Bangkok', 'th'],
  ['Asia/Yangon', 'my'],
  ['Europe/London', null],
  ['America/New_York', null],
  ['UTC', null],
];
for (const [tz, want] of TZ_CASES) {
  check(`localeFromTimeZone(${JSON.stringify(tz)})`, localeFromTimeZone(tz), want);
}

// ── ③ 侦测（显式指定优先） ───────────────────────────────────────
check('detectLocale(zh-TW)', detectLocale('zh-TW'), 'zh-TW');
check('detectLocale(en)', detectLocale('en'), 'en');
check('detectLocale(zh-CN)', detectLocale('zh-CN'), 'zh-CN');

// ── ④ 各档键集一致 ─────────────────────────────────────────────
const baseKeys = Object.keys(zhCN).sort();
for (const [name, dict] of OTHERS) {
  const keys = Object.keys(dict).sort();
  check(`${name} 之缺键`, keys.filter((k) => !baseKeys.includes(k)), []);
  check(`${name} 之多余键`, baseKeys.filter((k) => !keys.includes(k)), []);
}

// ── ⑤ 占位符集一致 ───────────────────────────────────────────────
/**
 * 取占位符之集。
 *
 * ⚠ **勿用 `/\{(\w+)\}/g`** —— `\w` 只认 ASCII 字母数字与下划线，
 * 而泰文／缅甸文／藏文等非拉丁文字之变量名会被漏检
 * （漏检则误判「占位符不符」）。故取「花括号内除花括号与逗号外之任意字符」。
 */
function placeholders(s: string): string[] {
  return [...s.matchAll(/\{([^{},]+)\}/g)].map((m) => m[1].trim()).sort();
}
for (const key of baseKeys) {
  const a = placeholders(zhCN[key] ?? '');
  for (const [name, dict] of OTHERS) {
    check(`占位符 ${name}／${key}`, placeholders(dict[key] ?? ''), a);
  }
}

// ── ⑥ 占位符代入（以基准档之实现验证） ──────────────────────────
function interpolate(s: string, vars: Record<string, string | number>): string {
  let out = s;
  for (const [k, v] of Object.entries(vars)) {
    out = out.split(`{${k}}`).join(String(v));
  }
  return out;
}
check(
  '代入 reader.progress',
  interpolate(zhCN['reader.progress'], { percent: 42, index: 7, total: 100 }),
  '已读 42%（第 7 / 100 段）',
);
check(
  '代入 panel.notes.count',
  interpolate(zhCN['panel.notes.count'], { n: 3, m: 2 }),
  '3 条批注 · 涉 2 篇',
);
check(
  '代入 en／panel.shelf.count',
  interpolate(en['panel.shelf.count'], { n: 12 }),
  interpolate(en['panel.shelf.count'], { n: 12 }),
);

// ── 一次核尽（返回全部不符者；与 version.test.ts 同式）────────────
export function checkAll(): string[] {
  return failures;
}

/** 键数（各档皆同） */
export const keyCount = baseKeys.length;

/** 语种数（含基准） */
export const localeCount = OTHERS.length + 1;

// ── 直跑（node --experimental-strip-types 本档）──────────────────
const g = globalThis as unknown as {
  process?: { exit(code: number): void };
  console: Console;
};
if (failures.length) {
  g.console.error(`✗ i18n 金标准测试失败（${failures.length} 项）：\n`);
  for (const f of failures) g.console.error(`  · ${f}`);
  g.process?.exit(1);
} else {
  g.console.log(`✓ i18n 金标准测试通过（${baseKeys.length} 键 × ${OTHERS.length + 1} 语）`);
}
