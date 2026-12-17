/**
 * 移动端数据访问层
 *
 * 桌面端经 Tauri 之 `invoke` 调 Rust 主进程；移动端则：
 *
 *   1. **语料** —— 构建期生成之语料包（`public/corpus/`）随包内置，
 *      经 WebView 之 origin（原生为 `https://localhost`，
 *      鸿蒙为 `resource://rawfile/web/`）以 `fetch` 取之。
 *      详见 `corpus-io.ts`。
 *   2. **检索** —— 于 WebView 内以 JS 解析二进制倒排索引
 *      （格式与桌面端 Rust 侧同，见 `search.ts`）。
 *   3. **本地状态**（书架 / 进度 / 批注 / 纠错）—— 经 Capacitor Preferences
 *      持久化；Web 环境下落于 localStorage。
 *
 * 两端共用同一套 UI 与类型，仅此层之实现不同。
 */

import { Preferences } from '@capacitor/preferences';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import type {
  Annotation,
  CorpusInfo,
  Doc,
  DocHead,
  DocMeta,
  Errata,
  ExportResult,
  LastRead,
  LocalState,
  Paragraph,
  SearchHit,
  SearchResult,
} from 'sutra-shared/types';
import { SUTRA_DOC_LANG, type SutraLang } from 'sutra-shared/config/sutra';
import type { SutraApi } from 'sutra-shared/lib/api-contract';
import { renderAnnotations, renderErrata, renderMarkdown, renderText } from 'sutra-shared/lib/export';
import { buildSnippet } from 'sutra-shared/lib/snippet';
import { stripTags } from 'sutra-shared/lib/export';
import { tokenize } from 'sutra-shared/lib/search-spec';
import { touchRecent } from 'sutra-shared/lib/recent-reads';
import { LruCache } from 'sutra-shared/lib/lru';
import { searchIndex } from './search.ts';
import { readCorpusJson } from './corpus-io.ts';
import { assetPrefix } from './assets.ts';

/** 本地状态之键 */
const STATE_KEY = 'yzj.local.state';

/**
 * 全文缓存之条目上限（篇）。
 *
 * 语料最长一篇 231,651 段，全文缓存无上限则读者翻阅愈久内存愈涨，
 * 移动端 WebView 终至 OOM（此坑已踩）。故以 LRU 限为 50 篇。
 */
const DOC_CACHE_MAX = 50;

/**
 * 块组缓存之条目上限（组，每组 `CHUNKS_PER_FILE` = 20 块）。
 *
 * 分块装载只前向读取，故淘汰旧组不致阅读中途重取。
 */
const GROUP_CACHE_MAX = 50;

