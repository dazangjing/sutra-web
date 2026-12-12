import { invoke } from '@tauri-apps/api/core';
import { SUTRA_DOC_LANG, type SutraLang } from 'sutra-shared/config/sutra';
import type { SutraApi } from 'sutra-shared/lib/api-contract';
import type {
  CorpusInfo,
  Doc,
  DocHead,
  DocMeta,
  ExportResult,
  LocalState,
  Paragraph,
  SearchResult,
} from './types';

/** 主进程命令的薄封装。所有调用皆在本地完成，不经网络。 */
export const api: SutraApi & {
  docSnippet: (id: string, query: string) => Promise<string>;
  writePdf: (path: string, data: Uint8Array) => Promise<void>;
  writeImage: (path: string, data: Uint8Array) => Promise<void>;
} = {
  corpusInfo: () => invoke<CorpusInfo>('corpus_info'),
  allDocs: () => invoke<DocMeta[]>('all_docs'),
  getDoc: (id: string, lang: SutraLang = SUTRA_DOC_LANG) =>
    invoke<Doc>('get_doc', { id, lang }),
  /** 单篇之篇首档（元数据、块数、标题目次；`sutra/<lang>/<id>/head.json`） */
  getDocHead: (id: string, lang: SutraLang = SUTRA_DOC_LANG) =>
    invoke<DocHead>('get_doc_head', { id, lang }),
  /** 单篇正文之某一块（`sutra/<lang>/<id>/<n>.json`） */
  getDocChunk: (id: string, index: number, lang: SutraLang = SUTRA_DOC_LANG) =>
    invoke<Paragraph[]>('get_doc_chunk', { id, lang, index }),
  search: (query: string, limit = 50) =>
    invoke<SearchResult>('search_docs', { query, limit }),
  docSnippet: (id: string, query: string) =>
    invoke<string>('doc_snippet', { id, query }),

  getLocal: () => invoke<LocalState>('get_local'),
  setLocal: (local: LocalState) => invoke<void>('set_local', { local }),
  toggleShelf: (id: string) => invoke<LocalState>('toggle_shelf', { id }),
  /** 热度 +1（读者开启某篇正文时调用，fire-and-forget） */
  bumpHot: (id: string) => invoke<LocalState>('bump_hot', { id }),
  setProgress: (id: string, paragraph: number) =>
    invoke<void>('set_progress', { id, paragraph }),
  addAnnotation: (id: string, annotation: unknown) =>
    invoke<LocalState>('add_annotation', { id, annotation }),
  removeAnnotation: (id: string, index: number) =>
    invoke<LocalState>('remove_annotation', { id, index }),
  addErrata: (id: string, errata: unknown) =>
    invoke<LocalState>('add_errata', { id, errata }),
  removeErrata: (id: string, errataId: string) =>
    invoke<LocalState>('remove_errata', { id, errataId }),

  exportMarkdown: (ids: string[], path: string, title?: string) =>
    invoke<ExportResult>('export_markdown', { ids, path, title }),
  exportText: (ids: string[], path: string) =>
    invoke<ExportResult>('export_text', { ids, path }),
  exportAnnotations: (path: string) =>
    invoke<ExportResult>('export_annotations', { path }),
  /** 导出纠错（Markdown）—— 读者反馈之正式通道，曩者无出口 */
  exportErrata: (path: string) => invoke<ExportResult>('export_errata', { path }),
  /** 「导出我的」：五类本地记录（书架 / 进度 / 热度 / 批注 / 纠错）写为单一 JSON */
  exportMy: (path: string) => invoke<ExportResult>('export_my', { path }),
  /** 将 PDF 字节写入指定路径（前端经 html2canvas + jsPDF 生成，主进程落盘） */
  writePdf: (path: string, data: Uint8Array) =>
    invoke<void>('write_pdf', { path, data }),
  /** 将图片字节（分享海报之 PNG）写入指定路径 */
  writeImage: (path: string, data: Uint8Array) =>
    invoke<void>('write_image', { path, data }),

  /** 打开外部链接（系统默认浏览器；经 Tauri 之 opener 插件） */
  openUrl: async (url: string) => {
    const { openUrl } = await import('@tauri-apps/plugin-opener');
    await openUrl(url);
  },

  /** 复制文本至剪贴板；回传是否成功 */
  copyText: async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  },
};
