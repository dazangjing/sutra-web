/**
 * 阅读器之共享主体（两端共用）
 *
 * 正文渲染、繁简三钮与对照、划线、纠错、篇目目录、吸顶进度、
 * 正文内搜索、PDF 渲染管线 —— 皆平台无关，故居共享层。
 *
 * 平台相关者（导出之落盘与分享、全屏）经 `reader-platform.ts`
 * 之契约注入，两端各实现一份。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
// `tText` 者，组件之外（模块级之函数）取文案之静态函数 —— 彼处无钩子可呼
import { t as tText, useT } from '../i18n/index.ts';
// 注：`html2canvas` 与 `jsPDF` **不静态引入** —— 二者（含 DOMPurify）
// 占主包 672 KB / 905 KB（74%），而 PDF 导出乃鲜用之操作。改为
// `handleExport` 内 `await import(...)`，俾启动不解析此 672 KB。
import { exportCopyright } from '../config/info.ts';
import type { SutraLang } from '../config/sutra.ts';
import type { Collection } from '../lib/collections.ts';
import { getApi } from '../lib/api-contract.ts';
import { useChunkedDoc } from '../lib/chunked-doc.ts';
import { stripTags } from '../lib/export.ts';
import { getReaderPlatform } from '../lib/reader-platform.ts';
import { shareDoc } from '../lib/share-poster.ts';
import { useSpacePaging } from '../lib/space-paging.ts';
import type { AccentColor, Annotation, Doc, DocMeta, Paragraph } from '../lib/types.ts';
import ImageMark from './ImageMark';

/** 正文语言模式：`zh` 简体 / `tw` 繁体 / `side` 繁简对照（两列并排） */
type DocMode = 'zh' | 'tw' | 'side';

/** 篇首标题之默认字号（px）—— 与 `app.css` 之 `.reader-title` 同步 */
const TITLE_SIZE_BASE = 25;
/** 篇首标题自适应缩小之最小字号（px）—— 长者缩至此，仍放不下则裁切（罕见） */
const TITLE_SIZE_MIN = 13;

/** 空之批注段号集（副栏与导出用 —— 此二者不施批注装饰） */
const EMPTY_PARAS: ReadonlySet<number> = new Set<number>();

export interface Props {
  doc: Doc | null;
  loading: boolean;
  theme: 'ink' | 'paper';
  readerSize: number;
  onReaderSize: (n: number) => void;
  prev: DocMeta | null;
  next: DocMeta | null;
  onOpenDoc: (id: string) => void;
  /** 返回上一内容（列表页 / 首页等） */
  onBack: () => void;
  /** 装载失败之由（若有） */
  error?: string | null;
  /** 上一篇所自之集合名（面包屑用） */
  sourceLabel?: string;
  onToggleShelf: (id: string) => void;
  inShelf: boolean;
  collections: Collection[];
  progress?: number;
  onProgress: (id: string, paragraph: number) => void;
  annotations: Annotation[];
  onAddAnnotation: (
    id: string,
    a: { paragraph: number; quote: string; note: string; color: AccentColor; underline?: boolean },
  ) => void;
  onRemoveAnnotation: (id: string, index: number) => void;
  /** 新增纠错（id 为篇目 id，纠错自带唯一随机标识） */
  onAddErrata: (
    id: string,
    e: {
      id: string;
      doc: string;
      title: string;
      paragraph: number;
      quote: string;
      note: string;
      createdAt: number;
    },
  ) => void;
  /** 待定位之段落（自纠错通览点入正文时用） */
  anchor?: { id: string; paragraph: number } | null;
  /** 定位既毕（父组件据此清除锚点） */
  onAnchorDone?: () => void;
  /** 正文尚未载毕（读者下滚近底时，父组件据此续取其块） */
  onLoadMore?: () => void;
  /** 正文是否已载毕 */
  docDone?: boolean;
  /**
   * 发布当前篇之卷品目录（父组件据此置于标题栏之目录框）。
   *
   * 正文分块装载，标题随块至而现，故目录亦随之渐长 ——
   * 故每次变化皆发布之。
   */
  onTocChange?: (toc: { i: number; level: number; text: string }[]) => void;
  /**
   * 注册「滚动至某段」之函数（父组件据此响应目录之点击）。
   *
   * 以注册而非直接传入者，缘于滚动容器在阅读器内部，
   * 父组件无从径取其元素。
   */
  onScrollToRegister?: (fn: ((index: number) => void) | null) => void;
}

interface Selection {
  quote: string;
  paragraph: number;
  x: number;
  y: number;
}

/** 正文内搜索之命中：`para` 为全文段落序号（与分块装载之 `data-para` 同一序列），`nth` 为段内第几次出现 */
interface SearchHit {
  para: number;
  nth: number;
}

/** 浮层之态：划线／纠错／批注（null 则未择，浮层仅列三钮） */
type PopMode = 'underline' | 'errata' | 'note' | null;

/** 纠错之唯一随机标识（如「e-7f3a9c2b」） */
function newErrataId(): string {
  const bytes = new Uint8Array(4);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `e-${hex}`;
}

