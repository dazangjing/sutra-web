/**
 * 集合定义（一级分类与专辑）之再导出
 *
 * 原始定义居 `src/config/collections.ts`（含归一化之 `normalizeCollection`
 * 等），此处再导出，供共享层内之组件径自 `./collections` 取用。
 */

export {
  collections,
  fixedCategories,
  albums,
  topics,
  stripMd,
  normalizeCollection,
  normalizedCollections,
  normalizedFixedCategories,
  normalizedAlbums,
  normalizedTopics,
  type Collection,
  type NormalizedCollection,
  type Rule,
  type Accent,
} from '../config/collections.ts';

/** 主题色 → CSS 变量 */
export const ACCENT_VAR: Record<string, string> = {
  jade: 'var(--yzj-jade)',
  gold: 'var(--yzj-gold)',
  violet: 'var(--yzj-violet)',
  cinnabar: 'var(--yzj-cinnabar)',
  slate: 'var(--yzj-ink-3)',
};
