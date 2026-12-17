/**
 * 共享类型之再导出
 *
 * 类型定义居 `src/types/`（两端共用），此处再导出，
 * 使共享层内之组件与工具可径自 `./types` 取用，
 * 而两端亦可自 `sutra-shared/types` 取用同一份。
 */

export type {
  AccentColor,
  Annotation,
  CorpusInfo,
  Doc,
  DocHead,
  DocMeta,
  Errata,
  ExportResult,
  LastRead,
  LocalState,
  MineTab,
  Paragraph,
  ReadRecord,
  Route,
  SearchHit,
  SearchResult,
} from '../types/index.ts';

/** 路由之比较（历史栈「同页则不重复入栈」之判据；两端共用） */
export { sameRoute } from '../types/index.ts';