export default function Reader({
  doc,
  loading,
  readerSize,
  onReaderSize,
  prev,
  next,
  onOpenDoc,
  onBack,
  error,
  sourceLabel,
  onToggleShelf,
  inShelf,
  collections,
  progress,
  onProgress,
  annotations,
  onAddAnnotation,
  onRemoveAnnotation,
  onAddErrata,
  anchor,
  onAnchorDone,
  onLoadMore,
  docDone,
  onTocChange,
  onScrollToRegister,
}: Props) {
  const t = useT();
  const bodyRef = useRef<HTMLDivElement>(null);
  const stickyRef = useRef<HTMLElement>(null);

  // 空格＝正文向下翻一页（一屏），Shift+空格 向上（见 space-paging.ts）
  useSpacePaging(bodyRef);
  /** 篇首标题之 h1 与其文字 span（自适应字号量测用，见下之 fit effect） */
  const titleRef = useRef<HTMLHeadingElement>(null);
  const titleTextRef = useRef<HTMLSpanElement>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [noteText, setNoteText] = useState('');
  /** 浮层所择之事：划线／纠错／批注（null 则未择） */
  const [popMode, setPopMode] = useState<PopMode>(null);
  /** 纠错之言 */
  const [errataText, setErrataText] = useState('');
  /** 复制既成（浮层「复制」钮暂显「已复制」） */
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef<number | undefined>(undefined);
  const [showNotes, setShowNotes] = useState(false);
  /** 是否已就位（就位后方开记阅读进度，免得定位途中误记为段首） */
  const [restored, setRestored] = useState(false);
  /** 当前所读之段（吸顶标题之进度百分比起之） */
  const [readIndex, setReadIndex] = useState(0);
  /** 「回到顶部」钮之显隐（正文滚动逾阈则现，旋回顶部则隐） */
  const [showTop, setShowTop] = useState(false);

  // ── 繁简：三钮直选（简体 / 繁体 / 对照），默认简体 ────────────
  /** 正文语言模式（简体 / 繁体 / 繁简对照） */
  const [mode, setMode] = useState<DocMode>('zh');

  /**
   * 繁体正文（对照与繁体模式方装载之）。
   *
   * 简体篇目（`doc`）由父组件分块供给；繁体另起一装载器，
   * 仅于需要时取之（`mode === 'zh'` 时传空 id 即停）。
   */
  const tw = useChunkedDoc(mode === 'zh' ? null : (doc?.id ?? null), 'tw');

  /**
   * 换篇则复位为简体（对照与繁体状态不跨篇携带）。
   *
   * 于渲染期同步复位（而非 effect）—— 免得旧篇之繁体与新篇之简体
   * 同现一帧。
   */
  const [prevDocId, setPrevDocId] = useState(doc?.id);
  if (doc?.id !== prevDocId) {
    setPrevDocId(doc?.id);
    setMode('zh');
  }

  /** 对照钮：再点则退出，回到默认简体 */
  const pickMode = useCallback((next: DocMode) => {
    setMode(next === 'side' && mode === 'side' ? 'zh' : next);
  }, [mode]);

  // ── 正文内搜索（工具条放大镜钮，面板贴工具条下缘弹出）──────────
  /** 搜索面板之开合 */
  const [searchOpen, setSearchOpen] = useState(false);
  /** 输入文字（即时；约 300 ms 静默方触发检索） */
  const [searchText, setSearchText] = useState('');
  /** 已产出结果之查询（命中列表与之相应，免输入途中以新文裹旧果） */
  const [searchQuery, setSearchQuery] = useState('');
  /** 命中列表所系之篇目 id（免旧果误施于新篇之 DOM） */
  const [searchDocId, setSearchDocId] = useState<string | null>(null);
  /** 命中列表：依段落序、段内出现序排列 */
  const [searchHits, setSearchHits] = useState<SearchHit[]>([]);
  /** 当前所处命中之索引（于 `searchHits` 中，环形循环） */
  const [searchIdx, setSearchIdx] = useState(0);
  /** 等待未载之目标段落载入中（面板显「载入中」） */
  const [searchBusy, setSearchBusy] = useState(false);

  /** 全文缓存（键为篇目 id＋语言）—— 正文内搜索数据源（覆盖未载块），与阅读分块装载同源 */
  const fullTextCache = useRef<Map<string, Paragraph[]>>(new Map());
  /** 在途之全文取文（去重，防防抖每次输入重复取文） */
  const fullTextInflight = useRef<Map<string, Promise<Paragraph[]>>>(new Map());
  /** 检索代数（换篇／关面板／换查询时递增，作废旧在途之结果） */
  const searchToken = useRef(0);
  /** pendingJump：正续载之目标段落（带 400 次续载安全上限） */
  const searchJump = useRef<{ para: number; tries: number } | null>(null);

  /** 正文内搜索之语言：同取主栏（繁体模式取繁体，余取简体） */
  const searchLang: SutraLang = mode === 'tw' ? 'tw' : 'zh';
  /** 上一 effect 运行时所系之语言（换栏即作废旧命中，防旧查询裹入新栏 DOM） */
  const searchLangPrev = useRef(searchLang);

  /** 当前主栏已载段落数（判目标段落是否已载） */
  const loadedCount = mode === 'tw' ? tw.paragraphs.length : (doc?.paragraphs.length ?? 0);

  /** 各段落于命中列表之起始索引（命中依段落序、段内出现序排列） */
  const searchParaStart = useMemo(() => {
    const m = new Map<number, number>();
    searchHits.forEach((h, i) => {
      if (!m.has(h.para)) m.set(h.para, i);
    });
    return m;
  }, [searchHits]);

  /**
   * 取某篇之全段落数组（带缓存；正文内搜索等需全文者专用，非阅读路径）。
   *
   * 循导出之取全文方式 `api.getDoc(id, lang)`（全量合并入口，两端同）；
   * 结果缓存于 ref（键为篇目 id＋语言），防防抖之每次输入重复取文。
   */
  const fetchFullText = useCallback(
    async (id: string, lang: SutraLang): Promise<Paragraph[]> => {
      const key = `${id}:${lang}`;
      const hit = fullTextCache.current.get(key);
      if (hit) return hit;
      let inflight = fullTextInflight.current.get(key);
      if (!inflight) {
        inflight = getApi()
          .getDoc(id, lang)
          .then((d) => {
            fullTextCache.current.set(key, d.paragraphs);
            fullTextInflight.current.delete(key);
            return d.paragraphs;
          })
          .catch((e) => {
            fullTextInflight.current.delete(key);
            throw e;
          });
        fullTextInflight.current.set(key, inflight);
      }
      return inflight;
    },
    [],
  );

  /** 关闭正文内搜索：清查询、清结果、复原全部高亮、收起面板 */
  const closeSearch = useCallback(() => {
    searchToken.current += 1;
    searchJump.current = null;
    setSearchOpen(false);
    setSearchText('');
    setSearchQuery('');
    setSearchDocId(null);
    setSearchHits([]);
    setSearchIdx(0);
    setSearchBusy(false);
  }, []);

  /** 「上一处／下一处」（于命中列表中环形循环） */
  const stepSearch = useCallback(
    (dir: 1 | -1) => {
      if (searchHits.length === 0) return;
      setSearchIdx((i) => (i + dir + searchHits.length) % searchHits.length);
    },
    [searchHits.length],
  );

  /** 换篇则复位正文内搜索：清查询、清结果、收起面板、清全文缓存 */
  useEffect(() => {
    searchToken.current += 1;
    searchJump.current = null;
    fullTextCache.current.clear();
    fullTextInflight.current.clear();
    setSearchOpen(false);
    setSearchText('');
    setSearchQuery('');
    setSearchDocId(null);
    setSearchHits([]);
    setSearchIdx(0);
    setSearchBusy(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc?.id]);

  /** 输入防抖 ~300 ms 触发检索（开面板、换语言亦以现文重检） */
  useEffect(() => {
    if (!searchOpen || !doc) return;
    // 换语言（繁简切换）则即时作废旧命中 —— 旧查询系于旧栏，
    // 段落序列两式不逐一对齐，勿以旧果裹新栏
    if (searchLangPrev.current !== searchLang) {
      searchLangPrev.current = searchLang;
      searchToken.current += 1;
      searchJump.current = null;
      setSearchQuery('');
      setSearchDocId(null);
      setSearchHits([]);
      setSearchIdx(0);
      setSearchBusy(false);
    }
    const q = searchText.trim();
    if (!q) {
      searchToken.current += 1;
      searchJump.current = null;
      setSearchQuery('');
      setSearchDocId(null);
      setSearchHits([]);
      setSearchIdx(0);
      setSearchBusy(false);
      return;
    }
    const token = ++searchToken.current;
    const timer = window.setTimeout(async () => {
      if (token !== searchToken.current) return;
      try {
        const full = await fetchFullText(doc.id, searchLang);
        if (token !== searchToken.current) return;
        // 逐段 stripTags 后子串匹配（中文子串即定，无须分词），收集全部命中
        const hits: SearchHit[] = [];
        for (let i = 0; i < full.length; i += 1) {
          const text = stripTags(full[i].t);
          let from = 0;
          let nth = 0;
          for (;;) {
            const at = text.indexOf(q, from);
            if (at < 0) break;
            nth += 1;
            hits.push({ para: i, nth });
            from = at + q.length;
          }
        }
        setSearchQuery(q);
        setSearchDocId(doc.id);
        setSearchHits(hits);
        setSearchIdx(0);
        searchJump.current = null;
        if (hits.length === 0) setSearchBusy(false);
      } catch {
        if (token !== searchToken.current) return;
        setSearchQuery(q);
        setSearchDocId(doc.id);
        setSearchHits([]);
        setSearchIdx(0);
      }
    }, 300);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchOpen, searchText, searchLang, doc?.id, fetchFullText]);

  /**
   * 施搜索高亮于正文。
   *
   * 以 `<mark class="search-hit">` 裹查询之**全部**出现（新助手
   * `wrapAllSearchHits`；勿动划线所用之 `wrapOccurrence`）。先复原旧有之
   * mark（解开、还子节点、合并相邻文本），再重施，免得每次渲染多裹一层
   * —— 同既有划线「先复原旧有之 <u> 再重施」之模式；段落加载批次增加
   * （`doc.paragraphs` 变化）而有当前查询者，此 effect 重跑而重施。
   */
  useEffect(() => {
    const container = bodyRef.current;
    if (!container) return;
    // 复原：解开全部 search-hit 之 mark，合并相邻文本节点
    // （先于守卫 —— 换篇帧中清去残留新篇 DOM 之旧 mark）
    container.querySelectorAll('mark.search-hit').forEach((el) => {
      const parent = el.parentNode;
      if (!parent) return;
      while (el.firstChild) parent.insertBefore(el.firstChild, el);
      parent.removeChild(el);
      parent.normalize();
    });
    if (searchDocId && doc && searchDocId !== doc.id) return; // 旧篇之果：新篇 DOM 初成，勿裹
    if (!searchQuery || searchHits.length === 0) return;
    for (const [para] of searchParaStart) {
      const host = container.querySelector<HTMLElement>(`[data-para="${para}"]`);
      if (!host) continue; // 目标段未载（定位 effect 续载，批次至后此 effect 重施）
      wrapAllSearchHits(host, searchQuery);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery, searchHits, searchParaStart, searchDocId, doc?.id, mode, loadedCount]);

  /**
   * 定位当前命中。
   *
   * 目标段已载（`loadedCount > para`）或全篇既载（`docDone`／`tw.done`）则
   * 滚至 is-active 之 mark（循既有滚动法：以容器为基准之 `container.scrollTo`
   * ＋吸顶标题偏移）；未载则设 pendingJump 而调续载入口（`onLoadMore`／
   * `tw.more`，其有取块闸门，重复调用安全）—— 段落每增一批此 effect
   * 自动重跑，直至到位；设 400 次续载安全上限，逾则面板显「载入中」而中止。
   */
  useEffect(() => {
    if (!searchOpen || searchDocId !== doc?.id || searchHits.length === 0) {
      searchJump.current = null;
      if (searchBusy) setSearchBusy(false);
      return;
    }
    const container = bodyRef.current;
    if (!container) return;

    const para = searchHits[searchIdx].para;

    // 切换 is-active 之 mark（高亮 effect 先于此 effect 声明，已裹毕全部命中）
    container
      .querySelectorAll('mark.search-hit.is-active')
      .forEach((el) => el.classList.remove('is-active'));
    const host = container.querySelector<HTMLElement>(`[data-para="${para}"]`);
    if (host) {
      const start = searchParaStart.get(para) ?? 0;
      const marks = host.querySelectorAll<HTMLElement>('mark.search-hit');
      marks[searchIdx - start]?.classList.add('is-active');
    }

    const loaded = loadedCount > para;
    const done = mode === 'tw' ? tw.done : (docDone ?? false);
    if (loaded || done) {
      searchJump.current = null;
      if (searchBusy) setSearchBusy(false);
      if (!loaded) return; // 已载毕而段元素缺失（不应发生）：止于此
      const scrollToHit = () => {
        const el = container.querySelector('mark.search-hit.is-active');
        if (!el) return;
        // 以容器为基准换算，免受 offsetParent 差异所累；吸顶标题之高度：命中不可为其所蔽
        const delta = el.getBoundingClientRect().top - container.getBoundingClientRect().top;
        const head = stickyRef.current?.offsetHeight ?? 0;
        container.scrollTo({ top: container.scrollTop + delta - head - 8 });
      };
      // 新载批次之后须待布局稳定方能量准；插图载入后再校正一次
      const t1 = window.setTimeout(scrollToHit, 60);
      const t2 = window.setTimeout(scrollToHit, 420);
      return () => {
        window.clearTimeout(t1);
        window.clearTimeout(t2);
      };
    }

    // 目标段未载：续载（换目标段则重置其计数）
    if (searchJump.current?.para !== para) {
      searchJump.current = { para, tries: 0 };
    }
    if (searchJump.current.tries >= 400) {
      if (!searchBusy) setSearchBusy(true); // 逾上限：保持「载入中」而中止
      return;
    }
    searchJump.current.tries += 1;
    if (!searchBusy) setSearchBusy(true);
    if (mode === 'tw') tw.more();
    else onLoadMore?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    searchOpen,
    searchDocId,
    searchHits,
    searchIdx,
    loadedCount,
    docDone,
    mode,
    tw.done,
    tw.more,
    onLoadMore,
    doc?.id,
  ]);

  // ── 导出（PDF）──────────────────────────────────────────────
  /** 导出中之全文（屏外渲染源用；`null` 即无导出在进行） */
  const [exportDoc, setExportDoc] = useState<Doc | null>(null);
  /** 分享海报生成中（截图＋合成，约一至二秒；钮禁用以示进度） */
  const [shareBusy, setShareBusy] = useState(false);
  const printSheetRef = useRef<HTMLDivElement>(null);

  /**
   * 导出为 PDF：取全文渲染屏外 print-sheet，经 html2canvas + jsPDF
   * 即时生成 PDF 文件 —— 不唤起系统打印面板（无 `window.print`、
   * 无 `print_webview`）。
   *
   * 渲染源即既有之 print-sheet（标题、题署、meta、正文、篇末
   * 版权声明）；语言随当前模式（繁体模式取繁体，余取简体）。
   *
   * **落盘与分享两端不同**（桌面经「另存为」对话框，移动经系统分享面板），
   * 故经 `reader-platform.ts` 之 `deliverPdf` 契约注入。
   */
  const handleExport = useCallback(async () => {
    if (!doc || exportDoc) return;
    try {
      // **动态引入** PDF 之二库 —— `html2canvas-pro` + `jsPDF`（含其依赖
      // DOMPurify）实测占主包 **672 KB / 905 KB（74%）**，而 PDF 导出
      // 乃读者鲜用之操作。若静态引入，则每个读者每次启动皆须解析此
      // 672 KB（移动端约 200–400 ms）。故改为导出时才载入。
      // ⚠ 用 **pro** 版（支持 `color-mix()` 等现代色彩函数；旧 `html2canvas`
      // 不识，见 `share-poster.ts` 之注）—— 与分享海报同一库，免双份捆绑。
      const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
        import('html2canvas-pro'),
        import('jspdf'),
      ]);
      const full = await getApi().getDoc(doc.id, mode === 'tw' ? 'tw' : 'zh');
      setExportDoc(full);
      // 待渲染源就位
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      });
      const sheet = printSheetRef.current;
      if (!sheet) throw new Error(t('reader.pdfSourceMissing'));
      // 配图改写为 dataURL 并待加载毕（超时 3 秒放行，免个别图挂起整个导出）
      await prepareSheetImages(sheet);
      // 整幅渲染（2 倍取样），按 A4 切片组页
      const canvas = await html2canvas(sheet, {
        scale: RENDER_SCALE,
        useCORS: true,
        backgroundColor: '#ffffff',
        // ⚠ **取样时将渲染源挪入视口** —— html2canvas 对「视口外之
        // fixed 元素」之取样，各 WebView 并不一致（新款 Chrome 可取，
        // 旧版或取回空白画布 → 遂导出「空 PDF」）。故于**克隆体**内
        // 改为 absolute 且置于文档左上角 —— absolute 之位置取自文档流
        // 之 offset，可靠，各版本皆取得到。
        // ⚠ **勿改原页面之定位** —— 原页面须始终屏外（读者不可见），
        //    且不可加不透明遮罩（遮罩会被一并合成于 fixed 层而盖住
        //    渲染源，取样反得全白 —— 此坑已踩，勿复）。
        onclone: (doc) => {
          const el = doc.querySelector('.print-sheet') as HTMLElement | null;
          if (el) {
            el.style.position = 'absolute';
            el.style.left = '0px';
            el.style.top = '0px';
          }
        },
      });
      // ⚠ **画布空白即报错** —— 取样失败（某些 WebView 对屏外 fixed
      // 之 fixed 元素取不到内容）则画布全白；曩者径切页成 PDF，
      // 遂产出「页数正常而无一字」之空 PDF 而读者只知其空、不知其故。
      // 故先验画布确有其墨，无则报错（并明言何以）。
      if (!(await canvasHasInk(canvas))) {
        throw new Error(t('reader.pdfBlankCanvas'));
      }
      // 采集「可断之处」（段间空隙）—— 使断页不割裂文字行
      const cutPoints = collectCutPoints(sheet, RENDER_SCALE);
      const pages = sliceToA4Pages(canvas, cutPoints);
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      pages.forEach((img, i) => {
        if (i > 0) pdf.addPage('a4', 'portrait');
        pdf.addImage(img, 'JPEG', 0, 0, 210, 297);
      });
      const bytes = new Uint8Array(pdf.output('arraybuffer'));
      // 落盘与分享交平台适配器（桌面「另存为」／移动系统分享）
      const delivered = await getReaderPlatform().deliverPdf(
        `阅藏-${full.title}.pdf`,
        bytes,
        pages.length,
      );
      if (!delivered) return; // 用户取消
      alert(
        t('reader.exportPdfOk', {
          pages: pages.length,
          size: (bytes.byteLength / 1024).toFixed(1),
          path: delivered,
        }),
      );
    } catch (e) {
      alert(t('reader.exportPdfFail', { error: e instanceof Error ? e.message : String(e) }));
    } finally {
      setExportDoc(null);
    }
  }, [doc, mode, exportDoc]);

  /**
   * 分享本篇 —— 正文首屏截图 + 公众号二维码 + 官网，成 PNG 交付。
   *
   * 截图与合成居共享层 `share-poster.ts`，落盘与分享交平台适配器
   * （桌面「另存为」／移动系统分享面板）。
   */
  const handleShare = useCallback(async () => {
    if (!doc || shareBusy) return;
    setShareBusy(true);
    try {
      await shareDoc(getReaderPlatform(), doc.title, doc.byline);
    } catch (e) {
      alert(t('reader.shareFail', { error: e instanceof Error ? e.message : String(e) }));
    } finally {
      setShareBusy(false);
    }
  }, [doc, shareBusy, t]);

  /**
   * 段落元素之取用：一自 DOM 查询，不用 ref 数组。
   *
   * ref 数组曾致续读失效 —— React 于 commit 时赋值，而 effect 于其后清空之，
   * 数组遂空，定位与进度记录俱失。故径以 `data-para` 属性查询，
   * 与 DOM 恒同步，无时序之虞。
   */
  const parasOf = useCallback((): NodeListOf<HTMLElement> => {
    const container = bodyRef.current;
    if (!container) {
      return [] as unknown as NodeListOf<HTMLElement>;
    }
    return container.querySelectorAll<HTMLElement>('[data-para]');  }, []);

  // 篇目切换：滚回上次读到的位置
  useEffect(() => {
    if (!doc) return;
    setRestored(false);
    const target = progress && progress < doc.paragraphs.length ? progress : 0;

    const scrollTo = () => {
      const container = bodyRef.current;
      if (!container) return;
      const el = parasOf()[target];
      if (el) {
        // 以容器为基准换算，免受 offsetParent 差异所累
        const delta =
          el.getBoundingClientRect().top - container.getBoundingClientRect().top;
        // 吸顶标题之高度：段落不可为其所蔽
        const head = stickyRef.current?.offsetHeight ?? 0;
        container.scrollTo({ top: container.scrollTop + delta - head - 8 });
      } else {
        container.scrollTo({ top: 0 });
      }
    };

    // 段落须先就位且布局稳定，方能定位；另于插图载入后再校正一次
    const raf = requestAnimationFrame(() => requestAnimationFrame(scrollTo));
    const timer = window.setTimeout(scrollTo, 260);
    const fix = window.setTimeout(scrollTo, 900);
    const done = window.setTimeout(() => setRestored(true), 320);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
      window.clearTimeout(fix);
      window.clearTimeout(done);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc?.id]);

  /**
   * 定位至指定段落（自纠错通览点入时）。
   *
   * 须待正文就位（`restored`）方能滚 —— 否则段落尚未布局，量无准。
   * 定位既毕即报父组件清除锚点，俾其不再复跳。
   */
  useEffect(() => {
    if (!doc || !restored || !anchor) return;
    if (anchor.id !== doc.id) return;
    const container = bodyRef.current;
    if (!container) return;

    const scrollToAnchor = () => {
      const el = parasOf()[anchor.paragraph];
      if (!el) return;
      const delta = el.getBoundingClientRect().top - container.getBoundingClientRect().top;
      const head = stickyRef.current?.offsetHeight ?? 0;
      container.scrollTo({ top: container.scrollTop + delta - head - 8 });
    };

    // 插图载入后版面复变，故稍后再校正一次
    const t1 = window.setTimeout(scrollToAnchor, 60);
    const t2 = window.setTimeout(scrollToAnchor, 420);
    const t3 = window.setTimeout(() => {
      scrollToAnchor();
      onAnchorDone?.();
    }, 700);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc?.id, restored, anchor]);

  /**
   * **待定位之章节**（目录点击而其段落尚未装载者）
   *
   * 正文分块装载 —— 远之段落随下滚方至。故读者点目录中一
   * 尚未载之章节时，无元素可滚。
   *
   * **解法** —— 暂记其段号，**径直续取其块**（`onLoadMore`），
   * 待其载毕（该段已现）再滚至其处。
   *
   * ⚠ **不可只滚至文末以触发续取** —— 续取之判准在 `scroll` 事件，
   * 而文末未至时 `scrollTo` 或不触发（或滚不动，因内容未足一屏），
   * 遂永待而不至（实测：点远端章节，scrollTop 不变 —— 此坑已踩）。
   */
  const pendingChapter = useRef<number | null>(null);
  const pendingLoadTimer = useRef<number | undefined>(undefined);

  const scrollToPendingChapter = useCallback(
    (para: number) => {
      pendingChapter.current = para;
      // 续取至其段已现（每次续取后重试；至多 60 次，逾则罢）
      let tries = 0;
      const step = () => {
        const target = pendingChapter.current;
        if (target === null) return;
        tries += 1;
        if (tries > 60) {
          pendingChapter.current = null;
          return;
        }
        // ⚠ **只取一次** —— 曩者此处取两次（判定与滚动各一），
        // 而每次 `parasOf()` 皆 `querySelectorAll('[data-para]')`
        // —— 长篇至二十三万余段时，一次即须物化二十余万个节点，
        // 两次则倍之（此段每 120ms 轮询一次，倍耗故显）。
        const el = parasOf()[target];
        if (el) {
          pendingChapter.current = null;
          el.scrollIntoView({ block: 'start', behavior: 'smooth' });
          return;
        }
        onLoadMore?.();
        pendingLoadTimer.current = window.setTimeout(step, 120);
      };
      window.clearTimeout(pendingLoadTimer.current);
      step();
    },
    [onLoadMore],
  );

  // 换篇则罢待定位（免旧篇之记遗留）
  useEffect(() => {
    return () => {
      pendingChapter.current = null;
      window.clearTimeout(pendingLoadTimer.current);
    };
  }, [doc?.id]);

  // 记录阅读进度（滚动时取当前视口顶部段落）
  useEffect(() => {
    if (!doc || !bodyRef.current || !restored) return;
    let timer: number | undefined;
    const onScroll = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const container = bodyRef.current;
        if (!container) return;
        const top = container.getBoundingClientRect().top + 80;
        const els = parasOf();
        // **二分查找**视口顶部所在之段 —— 段落之 Y 坐标随其序单调增，
        // 故其界可二分。线性扫描之代价为 O(段序)：长篇至二十三万余段时，
        // 读者每滚动停稳一次皆须量二十余万次 `getBoundingClientRect`
        // （实测约 343ms 之冻结），滚动遂不可畅（此坑已踩）。
        // 二分则恒为 O(log n)，约十八次。
        const idx = findParaAtTop(els, top);
        // **已滚至文末** —— 取末段（否则末数段仍在视口之下，
        // 上之查找止于视口顶部所在之段，文末永远不到 100% —— 此坑已踩）。
        // 判准：容器之滚动已至底（余量 ≤ 2px）。
        const atBottom =
          container.scrollHeight - container.scrollTop - container.clientHeight <= 2;
        const last = els.length > 0 ? paraIndexOf(els[els.length - 1], els.length - 1) : 0;
        setReadIndex(atBottom && els.length > 0 ? last : idx);
        onProgress(doc.id, atBottom && els.length > 0 ? last : idx);
      }, 320);
    };
    container_add(bodyRef.current, onScroll);
    return () => {
      window.clearTimeout(timer);
      container_remove(bodyRef.current, onScroll);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc?.id, restored]);

  /**
   * 「回到顶部」钮之显隐 —— 正文滚动逾阈则现，旋回顶部则隐。
   *
   * 两端之阈：
   * - **上阈 400px** —— 短篇（不足四屏）则此钮恒隐，长篇方见其用；
   * - **下阈 120px**（距文末之余）—— 篇末「上一篇／下一篇」之导航
   *   在文末约 90px 处，浮动钮若压之，则「下一篇」不可点
   *   （浮动钮恒浮于内容之上，故须让之）。
   *
   * 状态**仅于跨阈时变**（同值则 React 不重渲），故滚动中不致频仍重渲。
   */
  const updateTopVisibility = useCallback(() => {
    const container = bodyRef.current;
    if (!container) return;
    const TOP_AT = 400;
    const BOTTOM_AT = 120;
    const remaining = container.scrollHeight - container.scrollTop - container.clientHeight;
    const show = container.scrollTop > TOP_AT && remaining > BOTTOM_AT;
    setShowTop((prev) => (prev === show ? prev : show));
  }, []);

  useEffect(() => {
    const container = bodyRef.current;
    if (!container) return;
    // 初渲即核一次 —— 续读者之位置可在深处（篇目切换之定位），
    // 彼时若不核，则钮须待读者手动一滚方现。
    updateTopVisibility();
    container_add(container, updateTopVisibility);
    return () => container_remove(container, updateTopVisibility);
  }, [doc?.id, updateTopVisibility]);

  // 正文续载则文末之距变，故复核之（否则末段既载而钮仍隐，
  // 须待读者再一滚方现）
  useEffect(() => {
    updateTopVisibility();
  }, [loadedCount, updateTopVisibility]);

  /**
   * 回到顶部：平滑滚回正文之首。
   *
   * 「减弱动态效果」开启时改为瞬至（Apple HIG 之要求：
   * 界面须随人之设定而适应）。
   */
  const scrollToTop = useCallback(() => {
    const container = bodyRef.current;
    if (!container) return;
    const reduce =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    container.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
  }, []);

  // 正文分块：读者下滚近底则续取其块
  // （对照模式两栏同页滚动，近底则简繁两式俱取；繁体模式独取繁体）
  useEffect(() => {
    if (!doc || !bodyRef.current) return;
    const allDone =
      mode === 'tw' ? tw.done : mode === 'side' ? docDone && tw.done : docDone;
    if (allDone) return;
    const container = bodyRef.current;
    const onScroll = () => {
      // 正文末尾距视口底部不足一屏半时预取
      if (
        container.scrollHeight - container.scrollTop - container.clientHeight <
        container.clientHeight * 1.5
      ) {
        if (mode === 'tw') {
          tw.more();
        } else {
          onLoadMore?.();
          if (mode === 'side') tw.more();
        }
      }
    };
    container_add(container, onScroll);
    return () => container_remove(container, onScroll);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    // `onLoadMore` 恒列于依赖 —— 其身份随已载块数而变（`useChunkedDoc`
    // 之 `more` 以 `loaded` 为依赖），闭包须常新。
    /** 曩者 `onLoadMore` 不在依赖之内，闭包遂过期，所取者恒为旧块：
     *  读者每滚动一次即重取同一块而**追加**，正文遂重复
     *  （实测《大智度论》820 段中 630 段为重复 —— 此坑已踩）。 */
    // `tw.more` 亦恒列于依赖（其身份随已载块数而变，闭包须常新，免重取旧块）
  }, [doc?.id, docDone, mode, tw.more, onLoadMore]);

  /**
   * **视口未满则续取其块** —— 否则长篇之首块若短于视口，
   * 则内容不溢出、读者无以滚动，遂无 `scroll` 事件，
   * 而后续之块永不相取，读者所见仅首块那一两行。
   *
   * 实测：《大智度论》之首块仅一行题记（"No. 1509 [cf. No. 223]"），
   * 故此前打开此篇只见此一行，正文不可得（此坑已踩）。
   *
   * 故每次已载段数变化皆须复查：内容不足一屏半则续取一块，
   * 直至填满或全篇既载。
   */
  useEffect(() => {
    if (!doc || !bodyRef.current) return;
    const container = bodyRef.current;
    const fill = () => {
      const done = mode === 'tw' ? tw.done : (docDone ?? false);
      if (done) return;
      // 内容不足一屏半则续取（判准与滚动预取同）
      if (container.scrollHeight - container.clientHeight < container.clientHeight * 1.5) {
        if (mode === 'tw') {
          tw.more();
        } else {
          onLoadMore?.();
          if (mode === 'side') tw.more();
        }
      }
    };
    fill();
    // 依赖 `loadedCount`（已载段数）—— 每装载一批即复查，视口既满则止
  }, [doc?.id, loadedCount, docDone, mode, tw.more, tw.done, onLoadMore]);

  // 选中文本 → 弹出浮层（划线／纠错／批注三钮）
  const onMouseUp = useCallback(() => {
    const sel = window.getSelection();
    const text = sel?.toString().trim() ?? '';
    if (!text || text.length < 2) {
      setSelection(null);
      setPopMode(null);
      return;
    }
    // 定位所在段落
    let paragraph = 0;
    let inSideTw = false;
    const anchor = sel?.anchorNode;
    if (anchor) {
      const node = anchor.nodeType === 3 ? anchor.parentElement : (anchor as HTMLElement);
      const el = node?.closest?.('[data-para]');
      if (el) paragraph = Number(el.getAttribute('data-para') ?? 0);
      // 对照模式之繁体栏只读（批注／划线／纠错皆施于简体栏）
      inSideTw = Boolean(node?.closest?.('[data-side-tw]'));
    }
    if (inSideTw) {
      setSelection(null);
      setPopMode(null);
      return;
    }
    const rect = sel?.getRangeAt(0).getBoundingClientRect();
    setSelection({
      quote: text.slice(0, 500),
      paragraph,
      x: rect ? rect.left + rect.width / 2 : 0,
      y: rect ? rect.top : 0,
    });
    setNoteText('');
    setErrataText('');
    setPopMode(null);
  }, []);

  /** 浮层三钮：择一则开其输入框，再择则收（折叠） */
  const togglePop = useCallback((mode: PopMode) => {
    setPopMode((cur) => (cur === mode ? null : mode));
  }, []);

  /**
   * 复制选中之文字。
   *
   * 剪贴板 API 于非安全源（如鸿蒙 `resource://`）不可用，
   * 故回落 `execCommand('copy')` —— 以临时文本域承载所选。
   * 复制既成，浮层暂显「已复制」而自收。
   *
   * ⚠ **取文须用 `||` 而非 `??`** —— 点浮层之「复制」钮时，
   * 按钮之 `mousedown` 已使正文选区折叠，`getSelection().toString()`
   * 返回**空串**（非 null／undefined），故 `??` 之回落不触发，
   * 而浮层所记之 `selection.quote`（选区建立时之备份）遂被忽略 ——
   * 复制遂为空，无所复制（此坑已踩，勿复）。
   * 故此处以 `||` 令空串亦回落至备份之引文。
   */
  const commitCopy = useCallback(async () => {
    const sel = window.getSelection();
    const text = (sel?.toString() || selection?.quote || '').trim();
    if (!text) return;
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        ok = document.execCommand('copy');
        ta.remove();
      } catch {
        ok = false;
      }
    }
    if (ok) {
      setCopied(true);
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 1600);
    }
  }, [selection]);

  /** 卸载时清复制之计时器 */
  useEffect(
    () => () => {
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
    },
    [],
  );

  const commitAnnotation = useCallback(() => {
    if (!doc || !selection) return;
    onAddAnnotation(doc.id, {
      paragraph: selection.paragraph,
      quote: selection.quote,
      note: noteText.trim(),
      color: 'gold',
    });
    setSelection(null);
    setNoteText('');
    setPopMode(null);
    window.getSelection()?.removeAllRanges();
  }, [doc, selection, noteText, onAddAnnotation]);

  /** 提交纠错：记其引文、段落、纠错之言与唯一随机标识 */
  const commitErrata = useCallback(() => {
    if (!doc || !selection) return;
    const note = errataText.trim();
    if (!note) return;
    onAddErrata(doc.id, {
      id: newErrataId(),
      doc: doc.id,
      title: doc.title,
      paragraph: selection.paragraph,
      quote: selection.quote,
      note,
      createdAt: Date.now(),
    });
    setSelection(null);
    setErrataText('');
    setPopMode(null);
    window.getSelection()?.removeAllRanges();
  }, [doc, selection, errataText, onAddErrata]);

  /**
   * 划线：选中之文字加横线，并记入批注。
   *
   * 横线以字符区间记之（起、讫），故重载后仍能复位 —— 批注虽只存引文，
   * 而同一引文于一段之中或有多处，故以「首次出现」为定，且与段落号并存。
   */
  const commitUnderline = useCallback(() => {
    if (!doc || !selection) return;
    onAddAnnotation(doc.id, {
      paragraph: selection.paragraph,
      quote: selection.quote,
      note: '',
      color: 'gold',
      underline: true,
    });
    setSelection(null);
    setNoteText('');
    setPopMode(null);
    window.getSelection()?.removeAllRanges();
  }, [doc, selection, onAddAnnotation]);

  // 篇目目录（h2/h3）
  //
  // 正文分块装载，故标题未必皆在已载之段落中；此处自**已载之段落**
  // 实时采之（标题随块至而现），故目录随下滚而渐长。
  // 取**当前显示之栏**之段落（繁体模式用繁体篇目，对照模式用简体栏）
  //
  // 注：依赖**段落数组**而非 `doc` 之整体 —— 父组件每渲染皆重建
  // `doc` 之对象（`{ ...head, paragraphs }`），故若依赖 `doc`，
  // 则 `toc` 每渲染皆为新数组，下之 effect 遂每渲染皆发布之，
  // 而发布即触发父组件之 `setState` —— 遂成无限循环
  // （React 报「Maximum update depth exceeded」，此坑已踩）。
  const paras = mode === 'tw' ? tw.paragraphs : doc?.paragraphs;
  /**
   * 卷品目录（两级：h2／h3）。
   *
   * ⚠ **先筛标题、后剥标签** —— 曩者先 `map`（对**全部**已载段落
   * 剥标签）而后 `filter`，故每装一块语料皆重剥全篇之标签：
   * K1257（约 23 万段）全文读完累计 **1.35 亿次** `stripTags`
   * （实测）。今改为单趟循环、**只对标题剥标签**，
   * 代价由「O(段落数)」降为「O(标题数)」。
   */
  const toc = useMemo(() => {
    const out: { i: number; level: number; text: string }[] = [];
    const list = paras ?? [];
    for (let i = 0; i < list.length; i += 1) {
      const p = list[i];
      if (p.level < 2 || p.level > 3) continue;
      const text = stripTags(p.t).trim();
      if (text.length === 0) continue;
      out.push({ i, level: p.level, text });
    }
    return out;
  }, [paras]);

  /**
   * **章节目录**（依古制章节法）
   *
   * 自 CBETA XML 直抽（工具链 `md chapters`），经篇首档（`head.json`）
   * 而来，故含古制之章节名类：序文／品／分（流通分、序分……）／章／
   * 节／卷／跋。
   *
   * **与卷品目录（`toc`）之别** —— 后者自阅读版之标题（h2/h3）派生，
   * 只分两级；本者层级更细，且**逐项锚定正文段落**（`para`），
   * 故点击即滚至其处。
   *
   * ⚠ **繁体模式不另取** —— 繁体篇目（`tw`）无其章节目录，
   * 故繁体／对照模式下仍用卷品目录（勿显空面板）。
   */
  const chapters = useMemo(() => {
    if (mode !== 'zh') return [];
    const list = doc?.chapters ?? [];
    return list.filter((c) => c.text.length > 0);
  }, [doc?.chapters, mode]);

  // 发布目录（父组件置之于标题栏之目录框）
  //
  // 正文分块装载，标题随块至而现，故目录亦随之渐长 —— 故每次变化皆发布之。
  //
  // 然**内容不变则不发布** —— 否则父组件之 `setToc` 每渲染皆得新数组，
  // 而新数组必触发重渲染，遂成无限循环（同上）。
  useEffect(() => {
    onTocChange?.(toc);
  }, [toc, onTocChange]);

  /**
   * 注册「滚动至某段」之函数（父组件响应标题栏目录之点击）。
   *
   * 换篇则注销（免旧篇之函数遗留）。
   */
  useEffect(() => {
    const scrollToPara = (index: number) => {
      parasOf()[index]?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    };
    onScrollToRegister?.(scrollToPara);
    return () => onScrollToRegister?.(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc?.id, mode]);

  /**
   * 篇首标题自适应字号（**不截断**）。
   *
   * 每次量测皆先复位默认字号，再取标题文字之自然宽：若超出吸顶行内
   * 之可用宽（h1 宽减含图标识与间距），按比例缩至 `TITLE_SIZE_MIN` 以上。
   * 文字宽与字号成正比（同字体同文），故一量一算即足，无须迭代。
   *
   * 直接量 DOM 而写回 `style.fontSize`，不经 state —— 字号之变不改
   * 吸顶行宽，无重渲染循环之虞；`ResizeObserver` 监 h1，窗口开合、
   * 换篇、换语言（标题文字变）皆重测。
   */
  useEffect(() => {
    const h1 = titleRef.current;
    const span = titleTextRef.current;
    if (!h1 || !span) return;
    const fit = () => {
      span.style.fontSize = `${TITLE_SIZE_BASE}px`;
      const mark = h1.querySelector<HTMLElement>('.image-mark');
      // 可用宽 = h1 宽 − 含图标识（含其后 10px 之 gap；与 `.reader-title` 之 gap 同步）
      const avail = h1.clientWidth - (mark ? mark.offsetWidth + 10 : 0);
      const natural = span.scrollWidth;
      if (natural > 0 && avail > 0 && natural > avail) {
        span.style.fontSize = `${Math.max(
          TITLE_SIZE_MIN,
          Math.floor((TITLE_SIZE_BASE * avail) / natural),
        )}px`;
      }
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(h1);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc?.id, doc?.title, doc?.imageCount, mode, tw.head?.title]);

  const annotatedParas = useMemo(
    () => new Set(annotations.map((a) => a.paragraph)),
    [annotations],
  );

  /**
   * 阅读进度之百分比（吸顶标题之右侧显示）。
   *
   * 依所读段落之序号与**全篇**段数计；段首为 0%，读毕为 100%。
   *
   * **分母须为全篇之段数**（`paragraphCount`），不可取已载之段数 ——
   * 正文分块装载，`doc.paragraphs.length` 仅为**已载**之段，
   * 取之则分母随装载而变（读者下滚时百分比忽跳），且文末永远不到 100%。
   *
   * **只增不减** —— 取「当前视口位置」与「已记进度」二者之**较大者**，
   * 故读者向上翻阅时，百分比不后退（回翻不失前功）。
   * 已记进度随滚动更新（见 `onProgress`），故向下翻阅时照常递增。
   */
  const totalParas =
    mode === 'tw'
      ? (tw.head?.paragraphCount ?? tw.paragraphs.length)
      : (doc?.paragraphCount ?? doc?.paragraphs.length ?? 0);
  const progressIndex = doc
    ? Math.min(Math.max(readIndex, progress ?? 0), Math.max(totalParas - 1, 0))
    : 0;
  // 文末（已读至末段）即 100% —— 故分母之段序加一。
  const progressPercent =
    totalParas > 0 ? Math.min(100, Math.round(((progressIndex + 1) / totalParas) * 100)) : null;

  /** 划线之引文：段落序号 → 引文串之列 */
  const underlineQuotes = useMemo(() => {
    const map = new Map<number, string[]>();
    for (const a of annotations) {
      if (!a.underline || !a.quote) continue;
      const list = map.get(a.paragraph) ?? [];
      list.push(a.quote);
      map.set(a.paragraph, list);
    }
    return map;
  }, [annotations]);

  /**
   * 施划线于正文。
   *
   * 正文以 `dangerouslySetInnerHTML` 注入，React 不便于其中插节点，
   * 故于渲染后自行遍历文本节点，以引文之字面定位而裹以 <u>。
   * 先复原旧有之 <u>，再重施，免得每次渲染皆多裹一层。
   */
  useEffect(() => {
    const container = bodyRef.current;
    if (!container) return;
    // 复原
    container.querySelectorAll('u[data-underline]').forEach((el) => {
      const parent = el.parentNode;
      if (!parent) return;
      while (el.firstChild) parent.insertBefore(el.firstChild, el);
      parent.removeChild(el);
      parent.normalize();
    });
    if (underlineQuotes.size === 0) return;

    for (const [paraIndex, quotes] of underlineQuotes) {
      const host = container.querySelector<HTMLElement>(`[data-para="${paraIndex}"]`);
      if (!host) continue;
      for (const quote of quotes) {
        wrapOccurrence(host, quote);
      }
    }
  }, [underlineQuotes, doc?.id]);

  /**
   * 渲染一列段落（**组件外之纯函数** —— 故其产出的 React 元素可被
   * `useMemo` 记忆，见下）。
   *
   * @param paras 段落
   * @param annotated 有批注之段号集合（副栏与导出用空集）
   * @param withPara 是否附 data-para 属性与批注装饰 —— 仅**主栏**须之
   *        （定位、批注、划线、进度皆以 data-para 为准；对照模式之繁体栏
   *        只读，不附之，则一切 DOM 查询恒命中主栏）
   */
  const renderParas = useCallback(
    (paras: Paragraph[], annotated: ReadonlySet<number>, withPara: boolean) =>
      paras.map((p, i) => {
        const dp = withPara ? ({ 'data-para': i } as const) : {};
        const ann = withPara && annotated.has(i) ? ' is-annotated' : '';
        if (p.level >= 2 && p.level <= 5) {
          const Tag = (['h2', 'h3', 'h4', 'h5'] as const)[p.level - 2] ?? 'h4';
          return (
            <Tag
              key={i}
              {...dp}
              dangerouslySetInnerHTML={{ __html: p.t }}
            />
          );
        }
        // 列表项与引用块：各作其元素（不可裹于 <p>）
        if (p.li) {
          return (
            <li
              key={i}
              {...dp}
              className={`reader-para reader-li${ann}`}
              dangerouslySetInnerHTML={{ __html: p.t }}
            />
          );
        }
        if (p.quote) {
          return (
            <blockquote
              key={i}
              {...dp}
              className={`reader-para reader-quote${ann}`}
              dangerouslySetInnerHTML={{ __html: p.t }}
            />
          );
        }
        const isImg = p.t.includes('<img');
        return (
          <p
            key={i}
            {...dp}
            className={`reader-para${ann}${isImg ? ' no-indent' : ''}`}
            dangerouslySetInnerHTML={{ __html: p.t }}
          />
        );
      }),
    [],
  );

  /**
   * 正文段落之 React 元素（**记忆化**）。
   *
   * ⚠ **何以须记忆化** —— 滚动停稳时 `readIndex` 变（吸顶栏之百分比），
   * 若正文每次皆重建全部元素，则长文（K1257 约 23 万段）每次重渲
   * 皆须重建十数万之 React 元素：**实测 10 万段之整篇重渲约 0.55 s**
   * （React 18 生产版，无头 Chrome），滚动遂不可畅。
   * 故此处 `useMemo` 之，依赖唯「段落数组身份」与「批注段号集」——
   * 二者不变时，React 见同一元素引用，遂略过正文子树之比对。
   */
  const parasZh = useMemo(
    () => renderParas(doc?.paragraphs ?? [], annotatedParas, true),
    [doc?.paragraphs, annotatedParas, renderParas],
  );
  /** 繁体主栏（繁体模式时为主栏，故附 data-para） */
  const parasTwMain = useMemo(
    () => renderParas(tw.paragraphs, annotatedParas, true),
    [tw.paragraphs, annotatedParas, renderParas],
  );
  /** 繁体副栏（对照模式，只读，故不附 data-para） */
  const parasTwSide = useMemo(
    () => renderParas(tw.paragraphs, EMPTY_PARAS, false),
    [tw.paragraphs, renderParas],
  );
  /** 导出用之屏外纸面（PDF 之渲染源；不施批注装饰） */
  const parasPrint = useMemo(
    () => renderParas(exportDoc?.paragraphs ?? [], EMPTY_PARAS, false),
    [exportDoc?.paragraphs, renderParas],
  );

  if (!doc) {
    return (
      <section className="reader">
        <div className="reader-empty">
          {loading ? (
            <>
              <div className="boot-mark" style={{ width: 44, height: 44, fontSize: 22 }}>
                阅
              </div>
              <div className="reader-empty-text">{t('reader.loading')}</div>
            </>
          ) : error ? (
            <>
              <div className="boot-mark err" style={{ width: 44, height: 44, fontSize: 22 }}>
                阅
              </div>
              <div className="reader-empty-text">{t('reader.loadFailed')}</div>
              <div style={{ fontSize: 12, opacity: 0.7, maxWidth: 420 }}>{error}</div>
              <button type="button" className="chip" onClick={onBack}>
                ← {t('reader.backToToc')}
              </button>
            </>
          ) : (
            <>
              <svg className="reader-empty-enso" viewBox="0 0 80 80" width="86" height="86" aria-hidden="true">
                <circle
                  cx="40"
                  cy="40"
                  r="32"
                  fill="none"
                  stroke="var(--yzj-jade)"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  pathLength="100"
                  strokeDasharray="100 0"
                  opacity="0.6"
                />
              </svg>
              <div className="reader-empty-text">
                {t('reader.emptyLoading')} {t('reader.emptyMotto')}
              </div>
              <div style={{ fontSize: 12, opacity: 0.7 }}>
                {t('reader.emptyHint')}
              </div>
            </>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="reader">
      <div className="reader-body-wrap" ref={bodyRef} onMouseUp={onMouseUp}>
        {/* 篇首：标题吸顶（长者自适应缩小字号，不截断），
            最右为阅读进度（仅数字百分比）与加入书架之钮，紧凑并排 */}
        <header className="reader-sticky" ref={stickyRef}>
          <h1 className="reader-title" ref={titleRef}>
            <span ref={titleTextRef}>{mode === 'tw' ? (tw.head?.title ?? doc.title) : doc.title}</span>
            {doc.imageCount > 0 && <ImageMark count={doc.imageCount} size={18} />}
          </h1>

          <div className="reader-sticky-right">
            {/* 字号钮（A−／A+）—— **置于吸顶栏**，俾长文滚动时
                仍随时可调（此前置于篇首工具条，滚动即随文移出视口，
                读者遂以为「按钮无功能」—— AGC 机器检测即报此：
                「向下滚动 > 下一页 > 检查 A- 和 A+ 部分，A-和A+按钮
                无功能」，HarmonyOS 7.0.0.111／nova 14／API 26）。 */}
            <button
              type="button"
              className="tool-btn reader-size-btn"
              onClick={() => onReaderSize(readerSize - 1)}
              title={t('reader.fontSmaller')}
              aria-label={t('reader.fontSmaller')}
            >
              A−
            </button>
            <button
              type="button"
              className="tool-btn reader-size-btn"
              onClick={() => onReaderSize(readerSize + 1)}
              title={t('reader.fontLarger')}
              aria-label={t('reader.fontLarger')}
            >
              A+
            </button>
            {progressPercent !== null && (
              <span
                className="reader-progress-num mono"
                title={t('reader.progress', {
                  percent: progressPercent,
                  index: progressIndex + 1,
                  total: totalParas,
                })}
              >
                {progressPercent}%
              </span>
            )}
            <button
              type="button"
              className={`reader-bookmark${inShelf ? ' is-active' : ''}`}
              onClick={() => onToggleShelf(doc.id)}
              title={inShelf ? t('reader.removeShelf') : t('reader.addShelf')}
              aria-label={inShelf ? t('reader.removeShelf') : t('reader.addShelf')}
              aria-pressed={inShelf}
            >
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <path
                  d="M3 2.5h10v11l-5-3-5 3z"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          </div>
        </header>

        <article className="reader-paper">
          {/* 篇首余者：题署、meta、工具条 */}
          <div className="reader-info">
            <div className="reader-crumbs">
              <button type="button" className="reader-back" onClick={onBack}>
                ← {sourceLabel ? t('reader.backToSource', { label: sourceLabel }) : t('reader.backToToc')}
              </button>
              {collections.length > 0 && (
                <span>
                  <span style={{ opacity: 0.45 }}> / </span>
                  <span>{collections.slice(0, 3).map((c) => c.name).join(' · ')}</span>
                </span>
              )}
            </div>

            {mode !== 'tw' && doc.titleTrad && (
              <div className="reader-trad">{doc.titleTrad}</div>
            )}

            {doc.byline && (
              <div className="reader-byline">
                <span className="reader-byline-label">{bylineLabelOf(doc, t)}</span>
                <span className="serif">{doc.byline}</span>
                {doc.dynasty && (
                  <span style={{ color: 'var(--yzj-ink-3)', fontSize: 12 }}>{doc.dynasty}</span>
                )}
              </div>
            )}

            {/* **卷首之 meta** —— 依次为 CBETA 之语序：
                藏经（大正藏）· 编号（T0235）· 册次（第 8 册）· 部类（般若部），
                继以卷数与字数。
                ⚠ **标签须与其值相符** —— 曩者「藏经」之标签配的是**编号**
                （T0235）、「藏名」配的是**藏名**（大正藏），标签与值两相错位；
                今正之：「藏经」配藏名，「编号」配编号。 */}
            <div className="reader-meta">
              {doc.canonName && (
                <span>
                  {t('reader.meta.canon')} <b>{doc.canonName}</b>
                </span>
              )}
              {doc.canon && (
                <span>
                  {t('reader.meta.canonNo')} <b>{doc.canon}</b>
                </span>
              )}
              {doc.book && (
                <span>
                  {t('reader.meta.book')} <b>{doc.book}</b>
                </span>
              )}
              {doc.division && (
                <span>
                  {t('reader.meta.division')} <b>{doc.division}</b>
                </span>
              )}
              {doc.juanCount > 0 && (
                <span>
                  {t('reader.meta.juan')} <b>{doc.juanCount}</b>
                </span>
              )}
              {doc.textLength > 0 && (
                <span>
                  {t('reader.meta.chars')} <b>{doc.textLength.toLocaleString('en-US')}</b>
                </span>
              )}
            </div>

            {/* 工具条 —— 字号钮（A−／A+）已移至**吸顶栏**
                （长文滚动时仍随时可调），故此处不重复。 */}
            <div className="reader-toolbar">
              <span className="tool-seg" role="group" aria-label={t('reader.textLang')}>
                <button
                  type="button"
                  className={`tool-text${mode === 'zh' ? ' is-active' : ''}`}
                  onClick={() => pickMode('zh')}
                  title={t('reader.lang.hans')}
                  aria-label={t('reader.lang.hans')}
                  aria-pressed={mode === 'zh'}
                >
                  {t('reader.lang.hansShort')}
                </button>
                <button
                  type="button"
                  className={`tool-text${mode === 'tw' ? ' is-active' : ''}`}
                  onClick={() => pickMode('tw')}
                  title={t('reader.lang.hant')}
                  aria-label={t('reader.lang.hant')}
                  aria-pressed={mode === 'tw'}
                >
                  {t('reader.lang.hantShort')}
                </button>
                <button
                  type="button"
                  className={`tool-text${mode === 'side' ? ' is-active' : ''}`}
                  onClick={() => pickMode('side')}
                  title={mode === 'side' ? t('reader.parallelOff') : t('reader.parallel')}
                  aria-label={mode === 'side' ? t('reader.parallelOff') : t('reader.parallel')}
                  aria-pressed={mode === 'side'}
                >
                  {t('reader.parallelShort')}
                </button>
              </span>
              <span className="tool-sep" />
              <button
                type="button"
                className={`tool-btn${searchOpen ? ' is-active' : ''}`}
                onClick={() => setSearchOpen((s) => !s)}
                disabled={loading}
                title={t('reader.searchInDoc')}
                aria-label={t('reader.searchInDoc')}
              >
                <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
                  <circle
                    cx="7"
                    cy="7"
                    r="4.3"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.4"
                  />
                  <path
                    d="M10.5 10.5L14 14"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.4"
                    strokeLinecap="round"
                  />
                </svg>
              </button>
              <button
                type="button"
                className={`tool-btn${inShelf ? ' is-active' : ''}`}
                onClick={() => onToggleShelf(doc.id)}
                title={inShelf ? t('reader.removeShelf') : t('reader.addShelf')}
                aria-label={inShelf ? t('reader.removeShelf') : t('reader.addShelf')}
              >
                <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
                  <path
                    d="M3 2.5h10v11l-5-3-5 3z"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.4"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
              <button
                type="button"
                className={`tool-btn${showNotes ? ' is-active' : ''}`}
                onClick={() => setShowNotes((s) => !s)}
                title={t('titlebar.notes')}
                aria-label={t('titlebar.notes')}
              >
                <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
                  <path
                    d="M13 9.5A1.5 1.5 0 0 1 11.5 11H7l-3.2 3v-3H4.5A1.5 1.5 0 0 1 3 9.5v-6A1.5 1.5 0 0 1 4.5 2h7A1.5 1.5 0 0 1 13 3.5z"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.4"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
              <button
                type="button"
                className="tool-btn"
                onClick={() => void getReaderPlatform().toggle()}
                title={t('reader.fullscreen')}
                aria-label={t('reader.fullscreen')}
              >
                <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
                  <path
                    d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
              <button
                type="button"
                className="tool-btn"
                onClick={() => void handleExport()}
                disabled={!!exportDoc}
                title={t('reader.exportPdfTitle')}
                aria-label={t('reader.exportPdf')}
              >
                <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
                  <path
                    d="M8 2v7M5 6.5L8 9.5 11 6.5M3 11.5v2h10v-2"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
              {/* 分享本篇：正文首屏截图 + 二维码 + 网址（下载钮之后） */}
              <button
                type="button"
                className="tool-btn"
                onClick={() => void handleShare()}
                disabled={shareBusy}
                title={t('reader.shareTitle')}
                aria-label={t('reader.share')}
              >
                <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
                  <path
                    d="M8 10V2.5M5.5 5L8 2.5 10.5 5M3.5 8v5h9V8"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </button>

              {/* 正文内搜索面板：贴工具条下缘、靠右，z-index 高于正文 */}
              {searchOpen && (
                <div
                  className="doc-search"
                  role="search"
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') closeSearch();
                  }}
                >
                  <div className="doc-search-row">
                    <input
                      className="doc-search-input"
                      value={searchText}
                      onChange={(e) => setSearchText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          stepSearch(e.shiftKey ? -1 : 1);
                        }
                      }}
                      placeholder={t('reader.docSearch')}
                      autoFocus
                      aria-label={t('reader.docSearch')}
                    />
                    <button
                      type="button"
                      className="doc-search-close"
                      onClick={closeSearch}
                      title={t('reader.closeSearch')}
                      aria-label={t('reader.closeSearch')}
                    >
                      <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
                        <path
                          d="M4 4l8 8M12 4l-8 8"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.4"
                          strokeLinecap="round"
                        />
                      </svg>
                    </button>
                  </div>
                  <div className="doc-search-row">
                    <span className="doc-search-count mono">
                      {searchBusy
                        ? t('reader.loading')
                        : searchHits.length === 0
                          ? '0/0'
                          : `${searchIdx + 1}/${searchHits.length}`}
                    </span>
                    <button
                      type="button"
                      className="tool-btn doc-search-nav"
                      onClick={() => stepSearch(-1)}
                      disabled={searchHits.length === 0}
                      title={t('reader.prevMatch')}
                      aria-label={t('reader.prevMatch')}
                    >
                      <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
                        <path
                          d="M4 10l4-4 4 4"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.4"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </button>
                    <button
                      type="button"
                      className="tool-btn doc-search-nav"
                      onClick={() => stepSearch(1)}
                      disabled={searchHits.length === 0}
                      title={t('reader.nextMatch')}
                      aria-label={t('reader.nextMatch')}
                    >
                      <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
                        <path
                          d="M4 6l4 4 4-4"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.4"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </button>
                  </div>
                </div>
              )}

              <span className="tool-spacer" />

              {chapters.length > 0 && (
                <details className="toc-menu">
                  <summary className="toc-summary">
                    {t('reader.tocItems')}
                    <span className="mono" style={{ fontSize: 10, opacity: 0.7 }}>
                      {chapters.length}
                    </span>
                  </summary>
                  <div className="toc-panel">
                    {chapters.map((c, k) => (
                      <button
                        key={`${c.para}-${k}`}
                        type="button"
                        className={`toc-item toc-chapter is-level${Math.min(c.level, 5)}${
                          c.kind ? ` is-kind-${c.kind}` : ''
                        }`}
                        disabled={c.para < 0}
                        title={c.kind ? `${c.kind}　${c.text}` : c.text}
                        onClick={() => {
                          if (c.para < 0) return;
                          const el = parasOf()[c.para];
                          if (el) {
                            el.scrollIntoView({ block: 'start', behavior: 'smooth' });
                            return;
                          }
                          // **目标段落尚未装载** —— 正文分块装载，
                          // 远之段落随下滚方至。今无元素可滚，
                          // 故先滚至**文末附近**以触发续取，
                          // 待其载毕再滚至其处。
                          scrollToPendingChapter(c.para);
                        }}
                      >
                        {c.kind && <span className="toc-kind">{c.kind}</span>}
                        <span className="toc-text">{c.text}</span>
                      </button>
                    ))}
                  </div>
                </details>
              )}

              {chapters.length === 0 && toc.length > 0 && (
                <details className="toc-menu">
                  <summary className="toc-summary">
                    {t('reader.tocItems')}
                    <span className="mono" style={{ fontSize: 10, opacity: 0.7 }}>
                      {toc.length}
                    </span>
                  </summary>
                  <div className="toc-panel">
                    {toc.map((t) => (
                      <button
                        key={t.i}
                        type="button"
                        className={`toc-item${t.level === 3 ? ' is-level3' : ''}`}
                        onClick={() => {
                          parasOf()[t.i]?.scrollIntoView({ block: 'start', behavior: 'smooth' });
                        }}
                      >
                        {t.text}
                      </button>
                    ))}
                  </div>
                </details>
              )}
            </div>
          </div>

          {/* 正文：繁简对照时等分为两列（简体左、繁体右），余为单列 */}
          {mode === 'side' ? (
            <div className="reader-cols">
              <div className="reader-col reader-col-zh">
                <div className="reader-col-cap mono">{t('reader.lang.hans')}</div>
                <div className="prose-zen">{parasZh}</div>
              </div>
              <div className="reader-col reader-col-tw" data-side-tw="1">
                <div className="reader-col-cap mono">{t('reader.lang.hant')}</div>
                <div className="prose-zen">
                  {tw.error ? (
                    <div className="reader-col-note">
                      {t('reader.traditionalFailed', { error: tw.error })}
                    </div>
                  ) : tw.paragraphs.length === 0 ? (
                    <div className="reader-col-note">{t('reader.traditionalLoading')}</div>
                  ) : (
                    parasTwSide
                  )}
                </div>
              </div>
            </div>
          ) : mode === 'tw' ? (
            <div className="prose-zen">
              {tw.error ? (
                <div className="reader-col-note">
                  {t('reader.traditionalFailed', { error: tw.error })}
                </div>
              ) : tw.paragraphs.length === 0 ? (
                <div className="reader-col-note">{t('reader.traditionalLoading')}</div>
              ) : (
                parasTwMain
              )}
            </div>
          ) : (
            <div className="prose-zen">{parasZh}</div>
          )}
        </article>

        {/* 批注 */}
        {showNotes && (
          <div className="reader-foot">
            <div className="sidebar-group-title" style={{ padding: '0 0 8px' }}>
              {t('reader.notesHeading', { n: annotations.length })}
            </div>
            {annotations.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--yzj-ink-3)', padding: '6px 2px' }}>
                {t('reader.notesHint')}
              </div>
            ) : (
              <div className="annotation-list">
                {annotations.map((a, i) => (
                  <div key={i} className="annotation-item">
                    <div className="annotation-quote">
                      <div className={a.underline ? 'annotation-text is-underlined' : 'annotation-text'}>
                        「{a.quote}」
                      </div>
                      {a.underline && (
                        <div className="annotation-tag">{t('reader.underline')}</div>
                      )}
                      {a.note && <div className="annotation-note">{a.note}</div>}
                      <div style={{ marginTop: 5, fontSize: 10.5, opacity: 0.6 }} className="mono">
                        {t('reader.paragraphNo', { n: a.paragraph + 1 })}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="annotation-del"
                      onClick={() => onRemoveAnnotation(doc.id, i)}
                      title={t('panel.notes.delete')}
                      aria-label={t('panel.notes.delete')}
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 篇末导航 */}
        <div className="reader-foot">
          <div className="reader-nav">
            {prev ? (
              <button
                type="button"
                className="reader-nav-item"
                onClick={() => onOpenDoc(prev.id)}
              >
                <span className="reader-nav-label">{t('reader.prevDoc')}</span>
                <span className="reader-nav-title">{prev.title}</span>
              </button>
            ) : (
              <span />
            )}
            {next ? (
              <button
                type="button"
                className="reader-nav-item is-next"
                onClick={() => onOpenDoc(next.id)}
              >
                <span className="reader-nav-label">{t('reader.nextDoc')}</span>
                <span className="reader-nav-title">{next.title}</span>
              </button>
            ) : (
              <span />
            )}
          </div>
        </div>
      </div>

      {/* 「回到顶部」：右侧浮动固定钮 ——
          正文滚动逾 400px 则现，旋回顶部则隐（淡入淡出，不占布局，
          故不碍正文；绝对定位，故随阅读区之内侧贴边）。
          隐藏时既不可点（`pointer-events: none`），亦不可聚焦
          （`tabIndex={-1}`）且为读屏所隐（`aria-hidden`）。 */}
      <button
        type="button"
        className={`reader-top-btn${showTop ? ' is-visible' : ''}`}
        onClick={(e) => {
          scrollToTop();
          // 点毕即去焦 —— 否则焦点留于钮上，空格键将再触发此钮
          // （而非向下翻一屏；见 `space-paging.ts`：钮上有焦点则放行空格）
          e.currentTarget.blur();
        }}
        title={t('reader.backToTop')}
        aria-label={t('reader.backToTop')}
        aria-hidden={showTop ? undefined : true}
        tabIndex={showTop ? 0 : -1}
      >
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
          <path
            d="M8 13.5V3M4.2 6.8L8 3l3.8 3.8"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {/* 选中文本浮层：竖排四钮（复制／划线／纠错／批注），分割线而下按需开输入框 */}
      {selection && (
        <div
          className="sel-pop"
          style={{
            left: Math.max(12, Math.min(selection.x - 120, window.innerWidth - 260)),
            top: Math.max(12, selection.y - 92),
          }}
        >
          <div className="sel-pop-tools">
            <button
              type="button"
              className={`sel-pop-tool${copied ? ' is-active' : ''}`}
              onClick={() => void commitCopy()}
              title={t('reader.copySelection')}
            >
              <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true">
                <rect
                  x="6.5"
                  y="6.5"
                  width="9.5"
                  height="10"
                  rx="1.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                />
                <path
                  d="M13.5 6.5v-2A1.5 1.5 0 0 0 12 3H5.5A1.5 1.5 0 0 0 4 4.5V12a1.5 1.5 0 0 0 1.5 1.5h2"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </svg>
              {copied ? t('reader.copied') : t('reader.copy')}
            </button>
            <button
              type="button"
              className={`sel-pop-tool${popMode === 'underline' ? ' is-active' : ''}`}
              onClick={() => togglePop('underline')}
              title={t('reader.markUnderline')}
            >
              <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true">
                <path
                  d="M4 14.5h12M6 12.5L8.4 5h3.2L14 12.5M6.9 9.5h6.2"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              {t('reader.underline')}
            </button>
            <button
              type="button"
              className={`sel-pop-tool${popMode === 'errata' ? ' is-active' : ''}`}
              onClick={() => togglePop('errata')}
              title={t('reader.errata')}
            >
              <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true">
                <path
                  d="M4 14.5h12M6.5 12.5l1.2-8 4.6 8 1.2-8"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              {t('panel.errata.title')}
            </button>
            <button
              type="button"
              className={`sel-pop-tool${popMode === 'note' ? ' is-active' : ''}`}
              onClick={() => togglePop('note')}
              title={t('reader.noteOnText')}
            >
              <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true">
                <path
                  d="M16 11.5A1.5 1.5 0 0 1 14.5 13H8l-3.5 3.5v-3.5H5.5A1.5 1.5 0 0 1 4 11.5v-7A1.5 1.5 0 0 1 5.5 3h9A1.5 1.5 0 0 1 16 4.5z"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinejoin="round"
                />
              </svg>
              {t('panel.notes.title')}
            </button>
          </div>

          {/* 分割线 */}
          {popMode && <div className="sel-pop-divider" />}

          {/* 批注之输入框 */}
          {popMode === 'note' && (
            <>
              <textarea
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                placeholder={t('reader.notePlaceholder')}
                autoFocus
              />
              <button
                type="button"
                onClick={commitAnnotation}
                className="sel-pop-save"
              >
                {t('reader.save')}
              </button>
            </>
          )}

          {/* 纠错之输入框 */}
          {popMode === 'errata' && (
            <>
              <textarea
                value={errataText}
                onChange={(e) => setErrataText(e.target.value)}
                placeholder={t('reader.errataPlaceholder')}
                autoFocus
              />
              <button
                type="button"
                onClick={commitErrata}
                className="sel-pop-save"
              >
                {t('reader.submitErrata')}
              </button>
            </>
          )}

          {popMode === 'underline' && (
            <button
              type="button"
              onClick={commitUnderline}
              className="sel-pop-save"
            >
              {t('reader.addUnderline')}
            </button>
          )}
        </div>
      )}

      {/* 导出渲染源：仅于导出（PDF）时渲染 —— 屏外定位（真实布局），
          供 html2canvas 取样；取全文（非分块所载），篇末附版权声明。
          ⚠ 取样时（`onclone`）挪入视口，俾各 WebView 皆能取到；
          原页面则始终屏外，读者不可见。 */}
      {exportDoc && (
        <div className="print-sheet" ref={printSheetRef}>
          <header className="print-head">
            <h1 className="print-title">{exportDoc.title}</h1>
            {exportDoc.byline && (
              <div className="print-byline">
                <span>{exportDoc.bylineLabel}：</span>
                <span className="serif">{exportDoc.byline}</span>
                {exportDoc.dynasty && <span className="print-dynasty">{exportDoc.dynasty}</span>}
              </div>
            )}
            {/* **来源** —— 何种藏经、藏之第几册、其编号与部类，
                俾读者据以覆核原典（导出之要，亦古籍之例）。
                繁体模式亦然（繁体语料之藏经信息已入语料包，
                曩者其键名为繁体而构建器只认简体，遂尽皆落空）。 */}
            {(exportDoc.canonName ||
              exportDoc.canon ||
              exportDoc.division ||
              exportDoc.book ||
              exportDoc.juanCount > 0) && (
              <div className="print-meta">
                {/* 标签自带冒号，故不与项目同以「·」连缀 */}
                <span className="print-source-label">{t('reader.export.source')}</span>
                {[
                  exportDoc.canonName,
                  exportDoc.canon,
                  exportDoc.division,
                  exportDoc.book,
                  exportDoc.juanCount > 0 ? t('unit.juan', { n: exportDoc.juanCount }) : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            )}
          </header>

          <div className="print-body">{parasPrint}</div>

          <footer className="print-copyright">
            {exportCopyright.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </footer>
        </div>
      )}
    </section>
  );
}

/**
 * 去掉 HTML 标签，仅留文字。
 *
 * ⚠ **此处不再另写一份** —— 共享层 `lib/export.ts` 之 `stripTags`
 * 乃**唯一实现**（与 Rust 侧 `export.rs` 逐字同，为跨端金标准）。
 * 曩者此处另存一份简化者（不换行、不还原 `&#39;`），致同一段经文
 * 在「目录／正文内搜索／导出／桌面检索」有四种纯文本形态，
 * 读者所见互不相符 —— 故删之，统一取共享层者。
 * （引入于 `import { stripTags } from '../lib/export.ts'`。）
 */

/**
 * 于宿主元素中，将首次出现之指定文字裹以 <u>（划线）。
 *
 * 正文段落中夹有 <img> 等元素，故文字散于多个文本节点，
 * 须跨节点拼接后再定位。取「首次出现」为定 —— 同一引文于一段之中
 * 或有多处，而批注仅存段落号与引文，无从细分，故取其一以与批注相应。
 */
function wrapOccurrence(host: HTMLElement, quote: string): void {
  if (!quote) return;

  // 收集文本节点（跳过已加线者，免得重复嵌套）
  const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => {
      const p = node.parentElement;
      if (!p) return NodeFilter.FILTER_REJECT;
      if (p.closest('u[data-underline]')) return NodeFilter.FILTER_REJECT;
      if (!node.nodeValue) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const nodes: Text[] = [];
  let full = '';
  let n: Node | null;
  while ((n = walker.nextNode())) {
    const t = n as Text;
    nodes.push(t);
    full += t.nodeValue ?? '';
  }

  const at = full.indexOf(quote);
  if (at < 0) return;
  const end = at + quote.length;

  // 逐节点切分，定位起讫所在之节点与偏移
  let pos = 0;
  let startNode: Text | null = null;
  let startOff = 0;
  let endNode: Text | null = null;
  let endOff = 0;
  for (const t of nodes) {
    const len = (t.nodeValue ?? '').length;
    if (startNode === null && pos + len > at) {
      startNode = t;
      startOff = at - pos;
    }
    if (pos + len >= end && endNode === null) {
      endNode = t;
      endOff = end - pos;
      break;
    }
    pos += len;
  }
  if (!startNode || !endNode) return;

  // 起点切分：起前之字留在原节点，起后之字另立节点
  const startText = startNode.nodeValue ?? '';
  const startParent = startNode.parentNode;
  if (!startParent) return;

  const before = startText.slice(0, startOff);
  const mid = startText.slice(startOff);
  const range = document.createRange();

  // 中间节点：完全落在区间内者整体移入 <u>
  const u = document.createElement('u');
  u.setAttribute('data-underline', '1');
  u.style.textDecorationColor = 'var(--yzj-gold)';
  u.style.textDecorationThickness = '2px';
  u.style.textUnderlineOffset = '3px';

  if (startNode === endNode) {
    // 起讫同一节点
    const after = mid.slice(quote.length);
    startNode.nodeValue = before;
    u.appendChild(document.createTextNode(mid.slice(0, quote.length)));
    range.setStart(u.firstChild as Text, 0);
    range.setEnd(u.firstChild as Text, quote.length);
    startParent.insertBefore(u, startNode.nextSibling);
    if (after) {
      const afterNode = document.createTextNode(after);
      u.parentNode?.insertBefore(afterNode, u.nextSibling);
    }
  } else {
    // 起讫跨节点
    const endText = endNode.nodeValue ?? '';
    const endParent = endNode.parentNode;
    if (!endParent) return;
    const after = endText.slice(endOff);

    startNode.nodeValue = before;
    u.appendChild(document.createTextNode(mid));
    startParent.insertBefore(u, startNode.nextSibling);

    // 中间诸节点移入 <u>
    let moving = startNode.nextSibling;
    while (moving && moving !== endNode) {
      const next = moving.nextSibling;
      u.appendChild(moving);
      moving = next;
    }
    // 末节点：取其区间内之字，余者归还原处
    endNode.nodeValue = endText.slice(0, endOff);
    u.appendChild(endNode);
    if (after) {
      const afterNode = document.createTextNode(after);
      u.parentNode?.insertBefore(afterNode, u.nextSibling);
    }
  }
}

/**
 * 于宿主元素中，将指定文字之**全部**出现裹以 <mark class="search-hit">（正文内搜索）。
 *
 * 与 `wrapOccurrence`（划线用、取首次出现）同技法而独立：正文段落中夹有
 * <img> 等元素，文字散于多个文本节点，须跨节点拼接后再定位。此函先收全部
 * 出现之偏移，再自末向前逐一处切节点而裹 —— 自后处理，前向出现之偏移不致
 * 为后向切分所移位。返按文档序排列之 mark 列表。
 */
function wrapAllSearchHits(host: HTMLElement, query: string): HTMLElement[] {
  if (!query) return [];

  const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => {
      const p = node.parentElement;
      if (!p) return NodeFilter.FILTER_REJECT;
      if (p.closest('mark.search-hit')) return NodeFilter.FILTER_REJECT;
      if (!node.nodeValue) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  let full = '';
  let n: Node | null;
  while ((n = walker.nextNode())) {
    full += (n as Text).nodeValue ?? '';
  }

  // 全部出现之偏移（文档序、不重叠）
  const at: number[] = [];
  let from = 0;
  for (;;) {
    const i = full.indexOf(query, from);
    if (i < 0) break;
    at.push(i);
    from = i + query.length;
    if (at.length >= 10000) break; // 安全上限
  }

  const out: HTMLElement[] = [];
  for (let k = at.length - 1; k >= 0; k -= 1) {
    const mark = wrapRangeMark(host, at[k], at[k] + query.length);
    if (mark) out.unshift(mark);
  }
  return out;
}

/**
 * 将宿主元素全文之区间 [start, end) 裹以 <mark class="search-hit">。
 *
 * `wrapOccurrence` 切节点技法之推广：切起讫所在之文本节点，完全落于区间
 * 之中间诸节点整体移入 mark。偏移以**已含**之 `mark.search-hit` 除外之
 * 全文为基准（`wrapAllSearchHits` 自末向前处理，故前向出现之偏移恒准）。
 */
function wrapRangeMark(host: HTMLElement, start: number, end: number): HTMLElement | null {
  const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => {
      const p = node.parentElement;
      if (!p) return NodeFilter.FILTER_REJECT;
      if (p.closest('mark.search-hit')) return NodeFilter.FILTER_REJECT;
      if (!node.nodeValue) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  // 逐节点切分，定位起讫所在之节点与偏移
  let pos = 0;
  let startNode: Text | null = null;
  let startOff = 0;
  let endNode: Text | null = null;
  let endOff = 0;
  let n: Node | null;
  while ((n = walker.nextNode())) {
    const t = n as Text;
    const len = (t.nodeValue ?? '').length;
    if (startNode === null && pos + len > start) {
      startNode = t;
      startOff = start - pos;
    }
    if (pos + len >= end && endNode === null) {
      endNode = t;
      endOff = end - pos;
      break;
    }
    pos += len;
  }
  if (!startNode || !endNode) return null;

  const mark = document.createElement('mark');
  mark.className = 'search-hit';

  const startText = startNode.nodeValue ?? '';
  const startParent = startNode.parentNode;
  if (!startParent) return null;

  const before = startText.slice(0, startOff);
  const mid = startText.slice(startOff);

  if (startNode === endNode) {
    // 起讫同一节点
    const after = mid.slice(end - start);
    startNode.nodeValue = before;
    mark.appendChild(document.createTextNode(mid.slice(0, end - start)));
    startParent.insertBefore(mark, startNode.nextSibling);
    if (after) startParent.insertBefore(document.createTextNode(after), mark.nextSibling);
  } else {
    // 起讫跨节点
    const endText = endNode.nodeValue ?? '';
    const after = endText.slice(endOff);

    startNode.nodeValue = before;
    mark.appendChild(document.createTextNode(mid));
    startParent.insertBefore(mark, startNode.nextSibling);

    // 中间诸节点移入 <mark> —— 自 mark 之下一兄弟起（startNode.nextSibling
    // 插入后即 mark 本身，自之而取则 appendChild 自身，必抛 HierarchyRequestError）
    let moving = mark.nextSibling;
    while (moving && moving !== endNode) {
      const next = moving.nextSibling;
      mark.appendChild(moving);
      moving = next;
    }
    // 末节点：取其区间内之字，余者归还原处
    endNode.nodeValue = endText.slice(0, endOff);
    mark.appendChild(endNode);
    if (after) mark.parentNode?.insertBefore(document.createTextNode(after), mark.nextSibling);
  }
  return mark;
}

function container_add(el: HTMLElement | null, fn: () => void) {
  el?.addEventListener('scroll', fn, { passive: true });
}
function container_remove(el: HTMLElement | null, fn: () => void) {
  el?.removeEventListener('scroll', fn);
}

/**
 * 某段落元素之段序（自其 `data-para` 属性取；无则取其位次）。
 *
 * 段序乃**全篇**之序号（非其于已载段落中之位次）——
 * 正文分块装载，故已载者恒为全篇之首若干段，位次与段序恒同；
 * 然取属性为更稳（纵未来装载策略变，段序亦不乱）。
 */
function paraIndexOf(el: HTMLElement, fallback: number): number {
  const attr = el.getAttribute('data-para');
  if (attr === null) return fallback;
  const n = Number(attr);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * 取视口顶部所在之段落序号（**二分查找**）。
 *
 * 段落之 Y 坐标随其序单调增，故其界可二分 —— 线性扫描之代价为
 * O(段序)：长篇至二十三万余段时，读者每滚动停稳一次皆须量二十余万次
 * `getBoundingClientRect`（实测约 343ms 之冻结），滚动遂不可畅
 * （此坑已踩）。二分则恒为 O(log n)，约十八次。
 *
 * @param els 已载之段落元素（文档序）
 * @param top 视口顶部之 Y（视口坐标系；与元素之 `getBoundingClientRect`
 *             同系，故可直接比较）
 * @returns 段序（`data-para` 之值）
 */
function findParaAtTop(els: NodeListOf<HTMLElement>, top: number): number {
  const n = els.length;
  if (n === 0) return 0;
  // 寻「首个其顶在 `top` 之下者」—— 其前者即视口顶部所在之段
  let lo = 0;
  let hi = n;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (els[mid].getBoundingClientRect().top <= top) lo = mid + 1;
    else hi = mid;
  }
  const i = Math.max(0, lo - 1);
  return paraIndexOf(els[i], i);
}


// ── 导出 PDF（html2canvas + jsPDF 即时渲染）────────────────────
//
// A4 纵向之几何（@96dpi）：宽 794px、高 1123px；
// 上下各留约 60px 边距，每页内容高 1003px。

const A4_WIDTH = 794;
const A4_HEIGHT = 1123;
const A4_MARGIN = 60;

/**
 * 取样倍率 —— `html2canvas` 之 `scale`。
 *
 * 2 倍者，文字边缘平滑（1 倍则笔画锯齿明显，PDF 观感粗糙）。
 * 切点之坐标换算亦依此倍率（故此处为具名常量，
 * 免取样倍率与切点换算各存一份而相左 —— 此前即如此）。
 */
const RENDER_SCALE = 2;

/**
 * 将渲染源内之配图改写为 dataURL 并待其加载毕。
 *
 * 桌面端配图源为 `asset://` 协议，与页面跨源 —— 跨源图会污染画布
 * （`toDataURL` 受限而画布不可用），故经 fetch → blob → dataURL
 * 改写为同源。移动端配图源同源，同法无害，两端代码保持同构。
 * 超时 3 秒放行，免个别图挂起整个导出。
 *
 * ⚠ **取不到者即移除之** —— 桌面端 `fetch('asset://…')` **不被支持**
 * （Chromium 之 fetch 不受理自定义 scheme），故必失败；此时若仍留
 * 原 `asset://` 之 src，则：
 * ① html2canvas 取样时该图**跨源**，画布遂被污染，
 *    `canvas.toDataURL()` 抛 `SecurityError` —— **整个导出失败**；
 * ② 且 html2canvas 或**永远等不到**该图之 `load`/`error`，
 *    导出遂**卡住不动**。
 * 故失败者**移除该图**（PDF 中缺此图，胜过导出不成），
 * 并以空白位代之，不使版式塌陷。
 */
async function prepareSheetImages(sheet: HTMLElement): Promise<void> {
  const imgs = Array.from(sheet.querySelectorAll('img'));
  const ready = imgs.map(async (img) => {
    const src = img.currentSrc || img.src;
    let dataUrl: string | null = null;
    if (src && !src.startsWith('data:')) {
      try {
        const res = await fetch(src);
        if (res.ok) {
          const blob = await res.blob();
          dataUrl = await new Promise<string | null>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as string);
            reader.onerror = () => resolve(null);
            reader.readAsDataURL(blob);
          });
        }
      } catch {
        // fetch 失败（如 `asset://` 之 scheme 不被支持）→ 改由主进程读
      }
      if (!dataUrl) {
        // ⚠ **桌面端之 `asset://` 取不到**（自定义 scheme 不受 fetch
        // 支持）—— 故经主进程读其字节（`readAssetBytes`），转 dataURL。
        // 移动端之实现回 null（同源，fetch 已足）。
        try {
          const bytes = await getReaderPlatform().readAssetBytes(src);
          if (bytes && bytes.length > 0) {
            dataUrl = bytesToDataUrl(bytes);
          }
        } catch {
          // 取不到则移除该图（见下）
        }
      }
    }
    if (dataUrl) {
      img.src = dataUrl;
    } else {
      // 取不到者：移除之，俾画布免于跨源污染、html2canvas 免于候其加载
      img.remove();
      return;
    }
    if (!img.complete) {
      await new Promise<void>((resolve) => {
        img.onload = () => resolve();
        img.onerror = () => resolve();
      });
    }
  });
  await Promise.race([
    Promise.all(ready),
    new Promise<void>((resolve) => setTimeout(resolve, 3000)),
  ]);
}

/** 字节数组 → dataURL（**嗅探其 MIME**，俾浏览器确能解码） */
function bytesToDataUrl(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000; // 每次 32 KB（避大文件之调用栈溢出）
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  // 语料配图多为 GIF（CBETA 之图皆 GIF），亦有 PNG/JPEG —— 故嗅探魔数
  const mime = sniffImageMime(bytes);
  return `data:${mime};base64,${btoa(binary)}`;
}

/** 嗅探图像之 MIME（依魔数）—— 未知者作 PNG */
function sniffImageMime(bytes: Uint8Array): string {
  if (bytes.length >= 3 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    return 'image/gif'; // "GIF"
  }
  if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50) {
    return 'image/png'; // "\x89PNG"
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    return 'image/jpeg';
  }
  return 'image/png';
}

/**
 * 画布上果有墨否 —— **抽样检之**（不逐像素遍历全幅，恐其慢）。
 *
 * 取「左上 400×400」与「中部一列」两块皆为白，则判为空。
 * 文字必落于左上（标题）与正文，故此二处足以判别。
 *
 * @param canvas 取样所得之画布
 * @returns 果有非白像素则 true
 */
async function canvasHasInk(canvas: HTMLCanvasElement): Promise<boolean> {
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  const regions: [number, number, number, number][] = [
    [0, 0, Math.min(400, canvas.width), Math.min(400, canvas.height)],
    [
      0,
      Math.floor(canvas.height / 2),
      Math.min(400, canvas.width),
      Math.min(400, canvas.height - Math.floor(canvas.height / 2)),
    ],
  ];
  for (const [x, y, w, h] of regions) {
    if (w <= 0 || h <= 0) continue;
    const data = ctx.getImageData(x, y, w, h).data;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] < 245 || data[i + 1] < 245 || data[i + 2] < 245) return true;
    }
  }
  return false;
}

/**
 * 自整幅画布自上而下切 A4 页。
 *
 * 画布按 2 倍取样（`html2canvas` 之 `scale: 2`），故页高为
 * `A4_HEIGHT * 2` 设备像素、页内边距为 `A4_MARGIN * 2`；
 * 每页将一片内容绘入临时画布（上缘留页边距），余处填白
 * —— 末页不足亦满版，留白即尾边距。各页输出 JPEG dataURL。
 *
 * **切点择行** —— `cutPoints` 给出「可断之处」之设备像素 y 坐标
 * （即各段之间之空隙，见 `collectCutPoints`），
 * 切页时退至最近之可断处，**不使一行文字被切成两半**
 * （一行割裂则阅读极不便 —— 此坑已踩，故今按行断页）。
 */
/**
 * **二分查找之下界** —— 返回首个 `>= x` 之元素之下标（无则返数组长）。
 *
 * `arr` 须已升序排序。
 */
function lowerBound(arr: number[], x: number): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function sliceToA4Pages(canvas: HTMLCanvasElement, cutPoints: number[] = []): string[] {
  const scale = canvas.width / A4_WIDTH;
  const pageH = Math.round(A4_HEIGHT * scale);
  const marginH = Math.round(A4_MARGIN * scale);
  const contentH = pageH - marginH * 2;
  const out: string[] = [];

  /**
   * 自 `from` 起，求下一页之切点（设备像素）。
   *
   * 就近退至可断处；无可断处者（如整篇仅一段）则仍按定高切
   * （此时必为超长之一段，割裂无从避免）。
   */
  /**
   * 自 `from` 起，求下一页之切点（设备像素）。
   *
   * ⚠ **二分查找，勿线性扫描** —— 曩者逐一遍历 `cutPoints`，
   * 而页数亦与切点数同阶（长篇至二十三万余段者，切点亦二十余万），
   * 故整体 **O(页数 × 切点数) = O(n²)** —— 长篇导出 PDF 时
   * 遂耗时以小时计。今以二分：切点已排序（`collectCutPoints` 排之），
   * 故「不超过 `limit` 之最末一个」可二分求得（O(log n)），
   * 「大于 `from` 之第一个」亦然。
   */
  const nextCut = (from: number): number => {
    const limit = from + contentH;
    if (limit >= canvas.height) return canvas.height;
    if (cutPoints.length === 0) return limit;

    // 「大于 `from` 之第一个切点」之下界
    const lo = lowerBound(cutPoints, from);
    if (lo >= cutPoints.length || cutPoints[lo] > limit) {
      // 本页之内无可断处：取 `limit` 之后最近之可断处（若在合理范围内）
      const far = lowerBound(cutPoints, limit + contentH * 0.35);
      if (far < cutPoints.length && cutPoints[far] > from) return cutPoints[far];
      return limit;
    }
    // 「不超过 `limit` 之最末一个切点」—— 在 [lo, limit] 区间内取右界
    const hi = lowerBound(cutPoints, limit + 1) - 1;
    const best = cutPoints[hi];
    return best > from ? best : limit;
  };

  let y = 0;
  while (y < canvas.height) {
    const cut = nextCut(y);
    const sliceH = Math.min(cut - y, canvas.height - y);
    const page = document.createElement('canvas');
    page.width = canvas.width;
    page.height = pageH;
    const ctx = page.getContext('2d');
    if (!ctx) throw new Error(tText('reader.pdfCanvasFailed'));
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, page.width, pageH);
    ctx.drawImage(canvas, 0, y, canvas.width, sliceH, 0, marginH, canvas.width, sliceH);
    out.push(page.toDataURL('image/jpeg', 0.92));
    y = cut;
    if (sliceH <= 0) break; // 防呆（勿成死循环）
  }
  return out;
}

/**
 * 题署标签之显示 —— **界面者取 i18n，导出者取语料之值**。
 *
 * ⚠ **为何界面须取 i18n** —— 语料之 `bylineLabel` 为**数据字段**
 * （全库 4,745 篇皆作「著者·译者」），故英文界面亦显汉字 ——
 * 即「同页中英混显」（AGC 机器检测即据此报「界面语言不匹配」）。
 * 故界面上取 i18n 之译文；**语料之值仅作回落**
 * （若他日语料出现别种标签，则直显之，不失其义）。
 *
 * ⚠ **导出仍取语料之值** —— 导出格式（Markdown）为共享层与 Rust 侧
 * **共同之规范**（金标准测试锁定其逐字同），而 Rust 侧不识界面语言，
 * 故导出之题署标签恒为中文（导出乃「阅藏经」之编排格式）。
 */
function bylineLabelOf(doc: { bylineLabel: string }, t: (k: string) => string): string {
  const known = doc.bylineLabel === '著者·译者';
  return known ? t('reader.bylineLabel') : doc.bylineLabel;
}

/**
 * 采集渲染源内「可断之处」之设备像素 y 坐标。
 *
 * 即各段落之间之空隙 —— 于此处断页，文字行不致被割裂。
 * 取段末之底缘。
 *
 * @param sheet  渲染源（屏外定位而真实布局）
 * @param scale  取样倍率（`html2canvas` 之 `scale`）
 */
function collectCutPoints(sheet: HTMLElement, scale: number): number[] {
  const baseTop = sheet.getBoundingClientRect().top;
  const points: number[] = [];
  const blocks = sheet.querySelectorAll('.print-body > *');
  for (const el of Array.from(blocks)) {
    const r = el.getBoundingClientRect();
    // 段末之底缘（相对渲染源之顶端）
    const bottom = r.bottom - baseTop;
    if (bottom <= 0) continue;
    points.push(Math.round(bottom * scale));
  }
  points.sort((a, b) => a - b);
  return points;
}
