import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './lib/api';
import { collections } from './lib/collections';
import { collectionBySlug } from 'sutra-shared/lib/nav';
import type {
  AccentColor,
  CorpusInfo,
  Doc,
  DocMeta,
  LocalState,
  Route,
  SearchHit,
} from 'sutra-shared/lib/types';
import { sameRoute } from 'sutra-shared/lib/types';
import { useChunkedDoc } from 'sutra-shared/lib/chunked-doc';
import SuggestPanel from 'sutra-shared/components/SuggestPanel';
import Sidebar from 'sutra-shared/components/Sidebar';
import Reader from './components/Reader';
import DocList from 'sutra-shared/components/DocList';
import SearchPanel from 'sutra-shared/components/SearchPanel';
import ShelfPanel from 'sutra-shared/components/ShelfPanel';
import ReadPanel from 'sutra-shared/components/ReadPanel';
import HotPanel from 'sutra-shared/components/HotPanel';
import NotesPanel from 'sutra-shared/components/NotesPanel';
import ErrataPanel from 'sutra-shared/components/ErrataPanel';
import TitleBar from 'sutra-shared/components/TitleBar';
import StatusBar from 'sutra-shared/components/StatusBar';
import UpdateDialog from 'sutra-shared/components/UpdateDialog';
import AboutSoftwareDialog from 'sutra-shared/components/AboutSoftwareDialog';
import { CURRENT_VERSION } from 'sutra-shared/lib/version';
import Home from './components/Home';
import About from 'sutra-shared/components/About';
import { toggleFullscreen, useMenuEvents } from './hooks/useMenuEvents';

const LS_THEME = 'yzj-theme';
const LS_SIZE = 'yzj-reader-size';

declare global {
  interface Window {
    /** 浏览器预览用：IPC 垫片是否就绪 */
    __YZJ_IPC_READY__?: boolean;
  }
}

