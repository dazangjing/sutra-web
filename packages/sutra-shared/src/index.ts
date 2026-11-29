/**
 * 阅藏经 · 公共层入口
 *
 * 两个子工程（sutra-desktop / sutra-app）共用此包：
 *
 *   · **全局配置** —— 一级分类与专辑、热门篇目、关于页文案、
 *     语料语言。凡两端一致者，皆置于此，改一处两端同生效。
 *   · **手写导读** —— `content/guide/`，按档号并入相应经典之正文末尾
 *     （`sutra-desktop/scripts/build-corpus.py` 之 `GUIDE_TO_CANON_ID`）。
 *   · **设计令牌** —— 墨夜／素白双轨主题之 CSS 变量。
 *   · **共享类型** —— 篇目元数据、段落、检索结果、批注与纠错等结构。
 *
 * 用法（子工程内）：
 *
 * ```ts
 * import { collections, albums } from 'sutra-shared/config';
 * import type { DocMeta, Paragraph } from 'sutra-shared/types';
 * ```
 *
 * CSS 令牌之引法：
 *
 * ```ts
 * import 'sutra-shared/styles/tokens.css';
 * ```
 */

export * from './config/index.ts';
export * from './types/index.ts';
