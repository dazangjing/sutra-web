/**
 * 数据访问层之**跨端契约**
 *
 * 桌面端（Tauri/Rust）与移动端（Capacitor/WebView）之运行时全然不同，
 * 但对外之数据访问表面**同形** —— 故此处定下接口，
 * 两端各实现之（`sutra-desktop/src/lib/api.ts` 与
 * `sutra-app/src/lib/api.ts`），共享层之组件与钩子只依赖此契约。
 *
 * **为何不改各端自行 import 自己的 api**：
 * 共享层之 `useChunkedDoc` 等钩子若直接引用某端之 `api`，
 * 则无法同时供两端使用（且共享层不得依赖子工程）。
 * 故以**依赖注入**之法：两端各自 `provideApi(impl)` 注入，
 * 共享层经 `getApi()` 取用。
 */

import type {
  Annotation,
  CorpusInfo,
  Doc,
  DocHead,
  DocMeta,
  Errata,
  ExportResult,
  LocalState,
  Paragraph,
  SearchResult,
} from './types.ts';
import type { SutraLang } from '../config/sutra.ts';

/**
 * 语料读取之最小契约 —— 共享层之钩子所需者。
 *
 * 两端皆具此三方法（桌面经 Tauri `invoke`，移动端经 `fetch`），
 * 签名亦同。
 */
export interface CorpusReader {
  /** 语料概况 */
  corpusInfo(): Promise<CorpusInfo>;
  /** 全部篇目之元数据 */
  allDocs(): Promise<DocMeta[]>;
  /** 单篇之篇首档（元数据、块数、标题目次） */
  getDocHead(id: string, lang?: SutraLang): Promise<DocHead>;
  /** 单篇正文之某一块 */
  getDocChunk(id: string, index: number, lang?: SutraLang): Promise<Paragraph[]>;
  /** 全量合并之单篇正文（导出等需全文者专用；勿用于阅读路径） */
  getDoc(id: string, lang?: SutraLang): Promise<Doc>;
  /** 离线全文检索 */
  search(query: string, limit?: number): Promise<SearchResult>;
}

/**
 * 本地状态之最小契约 —— 书架 / 进度 / 热度 / 批注 / 纠错。
 */
export interface LocalStore {
  getLocal(): Promise<LocalState>;
  setLocal(local: LocalState): Promise<void>;
  toggleShelf(id: string): Promise<LocalState>;
  bumpHot(id: string): Promise<LocalState>;
  setProgress(id: string, paragraph: number): Promise<void>;
  addAnnotation(id: string, annotation: Annotation): Promise<LocalState>;
  removeAnnotation(id: string, index: number): Promise<LocalState>;
  addErrata(id: string, errata: Errata): Promise<LocalState>;
  removeErrata(id: string, errataId: string): Promise<LocalState>;
}

/**
 * 导出之最小契约。
 *
 * **落盘与分享之方式两端不同**（桌面经「另存为」对话框，
 * 移动端经系统分享面板），故 `path` 之含义随端而异：
 * 桌面为最终路径，移动端为应用缓存目录内之临时路径
 * （交予系统分享面板）。
 */
export interface Exporter {
  exportMarkdown(ids: string[], path?: string, title?: string): Promise<ExportResult>;
  exportText(ids: string[], path?: string): Promise<ExportResult>;
  exportAnnotations(path?: string): Promise<ExportResult>;
  /**
   * 导出纠错（Markdown）。
   *
   * ⚠ **曩者无此入口** —— 共享层 `export.ts` 之 `renderErrata` 有格式而无
   * 消费者，故读者所加之纠错（读者反馈之正式通道）**无法带走**。
   * 今接线：格式归共享层（`renderErrata`），落盘与分享两端各实现
   * （与 `exportAnnotations` 同法）。
   */
  exportErrata(path?: string): Promise<ExportResult>;
  exportMy(path?: string): Promise<ExportResult>;
}

/**
 * 网络与剪贴板之能力（两端实现各异，故入契约）。
 *
 * 应用本为完全离线；惟「建议提交」须联网（GitHub API），
 * 且失败时须复制 issue 文本 —— 故有此二事。
 */
export interface WebCapability {
  /** 打开外部链接（浏览器） */
  openUrl(url: string): void | Promise<void>;
  /** 复制文本至剪贴板；回传是否成功 */
  copyText(text: string): Promise<boolean>;
}

/** 全端之数据访问契约 */
export interface SutraApi extends CorpusReader, LocalStore, Exporter, WebCapability {}

/** 当前注入之实现（未注入则为 undefined） */
let current: SutraApi | null = null;

/**
 * 注入本端之实现。
 *
 * **须于应用启动时调用一次**（两端之 `main.tsx`／`App.tsx` 入口），
 * 方使共享层之钩子可用。
 */
export function provideApi(api: SutraApi): void {
  current = api;
}

/** 取当前注入之实现（未注入则抛错） */
export function getApi(): SutraApi {
  if (!current) {
    throw new Error(
      '数据访问层尚未注入 —— 须于应用启动时调用 provideApi(api)（见 main.tsx）',
    );
  }
  return current;
}