export default function App() {

  // ── 主题 ────────────────────────────────────────────────────
  const [theme, setTheme] = useState<'ink' | 'paper'>(() => {
    // 用户**显择**者存于 localStorage（优先）；否则随系统外观
    // （`prefers-color-scheme`）—— Apple HIG：界面须随系统之
    // 外观设定而适应。
    const stored = localStorage.getItem(LS_THEME) as 'ink' | 'paper' | null;
    if (stored) return stored;
    return typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-color-scheme: dark)').matches
      ? 'ink'
      : 'paper';
  });
  /**
   * 是否**用户显择**过主题。
   *
   * 惟显择者方写 localStorage —— 否则「随系统推定之值」亦被写入，
   * 用户后来改系统外观，应用却不再跟随（等于把推定当成显择）。
   */
  const themePinned = useRef(localStorage.getItem(LS_THEME) != null);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    if (themePinned.current) localStorage.setItem(LS_THEME, theme);
  }, [theme]);
  /** 用户点主题钮：自此固定其择 */
  const toggleTheme = useCallback(() => {
    themePinned.current = true;
    setTheme((t) => (t === 'ink' ? 'paper' : 'ink'));
  }, []);

  // ── 正文字号 ────────────────────────────────────────────────
  const [readerSize, setReaderSize] = useState<number>(
    () => Number(localStorage.getItem(LS_SIZE)) || 17,
  );
  useEffect(() => {
    document.documentElement.style.setProperty('--reader-size', `${readerSize}px`);
    // 倍率：供容器查询之自动字号相乘（正文底字 17px 为一倍）
    document.documentElement.style.setProperty(
      '--reader-ratio',
      String(readerSize / 17),
    );
    localStorage.setItem(LS_SIZE, String(readerSize));
  }, [readerSize]);

  // ── 语料 ────────────────────────────────────────────────────
  const [docs, setDocs] = useState<DocMeta[]>([]);
  const [corpus, setCorpus] = useState<CorpusInfo | null>(null);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // ── 路由 ────────────────────────────────────────────────────
  const [history, setHistory] = useState<Route[]>([{ kind: 'home' }]);
  const route = history[history.length - 1];
  /** 正文页所自之集合（回溯一级目录之高亮与面包屑） */
  const [lastCollection, setLastCollection] = useState<string | null>(null);
  /** 展开侧栏专辑组之请求（自首页「专辑」入口触发） */
  const [albumsPulse, setAlbumsPulse] = useState(0);
  const expandAlbums = useCallback(() => setAlbumsPulse((n) => n + 1), []);

  /** 当前所读之篇（正文分块装载，见下） */
  const currentId = route.kind === 'doc' ? route.id : null;

  // ── 热度：开启某篇正文时，本机阅读次数 +1 ──────────────
  // 依「当前篇目 id 变化」记之（fire-and-forget，不阻塞阅读）。
  useEffect(() => {
    if (!currentId) return;
    api.bumpHot(currentId).catch(() => {});
  }, [currentId]);

  // ── 检索 ────────────────────────────────────────────────────
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [searchTotal, setSearchTotal] = useState(0);
  const [searchMs, setSearchMs] = useState(0);
  const [searching, setSearching] = useState(false);

  // ── 本地状态（书架 / 进度 / 批注 / 纠错）──────────────────
  const [local, setLocal] = useState<LocalState>({ shelf: {}, progress: {}, annotations: {} });

  /** 待定位之段落（自纠错通览点入正文时用） */
  const [pendingAnchor, setPendingAnchor] = useState<{ id: string; paragraph: number } | null>(
    null,
  );

  /** 当前篇之卷品目录（供标题栏之目录框） */
  const [toc, setToc] = useState<{ i: number; level: number; text: string }[]>([]);
  /** 滚动至某段之函数（由阅读器注册，标题栏目录之点击用之） */
  const scrollToParaRef = useRef<((index: number) => void) | null>(null);
  /**
   * 建议提交页**无「返回」钮** —— 离开即关闭。
   *
   * 故其开启与否**不另设状态**，而系于路由：点顶栏「建议」则往
   * `suggest` 路由而开其页；往他处（任何导航）则路由既变，
   * 其页自闭。故无须「关闭」之动作 —— 离开即是关闭也。
   */
  const showSuggest = route.kind === 'suggest';

  /** 应用版本（附于建议 issue 之正文，便于追溯） */
  const APP_VERSION = '0.2.0';

  /**
   * 应用之真实版本号（自 Tauri 主进程取 `tauri.conf.json` 之 `version`）。
   *
   * 取不到则回落至共享层之缺省值 —— 免版本信息不可显。
   */
  const [appVersion, setAppVersion] = useState<string>(CURRENT_VERSION);
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const { getVersion } = await import('@tauri-apps/api/app');
        const v = await getVersion();
        if (alive && v) setAppVersion(v);
      } catch {
        // 非 Tauri 环境（浏览器预览）则沿用缺省值
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  // ── 弹窗：「检查更新」与「关于软件」 ──────────────────────
  const [updateOpen, setUpdateOpen] = useState(false);
  const [aboutSoftwareOpen, setAboutSoftwareOpen] = useState(false);

  const searchTimer = useRef<number | undefined>(undefined);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // ── 启动：装载语料与本地状态 ────────────────────────────────
  useEffect(() => {
    (async () => {
      try {
        // 浏览器预览时，IPC 垫片异步加载，须待其就绪
        if (!('__TAURI_INTERNALS__' in window)) {
          await new Promise<void>((resolve) => {
            if (window.__YZJ_IPC_READY__) {
              resolve();
              return;
            }
            const timer = window.setTimeout(resolve, 1500);
            window.addEventListener(
              'yzj-ipc-ready',
              () => {
                window.clearTimeout(timer);
                resolve();
              },
              { once: true },
            );
          });
        }
        const [info, all, state] = await Promise.all([
          api.corpusInfo(),
          api.allDocs(),
          api.getLocal(),
        ]);
        setCorpus(info);
        setDocs(all);
        setLocal(state);
        setReady(true);
        // 启动默认打开首页（不自动续读）；续读经侧栏「已读」入口
      } catch (err) {
        setLoadError(String(err));
        setReady(true);
      }
    })();
  }, []);

  // ── 导航 ────────────────────────────────────────────────────
  const routeRef = useRef<Route>(route);
  routeRef.current = route;

  const go = useCallback((r: Route) => {
    setHistory((prev) => {
      const top = prev[prev.length - 1];
      // 建议页：开之则**累叠**（其下之页须存之，俾关闭后仍在其处）；
      // 往他处则**弃之**（既已离开，闭矣，且不使「返回」可退回此页）。
      if (r.kind === 'suggest') return [...prev, r];
      if (top.kind === 'suggest') return [...prev.slice(0, -1), r];
      // 正文换篇：替换栈顶，不累叠
      if (top.kind === 'doc' && r.kind === 'doc') return [...prev.slice(0, -1), r];
      // **同路由则不重复入栈** —— 判据须为**路由本身**（含其标识），
      // 不可仅判其「种类」：否则自一集合往另一集合（如大藏经 → 入门）
      // 皆被判为「同类」而遭弃，遂点击无应（此坑已踩）。
      if (sameRoute(top, r)) return prev;
      return [...prev, r];
    });
    const from = routeRef.current;
    if (r.kind === 'collection') {
      setLastCollection(r.slug);
    } else if (r.kind === 'doc' && from.kind !== 'collection' && from.kind !== 'doc') {
      // 自检索、书架等处入正文者，不隶属任何集合
      setLastCollection(null);
    }
  }, []);

  const back = useCallback(() => {
    setHistory((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
  }, []);

  // ── 正文：随路由装载（分块，读者下滚时续取）─────────────
  const current = useChunkedDoc(route.kind === 'doc' ? route.id : null);
  const currentDoc = current.head
    ? ({ ...current.head, paragraphs: current.paragraphs } as Doc)
    : null;

  const openDoc = useCallback((id: string) => go({ kind: 'doc', id }), [go]);

  /**
   * 开启某篇正文并定位至指定段落。
   *
   * 自纠错通览点入时用之 —— 纠错有其所在之段，故须径直就其处，
   * 免得读者再自寻。定位之法：暂存目标段落，待正文装载既毕，
   * 交 Reader 依之滚至该处（Reader 读 `pendingAnchor`）。
   */
  const openDocAt = useCallback(
    (id: string, paragraph?: number) => {
      if (typeof paragraph === 'number') {
        setPendingAnchor({ id, paragraph });
      }
      go({ kind: 'doc', id });
    },
    [go],
  );

  // ── 检索（防抖）────────────────────────────────────────────
  /**
   * 检索之请求序号 —— 每次检索递增，返归时校验。
   *
   * 检索非网络请求（进程内解析索引），无从 `abort`；且 140ms 防抖下
   * 连续输入会并行多个检索。**若无序号校验，则慢者（旧词）返归时可
   * 覆盖快者（新词）之结果** —— 读者所见遂与输入框之词不符。
   * 故以序号判定：返归时序号已非最新，则弃其结果。
   */
  const searchSeq = useRef(0);

  const runSearch = useCallback(async (q: string) => {
    const seq = ++searchSeq.current;
    if (!q.trim()) {
      setHits([]);
      setSearchTotal(0);
      setSearching(false);
      return;
    }
    setSearching(true);
    try {
      const res = await api.search(q, 200);
      if (seq !== searchSeq.current) return; // 已有更新之检索：弃此旧结果
      setHits(res.hits);
      setSearchTotal(res.total);
      setSearchMs(res.elapsedMs);
    } catch (err) {
      if (seq !== searchSeq.current) return;
      console.error('检索失败', err);
    } finally {
      // 唯有最新之检索方得清除「检索中」（否则旧检索返归即误清）
      if (seq === searchSeq.current) setSearching(false);
    }
  }, []);

  const onQueryChange = useCallback(
    (q: string) => {
      setQuery(q);
      window.clearTimeout(searchTimer.current);
      searchTimer.current = window.setTimeout(() => runSearch(q), 140);
      // 输入即出结果：内容区切至检索
      if (q.trim() && route.kind !== 'search') go({ kind: 'search' });
    },
    [runSearch, route.kind, go],
  );

  const focusSearch = useCallback(() => {
    go({ kind: 'search' });
    setTimeout(() => searchInputRef.current?.focus(), 30);
  }, [go]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        focusSearch();
      }
      if (e.key === 'Escape') {
        searchInputRef.current?.blur();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [focusSearch]);

  // 应用菜单事件（由 Rust 侧转发）
  useMenuEvents({
    onSearch: focusSearch,
    onFullscreen: () => {
      void toggleFullscreen();
    },
    onBigger: () => setReaderSize((n) => Math.min(26, n + 1)),
    onSmaller: () => setReaderSize((n) => Math.max(10, n - 1)),
  });

  // ── 书架操作 ────────────────────────────────────────────────
  const toggleShelf = useCallback(async (id: string) => {
    const next = await api.toggleShelf(id);
    setLocal(next);
  }, []);

  /**
   * 记录阅读进度。
   *
   * **只增不减** —— 读者向上翻阅时，所记进度仍守其最高处，
   * 免得回翻几页便前功尽弃。故取当前段落与已记进度之较大者。
   */
  const setProgress = useCallback(async (id: string, paragraph: number) => {
    let saved = paragraph;
    setLocal((prev) => {
      const prevPara = prev.progress[id] ?? 0;
      saved = Math.max(paragraph, prevPara);
      return {
        ...prev,
        progress: { ...prev.progress, [id]: saved },
        lastRead: { id, at: Date.now() },
      };
    });
    await api.setProgress(id, saved).catch(() => {});
  }, []);

  const addAnnotation = useCallback(
    async (
      id: string,
      annotation: {
        paragraph: number;
        quote: string;
        note: string;
        color: AccentColor;
        underline?: boolean;
      },
    ) => {
      const next = await api.addAnnotation(id, { ...annotation, createdAt: Date.now() });
      setLocal(next);
    },
    [],
  );

  const removeAnnotation = useCallback(async (id: string, index: number) => {
    const next = await api.removeAnnotation(id, index);
    setLocal(next);
  }, []);

  const addErrata = useCallback(
    async (
      id: string,
      errata: {
        id: string;
        doc: string;
        title: string;
        paragraph: number;
        quote: string;
        note: string;
        createdAt: number;
      },
    ) => {
      const next = await api.addErrata(id, errata);
      setLocal(next);
    },
    [],
  );

  const removeErrata = useCallback(async (id: string, errataId: string) => {
    const next = await api.removeErrata(id, errataId);
    setLocal(next);
  }, []);

  /** 「导出我的」—— 另存为对话框 → 五类记录（书架 / 进度 / 热度 / 批注 / 纠错）
   *  写为单一 JSON；用户取消（path 为空）则静默返回。 */
  const onExportMy = useCallback(async () => {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const path = await save({
      defaultPath: '阅藏-我的数据.json',
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (!path) return;
    const res = await api.exportMy(path);
    alert(`已导出 ${res.docs} 条（${(res.bytes / 1024).toFixed(1)} KB）\n${res.path}`);
  }, []);

  // ── 当前篇目的相邻篇目 ────────────────────────────────────
  const neighbors = useMemo(() => {
    if (!currentId) return { prev: null as DocMeta | null, next: null as DocMeta | null };
    const i = docs.findIndex((d) => d.id === currentId);
    return {
      prev: i > 0 ? docs[i - 1] : null,
      next: i >= 0 && i < docs.length - 1 ? docs[i + 1] : null,
    };
  }, [currentId, docs]);

  // ── 当前篇目所属之专辑 ────────────────────────────────────
  const docCollections = useMemo(() => {
    if (!currentId) return [];
    const upper = currentId.toUpperCase();
    return collections.filter((c) =>
      c.codes.some((code) => code.toUpperCase() === upper),
    );
  }, [currentId]);

  // ── 各集合之篇数 ────────────────────────────────────────────
  const counts = useMemo(() => {
    const map = new Map<string, number>();
    const byCode = new Map(docs.map((d) => [d.id.toUpperCase(), d]));
    for (const c of collections) {
      if (c.kind === 'album') {
        let n = 0;
        for (const code of c.codes) if (byCode.has(code.toUpperCase())) n += 1;
        map.set(c.slug, n);
      } else if (c.slug === 'tripitaka') {
        map.set(c.slug, docs.length);
      } else if (c.slug === 'chan') {
        map.set(c.slug, docs.filter((d) => d.division === '诸宗部').length);
      } else {
        map.set(
          c.slug,
          docs.filter((d) => d.canon.startsWith('YP') || d.canon.startsWith('TX')).length,
        );
      }
    }
    return map;
  }, [docs]);

  /** 集合之篇目（依集合定义取之） */
  const collectionDocs = useMemo(() => {
    if (route.kind !== 'collection') return [];
    const col = collectionBySlug(route.slug);
    if (!col) return [];
    if (col.kind === 'album') {
      // 专辑以档号为准，且依专辑档中之序
      const byCode = new Map(docs.map((d) => [d.id.toUpperCase(), d]));
      return col.codes
        .map((code) => byCode.get(code.toUpperCase()))
        .filter((d): d is DocMeta => Boolean(d));
    }
    if (col.slug === 'tripitaka') return docs;
    if (col.slug === 'chan') return docs.filter((d) => d.division === '诸宗部');
    // 「近代著作」栏目已删（其成员 YP／TX 两藏因版权原因整体移除）
    return [];
  }, [route, docs]);

  const activeCollection = useMemo(() => {
    const slug = route.kind === 'collection' ? route.slug : lastCollection;
    return slug ? collectionBySlug(slug) : undefined;
  }, [route, lastCollection]);

  const shelfCount = Object.keys(local.shelf).length;
  /** 已读之篇数（进度大于 0 者） */
  const readCount = Object.values(local.progress).filter((p) => p > 0).length;
  const notesCount = Object.values(local.annotations).reduce((n, l) => n + l.length, 0);
  const errataCount = Object.values(local.errata ?? {}).reduce((n, l) => n + l.length, 0);

  if (!ready) {
    return (
      <div className="boot">
        <div className="boot-mark" aria-hidden="true">
          <svg viewBox="0 0 44 44" width="100%" height="100%">
            <circle
              className="enso-path"
              cx="22"
              cy="22"
              r="18"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.3"
              strokeLinecap="round"
              pathLength="100"
              strokeDasharray="100 0"
            />
          </svg>
        </div>
        <div className="boot-text">正在装载语料…</div>
      </div>
    );
  }

  if (loadError) {
    // 「非 Tauri 环境」与「语料缺失」二者不同，其 remedies 亦异
    const notTauri = /invoke|__TAURI/i.test(loadError);
    return (
      <div className="boot">
        <div className="boot-mark err" aria-hidden="true">
          <svg viewBox="0 0 44 44" width="100%" height="100%">
            <circle
              cx="22"
              cy="22"
              r="18"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.3"
            />
          </svg>
        </div>
        <div className="boot-text">
          {notTauri ? '须在桌面端中运行' : '语料装载失败'}
        </div>
        <pre className="boot-error">{loadError}</pre>
        <div className="boot-hint">
          {notTauri ? (
            <>
              浏览器中仅有前端，主进程命令不可用。请用 <code>npm run app:dev</code>{' '}
              启动桌面端。
            </>
          ) : (
            <>
              开发环境下请先运行：<code>npm run corpus</code>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <TitleBar
        theme={theme}
        onToggleTheme={toggleTheme}
        query={query}
        onQueryChange={onQueryChange}
        onFocusSearch={focusSearch}
        onOpenShelf={() => go({ kind: 'shelf' })}
        onOpenRead={() => go({ kind: 'read' })}
        onOpenHot={() => go({ kind: 'hot' })}
        onOpenNotes={() => go({ kind: 'notes' })}
        onOpenErrata={() => go({ kind: 'errata' })}
        onOpenSuggest={() => go({ kind: 'suggest' })}
        shelfCount={shelfCount}
        readCount={readCount}
        notesCount={notesCount}
        errataCount={errataCount}
        onExportMy={onExportMy}
        onCheckUpdate={() => setUpdateOpen(true)}
        onAboutSoftware={() => setAboutSoftwareOpen(true)}
        inputRef={searchInputRef}
        toc={toc}
        onTocSelect={(i) => scrollToParaRef.current?.(i)}
      />

      <div className="app-body">
        {/* 左：一级目录 */}
        <Sidebar
          route={route}
          onNavigate={go}
          counts={counts}
          activeSlug={route.kind === 'collection' ? route.slug : lastCollection}
          albumsPulse={albumsPulse}
        />

        {/* 右：内容区 —— 可为首页、列表页、正文、检索、书架、批注与关于 */}
        <main className="app-main">
          {route.kind === 'home' && (
            <Home
              corpus={corpus}
              docs={docs}
              counts={counts}
              onNavigate={go}
              onExpandAlbums={expandAlbums}
            />
          )}

          {route.kind === 'collection' && (
            <DocList
              docs={collectionDocs}
              collection={activeCollection}
              onOpenDoc={openDoc}
              title={activeCollection?.name ?? '大藏目录'}
              subtitle={`${collectionDocs.length.toLocaleString('en-US')} 篇 · ${
                activeCollection?.kind === 'album' ? '专辑' : '一级分类'
              }`}
            />
          )}

          {showSuggest && (
            <SuggestPanel
              appVersion={APP_VERSION}
              onCopy={(t) => api.copyText(t)}
              onOpenUrl={(u) => void api.openUrl(u)}
            />
          )}

          {route.kind === 'doc' && !showSuggest && (
            <Reader
              doc={currentDoc}
              loading={current.loading}
              onLoadMore={current.more}
              docDone={current.done}
              theme={theme}
              readerSize={readerSize}
              onReaderSize={setReaderSize}
              prev={neighbors.prev}
              next={neighbors.next}
              onOpenDoc={openDoc}
              onBack={back}
              error={current.error}
              sourceLabel={activeCollection?.name}
              onToggleShelf={toggleShelf}
              inShelf={currentId ? Boolean(local.shelf[currentId]) : false}
              collections={docCollections}
              progress={currentId ? local.progress[currentId] : undefined}
              onProgress={setProgress}
              annotations={currentId ? local.annotations[currentId] ?? [] : []}
              onAddAnnotation={addAnnotation}
              onRemoveAnnotation={removeAnnotation}
              onAddErrata={addErrata}
              anchor={pendingAnchor}
              onAnchorDone={() => setPendingAnchor(null)}
              onTocChange={setToc}
              onScrollToRegister={(fn) => {
                scrollToParaRef.current = fn;
              }}
            />
          )}

          {route.kind === 'search' && (
            <SearchPanel
              query={query}
              hits={hits}
              total={searchTotal}
              elapsedMs={searchMs}
              searching={searching}
              onOpenDoc={openDoc}
              onFocusSearch={focusSearch}
              /* 卡片滚入视口时按需取摘录（Rust 侧 search 不返摘录） */
              onRequestSnippet={(id) => api.docSnippet(id, query)}
              docCount={docs.length}
            />
          )}

          {route.kind === 'shelf' && (
            <ShelfPanel
              docs={docs}
              local={local}
              onOpenDoc={openDoc}
              onRemove={toggleShelf}
              onExport={async (ids: string[]) => {
                const { save } = await import('@tauri-apps/plugin-dialog');
                const path = await save({
                  filters: [{ name: 'Markdown', extensions: ['md'] }],
                });
                if (!path) return;
                const res = await api.exportMarkdown(ids, path, '阅藏 · 书架导出');
                alert(`已导出 ${res.docs} 篇（${(res.bytes / 1024).toFixed(1)} KB）\n${res.path}`);
              }}
            />
          )}

          {route.kind === 'read' && (
            <ReadPanel docs={docs} local={local} onOpenDoc={openDoc} />
          )}

          {route.kind === 'hot' && (
            <HotPanel docs={docs} onOpenDoc={openDoc} />
          )}

          {route.kind === 'notes' && (
            <NotesPanel
              docs={docs}
              local={local}
              onOpenDoc={openDoc}
              onRemove={removeAnnotation}
              onExport={async () => {
                const { save } = await import('@tauri-apps/plugin-dialog');
                const path = await save({
                  filters: [{ name: 'Markdown', extensions: ['md'] }],
                });
                if (!path) return;
                const res = await api.exportAnnotations(path);
                alert(`已导出 ${res.docs} 条批注\n${res.path}`);
              }}
            />
          )}

          {route.kind === 'errata' && (
            <ErrataPanel
              local={local}
              onOpenDoc={openDocAt}
              onRemove={removeErrata}
            />
          )}

          {route.kind === 'about' && <About assetPrefix={corpus?.assetPrefix ?? ''} />}
        </main>
      </div>

      <StatusBar
        docCount={docs.length}
        corpus={corpus}
        currentDoc={currentDoc}
        progress={currentId ? local.progress[currentId] : undefined}
      />

      {/* 设置下拉所开之弹窗：检查更新、关于软件 */}
      {updateOpen && (
        <UpdateDialog
          currentVersion={appVersion}
          onOpenUrl={(u) => void api.openUrl(u)}
          onClose={() => setUpdateOpen(false)}
        />
      )}
      {aboutSoftwareOpen && (
        <AboutSoftwareDialog
          version={appVersion}
          platform="桌面端（macOS / Windows）"
          onOpenUrl={(u) => void api.openUrl(u)}
          onClose={() => setAboutSoftwareOpen(false)}
        />
      )}
    </div>
  );
}
