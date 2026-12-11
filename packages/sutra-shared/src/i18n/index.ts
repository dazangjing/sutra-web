/**
 * 阅藏 · 界面国际化（i18n）
 *
 * **两端共用之唯一真源** —— 公共层（`packages/sutra-shared`）之组件皆由此取文案，
 * 桌面端与移动端遂同变（改一端必改两端之旧坑，此处不复现）。
 *
 * ## 范围
 *
 * **国际化者**：一切 *界面文字* —— 顶栏、侧栏、面板、对话框、状态栏、
 * 阅读器工具条、空状态与提示语。
 *
 * **不国际化者**：
 * - **正文**（经文）—— 语料本身；其简繁二式由阅读器之「简体／繁體／对照」
 *   三钮切换，与界面语言**互不相干**（英文界面读的是简体或繁体经文，
 *   不是英译经文）；
 * - **篇目标题、部类名、专辑名** —— 典籍之专名，译之反失其指；
 * - **关于页之编述长文** —— 编者所撰之文章，随语料之语言而存。
 *
 * ## 语料之组织
 *
 * 各语言之文案居 `locales/<locale>.ts`，**键之集合以 `zh-CN` 为准**
 * （其余语言缺某键者，运行时回落至 `zh-CN`，再缺则显示键名本身）。
 * 故新增一语种者，只增一档；新增一条文案者，各档同增（漏增则回落，不报错）。
 *
 * **新增一语种须四处同改** —— `locales/<id>.ts`（文案档）、
 * `detect.ts`（`Locale` 类型与 `localeFromTag`／时区推定）、
 * `index.ts` 之 `LOCALES`（选项与 `htmlLang`）与 `DICTS`（档案）；
 * 漏一则该语种不可选、或回落至基准档。
 *
 * ## 语言之选择
 *
 * 优先级：**用户显择**（持久化于 `localStorage`）＞ **浏览器/系统语言**
 * （`navigator.languages`）＞ **设备时区**（`Intl` 之 `timeZone`，
 * 以地推定）＞ 默认 `zh-CN`。
 *
 * @module i18n
 */

import { useCallback, useSyncExternalStore } from 'react';
import { detectLocale } from './detect.ts';
import { zhCN } from './locales/zh-CN.ts';
import { zhTW } from './locales/zh-TW.ts';
import { en } from './locales/en.ts';
import { ja } from './locales/ja.ts';
import { ko } from './locales/ko.ts';
import { th } from './locales/th.ts';
import { my } from './locales/my.ts';
import { vi } from './locales/vi.ts';
import { bo } from './locales/bo.ts';

import type { Locale } from './detect.ts';

export type { Locale };
export { detectLocale } from './detect.ts';

/** 文案档：键 → 文 */
export type Dict = Record<string, string>;

/**
 * 界面语言之可选项
 *
 * 顺序即菜单之序：中文在前（受众最众），余者依语系/地域排。
 * `htmlLang` 者，`<html lang>` 所设之值（读屏与浏览器页面翻译依之）。
 */
export const LOCALES: readonly { id: Locale; label: string; htmlLang: string }[] = [
  { id: 'zh-CN', label: '简体中文', htmlLang: 'zh-Hans' },
  { id: 'zh-TW', label: '繁體中文', htmlLang: 'zh-Hant' },
  { id: 'en', label: 'English', htmlLang: 'en' },
  { id: 'ja', label: '日本語', htmlLang: 'ja' },
  { id: 'ko', label: '한국어', htmlLang: 'ko' },
  { id: 'vi', label: 'Tiếng Việt', htmlLang: 'vi' },
  { id: 'th', label: 'ภาษาไทย', htmlLang: 'th' },
  { id: 'my', label: 'မြန်မာစာ', htmlLang: 'my' },
  { id: 'bo', label: 'བོད་སྐད', htmlLang: 'bo' },
] as const;

