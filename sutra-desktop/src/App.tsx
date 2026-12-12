import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useT } from 'sutra-shared/i18n';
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
import { useChunkedDoc } from 'sutra-shared/lib/chunked-doc';
import { shareApp } from 'sutra-shared/lib/share-poster';
import { readerPlatform } from './lib/reader-platform';
import { collectionOf, useRouteStack } from 'sutra-shared/lib/use-route-stack';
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
import PrivacyStatement from 'sutra-shared/components/PrivacyStatement';
import { CURRENT_VERSION } from 'sutra-shared/lib/version';
import { useServiceMode } from 'sutra-shared/lib/service-mode';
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

  const t = useT();

  // ── 主题 ────────────────────────────────────────────────────
  const [theme, setTheme] = useState<'ink' | 'paper'>(() => {
    // 用户**显择**者存于 localStorage（优先）；否则**默认墨夜**
    // （不再随系统外观推定 —— 墨夜为阅藏之本色：佛经之读，宜沉静
    //  之底；素白则由读者自择）。
    const stored = localStorage.getItem(LS_THEME) as 'ink' | 'paper' | null;
    if (stored) return stored;
    return 'ink';
  });
  /**
   * 是否**用户显择**过主题。
   *
   * 惟显择者方写 localStorage —— 否则「默认之值」（墨夜）亦被写入，
   * 读者后欲改回墨夜（自素白切回）便与「切换至墨夜」之义混淆。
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
    localStorage.setItem(LS_SIZE, String(readerSize));
  }, [readerSize]);

  // ── 服务模式（基本功能服务 / 全量功能服务）──────────────────
  // 依《关于阅藏与隐私的声明》：基本档不收集个人信息、不联网，
  // 全量档则另有「提交建议」「检查更新」等附加功能。
  const [serviceMode, setServiceMode] = useServiceMode();

  // ── 语料 ────────────────────────────────────────────────────
  const [docs, setDocs] = useState<DocMeta[]>([]);
  const [corpus, setCorpus] = useState<CorpusInfo | null>(null);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // ── 路由 ────────────────────────────────────────────────────
  // 路由栈与 **WebView 之历史绑定**（共享层 `useRouteStack`）——
  // 桌面端之 Tauri 亦嵌 WebView，故浏览器「后退」与系统返回手势
  // 皆可有栈可退（此前路由栈纯以 React state 自管，历史恒只有一项）。
  const [route, stack, go, back] = useRouteStack({ kind: 'home' });
  /** 正文页所自之集合（回溯一级目录之高亮与面包屑）—— 自栈派生 */
  const lastCollection = collectionOf(stack);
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
  /** 检索之失败（读者所见 —— 勿仅 console） */
  const [searchError, setSearchError] = useState<string | null>(null);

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
   *
   * ⚠ **基本功能服务之下不提供此页** —— 该档不联网、不提交任何内容，
   * 故即在 `suggest` 路由亦不显其页（另见下之 effect：离其页而归）。
   */
  const showSuggest = route.kind === 'suggest' && serviceMode === 'full';

  /**
   * 应用版本（附于建议 issue 之正文，便于追溯）。
   *
   * ⚠ **取共享层之真源**（`CURRENT_VERSION`，构建期由 `VITE_APP_VERSION`
   * 注入，缺省 `1.0.0`）—— 曩者此处**写死 `'0.2.0'`**（移动端则正确
   * 取 `CURRENT_VERSION`），而应用之实际版本为 1.0.3，遂读者所提之
   * issue 正文标注版本与实际不符，追溯困难。
   */
  const APP_VERSION = CURRENT_VERSION;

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

  /**
   * 入栈（并记来源集合）。
   *
   * 栈之增减由共享层之 `useRouteStack` 处置（与 WebView 历史同步），
   * 此处仅**补记「正文所自之集合」** —— 用以回溯一级目录之高亮与面包屑。
   */
  const navigate = useCallback(
    (r: Route) => {
      go(r);
    },
    [go],
  );

  /**
   * 基本功能服务之下，离「建议提交」页而归首页。
   *
   * 该档不提供「提交建议」（不联网、不提交任何内容），故其页不可停留。
   */
  useEffect(() => {
    if (serviceMode === 'basic' && route.kind === 'suggest') navigate({ kind: 'home' });
  }, [serviceMode, route.kind, navigate]);

  // ── 正文：随路由装载（分块，读者下滚时续取）─────────────
  const current = useChunkedDoc(route.kind === 'doc' ? route.id : null);
  const currentDoc = current.head
    ? ({ ...current.head, paragraphs: current.paragraphs } as Doc)
    : null;

  const openDoc = useCallback((id: string) => navigate({ kind: 'doc', id }), [navigate]);

  /** 分享之忙闲（海报生成约一至二秒，防重复触发） */
  const shareBusyRef = useRef(false);

  /**
   * 分享整个应用 —— 先归首页而截图（分享毕仍归原页）。
   *
   * 截图与合成居共享层 `share-poster.ts`，落盘交平台适配器
   * （桌面端经「另存为」对话框）。
   */
  const onShareApp = useCallback(async () => {
    if (shareBusyRef.current) return;
    shareBusyRef.current = true;
    const wasHome = route.kind === 'home';
    try {
      if (!wasHome) {
        navigate({ kind: 'home' });
        // 待首页就绪（路由切换后首页须渲染；至多待 2 秒）
        for (let i = 0; i < 40 && !document.querySelector('.home'); i += 1) {
          await new Promise((r) => setTimeout(r, 50));
        }
      }
      await shareApp(readerPlatform);
    } catch (e) {
      alert(t('reader.shareFail', { error: e instanceof Error ? e.message : String(e) }));
    } finally {
      shareBusyRef.current = false;
      if (!wasHome) back();
    }
  }, [route.kind, navigate, back, t]);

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
      navigate({ kind: 'doc', id });
    },
    [navigate],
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
      setSearchError(null);
      return;
    }
    setSearching(true);
    setSearchError(null);
    try {
      const res = await api.search(q, 200);
      if (seq !== searchSeq.current) return; // 已有更新之检索：弃此旧结果
      setHits(res.hits);
      setSearchTotal(res.total);
      setSearchMs(res.elapsedMs);
    } catch (err) {
      if (seq !== searchSeq.current) return;
      console.error('检索失败', err);
      // **失败须为读者所见** —— 昔者仅 `console.error`，读者只见一片空白，
      // 遂以为「检索不出内容」（此坑已踩，勿复）。
      setSearchError(String(err instanceof Error ? err.message : err));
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
      if (q.trim() && route.kind !== 'search') navigate({ kind: 'search' });
    },
    [runSearch, route.kind, navigate],
  );

  /**
   * **回车即检索**（显式触发，不待防抖）。
   *
   * 平时「输入即出结果」（防抖 140 ms），回车则**立即**再检一次 ——
   * 读者按之，-result 立现（两端同效；移动端之软键盘「搜索」键亦由此接）。
   */
  const onSubmitSearch = useCallback(
    (q: string) => {
      if (!q.trim()) return;
      window.clearTimeout(searchTimer.current);
      if (route.kind !== 'search') navigate({ kind: 'search' });
      void runSearch(q);
    },
    [runSearch, route.kind, navigate],
  );

  const focusSearch = useCallback(() => {
    navigate({ kind: 'search' });
    setTimeout(() => searchInputRef.current?.focus(), 30);
  }, [navigate]);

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
    alert(
      t('export.done.count', {
        n: res.docs,
        size: (res.bytes / 1024).toFixed(1),
        path: res.path,
      }),
    );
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
        <div className="boot-text">{t('boot.loading')}</div>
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
          {notTauri ? t('boot.desktopOnly') : t('boot.loadFailed')}
        </div>
        <pre className="boot-error">{loadError}</pre>
        <div className="boot-hint">
          {notTauri ? (
            <>
              {t('boot.notTauriHint', { cmd: 'npm run app:dev' })}
            </>
          ) : (
            <>
              {t('boot.devHint', { cmd: 'npm run corpus' })}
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
        onSubmitSearch={onSubmitSearch}
        onOpenShelf={() => navigate({ kind: 'shelf' })}
        onOpenRead={() => navigate({ kind: 'read' })}
        onOpenHot={() => navigate({ kind: 'hot' })}
        onOpenNotes={() => navigate({ kind: 'notes' })}
        onOpenErrata={() => navigate({ kind: 'errata' })}
        onShare={onShareApp}
        onOpenSuggest={() => navigate({ kind: 'suggest' })}
        /* 基本功能服务之下不提供「建议提交」（其须联网） */
        showSuggest={serviceMode === 'full'}
        shelfCount={shelfCount}
        readCount={readCount}
        notesCount={notesCount}
        errataCount={errataCount}
        onExportMy={onExportMy}
        onCheckUpdate={() => {
          /* 「版本与更新」已改为**离线**（不请求网络，只列当前版本
             与手动更新方式），故基本档下亦可用 —— 读者始终当知
             当前版本与升级之途。 */
          setUpdateOpen(true);
        }}
        onAboutSoftware={() => setAboutSoftwareOpen(true)}
        /* 服务模式（基本／全量）与隐私声明页 */
        serviceMode={serviceMode}
        onServiceModeChange={setServiceMode}
        onOpenPrivacy={() => navigate({ kind: 'privacy' })}
        inputRef={searchInputRef}
        toc={toc}
        onTocSelect={(i) => scrollToParaRef.current?.(i)}
      />

      <div className="app-body">
        {/* 左：一级目录 */}
        <Sidebar
          route={route}
          onNavigate={navigate}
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
              onNavigate={navigate}
              onExpandAlbums={expandAlbums}
            />
          )}

          {route.kind === 'collection' && (
            <DocList
              docs={collectionDocs}
              collection={activeCollection}
              onOpenDoc={openDoc}
              title={activeCollection?.name ?? t('collection.defaultTitle')}
              subtitle={t('collection.subtitle', {
                n: collectionDocs.length.toLocaleString('en-US'),
                kind:
                  activeCollection?.kind === 'album'
                    ? t('collection.kind.album')
                    : t('collection.kind.category'),
              })}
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
              error={searchError}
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
                alert(
                  t('export.done.works', {
                    n: res.docs,
                    size: (res.bytes / 1024).toFixed(1),
                    path: res.path,
                  }),
                );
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
                alert(t('export.done.notes', { n: res.docs, path: res.path }));
              }}
            />
          )}

          {route.kind === 'errata' && (
            <ErrataPanel
              local={local}
              onOpenDoc={openDocAt}
              onRemove={removeErrata}
              onExport={async () => {
                const { save } = await import('@tauri-apps/plugin-dialog');
                const path = await save({
                  filters: [{ name: 'Markdown', extensions: ['md'] }],
                });
                if (!path) return;
                const res = await api.exportErrata(path);
                alert(t('export.done.errata', { n: res.docs, path: res.path }));
              }}
            />
          )}

          {route.kind === 'about' && (
            <About
              assetPrefix={corpus?.assetPrefix ?? ''}
              onOpenPrivacy={() => navigate({ kind: 'privacy' })}
            />
          )}

          {route.kind === 'privacy' && <PrivacyStatement serviceMode={serviceMode} />}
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
          platform={t('dialog.about.platform.desktop')}
          onOpenUrl={(u) => void api.openUrl(u)}
          basicMode={serviceMode === 'basic'}
          onClose={() => setAboutSoftwareOpen(false)}
        />
      )}
    </div>
  );
}
