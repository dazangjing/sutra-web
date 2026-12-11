/**
 * 全局配置之总目
 *
 * 各子工程多与此层同名之条目（如「一级分类」），故汇于一处，
 * 免于逐端各引。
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
} from './collections.ts';
export type { Album, AlbumSection } from './albums.ts';
export { HOT_READS, type HotRead } from './hot-reads.ts';
export {
  aboutSections,
  techStack,
  exportCopyright,
} from './info.ts';
export {
  privacyMeta,
  privacySections,
  type PrivacySection,
} from './privacy.ts';
export { SUTRA_DOC_LANG } from './sutra.ts';
