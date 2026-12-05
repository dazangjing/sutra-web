/**
 * 集合定义（一级分类与专辑）
 *
 * 自 `sutra-shared/config/collections` 引入 —— 桌面与移动端同源，
 * 故两端之一级目录恒同，改一处两端同变。
 *
 * 归一（剥除 `desc` 之 `**…**` 粗体记号、补齐可选字段）
 * 亦在共享层完成 —— 两端皆以纯文本渲染描述，故**同须剥除**；
 * 移动端曾漏剥而显示字面 `**`（此坑已踩，故归一不可各端自为）。
 */

import {
  normalizedAlbums,
  normalizedCollections,
  normalizedFixedCategories,
  normalizedTopics,
  type NormalizedCollection,
} from 'sutra-shared/config/collections';

export type Collection = NormalizedCollection;

export const collections: Collection[] = normalizedCollections;

/** 三大固定分类 */
export const fixedCategories: Collection[] = normalizedFixedCategories;

/** 专辑：与固定分类同为一级 */
export const albums: Collection[] = normalizedAlbums;

/** 旧称 topics（专辑）之别名 */
export const topics: Collection[] = normalizedTopics;

/** 主题色 → CSS 变量 */
export const ACCENT_VAR: Record<string, string> = {
  jade: 'var(--yzj-jade)',
  gold: 'var(--yzj-gold)',
  violet: 'var(--yzj-violet)',
  cinnabar: 'var(--yzj-cinnabar)',
  slate: 'var(--yzj-ink-3)',
};