/** 各语言之文案档（`zh-CN` 为回落之基准） */
const DICTS: Record<Locale, Dict> = {
  'zh-CN': zhCN,
  'zh-TW': zhTW,
  en,
  ja,
  ko,
  th,
  my,
  vi,
  bo,
};

/** 用户显择之语言之存储键 */
const STORAGE_KEY = 'yuezangjing.uiLocale';

/** 当前语言 */
let current: Locale = detectLocale();

/** 语言变更之订阅者 */
const listeners = new Set<() => void>();

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** 读取用户显择之语言（无则 `null`） */
function readStored(): Locale | null {
  try {
    const v = globalThis.localStorage?.getItem(STORAGE_KEY);
    return v && v in DICTS ? (v as Locale) : null;
  } catch {
    return null; // 隐私模式等：localStorage 不可用
  }
}

/** 令 `<html lang>` 随之而变（读屏与浏览器之页面翻译皆依之） */
function syncHtmlLang(locale: Locale): void {
  if (typeof document === 'undefined') return;
  const meta = LOCALES.find((x) => x.id === locale);
  if (meta) document.documentElement.lang = meta.htmlLang;
}

/**
 * 取当前界面语言。
 *
 * 首次取用时即读用户显择（`detectLocale` 内部含此优先级）。
 */
export function getLocale(): Locale {
  return current;
}

/**
 * 设定界面语言（并持久化）。
 *
 * 同值则不作变更（免无谓之重渲）。
 */
export function setLocale(locale: Locale): void {
  if (locale === current) return;
  current = locale;
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, locale);
  } catch {
    // 存储不可用者，本次会话内仍生效（惟不持久）
  }
  syncHtmlLang(locale);
  for (const fn of listeners) fn();
}

/**
 * 取文案。
 *
 * @param key 文案之键（点分，如 `titlebar.shelf`）。
 * @param vars 代入之变量（`{name}` 之形）。
 * @returns 该语言之文案；缺者回落 `zh-CN`，再缺则返回键名（便于发现遗漏）。
 */
export function t(key: string, vars?: Record<string, string | number>): string {
  const dict = DICTS[current];
  let s = dict[key] ?? DICTS['zh-CN'][key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      s = s.split(`{${k}}`).join(String(v));
    }
  }
  return s;
}

/**
 * 取文案之钩子 —— 语言变更时令组件重渲。
 *
 * 返回之函数**随语言而换其身份**（`useCallback` 依赖 `locale`），
 * 故可作 `useMemo` 之依赖 —— 如导航项之类须依语言重算者，
 * 以 `[t]` 为依赖即得。
 *
 * 用法：`const t = useT();`　而后 `t('titlebar.shelf')`。
 */
export function useT(): (key: string, vars?: Record<string, string | number>) => string {
  const locale = useSyncExternalStore(subscribe, getLocale, getLocale);
  return useCallback(
    (key: string, vars?: Record<string, string | number>) => t(key, vars),
    [locale],
  );
}

/**
 * 取当前界面语言之**响应式**钩子。
 *
 * **为何须此** —— `getLocale()` 乃**非响应式**之读取（读模块级 `current`）。
 * 组件内若直接调之，则其值于切语言时**不随之变**（除非该组件因别因
 * 而重渲）。今组件多因 `useT()` 之订阅而「侥幸正确」，然此乃**巧合** ——
 * 一旦该组件被 `React.memo` 包裹，或其 `useT()` 被别处取代，
 * 则语言菜单之 ✓ 标记与「当前：某语」之说明行即失步。
 * 故凡须读语言**值**之处（而非仅文案者），皆用此钩子。
 */
export function useLocale(): Locale {
  return useSyncExternalStore(subscribe, getLocale, getLocale);
}

/** 初始化：读用户显择，并令 `<html lang>` 与之相合。 */
export function initI18n(): void {
  const stored = readStored();
  current = stored ?? detectLocale();
  syncHtmlLang(current);
}
