import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { ACCENT_VAR } from '../lib/collections.ts';
import type { Route } from '../lib/types.ts';

/** 篇目之一节（卷／品） */
export interface TocEntry {
  /** 段序（正文之 `data-para` 序号） */
  i: number;
  /** 标题层级：2 = 卷（h2），3 = 品（h3） */
  level: number;
  /** 标题文字 */
  text: string;
}

/** 顶栏「更多」下拉中所列之一级目录项 */
export interface TitleBarNavLeaf {
  kind: 'leaf';
  key: string;
  label: string;
  glyph: string;
  route: Route;
  accent?: string;
  /** 篇数（集合类之项） */
  count?: number;
}

/** 顶栏「更多」下拉中可展开之目录组（专辑） */
export interface TitleBarNavGroup {
  kind: 'group';
  key: string;
  label: string;
  glyph: string;
  children: TitleBarNavLeaf[];
}

export type TitleBarNavItem = TitleBarNavLeaf | TitleBarNavGroup;

interface Props {
  theme: 'ink' | 'paper';
  onToggleTheme: () => void;
  /** 检索词（顶栏直接输入，全库实时检索） */
  query: string;
  onQueryChange: (q: string) => void;
  onFocusSearch: () => void;
  onOpenShelf: () => void;
  /** 开启「已读」通览 */
  onOpenRead: () => void;
  /** 开启「大家热读」通览 */
  onOpenHot: () => void;
  onOpenNotes: () => void;
  /** 开启纠错通览 */
  onOpenErrata: () => void;
  /** 开启建议提交页 */
  onOpenSuggest: () => void;
  /**
   * 是否显示「建议」入口（缺省显之）。
   *
   * **鸿蒙端不显** —— 彼端无「建议」入口（由外注入 `false`），
   * 故宽屏之工具组与窄屏「更多」下拉之「功能」组皆不陈此一项。
   */
  showSuggest?: boolean;
  /** 「导出我的」（设置下拉菜单项；可为异步） */
  onExportMy: () => void | Promise<void>;
  /** 「检查更新」（设置下拉菜单项） */
  onCheckUpdate: () => void;
  /** 「关于软件」（设置下拉菜单项） */
  onAboutSoftware: () => void;
  shelfCount: number;
  /** 已读之篇数 */
  readCount: number;
  notesCount: number;
  /** 纠错总数 */
  errataCount: number;
  /** 检索输入框（供 ⌘K 聚焦） */
  inputRef: RefObject<HTMLInputElement>;
  /**
   * 当前篇之**卷品层次目录**（空则不显下拉框）。
   *
   * 卷（level 2）为其下诸品（level 3）之**父**，
   * 故于面板中作层次嵌套陈示，而非平铺。
   */
  toc?: TocEntry[];
  /** 点目录中之一节则滚动至该处 */
  onTocSelect?: (index: number) => void;
  /**
   * 一级目录（自左侧菜单移至「更多」下拉时用；两端共用）。
   *
   * **移动端**无左栏 —— 其一级目录移至此下拉，与顶栏工具同处。
   * 桌面端不传此（仍以左栏陈之）。
   */
  nav?: TitleBarNavItem[];
  /** 点一级目录之一项则导航之 */
  onNavigate?: (r: Route) => void;
  /**
   * 窄屏模式：顶栏之工具组与一级目录皆并入「更多」下拉。
   *
   * 移动端恒为真；桌面端不传（保持宽屏之原貌）。
   */
  compact?: boolean;
  /**
   * 当前路由之种类（用于「更多」下拉中高亮当前之一级目录项）。
   *
   * 取 `route.kind` 即可 —— 文档页时改由 `activeSlug` 判所属集合。
   */
  routeKind?: Route['kind'];
  /** 正文页所承之集合（回溯其一级目录之高亮） */
  activeSlug?: string | null;
  /**
   * 「更多」下拉之开启请求（递增值即一次请求）。
   *
   * 首页「全部专辑」之钮用之 —— 专辑组在「更多」下拉中，故
   * 点之即开其下拉而往其处（桌面端则展开左栏之专辑组）。
   */
  openMoreSignal?: number;
}

