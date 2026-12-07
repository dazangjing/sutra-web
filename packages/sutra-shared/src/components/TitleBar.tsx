import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { ACCENT_VAR } from '../lib/collections.ts';
import { LOCALES, getLocale, setLocale, useT } from '../i18n/index.ts';
import type { Locale } from '../i18n/index.ts';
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

/**
 * 菜单之**键盘导航**（ARIA 菜单模式）——
 * ↑↓ 于诸项间循环移动、Home／End 至首尾。
 *
 * 菜单本已具 `role="menu"`／`role="menuitem"` 与 `aria-expanded`
 * （语义已备），然**方向键不可用** —— 键盘用户只可 Tab 而来，
 * 逐项按 Tab 甚缓，且与 macOS 之习惯相悖。
 * （此坑已踩：语义备而不用，等于未备。）
 *
 * @param e 键盘事件（须自菜单容器上接）
 */
function menuNavKeys(e: React.KeyboardEvent<HTMLElement>): void {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') {
    return;
  }
  const items = Array.from(
    e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])'),
  );
  if (!items.length) return;
  e.preventDefault();
  const cur = items.indexOf(document.activeElement as HTMLElement);
  let next: number;
  if (e.key === 'Home') next = 0;
  else if (e.key === 'End') next = items.length - 1;
  else if (e.key === 'ArrowDown') next = cur < 0 ? 0 : (cur + 1) % items.length;
  else next = cur < 0 ? items.length - 1 : (cur - 1 + items.length) % items.length;
  items[next]?.focus();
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
  const t = useT();
  const locale = getLocale();
  // ── 设置（齿轮）下拉 ──────────────────────────────────────
  const [menuOpen, setMenuOpen] = useState(false);
  // ── 语言（地球）下拉 ──────────────────────────────────────
  const [langOpen, setLangOpen] = useState(false);
  // ── 更多（三横）下拉 —— 窄屏时收纳一级目录与顶栏工具 ──────
  const [moreOpen, setMoreOpen] = useState(false);
  // ── 卷品目录（下拉） ──────────────────────────────────────
  const [tocOpen, setTocOpen] = useState(false);
  const tocRef = useRef<HTMLDivElement>(null);
  /** 导出进行中禁用导出项（防重复触发） */
  const [exporting, setExporting] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  const langRef = useRef<HTMLDivElement>(null);

  /** 点外部或按 Escape 时收起 */
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        menuRef.current?.querySelector<HTMLElement>('button')?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  /** 语言下拉：点外部或按 Escape 时收起 */
  useEffect(() => {
    if (!langOpen) return;
    const onDown = (e: MouseEvent) => {
      if (langRef.current && !langRef.current.contains(e.target as Node)) {
        setLangOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLangOpen(false);
        langRef.current?.querySelector<HTMLElement>('button')?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [langOpen]);

  /** 更多下拉：点外部或按 Escape 时收起 */
  useEffect(() => {
    if (!moreOpen) return;
    const onDown = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMoreOpen(false);
        moreRef.current?.querySelector<HTMLElement>('button')?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [moreOpen]);

  /**
   * 菜单开启则**焦点落于首项**，关闭则**归予触发之钮** ——
   * 键盘用户据此知身在何处（ARIA 菜单模式之通例）。
   */
  useEffect(() => {
    const pairs: [boolean, React.RefObject<HTMLDivElement> | null][] = [
      [menuOpen, menuRef],
      [langOpen, langRef],
      [moreOpen, moreRef],
    ];
    for (const [open, ref] of pairs) {
      const box = ref?.current;
      if (!open || !box) continue;
      const first = box.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])');
      first?.focus();
    }
  }, [menuOpen, langOpen, moreOpen]);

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
      label: t('titlebar.menu.export'),
      desc: t('titlebar.menu.export.desc'),
      disabled: exporting,
      onClick: runExport,
    },
    {
      key: 'check-update',
      label: t('titlebar.menu.update'),
      desc: t('titlebar.menu.update.desc'),
      onClick: () => {
        setMenuOpen(false);
        onCheckUpdate();
      },
    },
    {
      key: 'about-software',
      label: t('titlebar.menu.about'),
      desc: t('titlebar.menu.about.desc'),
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
   * 手机之宽不足以陈顶栏之六工具与一级目录之六项，故二者皆并入此：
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
   * 关于），自左至右依次；**宽度不足则折叠下拉**（余者入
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
    /** 「关于阅藏」之项 —— **不入「更多」下拉**（见下） */
    isAbout?: boolean;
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
          isAbout: item.route.kind === 'about',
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
   *
   * ⚠ **「关于阅藏」不入此下拉** —— 该页另置于**设置**下拉（见 `aboutNavItem`），
   * 免同一页两处可入。故于折叠**之后**过滤（过滤若在折叠之前，
   * 则项之索引与 `inlineCount` 错位，平陈／折叠之界即乱）。
   */
  const foldedItems = moreItems
    .slice(Number.isFinite(inlineCount) ? inlineCount : moreItems.length)
    .filter((it) => !it.isAbout);

  /**
   * 窄屏「更多」下拉中之功能项（自顶栏工具组移来）。
   *
   * 与宽屏之工具组同序、同名、同计数，俾两端语义一致。
   * 「建议」一项可由 `showSuggest` 隐去（鸿蒙端不显）。
   */
  const moreTools: { key: string; label: string; count?: number; onClick: () => void }[] = [
    { key: 'hot', label: t('titlebar.hot'), onClick: onOpenHot },
    { key: 'shelf', label: t('titlebar.shelf'), count: shelfCount, onClick: onOpenShelf },
    { key: 'read', label: t('titlebar.read'), count: readCount, onClick: onOpenRead },
    { key: 'notes', label: t('titlebar.notes'), count: notesCount, onClick: onOpenNotes },
    { key: 'errata', label: t('titlebar.errata'), count: errataCount, onClick: onOpenErrata },
    { key: 'suggest', label: t('titlebar.suggest'), onClick: onOpenSuggest },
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
      <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
        <g stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="10.5" cy="10.5" r="6.4" fill="none" />
          <path d="M15.4 15.4 L20.4 20.4" />
        </g>
      </svg>
      <input
        ref={inputRef}
        value={query}
        onChange={(e) => onQueryChange(e.target.value)}
        onFocus={onFocusSearch}
        placeholder={t('titlebar.search.placeholder')}
        aria-label={t('titlebar.search.aria')}
      />
      {/* 快捷键提示与清空钮：窄屏收窄时无地可陈，故隐之 */}
      {!compact &&
        (query ? (
          <button
            type="button"
            className="tool-text"
            onClick={() => onQueryChange('')}
            title={t('titlebar.search.clear')}
          >
            {t('titlebar.search.clear')}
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
        <span className="titlebar-name">{t('app.name')}</span>
        <span className="titlebar-tag">{t('app.tagline')}</span>
      </div>

      {/* 左：大家热读、书架、已读、批注、纠错、建议
          —— 窄屏（移动端）则并入「更多」下拉，故此处不显。 */}
      {!compact && (
      <div className="titlebar-tools">
        <button
          type="button"
          className="titlebar-tool"
          onClick={onOpenHot}
          title={t('titlebar.hot.title')}
        >
          <span className="serif">{t('titlebar.hot')}</span>
        </button>
        <button type="button" className="titlebar-tool" onClick={onOpenShelf} title={t('titlebar.shelf')}>
          <span className="serif">{t('titlebar.shelf')}</span>
          {shelfCount > 0 && <span className="titlebar-tool-count">({shelfCount})</span>}
        </button>
        <button
          type="button"
          className="titlebar-tool"
          onClick={onOpenRead}
          title={t('titlebar.read.title')}
        >
          <span className="serif">{t('titlebar.read')}</span>
          {readCount > 0 && <span className="titlebar-tool-count">({readCount})</span>}
        </button>
        <button type="button" className="titlebar-tool" onClick={onOpenNotes} title={t('titlebar.notes')}>
          <span className="serif">{t('titlebar.notes')}</span>
          {notesCount > 0 && <span className="titlebar-tool-count">({notesCount})</span>}
        </button>
        <button type="button" className="titlebar-tool" onClick={onOpenErrata} title={t('titlebar.errata')}>
          <span className="serif">{t('titlebar.errata')}</span>
          {errataCount > 0 && <span className="titlebar-tool-count">({errataCount})</span>}
        </button>
        {showSuggest && (
          <button
            type="button"
            className="titlebar-tool"
            onClick={onOpenSuggest}
            title={t('titlebar.suggest.title')}
          >
            <span className="serif">{t('titlebar.suggest')}</span>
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
              title={t('titlebar.toc.title')}
              aria-expanded={tocOpen}
            >
              <span className="serif">{t('titlebar.toc')}</span>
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
          （首页、大藏经、入门、禅宗、专辑、关于），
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

          <nav ref={navStripRef} className="titlebar-nav" aria-label={t('titlebar.nav.aria')}>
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
                    title={t('titlebar.albumGroup', { label: item.label })}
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
            title={t('titlebar.more.title')}
            aria-label={t('titlebar.more')}
            aria-expanded={moreOpen}
          >
            <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
              <g stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
                <path d="M4 7h16M4 12h16M4 17h16" />
              </g>
            </svg>
          </button>

          {moreOpen && (
            <div className="titlebar-more-menu" role="menu" onKeyDown={menuNavKeys}>
              {/* 折叠之目录项（宽度不足者） */}
              {foldedItems.length > 0 && (
                <div className="more-menu-group">
                  <div className="more-menu-title">{t('titlebar.nav.group')}</div>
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

              {/* 外观与语言（窄屏时自顶栏移来 —— 顶栏之地不足以容
                  三枚 44pt 之触控钮，故入「更多」） */}
              <div className="more-menu-group">
                <div className="more-menu-title">{t('titlebar.appearance.group')}</div>
                <button
                  type="button"
                  role="menuitem"
                  className="more-menu-item"
                  onClick={() => {
                    setMoreOpen(false);
                    onToggleTheme();
                  }}
                >
                  <span className="more-menu-label">
                    {theme === 'ink' ? t('titlebar.theme.toPaper') : t('titlebar.theme.toInk')}
                  </span>
                </button>
                {LOCALES.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    role="menuitem"
                    className={`more-menu-item${l.id === locale ? ' is-active' : ''}`}
                    aria-current={l.id === locale ? 'true' : undefined}
                    onClick={() => {
                      setMoreOpen(false);
                      setLocale(l.id as Locale);
                    }}
                  >
                    <span className="more-menu-label">{l.label}</span>
                    {l.id === locale && <span className="more-menu-count">✓</span>}
                  </button>
                ))}
              </div>

              {/* 功能（自顶栏工具组移来） */}
              <div className="more-menu-group">
                <div className="more-menu-title">{t('titlebar.nav.func')}</div>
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

        {/* 界面语言（地球）—— 置于「设置」之前
            窄屏（移动端）则移入「更多」下拉（见上）：顶栏之地不足以
            容三枚 44pt 之触控钮，且溢出之项宜入「更多」（Apple HIG）。 */}
        {!compact && (
        <div
          ref={langRef}
          className="titlebar-lang"
          data-tauri-drag-region="false"
          onMouseDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className={`titlebar-btn${langOpen ? ' is-open' : ''}`}
            onClick={() => setLangOpen((v) => !v)}
            title={t('titlebar.lang.title')}
            aria-label={t('titlebar.lang.aria')}
            aria-expanded={langOpen}
          >
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" aria-hidden="true">
              <g stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="8.6" />
                <path d="M3.4 12h17.2M12 3.4c2.4 2.5 3.6 5.4 3.6 8.6s-1.2 6.1-3.6 8.6c-2.4-2.5-3.6-5.4-3.6-8.6S9.6 5.9 12 3.4z" />
              </g>
            </svg>
          </button>
          {langOpen && (
            <div className="titlebar-lang-menu" role="menu" onKeyDown={menuNavKeys}>
              {LOCALES.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  role="menuitem"
                  className={`settings-menu-item${l.id === locale ? ' is-active' : ''}`}
                  aria-current={l.id === locale ? 'true' : undefined}
                  onClick={() => {
                    setLocale(l.id as Locale);
                    setLangOpen(false);
                  }}
                >
                  <span className="settings-menu-label">{l.label}</span>
                  {l.id === locale && <span className="settings-menu-desc">✓</span>}
                </button>
              ))}
            </div>
          )}
        </div>
        )}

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
            title={t('titlebar.settings')}
            aria-label={t('titlebar.settings')}
            aria-expanded={menuOpen}
          >
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" aria-hidden="true">
              <g stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
              </g>
            </svg>
          </button>
          {menuOpen && (
            <div className="titlebar-settings-menu" role="menu" onKeyDown={menuNavKeys}>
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
                  <span className="settings-menu-label">{t('titlebar.menu.aboutYuezan')}</span>
                  <span className="settings-menu-desc">{t('titlebar.menu.aboutYuezan.desc')}</span>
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

        {/* 切换主题：宽屏独立成钮；窄屏移入「更多」下拉（见上） */}
        {!compact && (
        <button
          type="button"
          className="titlebar-btn"
          onClick={onToggleTheme}
          title={theme === 'ink' ? t('titlebar.theme.toPaper') : t('titlebar.theme.toInk')}
          aria-label={t('titlebar.theme.aria')}
        >
          {theme === 'ink' ? (
            <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
              <circle cx="12" cy="12" r="4.8" fill="currentColor" />
              <g stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
                <path d="M12 1.8v2.4M12 19.8v2.4M1.8 12h2.4M19.8 12h2.4M4.6 4.6l1.7 1.7M17.7 17.7l1.7 1.7M19.4 4.6l-1.7 1.7M6.3 17.7l-1.7 1.7" />
              </g>
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
              <path
                d="M19.8 14.4A8.4 8.4 0 0 1 9.6 4.2 8.4 8.4 0 1 0 19.8 14.4Z"
                fill="currentColor"
              />
            </svg>
          )}
        </button>
        )}
      </div>
    </header>
  );
}
