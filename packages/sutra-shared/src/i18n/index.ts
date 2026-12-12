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

/**
 * **已载入**之文案档（`zh-CN` 静态载入，为回落之基准）。
 *
 * ⚠ **余八档皆动态载入**（见 `LOADERS`）—— 曩者九档皆静态 import，
 * 故一次不用的八档译文亦在首包内：实测九档字典 **437,918 B raw／
 * 114,201 B gzip**，占首包（821,667 B）之 **53.3% raw／48.9% gzip**
 * —— 移动端 WebView 每次冷启皆须解析八档用不上的译文。
 * 今改为按需 `import()`，首包降至约 384 KB raw／119 KB gzip。
 */
const DICTS: Partial<Record<Locale, Dict>> & { 'zh-CN': Dict } = { 'zh-CN': zhCN };

/**
 * 各语言之文案档之**载入器**。
 *
 * ⚠ **新增语种须五处同改** —— `locales/<id>.ts`（文案档）、
 * `detect.ts`（`Locale` 类型与 `localeFromTag`／时区推定）、
 * 本文件之 `LOCALES`（选项与 `htmlLang`）、本文件之 `LOADERS`（载入器）
 * 与 `DICTS`（已载入者）；漏一则该语种不可选、或回落至基准档。
 */
const LOADERS: Record<Locale, () => Promise<Dict>> = {
  'zh-CN': async () => zhCN,
  'zh-TW': async () => (await import('./locales/zh-TW.ts')).zhTW,
  en: async () => (await import('./locales/en.ts')).en,
  ja: async () => (await import('./locales/ja.ts')).ja,
  ko: async () => (await import('./locales/ko.ts')).ko,
  th: async () => (await import('./locales/th.ts')).th,
  my: async () => (await import('./locales/my.ts')).my,
  vi: async () => (await import('./locales/vi.ts')).vi,
  bo: async () => (await import('./locales/bo.ts')).bo,
};

/** 用户显择之语言之存储键 */
const STORAGE_KEY = 'yuezangjing.uiLocale';

/** 当前语言 */
let current: Locale = detectLocale();

/**
 * 文案档之载入代数 —— 每有一档载入完成则 +1。
 *
 * ⚠ **何以须此** —— `useSyncExternalStore` 仅于 **snapshot 变化**时重渲；
 * 而载入完成时 `current`（语言）并未变，故若只以语言为 snapshot，
 * 则译文载入既毕而界面不重渲（读者见「切了语言仍是中文」）。
 * 故 snapshot 取「语言 + 载入代数」，代数一变即重渲。
 */
let dictVersion = 0;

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
    return v && v in LOADERS ? (v as Locale) : null;
  } catch {
    return null; // 隐私模式等：localStorage 不可用
  }
}

/**
 * 载入某语种之文案档。
 *
 * 载毕则填入 `DICTS` 并通知订阅者（令界面重渲为该语言之文案）；
 * 失败则保持回落 `zh-CN`（不抛 —— 界面语言不可用时仍须可读）。
 */
export function loadLocaleDict(locale: Locale): Promise<void> {
  if (DICTS[locale]) return Promise.resolve();
  return LOADERS[locale]()
    .then((dict) => {
      DICTS[locale] = dict;
      dictVersion += 1;
      if (current === locale) {
        for (const fn of listeners) fn();
      }
    })
    .catch(() => {
      // 载入不成者，维持 `zh-CN` 之回落（界面仍可读）
    });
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
 * 订阅用之快照 —— 「语言 + 文案档载入代数」。
 *
 * 两者任一变动皆触发重渲（语言切换即换文案；译文档异步载入既毕亦换文案）。
 */
function getVersion(): string {
  return `${current}#${dictVersion}`;
}

/**
 * 设定界面语言（并持久化）。
 *
 * 同值则不作变更（免无谓之重渲）。
 *
 * ⚠ **目标语种之文案档或尚未载入**（余八档皆动态载入）——
 * 故此处先以 `zh-CN` 回落渲染，档载入既毕再重渲为该语言。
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
  void loadLocaleDict(locale);
}

/**
 * 取文案。
 *
 * @param key 文案之键（点分，如 `titlebar.shelf`）。
 * @param vars 代入之变量（`{name}` 之形）。
 * @returns 该语言之文案；缺者回落 `zh-CN`，再缺则返回键名（便于发现遗漏）。
 */
export function t(key: string, vars?: Record<string, string | number>): string {
  const base = DICTS['zh-CN'];
  const dict = DICTS[current] ?? base;
  let s = dict[key] ?? base[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      s = s.split(`{${k}}`).join(String(v));
    }
  }
  return s;
}

/**
 * 取文案之钩子 —— 语言变更（或译文档载入既毕）时令组件重渲。
 *
 * 返回之函数**随语言而换其身份**（`useCallback` 依赖 `version`），
 * 故可作 `useMemo` 之依赖 —— 如导航项之类须依语言重算者，
 * 以 `[t]` 为依赖即得。
 *
 * 用法：`const t = useT();`　而后 `t('titlebar.shelf')`。
 */
export function useT(): (key: string, vars?: Record<string, string | number>) => string {
  const version = useSyncExternalStore(subscribe, getVersion, getVersion);
  return useCallback(
    (key: string, vars?: Record<string, string | number>) => t(key, vars),
    [version],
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
  // 订阅之快照含「文案档载入代数」—— 译文档异步载入既毕亦须重渲
  useSyncExternalStore(subscribe, getVersion, getVersion);
  return current;
}

/**
 * 初始化：读用户显择，令 `<html lang>` 与之相合，并**载入其文案档**。
 *
 * ⚠ **返回 Promise** —— 余八档之文案档皆动态载入，故首渲前须待其既毕，
 * 否则读者先见中文、俄顷见译文（闪一下）。两端之 `main.tsx` 皆
 * `await initI18n()` 后方 `render`。
 */
export function initI18n(): Promise<void> {
  const stored = readStored();
  current = stored ?? detectLocale();
  syncHtmlLang(current);
  return loadLocaleDict(current);
}