export default function TitleBar({
  theme,
  onToggleTheme,
  query,
  onQueryChange,
  onFocusSearch,
  onOpenShelf,
  onOpenRead,
  onOpenHot,
  onOpenNotes,
  onOpenErrata,
  onOpenSuggest,
  showSuggest = true,
  onExportMy,
  onCheckUpdate,
  onAboutSoftware,
  shelfCount,
  readCount,
  notesCount,
  errataCount,
  inputRef,
  toc = [],
  onTocSelect,
  nav = [],
  onNavigate,
  compact = false,
  routeKind = 'home',
  activeSlug = null,
  openMoreSignal = 0,
}: Props) {
  // ── 设置（齿轮）下拉 ──────────────────────────────────────
  const [menuOpen, setMenuOpen] = useState(false);
  // ── 更多（三横）下拉 —— 窄屏时收纳一级目录与顶栏工具 ──────
  const [moreOpen, setMoreOpen] = useState(false);
  // ── 卷品目录（下拉） ──────────────────────────────────────
  const [tocOpen, setTocOpen] = useState(false);
  const tocRef = useRef<HTMLDivElement>(null);
  /** 导出进行中禁用导出项（防重复触发） */
  const [exporting, setExporting] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);

  /** 点外部或按 Escape 时收起 */
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  /** 更多下拉：点外部或按 Escape 时收起 */
  useEffect(() => {
    if (!moreOpen) return;
    const onDown = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [moreOpen]);

  /** 首页「全部专辑」之请求：开「更多」下拉（专辑组在其中） */
  useEffect(() => {
    if (openMoreSignal > 0) setMoreOpen(true);
  }, [openMoreSignal]);

  /** 卷品目录：点外部或按 Escape 时收起 */
  useEffect(() => {
    if (!tocOpen) return;
    const onDown = (e: MouseEvent) => {
      if (tocRef.current && !tocRef.current.contains(e.target as Node)) {
        setTocOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTocOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [tocOpen]);

  /**
   * 卷品目录之**层次结构** —— 卷（h2）为其下诸品（h3）之父。
   *
   * 语料之标题层级为 h2（卷题）／h3（品题），故以卷为组，
   * 卷后之品归之；卷前之品（无所属卷者）另立一组。
   */
  const tocTree = (() => {
    const out: { volume: TocEntry | null; items: TocEntry[] }[] = [];
    for (const t of toc) {
      if (t.level <= 2) {
        out.push({ volume: t, items: [] });
      } else if (out.length) {
        out[out.length - 1].items.push(t);
      } else {
        out.push({ volume: null, items: [t] });
      }
    }
    return out;
  })();

  const runExport = async () => {
    if (exporting) return;
    setMenuOpen(false);
    setExporting(true);
    try {
      await onExportMy();
    } finally {
      setExporting(false);
    }
  };

  /** 设置菜单项（可扩展之列表） */
  const menuItems: {
    key: string;
    label: string;
    desc?: string;
    disabled?: boolean;
    onClick: () => void;
  }[] = [
    {
      key: 'export-my',
      label: '导出我的',
      desc: '书架、已读、大家热度、批注、纠错，导出为一个文件',
      disabled: exporting,
      onClick: runExport,
    },
    {
      key: 'check-update',
      label: '检查更新',
      desc: '比对远端版本与本地版本，提示升级',
      onClick: () => {
        setMenuOpen(false);
        onCheckUpdate();
      },
    },
    {
      key: 'about-software',
      label: '关于软件',
      desc: '软件版本信息',
      onClick: () => {
        setMenuOpen(false);
        onAboutSoftware();
      },
    },
  ];

  /**
   * 「关于阅藏」（关于页）之入口。
   *
   * 窄屏时一级目录移入「更多」下拉，故「关于」一项另置于**设置**下拉
   * —— 与「关于软件」（版本信息）相区分：前者述缘起与内容来源，
   * 后者述版本与致谢。
   */
  const aboutNavItem = nav.find(
    (n): n is TitleBarNavLeaf => n.kind === 'leaf' && n.route.kind === 'about',
  );

  /**
   * 一级目录之某项是否为当前所在（用于「更多」下拉之高亮）。
   *
   * 文档页时无法自路由直知所属集合，故以 `activeSlug` 判 ——
   * 与左侧菜单（`Sidebar`）同一判法。
   */
  const isNavActive = (r: Route) => {
    if (r.kind === 'collection') {
      // **须当前确在集合页方为 active** —— `activeSlug` 于正文页时
      // 仍记其所属之集合（以回溯面包屑），若不辨当前之路由，
      // 则在首页时旧集合项亦显 active（此坑已踩）。
      if (routeKind !== 'collection' && routeKind !== 'doc') return false;
      return activeSlug === r.slug;
    }
    return r.kind === routeKind;
  };

  /**
   * 窄屏（移动端）「更多」下拉之构成。
   *
   * 手机之宽不足以陈顶栏之六工具与一级目录之七项，故二者皆并入此：
   * 上为**一级目录**（自左侧菜单移来），下为**功能**（顶栏工具）。
   *
   * 目录中可含可展开之组（专辑）—— 组本身不可点（盖其非一集合），
   * 点组之题即展／收其诸专辑，各专辑皆可点而往之。
   */
  const [moreExpanded, setMoreExpanded] = useState<Record<string, boolean>>({});

  // ── 窄屏：顶栏「通览」—— 一级目录平陈，宽度不足者折入「更多」────
  /**
   * 顶栏之通览条（一级目录平陈）与其量测。
   *
   * 需求：移动端顶栏**通览**一级目录（首页、大藏经、入门、禅宗、专辑、
   * 近代著作、关于），自左至右依次；**宽度不足则折叠下拉**（余者入
   * 「更多」）。
   *
   * 折叠之判据须**实测**：目录项之宽随文之长短与字体而异（且「专辑」
   * 为组，点之须展其下拉），故以 `ResizeObserver` 量顶栏可用之宽，
   * 累加各项目之实宽，逾其限者折入「更多」。
   */
  const navStripRef = useRef<HTMLDivElement>(null);
  /** 量测容器：脱离文档流而可量其真实宽度（`visibility: hidden`） */
  const navMeasureRef = useRef<HTMLDivElement>(null);
  /** 平陈于顶栏之目录项数（其余折入「更多」） */
  const [inlineCount, setInlineCount] = useState<number>(Number.POSITIVE_INFINITY);
  /** 「专辑」组之展开（平陈于顶栏时） */
  const [inlineGroupOpen, setInlineGroupOpen] = useState(false);
  const inlineGroupRef = useRef<HTMLDivElement>(null);

  /**
   * 量测并定折叠之界。
   *
   * 逐项累加其宽（`offsetWidth` 含内边距），逾顶栏可用之宽即止；
   * 余者入「更多」。**至少陈一项**（盖全折则顶栏空然，无从知之）。
   */
  const measureInline = useCallback(() => {
    const strip = navStripRef.current;
    const measure = navMeasureRef.current;
    if (!strip || !measure || nav.length === 0) return;
    const avail = strip.clientWidth;
    if (avail <= 0) return;
    const items = Array.from(measure.children) as HTMLElement[];
    let used = 0;
    let count = 0;
    for (const el of items) {
      const w = el.offsetWidth;
      if (used + w > avail) break;
      used += w;
      count += 1;
    }
    setInlineCount(Math.max(count, 1));
  }, [nav.length]);

  // 量测：目录项或顶栏宽度变化皆重算
  useLayoutEffect(() => {
    if (!compact) return;
    measureInline();
    const strip = navStripRef.current;
    const measure = navMeasureRef.current;
    if (!strip || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => measureInline());
    ro.observe(strip);
    if (measure) ro.observe(measure);
    return () => ro.disconnect();
  }, [compact, measureInline, nav]);

  const moreItems: {
    key: string;
    label: string;
    count?: number;
    glyph?: string;
    accent?: string;
    active?: boolean;
    /** 组（专辑）：可展／收，其下诸子项各自可点 */
    group?: TitleBarNavGroup;
    expanded?: boolean;
    onClick: () => void;
  }[] = nav.map((item) =>
    item.kind === 'leaf'
      ? {
          key: item.key,
          label: item.label,
          glyph: item.glyph,
          accent: item.accent,
          count: item.count,
          active: isNavActive(item.route),
          onClick: () => {
            setMoreOpen(false);
            onNavigate?.(item.route);
          },
        }
      : {
          key: item.key,
          label: item.label,
          glyph: item.glyph,
          group: item,
          expanded: moreExpanded[item.key] ?? false,
          onClick: () =>
            setMoreExpanded((prev) => ({ ...prev, [item.key]: !prev[item.key] })),
        },
  );

  /**
   * 折叠入「更多」之目录项（宽度不足者）。
   *
   * 平陈于顶栏者在前，余者折入 —— 故取 `inlineCount` 之后者。
   */
  const foldedItems = moreItems.slice(
    Number.isFinite(inlineCount) ? inlineCount : moreItems.length,
  );

  /**
   * 窄屏「更多」下拉中之功能项（自顶栏工具组移来）。
   *
   * 与宽屏之工具组同序、同名、同计数，俾两端语义一致。
   * 「建议」一项可由 `showSuggest` 隐去（鸿蒙端不显）。
   */
  const moreTools: { key: string; label: string; count?: number; onClick: () => void }[] = [
    { key: 'hot', label: '大家热读', onClick: onOpenHot },
    { key: 'shelf', label: '书架', count: shelfCount, onClick: onOpenShelf },
    { key: 'read', label: '已读', count: readCount, onClick: onOpenRead },
    { key: 'notes', label: '批注', count: notesCount, onClick: onOpenNotes },
    { key: 'errata', label: '纠错', count: errataCount, onClick: onOpenErrata },
    { key: 'suggest', label: '建议', onClick: onOpenSuggest },
  ].filter((it) => showSuggest || it.key !== 'suggest');

  /**
   * 检索框：全库实时检索。
   *
   * **置于右侧下拉簇之前**（宽屏：「设置」齿轮之前；窄屏：「更多」之前）——
   * 故两端皆以「下拉钮」为参照，检索在其左，一如手机之惯例。
   * 窄屏则默认收为 **15px**（仅余放大镜之钮），聚焦方展开。
   */
  const searchBox = (
    <div
      className={`titlebar-search${compact ? ' is-compact' : ''}`}
      data-tauri-drag-region="false"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={compact ? () => inputRef.current?.focus() : undefined}
    >
      <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true">
        <circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path d="M12.8 12.8 L17 17" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
      <input
        ref={inputRef}
        value={query}
        onChange={(e) => onQueryChange(e.target.value)}
        onFocus={onFocusSearch}
        placeholder="检索全库（篇名 / 译者 / 藏经编号 / 正文）"
        aria-label="检索全库"
      />
      {/* 快捷键提示与清空钮：窄屏收窄时无地可陈，故隐之 */}
      {!compact &&
        (query ? (
          <button
            type="button"
            className="tool-text"
            onClick={() => onQueryChange('')}
            title="清空"
          >
            清空
          </button>
        ) : (
          <span className="search-kbd">⌘K</span>
        ))}
    </div>
  );

  return (
    <header
      className={`titlebar${compact ? ' is-compact' : ''}`}
      data-tauri-drag-region
    >
      <div className="titlebar-brand">
        <span className="titlebar-seal" aria-hidden="true">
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
            <circle
              cx="22"
              cy="22"
              r="14.6"
              fill="none"
              stroke="currentColor"
              strokeWidth="0.9"
              opacity="0.5"
            />
          </svg>
        </span>
        <span className="titlebar-name">阅藏</span>
        <span className="titlebar-tag">遍阅大藏 · 云水禅心</span>
      </div>

      {/* 左：大家热读、书架、已读、批注、纠错、建议
          —— 窄屏（移动端）则并入「更多」下拉，故此处不显。 */}
      {!compact && (
      <div className="titlebar-tools">
        <button
          type="button"
          className="titlebar-tool"
          onClick={onOpenHot}
          title="大家热读 —— 众人共读之篇，依阅读量排序"
        >
          <span className="serif">大家热读</span>
        </button>
        <button type="button" className="titlebar-tool" onClick={onOpenShelf} title="书架">
          <span className="serif">书架</span>
          {shelfCount > 0 && <span className="titlebar-tool-count">({shelfCount})</span>}
        </button>
        <button
          type="button"
          className="titlebar-tool"
          onClick={onOpenRead}
          title="已读 —— 所读过之篇目，依阅读进度排序"
        >
          <span className="serif">已读</span>
          {readCount > 0 && <span className="titlebar-tool-count">({readCount})</span>}
        </button>
        <button type="button" className="titlebar-tool" onClick={onOpenNotes} title="批注">
          <span className="serif">批注</span>
          {notesCount > 0 && <span className="titlebar-tool-count">({notesCount})</span>}
        </button>
        <button type="button" className="titlebar-tool" onClick={onOpenErrata} title="纠错">
          <span className="serif">纠错</span>
          {errataCount > 0 && <span className="titlebar-tool-count">({errataCount})</span>}
        </button>
        {showSuggest && (
          <button
            type="button"
            className="titlebar-tool"
            onClick={onOpenSuggest}
            title="建议 —— 陈述您之改进意见，将自动提交为 GitHub issue"
          >
            <span className="serif">建议</span>
          </button>
        )}

        {/* 卷品层次目录：与诸工具同列（卷为组，品从之） */}
        {toc.length > 0 && (
          <div
            ref={tocRef}
            className="titlebar-toc"
            data-tauri-drag-region="false"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className={`titlebar-toc-btn${tocOpen ? ' is-open' : ''}`}
              onClick={() => setTocOpen((v) => !v)}
              title="卷品目录 —— 依卷（品）分层，点之即至"
              aria-expanded={tocOpen}
            >
              <span className="serif">目录</span>
              <span className="mono titlebar-toc-count">{toc.length}</span>
              <svg viewBox="0 0 10 6" width="9" height="6" aria-hidden="true">
                <path
                  d="M1 1l4 4 4-4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>

            {tocOpen && (
              <div className="titlebar-toc-panel">
                {tocTree.map((group, gi) => (
                  <div key={gi} className="titlebar-toc-group">
                    {group.volume && (
                      <button
                        type="button"
                        className="titlebar-toc-item is-volume"
                        onClick={() => {
                          onTocSelect?.(group.volume!.i);
                          setTocOpen(false);
                        }}
                        title={group.volume.text}
                      >
                        {group.volume.text}
                      </button>
                    )}
                    {group.items.map((t) => (
                      <button
                        key={t.i}
                        type="button"
                        className="titlebar-toc-item is-section"
                        onClick={() => {
                          onTocSelect?.(t.i);
                          setTocOpen(false);
                        }}
                        title={t.text}
                      >
                        {t.text}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
      )}

      {/* 窄屏：「更多」下拉 —— 收纳一级目录与顶栏工具
          （宽屏则此钮不显，各项仍平陈于顶栏与左栏）。 */}
      {/* 窄屏：顶栏「通览」—— 一级目录自左至右平陈
          （首页、大藏经、入门、禅宗、专辑、近代著作、关于），
          宽度不足者折入右侧之「更多」下拉。 */}
      {compact && (
        <>
          {/* 量测容器：脱离文档流而量各项目之真实宽度 */}
          <div ref={navMeasureRef} className="titlebar-nav-measure" aria-hidden="true">
            {nav.map((item) => (
              <span key={item.key} className="titlebar-nav-item">
                <span className="serif">{item.label}</span>
              </span>
            ))}
          </div>

          <nav ref={navStripRef} className="titlebar-nav" aria-label="一级目录">
            {nav.slice(0, inlineCount).map((item) =>
              item.kind === 'leaf' ? (
                <button
                  key={item.key}
                  type="button"
                  className={`titlebar-nav-item${isNavActive(item.route) ? ' is-active' : ''}`}
                  style={
                    isNavActive(item.route) && item.accent
                      ? { color: ACCENT_VAR[item.accent] }
                      : undefined
                  }
                  onClick={() => onNavigate?.(item.route)}
                  title={item.label}
                  aria-current={isNavActive(item.route) ? 'page' : undefined}
                >
                  <span className="serif">{item.label}</span>
                </button>
              ) : (
                /* 组（专辑）：点之展其下拉，列诸专辑 */
                <div key={item.key} ref={inlineGroupRef} className="titlebar-nav-group">
                  <button
                    type="button"
                    className={`titlebar-nav-item${inlineGroupOpen ? ' is-open' : ''}`}
                    onClick={() => setInlineGroupOpen((v) => !v)}
                    aria-expanded={inlineGroupOpen}
                    title={`${item.label} —— 点之展其专辑`}
                  >
                    <span className="serif">{item.label}</span>
                    <svg viewBox="0 0 10 6" width="8" height="5" aria-hidden="true">
                      <path
                        d="M1 1l4 4 4-4"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </button>

                  {inlineGroupOpen && (
                    <div className="titlebar-nav-group-panel" role="menu">
                      {item.children.map((c) => (
                        <button
                          key={c.key}
                          type="button"
                          role="menuitem"
                          className={`more-menu-item is-child${
                            isNavActive(c.route) ? ' is-active' : ''
                          }`}
                          style={
                            isNavActive(c.route) && c.accent
                              ? { color: ACCENT_VAR[c.accent] }
                              : undefined
                          }
                          onClick={() => {
                            setInlineGroupOpen(false);
                            onNavigate?.(c.route);
                          }}
                        >
                          <span className="more-menu-glyph">{c.glyph}</span>
                          <span className="more-menu-label">{c.label}</span>
                          {c.count !== undefined && (
                            <span className="more-menu-count">
                              {c.count.toLocaleString('en-US')}
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ),
            )}
          </nav>
        </>
      )}

      {/* 窄屏：检索框置于「更多」下拉之前（宽屏则置于「设置」之前，见下） */}
      {compact && searchBox}

      {/* 窄屏：「更多」下拉 —— 收纳折叠之目录项与顶栏工具
          （宽屏则此钮不显，各项仍平陈于顶栏与左栏）。 */}
      {compact && (
        <div
          ref={moreRef}
          className="titlebar-more"
          data-tauri-drag-region="false"
          onMouseDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className={`titlebar-btn${moreOpen ? ' is-open' : ''}`}
            onClick={() => setMoreOpen((v) => !v)}
            title="更多 —— 目录与功能"
            aria-label="更多"
            aria-expanded={moreOpen}
          >
            <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
              <g stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
                <path d="M4 7h16M4 12h16M4 17h16" />
              </g>
            </svg>
          </button>

          {moreOpen && (
            <div className="titlebar-more-menu" role="menu">
              {/* 折叠之目录项（宽度不足者） */}
              {foldedItems.length > 0 && (
                <div className="more-menu-group">
                  <div className="more-menu-title">目录</div>
                  {foldedItems.map((it) => (
                    <div key={it.key}>
                      <button
                        type="button"
                        role="menuitem"
                        className={`more-menu-item${it.active ? ' is-active' : ''}${
                          it.group ? ' is-group' : ''
                        }`}
                        style={
                          it.active && it.accent
                            ? { color: ACCENT_VAR[it.accent] }
                            : undefined
                        }
                        onClick={it.onClick}
                        aria-expanded={it.group ? it.expanded : undefined}
                      >
                        {it.glyph && <span className="more-menu-glyph">{it.glyph}</span>}
                        <span className="more-menu-label">{it.label}</span>
                        {it.count !== undefined && (
                          <span className="more-menu-count">
                            {it.count.toLocaleString('en-US')}
                          </span>
                        )}
                        {it.group && (
                          <span className="more-menu-caret" aria-hidden="true">
                            {it.expanded ? '▾' : '▸'}
                          </span>
                        )}
                      </button>

                      {/* 组之下诸子项（专辑）—— 各皆可点而往之 */}
                      {it.group && it.expanded && (
                        <div className="more-menu-children">
                          {it.group.children.map((c) => (
                            <button
                              key={c.key}
                              type="button"
                              role="menuitem"
                              className={`more-menu-item is-child${
                                isNavActive(c.route) ? ' is-active' : ''
                              }`}
                              style={
                                isNavActive(c.route) && c.accent
                                  ? { color: ACCENT_VAR[c.accent] }
                                  : undefined
                              }
                              onClick={() => {
                                setMoreOpen(false);
                                onNavigate?.(c.route);
                              }}
                            >
                              <span className="more-menu-glyph">{c.glyph}</span>
                              <span className="more-menu-label">{c.label}</span>
                              {c.count !== undefined && (
                                <span className="more-menu-count">
                                  {c.count.toLocaleString('en-US')}
                                </span>
                              )}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* 功能（自顶栏工具组移来） */}
              <div className="more-menu-group">
                <div className="more-menu-title">功能</div>
                {moreTools.map((it) => (
                  <button
                    key={it.key}
                    type="button"
                    role="menuitem"
                    className="more-menu-item"
                    onClick={() => {
                      setMoreOpen(false);
                      it.onClick();
                    }}
                  >
                    <span className="more-menu-label">{it.label}</span>
                    {it.count !== undefined && it.count > 0 && (
                      <span className="more-menu-count">({it.count})</span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 右：检索框（宽屏时）、设置（齿轮）与切换主题 —— 恒居标题栏最右端 */}
      <div className="titlebar-right">
        {/* 宽屏：检索框置于「设置」下拉之前；窄屏则已置于「更多」之前（见上） */}
        {!compact && searchBox}

        {/* 设置（齿轮）+ 下拉菜单：贴按钮下缘、右对齐（菜单结构可扩展） */}
        <div
          ref={menuRef}
          className="titlebar-settings"
          data-tauri-drag-region="false"
          onMouseDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className="titlebar-btn"
            onClick={() => setMenuOpen((v) => !v)}
            title="设置"
            aria-label="设置"
            aria-expanded={menuOpen}
          >
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" aria-hidden="true">
              <g stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
              </g>
            </svg>
          </button>
          {menuOpen && (
            <div className="titlebar-settings-menu" role="menu">
              {/* 「关于阅藏」：窄屏时一级目录移入「更多」，故此页另置于设置。 */}
              {aboutNavItem && (
                <button
                  type="button"
                  role="menuitem"
                  className="settings-menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    onNavigate?.(aboutNavItem.route);
                  }}
                >
                  <span className="settings-menu-label">关于阅藏</span>
                  <span className="settings-menu-desc">缘起、内容来源与体例说明</span>
                </button>
              )}
              {menuItems.map((it) => (
                <button
                  key={it.key}
                  type="button"
                  role="menuitem"
                  className="settings-menu-item"
                  disabled={it.disabled}
                  onClick={it.onClick}
                >
                  <span className="settings-menu-label">{it.label}</span>
                  {it.desc && <span className="settings-menu-desc">{it.desc}</span>}
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          className="titlebar-btn"
          onClick={onToggleTheme}
          title={theme === 'ink' ? '切换至素白' : '切换至墨夜'}
          aria-label="切换主题"
        >
          {theme === 'ink' ? (
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
              <circle cx="8" cy="8" r="3.2" fill="currentColor" />
              <g stroke="currentColor" strokeWidth="1.3" strokeLinecap="round">
                <path d="M8 1v1.8M8 13.2V15M1 8h1.8M13.2 8H15M3.1 3.1l1.3 1.3M11.6 11.6l1.3 1.3M12.9 3.1l-1.3 1.3M4.4 11.6l-1.3 1.3" />
              </g>
            </svg>
          ) : (
            <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
              <path
                d="M13.2 9.6A5.6 5.6 0 0 1 6.4 2.8 5.6 5.6 0 1 0 13.2 9.6Z"
                fill="currentColor"
              />
            </svg>
          )}
        </button>
      </div>
    </header>
  );
}
