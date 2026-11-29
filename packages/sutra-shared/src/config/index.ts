/**
 * 全局配置之总目
 *
 * 各子工程多与此层同名之条目（如「一级分类」），故汇于一处，
 * 免于逐端各引。
 */

export {
  collections,
  collectionMap,
  fixedCategories,
  albums,
  topics,
  type Collection,
  type Rule,
  type Accent,
} from './collections.ts';
export type { Album, AlbumSection } from './albums.ts';
export { HOT_READS, type HotRead } from './hot-reads.ts';
export {
  annualCostTotal as infoAnnualCostTotal,
  operationPrinciples as infoOperationPrinciples,
  aboutSections,
  techStack,
  type Donor as InfoDonor,
} from './info.ts';
export { SUTRA_DOC_LANG } from './sutra.ts';