const isNative = (): boolean => {
  const cap = (globalThis as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return cap?.isNativePlatform?.() ?? false;
};

/**
 * 鸿蒙端原生桥（`ohos/entry/src/main/ets/pages/Index.ets` 之
 * `javaScriptProxy`，名 `yzjOhos`）：无 Capacitor，导出落盘与
 * 系统分享须经此桥。
 */
declare global {
  interface Window {
    yzjOhos?: {
      /** 导出之文本写入应用缓存目录，回其文件绝对路径（失败回空串） */
      writeFile?: (name: string, content: string) => string;
      /** base64 二进制写入应用缓存目录（PDF 导出），回其文件绝对路径（失败回空串） */
      writeFileBase64?: (name: string, base64: string) => string;
      /**
       * 唤起系统分享面板（uri 为文件之沙箱绝对路径）。
       *
       * @returns 空串＝已发起；非空＝失败之因（同步失败之情形）。
       */
      share?: (title: string, uri: string) => string;
      /** 查上一次分享之结果（空串＝成功或未分享；非空＝失败之因） */
      shareResult?: () => string;
      /**
       * 唤起系统浏览器打开链接（更新弹窗之下载链接等）。
       *
       * @returns 空串＝已发起；非空＝失败之因。
       */
      openUrl?: (url: string) => string;
    };
  }
}

// ── 本地状态 ─────────────────────────────────────────────────────

/**
 * 是否为**鸿蒙壳**（OHOS）。
 *
 * 鸿蒙端非 Capacitor 应用（无 Capacitor 之桥与插件），
 * 故以其原生桥 `window.yzjOhos`（`javaScriptProxy`）之存在为征；
 * Android／iOS（Capacitor）与浏览器皆无此桥。
 *
 * **用途**：鸿蒙端不显示「建议提交」入口（`App.tsx` 据此传
 * `showSuggest={false}` 于标题栏），故此判于模块载入时行之 ——
 * 原生桥于页面脚本运行前即注入，判之必早于首次渲染。
 */
export function isOhosShell(): boolean {
  return typeof window !== 'undefined' && !!window.yzjOhos;
}

function emptyState(): LocalState {
  return {
    shelf: {},
    progress: {},
    hot: {},
    annotations: {},
    errata: {},
    lastRead: null,
    recentReads: [],
  };
}

let stateCache: LocalState | null = null;

/**
 * 本地状态之存取：原生端（Capacitor）经 Preferences；
 * 鸿蒙端与 Web 环境无该桥，落于 localStorage（其 Web 组件之
 * `domStorageAccess` 已开，随应用持久化）。
 */
function stateStorage(): {
  get: () => Promise<string | null>;
  set: (v: string) => Promise<void>;
} {
  if (isNative()) {
    return {
      get: async () => (await Preferences.get({ key: STATE_KEY })).value ?? null,
      set: (v) => Preferences.set({ key: STATE_KEY, value: v }),
    };
  }
  return {
    get: async () => localStorage.getItem(STATE_KEY),
    set: async (v) => {
      localStorage.setItem(STATE_KEY, v);
    },
  };
}

export async function getLocal(): Promise<LocalState> {
  if (stateCache) return stateCache;
  try {
    const value = await stateStorage().get();
    if (value) {
      stateCache = { ...emptyState(), ...(JSON.parse(value) as LocalState) };
      return stateCache;
    }
  } catch {
    // 读取失败则用空状态（不影响阅读）
  }
  stateCache = emptyState();
  return stateCache;
}

async function saveLocal(state: LocalState): Promise<void> {
  stateCache = state;
  try {
    await stateStorage().set(JSON.stringify(state));
  } catch {
    // 持久化失败不阻断操作
  }
}

// ── 语料装载 ─────────────────────────────────────────────────────

let manifestCache: { docs: DocMeta[]; totals: CorpusInfo } | null = null;

/** 语料包之 manifest（篇目元数据与统计） */
async function loadManifest(): Promise<{ docs: DocMeta[]; totals: CorpusInfo }> {
  if (manifestCache) return manifestCache;
  const raw = await readCorpusJson<{
    docCount: number;
    assetCount: number;
    totalChars: number;
    totalJuan: number;
    version: number;
    docs: DocMeta[];
  }>('manifest.json');
  manifestCache = {
    docs: raw.docs,
    totals: {
      docCount: raw.docCount,
      assetCount: raw.assetCount,
      totalChars: raw.totalChars,
      totalJuan: raw.totalJuan,
      version: raw.version,
      assetPrefix: assetPrefix(),
    },
  };
  return manifestCache;
}

export async function corpusInfo(): Promise<CorpusInfo> {
  return (await loadManifest()).totals;
}

export async function allDocs(): Promise<DocMeta[]> {
  return (await loadManifest()).docs;
}

/** 语料正文之缓存（按篇目 id）—— 有界（LRU），免无限增长致 OOM */
const docCache = new LruCache<string, Doc>(DOC_CACHE_MAX);

/**
 * 取单篇之篇首档（元数据、块数、标题目次）。
 *
 * 正文分块存储（`sutra/<lang>/<id>/head.json` + `g<k>.json`，
 * 简繁两式分置；诸块每 20 块归组一档，故 APK 之 zip 条目不溢），
 * 故取文须先取此档，再按需取其块 —— 无须一次载入全文
 * （《大智度论》二十三千余段）。
 */
export async function getDocHead(id: string, lang: SutraLang = SUTRA_DOC_LANG): Promise<DocHead> {
  const raw = await readCorpusJson<DocHead>(`sutra/${lang}/${id}/head.json`);
  return raw;
}

// 每档 g<k>.json 所含块数 —— 取自共享层 `corpus-constants.ts`（单一真源）。
// 移动端语料诸块按此归组，以避 APK／HAP 之 zip 条目上限（65,535）。
// 此前此常数于构建脚本与此处各存一份，「改一处必改另一处」，故已上提。
import { CHUNKS_PER_FILE } from 'sutra-shared/lib/corpus-constants';

/** 已取之块组缓存：`<lang>/<id>/<k>` → 该组诸块（段落数组之数组）。
 *
 * 有界（LRU）—— 分块装载**只前向读取**（块 0,1,2…），故淘汰旧组
 * 不致阅读中途重取；唯换篇重返或 `getDoc()` 重取全文时方重读。
 */
const groupCache = new LruCache<string, Paragraph[][]>(GROUP_CACHE_MAX);

/** 取某篇第 k 组块（带缓存）。 */
async function getChunkGroup(
  id: string,
  groupIndex: number,
  lang: SutraLang = SUTRA_DOC_LANG
): Promise<Paragraph[][]> {
  const key = `${lang}/${id}/${groupIndex}`;
  let group = groupCache.get(key);
  if (!group) {
    group = await readCorpusJson<Paragraph[][]>(`sutra/${lang}/${id}/g${groupIndex}.json`);
    groupCache.set(key, group);
  }
  return group;
}

/**
 * 取单篇正文之某一块。
 *
 * 移动端语料诸块按 `CHUNKS_PER_FILE` 归组为 `g<k>.json`，故块 `index`
 * 位于第 `floor(index / CHUNKS_PER_FILE)` 组之 `index % CHUNKS_PER_FILE` 处。
 *
 * 语料中图片以 `asset://<相对路径>` 占位（桌面端由 Rust 于取文时
 * 补全为绝对 URL —— 见 `corpus.rs`），移动端无 Rust，故此处
 * 以等价之法在 JS 侧替换为本环境可取之 URL。
 * 不替换则正文配图与生僻字字形图皆裂 —— 此坑已踩，勿复。
 */
export async function getDocChunk(
  id: string,
  index: number,
  lang: SutraLang = SUTRA_DOC_LANG
): Promise<Paragraph[]> {
  const group = await getChunkGroup(
    id,
    Math.floor(index / CHUNKS_PER_FILE),
    lang
  );
  const raw = group[index % CHUNKS_PER_FILE] ?? [];
  const prefix = assetPrefix();
  if (prefix) {
    for (const para of raw) {
      if (para.t.includes('asset://')) {
        para.t = para.t.replace(/asset:\/\//g, prefix);
      }
    }
  }
  return raw;
}

/**
 * 取单篇正文（全量，兼容旧调用；大篇甚重，勿常用）。
 */
/**
 * 取单篇之全部正文（段落化，全量合并）。
 *
 * **仅供导出等需全文者**，勿用于阅读路径（阅读路径走分块取文）。
 *
 * 繁体（`lang: 'tw'`）亦由此并入 —— 故取全文时**必传语言**，
 * 否则所得恒为简体（此坑已踩：桌面端之 `getDoc` 带 `lang` 参数，
 * 移动端曾无之，遂于导出繁体时误得简体）。
 */
export async function getDoc(id: string, lang: SutraLang = SUTRA_DOC_LANG): Promise<Doc> {
  const key = `${lang}/${id}`;
  const hit = docCache.get(key);
  if (hit) return hit;
  const head = await getDocHead(id, lang);
  const paragraphs: Paragraph[] = [];
  for (let i = 0; i < head.chunks; i += 1) {
    paragraphs.push(...(await getDocChunk(id, i, lang)));
  }
  const raw = { ...head, paragraphs } as Doc;

  docCache.set(key, raw);
  return raw;
}

// ── 检索 ─────────────────────────────────────────────────────────

/**
 * 检索（**命中即返，不待摘录**）。
 *
 * ⚠ **摘录不得阻结果之返回** —— 摘录须取全文而后寻命中处
 * （`buildDocSnippet` → `getDoc`），代价高昂（实测：200 条命中各取全文，
 * 须下载 **73 MB**、耗时 **8 秒**）。曩者 `search` 以 `await` 待首屏 20 条
 * 之摘录既成方返回，读者遂久候「检索中」而不见结果
 * （设备上尤甚：全文取自应用包内之语料，动辄数 MB／篇 —— 状似
 * 「回车检索不出内容」，此坑已踩 2026-12-11，勿复）。
 *
 * 今之制：**命中即返**（摘录暂空）；摘录由 `SearchPanel` 于卡片
 * **滚入视口时**按需索取（`docSnippet`）—— 读者所见者方取之，
 * 各篇互不相碍，亦不阻结果之呈现。
 */
export async function search(query: string, limit = 50): Promise<SearchResult> {
  const t0 = performance.now();
  // 篇目元数据取自 manifest 缓存（与索引同源同序）—— 不另载
  // `docs-index.json`（其与 manifest 之 `docs` 完全重复，昔者两度解析）。
  const { docs } = await loadManifest();
  const hits = await searchIndex(query, limit, docs);
  return {
    hits,
    total: hits.length,
    elapsedMs: Math.round(performance.now() - t0),
  };
}

/**
 * 取某篇之摘录（命中词高亮；经共享层 `snippet.ts`，与桌面端同法）。
 *
 * ⚠ **逐块渐进扫描，勿取全文** —— 曩者此处 `getDoc(id)` 取**全篇**
 * （长篇至二十三万余段者，动辄数 MB），仅为求一段四十字之摘录；
 * 且每次按键皆重取（缓存虽在，然被淘汰即再取）。
 * 今改为**逐块取、见命中即止**（与桌面端 Rust 之 `snippet()` 同法）——
 * 命中多在首数块，故代价由「全篇」降为「数块」。
 */
async function buildDocSnippet(id: string, query: string): Promise<string> {
  try {
    const head = await getDocHead(id);
    // 无词：取首块之首段（与桌面端同）
    const tokens = tokenize(query.toLowerCase());
    if (tokens.length === 0) {
      const first = await getDocChunk(id, 0);
      return first.length > 0 ? stripTags(first[0].t) : '';
    }
    // 渐进扫块：见命中即止
    const collected: { t: string }[] = [];
    for (let i = 0; i < head.chunks; i += 1) {
      const chunk = await getDocChunk(id, i);
      collected.push(...chunk);
      const hit = buildSnippet(collected, query, 40);
      if (hit) return hit;
    }
    return buildSnippet(collected, query, 40);
  } catch {
    return '';
  }
}

export async function docSnippet(id: string, query: string): Promise<string> {
  return buildDocSnippet(id, query);
}

// ── 本地状态之操作 ───────────────────────────────────────────────

export async function setLocal(local: LocalState): Promise<void> {
  await saveLocal(local);
}

export async function toggleShelf(id: string): Promise<LocalState> {
  const local = { ...(await getLocal()) };
  local.shelf = { ...local.shelf };
  if (local.shelf[id]) delete local.shelf[id];
  else local.shelf[id] = Date.now();
  await saveLocal(local);
  return local;
}

/**
 * 记录阅读进度。
 *
 * **只增不减** —— 读者向上翻阅时，所记进度仍守其最高处，
 * 免得回翻几页便前功尽弃。
 */
/**
 * 热度 +1，且**记入「最近阅读」**：读者开启某篇正文时行之
 * （fire-and-forget，不阻塞阅读）。
 *
 * ⚠ **「最近阅读」之记法两端须同** —— 桌面端之 Rust 侧
 * （`bump_hot` 之 `touch_recent`）依同一法则，故列表之序两端必同。
 */
export async function bumpHot(id: string): Promise<LocalState> {
  const local = { ...(await getLocal()) };
  local.hot = { ...(local.hot ?? {}), [id]: (local.hot?.[id] ?? 0) + 1 };
  local.recentReads = touchRecent(local.recentReads, id, Date.now());
  await saveLocal(local);
  return local;
}

export async function setProgress(id: string, paragraph: number): Promise<void> {
  const local = { ...(await getLocal()) };
  const prev = local.progress[id] ?? 0;
  local.progress = { ...local.progress, [id]: Math.max(paragraph, prev) };
  local.lastRead = { id, at: Date.now() } satisfies LastRead;
  await saveLocal(local);
}

export async function addAnnotation(id: string, annotation: Annotation): Promise<LocalState> {
  const local = { ...(await getLocal()) };
  local.annotations = {
    ...local.annotations,
    [id]: [...(local.annotations[id] ?? []), annotation],
  };
  await saveLocal(local);
  return local;
}

export async function removeAnnotation(id: string, index: number): Promise<LocalState> {
  const local = { ...(await getLocal()) };
  const list = [...(local.annotations[id] ?? [])];
  if (index < list.length) list.splice(index, 1);
  local.annotations = { ...local.annotations, [id]: list };
  await saveLocal(local);
  return local;
}

export async function addErrata(id: string, errata: Errata): Promise<LocalState> {
  const local = { ...(await getLocal()) };
  const list = [...(local.errata?.[id] ?? [])];
  // 标识重复者不录
  if (!list.some((e) => e.id === errata.id)) list.push(errata);
  local.errata = { ...local.errata, [id]: list };
  await saveLocal(local);
  return local;
}

export async function removeErrata(id: string, errataId: string): Promise<LocalState> {
  const local = { ...(await getLocal()) };
  const list = (local.errata?.[id] ?? []).filter((e) => e.id !== errataId);
  local.errata = { ...local.errata, [id]: list };
  await saveLocal(local);
  return local;
}

// ── 导出 ─────────────────────────────────────────────────────────

/**
 * 经系统分享面板交予用户。
 *
 * 移动端无桌面端之「另存为」对话框，故导出后唤起分享面板，
 * 由用户存入文件、发送或另存云端。
 * 鸿蒙端无 Capacitor 桥，改由其 Web 组件之原生桥 `window.yzjOhos`
 * （`javaScriptProxy`，见 `ohos/entry/src/main/ets/pages/Index.ets`）。
 */
export async function shareText(title: string, uri: string): Promise<void> {
  if (window.yzjOhos?.share) {
    const err = window.yzjOhos.share(title, uri);
    if (err) throw new Error(err);
    // `show()` 为异步，失败无法同步得知 —— 故稍候查询原生侧所记之失败，
    // 若有则抛出（免得读者只见「点了没反应」，不知其故）。
    if (window.yzjOhos?.shareResult) {
      await new Promise((r) => setTimeout(r, 600));
      const late = window.yzjOhos.shareResult();
      if (late) throw new Error(late);
    }
    return;
  }
  try {
    const { Share } = await import('@capacitor/share');
    await Share.share({ title, text: title, url: uri, dialogTitle: title });
  } catch (e) {
    // 用户取消分享则静默；其余失败（原生侧报错）则上抛，
    // 俾调用方提示读者 —— 静默失败只会令读者觉「无反应」。
    const msg = e instanceof Error ? e.message : String(e);
    if (/cancel|dismiss/i.test(msg)) return;
    throw e;
  }
}

/**
 * **分享图片**（海报）—— 唤起系统分享面板，以文件相与。
 *
 * 与 `shareText` 之别 —— 后者分享的是**链接**（`url` 参数），
 * 故微信等得者乃一网址；分享**图片**须以 `files` 参数传文件，
 * 否则受者只收得一段文字（此分别易混，勿复）。
 *
 * 鸿蒙端经 `yzjOhos.share` 桥（其接受 App file URI，官方要求，
 * 桥内已转换）；Capacitor 端以 `files` 参数传之。
 */
export async function shareImageFile(title: string, uri: string): Promise<void> {
  if (window.yzjOhos?.share) {
    const err = window.yzjOhos.share(title, uri);
    if (err) throw new Error(err);
    if (window.yzjOhos?.shareResult) {
      await new Promise((r) => setTimeout(r, 600));
      const late = window.yzjOhos.shareResult();
      if (late) throw new Error(late);
    }
    return;
  }
  try {
    const { Share } = await import('@capacitor/share');
    await Share.share({ title, files: [uri], dialogTitle: title });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/cancel|dismiss/i.test(msg)) return;
    // `files` 不受支持者（插件旧版）回落于链接式分享
    try {
      const { Share } = await import('@capacitor/share');
      await Share.share({ title, text: title, url: uri, dialogTitle: title });
    } catch {
      throw e;
    }
  }
}

/**
 * **写图片文件**（海报之 PNG）—— 落应用缓存目录，回其路径。
 *
 * 与 `writePdf` 同法（base64 径传，不传 `encoding` 即按 base64 解码
 * 写二进制），惟 Web 回落之 blob 类型为 `image/png`。
 */
export async function writeImageFile(name: string, base64: string): Promise<string> {
  if (window.yzjOhos?.writeFileBase64) {
    const p = window.yzjOhos.writeFileBase64(name, base64);
    if (!p) throw new Error('海报写入失败');
    return p;
  }
  if (isNative()) {
    const res = await Filesystem.writeFile({
      path: name,
      data: base64,
      directory: Directory.Cache,
    });
    return res.uri;
  }
  // Web：触发下载
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  const blob = new Blob([bytes], { type: 'image/png' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
  return name;
}

async function writeFile(name: string, content: string): Promise<string> {
  if (window.yzjOhos?.writeFile) {
    const p = window.yzjOhos.writeFile(name, content);
    // ⚠ 原生侧失败回空串 —— **不可回落为裸文件名**（无路径，
    //   分享必败且读者无从得知）；故抛出，使调用方得以提示。
    if (!p) throw new Error('导出文件写入失败');
    return p;
  }
  if (isNative()) {
    const res = await Filesystem.writeFile({
      path: name,
      data: content,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
    });
    return res.uri;
  }
  // Web：触发下载
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
  return name;
}

export async function exportMarkdown(
  ids: string[],
  _path: string,
  title?: string
): Promise<ExportResult> {
  // 格式经共享层 `export.ts` 之 `renderMarkdown()`（与桌面端 Rust 侧同）
  const docs = [];
  for (const id of ids) {
    const doc = await getDoc(id);
    docs.push({ meta: doc, paragraphs: doc.paragraphs });
  }
  const out = renderMarkdown(docs, title);
  const name = `阅藏-导出-${new Date().toISOString().slice(0, 10)}.md`;
  const path = await writeFile(name, out);
  return { path, bytes: out.length, docs: docs.length };
}

export async function exportText(ids: string[], _path: string): Promise<ExportResult> {
  // 格式经共享层 `export.ts` 之 `renderText()`（与桌面端 Rust 侧同）
  const docs = [];
  for (const id of ids) {
    const doc = await getDoc(id);
    docs.push({ meta: doc, paragraphs: doc.paragraphs });
  }
  const out = renderText(docs);
  const count = docs.length;
  const name = `阅藏-导出-${new Date().toISOString().slice(0, 10)}.txt`;
  const path = await writeFile(name, out);
  return { path, bytes: out.length, docs: count };
}

/**
 * 导出纠错（Markdown）—— 格式经共享层 `export.ts` 之 `renderErrata`。
 *
 * ⚠ **曩者无此通路** —— 共享层有 `renderErrata` 而无人调用，
 * 读者所指出之讹误遂无从带走（纠错乃读者反馈之正式通道）。
 * 今接线，与 `exportAnnotations` 同法：生成文本 → 落应用缓存目录。
 */
export async function exportErrata(_path: string): Promise<ExportResult> {
  const local = await getLocal();
  const metas = await allDocs();
  const byId = new Map(metas.map((m) => [m.id, m]));
  const docs = Object.entries(local.errata ?? {})
    .map(([id, list]) => {
      const meta = byId.get(id);
      return meta ? { meta, list } : null;
    })
    .filter((d): d is { meta: DocMeta; list: Errata[] } => d !== null && d.list.length > 0);
  const out = renderErrata(docs);
  const count = docs.reduce((n, d) => n + d.list.length, 0);
  const name = `阅藏-纠错-${new Date().toISOString().slice(0, 10)}.md`;
  const path = await writeFile(name, out);
  return { path, bytes: out.length, docs: count };
}

export async function exportAnnotations(_path: string): Promise<ExportResult> {
  const local = await getLocal();
  const metas = await allDocs();
  // 依篇目顺序输出 —— 格式经共享层 `export.ts` 之 `renderAnnotations()`
  // （此前移动端缺题署行，与桌面端不一致 —— 重复实现所致之差异，已修）
  const docs = metas
    .map((meta) => ({ meta, list: local.annotations[meta.id] ?? [] }))
    .filter((d) => d.list.length > 0);
  const out = renderAnnotations(docs);
  const count = docs.reduce((n, d) => n + d.list.length, 0);
  const name = `阅藏-批注-${new Date().toISOString().slice(0, 10)}.md`;
  const path = await writeFile(name, out);
  return { path, bytes: out.length, docs: count };
}

/**
 * 将 base64 二进制写入应用缓存目录，回其路径（或 URI）。
 *
 * PDF 导出之用：jsPDF 输出为二进制，Capacitor 7 Filesystem 之
 * `writeFile` 于**不传 `encoding` 时即以 base64 解码写入**（类型定义：
 * “If not provided, data is written as base64 encoded”），故 base64
 * 径传。鸿蒙端经 `yzjOhos.writeFileBase64` 桥（ETS 侧 base64 解码
 * 落盘）；Web 环境触发下载。
 */
export async function writePdf(name: string, base64: string): Promise<string> {
  if (window.yzjOhos?.writeFileBase64) {
    const p = window.yzjOhos.writeFileBase64(name, base64);
    return p || name;
  }
  if (isNative()) {
    const res = await Filesystem.writeFile({
      path: name,
      data: base64,
      directory: Directory.Cache,
      // 不传 encoding：原生端按 base64 解码写二进制（默认行为）
    });
    return res.uri;
  }
  // Web：触发下载
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
  return name;
}

/**
 * 「导出我的」：五类本地记录（书架 / 进度 / 热度 / 批注 / 纠错）
 * 连同最后所读，组为单一 JSON（顶层按功能类别区分，与桌面端
 * `export_my` 同构），经 `writeFile` 落盘（应用缓存目录；
 * 鸿蒙端经 `yzjOhos.writeFile` 桥），回其路径供系统分享。
 */
export async function exportMy(): Promise<ExportResult> {
  const local = await getLocal();
  const annCount = Object.values(local.annotations).reduce((n, l) => n + l.length, 0);
  const errCount = Object.values(local.errata ?? {}).reduce((n, l) => n + l.length, 0);
  const payload = {
    app: '阅藏',
    exportedAt: new Date().toISOString(),
    shelf: local.shelf,
    progress: local.progress,
    hot: local.hot ?? {},
    annotations: local.annotations,
    errata: local.errata ?? {},
    lastRead: local.lastRead ?? null,
    recentReads: local.recentReads ?? [],
  };
  const out = JSON.stringify(payload, null, 2);
  const name = `阅藏-我的数据-${new Date().toISOString().slice(0, 10)}.json`;
  const path = await writeFile(name, out);
  // docs 为五类条目总数（lastRead 为单一锚点，不计入）
  return {
    path,
    bytes: out.length,
    docs:
      Object.keys(local.shelf).length +
      Object.keys(local.progress).length +
      Object.keys(local.hot ?? {}).length +
      annCount +
      errCount,
  };
}

// ── 统一出口（与桌面端 `api` 同形）────────────────────────────────

export const api: SutraApi & {
  docSnippet: (id: string, query: string) => Promise<string>;
  writePdf: (name: string, base64: string) => Promise<string>;
} = {
  corpusInfo,
  allDocs,
  getDoc,
  getDocHead,
  getDocChunk,
  search,
  docSnippet,
  getLocal,
  setLocal,
  toggleShelf,
  bumpHot,
  setProgress,
  addAnnotation,
  removeAnnotation,
  addErrata,
  removeErrata,
  exportMarkdown,
  exportText,
  exportAnnotations,
  exportErrata,
  exportMy,
  /** PDF 导出落盘（base64 二进制写应用缓存目录，回其路径） */
  writePdf,

  /**
   * 打开外部链接。
   *
   * 移动端无 Browser 插件，故：鸿蒙经 `yzjOhos` 之桥（原生唤起浏览器）；
   * Capacitor 经 Share 插件（系统分享面板中以浏览器打开）；
   * Web 环境经 `window.open`。皆不成则静默。
   */
  openUrl: async (url: string) => {
    if (window.yzjOhos?.openUrl) {
      const err = window.yzjOhos.openUrl(url);
      if (err) throw new Error(err);
      return;
    }
    try {
      const { Share } = await import('@capacitor/share');
      await Share.share({ title: url, text: url, url, dialogTitle: url });
    } catch {
      // 回落 Web 之 window.open
      try {
        window.open(url, '_blank');
      } catch {
        // 皆不成则静默
      }
    }
  },

  /** 复制文本至剪贴板；回传是否成功（非安全源如鸿蒙 `resource://` 则回落 execCommand） */
  copyText: async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        return ok;
      } catch {
        return false;
      }
    }
  },
};

export type { Paragraph, SearchHit };
