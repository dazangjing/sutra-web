/**
 * 导出格式之**金标准（golden test）**
 *
 * 导出之文本格式两端必同（桌面 Rust ／ 移动 JS）。
 * 然二者语言不同，无法共用一份实现 —— 故以**测试夹具**为准绳：
 * 同一输入必得同一输出。
 *
 * 本夹具之期望值即**规范**；改格式则改此处，
 * 且两端之实现须同时通过（桌面端 Rust 侧之对应测试见
 * `sutra-desktop/src-tauri/tests/export_test.rs`）。
 */

import { renderAnnotations, renderMarkdown, renderText, stripTags } from './export.ts';
import type { DocMeta } from './types.ts';

/** 夹具之一篇 */
const META: DocMeta = {
  id: 'T0235',
  title: '金刚般若波罗蜜经',
  titleTrad: '金剛般若波羅蜜經',
  byline: '姚秦鸠摩罗什译',
  bylineLabel: '译者',
  dynasty: '姚秦',
  division: '般若部',
  canon: 'T0235',
  canonName: '大正藏',
  juanCount: 1,
  textLength: 100,
  imageCount: 0,
  summary: '',
  tags: [],
  order: 0,
};

/** 夹具之段落 */
const PARAS = [
  { t: '如是我闻。', level: 0 },
  { t: '<b>须菩提</b>于时谓佛言。', level: 0 },
  { t: '妙法莲华经', level: 2 },
];

/** 剥除 HTML 记号，仅留文字 */
export const stripTagsExpect = stripTags('<p>甲<b>乙</b></p><br>丙');
export const stripTagsExpectOut = '甲乙\n\n丙';

/** 批注导出（含题署行 —— 此前移动端缺之） */
export const annotationsExpect = renderAnnotations([
  {
    meta: META,
    list: [
      { paragraph: 0, quote: '如是我闻', note: '开篇语', color: 'gold', createdAt: 1 },
      { paragraph: 1, quote: '须菩提', note: '', color: 'jade', underline: true, createdAt: 2 },
    ],
  },
]);
export const annotationsExpectOut = [
  '# 摘录与批注',
  '',
  '## 金刚般若波罗蜜经',
  '',
  '*译者：姚秦鸠摩罗什译*',
  '',
  '> 如是我闻',
  '',
  '开篇语',
  '',
  '> <u>须菩提</u>',
  '',
  '',
].join('\n');

/** 正文导出（Markdown） */
export const markdownExpect = renderMarkdown([{ meta: META, paragraphs: PARAS }], '阅藏经 · 测试');
export const markdownExpectOut = [
  '# 阅藏经 · 测试',
  '',
  '---',
  '',
  '# 金刚般若波罗蜜经',
  '',
  '*译者：姚秦鸠摩罗什译*',
  '',
  '> 藏经 T0235 · 部类 般若部 · 1 卷',
  '',
  '如是我闻。',
  '',
  '须菩提于时谓佛言。',
  '',
  '## 妙法莲华经',
  '',
  '',
].join('\n');

/** 正文导出（纯文本） */
export const textExpect = renderText([{ meta: META, paragraphs: PARAS }]);
export const textExpectOut = [
  '金刚般若波罗蜜经',
  '========',
  '',
  '如是我闻。',
  '',
  '须菩提于时谓佛言。',
  '',
  '妙法莲华经',
  '',
  '',
].join('\n');

/**
 * 核对**全部夹具** —— 返回不符之项之清单（空数组即全过）。
 *
 * ⚠ **曩者此文件只导出「实得值」与「期望值」而从不相较** ——
 * 纵两端实现俱错，亦无人知（金标准遂形同虚设）。故补此核对。
 */
export function checkAll(): string[] {
  const bad: string[] = [];
  const pairs: [string, string, string][] = [
    ['stripTags', stripTagsExpect, stripTagsExpectOut],
    ['renderAnnotations', annotationsExpect, annotationsExpectOut],
    ['renderMarkdown', markdownExpect, markdownExpectOut],
    ['renderText', textExpect, textExpectOut],
  ];
  for (const [name, got, want] of pairs) {
    if (got !== want) {
      bad.push(`${name}：实得 ${JSON.stringify(got)}\n期望 ${JSON.stringify(want)}`);
    }
  }
  return bad;
}

// ── 直跑（node --experimental-strip-types 本档）──────────────────
const g = globalThis as unknown as {
  process?: { exit(code: number): void };
  console: Console;
};
const failures = checkAll();
if (failures.length) {
  g.console.error(`✗ 导出格式金标准测试失败（${failures.length} 项）：\n`);
  for (const f of failures) g.console.error(`  · ${f}`);
  g.process?.exit(1);
} else {
  g.console.log('✓ 导出格式金标准测试通过（stripTags／批注／Markdown／纯文本 四项）');
}
