import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { ACCENT_VAR } from '../lib/collections.ts';
import { LOCALES, setLocale, useLocale, useT } from '../i18n/index.ts';
import type { Locale } from '../i18n/index.ts';
import { sameRoute, type Route } from '../lib/types.ts';
import { useIsNarrow } from '../lib/use-media-query.ts';
import type { ServiceMode } from '../lib/service-mode.ts';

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
  /**
   * **回车即检索**（显式触发一次检索，不待输入之防抖）。
   *
   * 不传则回车无特别作用 —— 然此时「按回车检索不出内容」之疑起
   * （读者按之，键盘收起而输入框失焦，状似无应）。
   * 故两端皆传之（移动端尤须 —— 软键盘之「搜索」键即由此）。
   */
  onSubmitSearch?: (q: string) => void;
  /**
   * 开启建议提交页
   *
   * ⚠ **顶栏之工具组唯余此钮** —— 大家热读／书架／已读／批注／纠错／
   * 分享六者之入口在**「我的」**（一级目录，其下分六 tab），
   * 故此处不传其回调（共享层亦无其钮）。
   */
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
  /**
   * 当前之服务模式（基本功能服务 / 全量功能服务）。
   *
   * **缺省为「全量功能服务」** —— 基本档之下不提供联网之附加功能
   * （「检查更新」之项遂隐，见 `menuItems` 之构造）。
   */
  serviceMode?: ServiceMode;
  /** 设定服务模式（择于「设置」下拉之「服务模式」组） */
  onServiceModeChange?: (m: ServiceMode) => void;
  /** 「隐私声明」（设置下拉菜单项；不传则不陈此项） */
  onOpenPrivacy?: () => void;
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
  /**
   * **当前路由之全**（用于「我的」五目之精确高亮）。
   *
   * `routeKind` 不足以辨「我的」之五目 —— 彼五者皆为 `kind: 'mine'`，
   * 唯 `tab` 异，故须以 `sameRoute` 比之（传 `route` 即得此能）。
   * 不传则退化为「同 kind 即高亮」（旧法）。
   */
  route?: Route;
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
    e.currentTarget.querySelectorAll<HTMLElement>(
      // 「服务模式」之两项为 `menuitemradio`（单选之语义），
      // 故须一并纳入方向键之循环 —— 否则 ↑↓ 掠过之。
      '[role="menuitem"],[role="menuitemradio"]',
    ),
  ).filter((el) => !el.hasAttribute('disabled'));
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
  onSubmitSearch,
  onOpenSuggest,
  showSuggest = true,
  onExportMy,
  onCheckUpdate,
  onAboutSoftware,
  serviceMode = 'full',
  onServiceModeChange,
  onOpenPrivacy,
  inputRef,
  toc = [],
  onTocSelect,
  nav = [],
  onNavigate,
  compact = false,
  routeKind = 'home',
  route,
  activeSlug = null,
  openMoreSignal = 0,
}: Props) {
  const t = useT();
  // 须用响应式之 `useLocale()` —— `getLocale()` 为非响应式读取，
  // 切语言时其值不随之变（现因 `useT()` 之订阅而侥幸正确，然乃巧合）。
  const locale = useLocale();
  /**
   * 是否为**平板形态**（移动端而视口宽于 560px 者）。
   *
   * 移动端恒传 `compact`（一级目录入顶栏通览，故左栏不复存在），
   * 然**平板横向空间充裕**，若仍同手机般将「书架」等工具深埋于
   * 「更多」下拉之末（实测：该下拉内容 623px 超可视 458–520px，
   * 「书架」项落在折叠线之下），读者遂「找不到收藏」
   * （AGC 机器检测即报「平板上『收藏』按钮无法正常工作」——
   *  HarmonyOS 7.0.0／MatePad 11.5 S／API 26.0.1）。
   *
   * 故平板之制：**一级目录仍通览顶栏**（`compact` 之义），
   * 而**工具组平陈**于顶栏（「书架」直达），与桌面同形。
   */
  const isTablet = compact && !useIsNarrow();
  /**
   * 平板之**工具组**是否平陈于顶栏（「书架」直达）。
   *
   * **空间不足时折入「更多」** —— 顶栏之地有限，而工具组之钮
   * **不可压缩**（压缩则钮内文字溢出钮外，与相邻之钮重叠；
   * AGC 机器检测即报平板上「页面元素和内容重叠」——
   * MatePad 11.5 S／API 26.0.1／英文界面）。
   * 故不足时**整组**折入「更多」，而非令其挤作一团。
   *
   * ⚠ **平板上「工具组平陈」之制不可废** —— 否则「收藏」（书架）
   * 深埋于「更多」下拉之末，读者「找不到收藏」
   * （AGC 机器检测曾报「平板上『收藏』按钮无法正常工作」）。
   * 故折叠之序为：**先折一级目录之通览**（其可全折入「更多」），
   * **工具组则最后乃折**（且仅当顶栏实不容之）。
   */
  const [toolsFolded, setToolsFolded] = useState(false);
  /** 工具组是否平陈于顶栏（平板且宽度足） */
  const toolsInline = isTablet && !toolsFolded;
  /** 顶栏本身（量其可用宽，判顶栏是否容得下工具组） */
  const barRef = useRef<HTMLElement>(null);
  /** 平板之工具组（量其自然宽） */
  const toolsRef = useRef<HTMLDivElement>(null);
  /** 工具组之自然宽（折叠后沿用末次所量，俾窗口变宽时得以复陈） */
  const toolsWidthRef = useRef(0);
  // ── 设置（齿轮）下拉 ──────────────────────────────────────
  const [menuOpen, setMenuOpen] = useState(false);
  // ── 语言（地球）下拉 ──────────────────────────────────────
  const [langOpen, setLangOpen] = useState(false);
  /** 语言**列表**之展开态（折叠式语言菜单） */
  const [langListOpen, setLangListOpen] = useState(false);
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

  /**
   * 设置菜单项（可扩展之列表）
   *
   * ⚠ **「版本与更新」于基本功能服务之下亦陈之** —— 该项**已改为离线**
   * （径列当前版本与手动更新链接，不发出任何网络请求），故不违基本档
   * 之约（不收集个人信息、不主动联网）；读者仍当随时得知当前版本与
   * 升级之途。
   * ⚠ **勿因其「含下载链接」而隐之** —— 链接须读者主动点击方离开
   * 本应用，与「建议提交」之自动联网异。
   */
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
   * 服务模式之两项（基本功能服务 / 全量功能服务）。
   *
   * 单选之语义（`menuitemradio`），故以 `aria-checked` 标其择。
   * **恒陈之** —— 基本档之下亦须可复归全量档（否则用户无从复归）。
   */
  const serviceModeItems: { mode: ServiceMode; label: string; desc: string }[] = [
    {
      mode: 'basic',
      label: t('titlebar.serviceMode.basic'),
      desc: t('titlebar.serviceMode.basicDesc'),
    },
    {
      mode: 'full',
      label: t('titlebar.serviceMode.full'),
      desc: t('titlebar.serviceMode.fullDesc'),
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
   *
   * ⚠ **「我的」之五目须比其 `tab`** —— 彼五者同为 `kind: 'mine'`，
   * 若仅比 kind，则五目皆显 active。故有 `route` 时以 `sameRoute` 判之。
   */
  const isNavActive = (r: Route) => {
    if (r.kind === 'collection') {
      // **须当前确在集合页方为 active** —— `activeSlug` 于正文页时
      // 仍记其所属之集合（以回溯面包屑），若不辨当前之路由，
      // 则在首页时旧集合项亦显 active（此坑已踩）。
      if (routeKind !== 'collection' && routeKind !== 'doc') return false;
      return activeSlug === r.slug;
    }
    if (route) return sameRoute(r, route);
    return r.kind === routeKind;
  };

  /**
   * 当前路由是否落在某组之内（组之题亦随之高亮）。
   *
   * 「我的」与「专辑」皆组 —— 读者身在其中时，组之题当示其在焉。
   */
  const groupHolds = (item: TitleBarNavItem): boolean =>
    item.kind === 'group' && item.children.some((c) => isNavActive(c.route));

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
  /**
   * **平陈于顶栏之组之下拉**（「我的」／「宗门」）—— 展开者。
   *
   * ⚠ **以 key 记展开之组，非一布尔** —— 曩者 `inlineGroupOpen` 为
   * 单一布尔，故点「我的」时**「宗门」之面板亦同展**（两个面板并存，
   * 读者见两列浮层交叠 —— 实测 820px 平板即此）。
   * 今记展开者之 key，一时刻唯开一组。
   */
  const [inlineOpenKey, setInlineOpenKey] = useState<string | null>(null);
  /**
   * 面板之**视口坐标**（`position: fixed` 之 `left`／`top`）。
   *
   * ⚠ **面板须为 `fixed`，不可为 `absolute`** ——
   * `.titlebar-nav` 有 `overflow: hidden`（裁通览条以免横向溢出），
   * 绝对定位之面板溢出其父，遂**被裁而不可见**：
   * DOM 中有（实测 390px：`x=167 y=51 150×198`），
   * 而 `elementFromPoint` 命中者为 `H1.home-title` —— 读者只当「无下拉」。
   * `fixed` 不受祖先 `overflow` 之裁，故改之。
   */
  const [inlinePanelPos, setInlinePanelPos] = useState<{ left: number; top: number } | null>(null);
  const inlineGroupRef = useRef<HTMLDivElement>(null);

  /**
   * 平陈于顶栏之组下拉（「我的」／「宗门」）—— 点外部或按 Escape 时收起。
   *
   * ⚠ 面板为 `position: fixed`，**不在 `.titlebar-nav` 内**，
   * 故不可用 `navStripRef` 之内含判定；改为：
   * 点在面板或触发之钮之外者，收起。
   */
  useEffect(() => {
    if (!inlineOpenKey) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      // 点在组钮之上者，**勿在此收起** —— 否则「点同一钮以收起」会
      // 先收起（mousedown）再展开（click），遂收而不敛。
      if ((t as Element)?.closest?.('.titlebar-nav-group')) return;
      if (document.querySelector('.titlebar-nav-group-panel')?.contains(t)) return;
      setInlineOpenKey(null);
      setInlinePanelPos(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setInlineOpenKey(null);
        setInlinePanelPos(null);
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [inlineOpenKey]);

  /**
   * 量测并定折叠之界。
   *
   * **折叠之序（自先而后）**：
   *
   * ① **工具组**（仅平板）—— 顶栏之地不足时折入「更多」：
   *    判据为「一级目录之通览**一项亦不容**」——
   *    既不容，则宁舍工具组之平陈，使一级目录仍可通览
   *    （否则顶栏只剩工具而导航全没，读者「找不到分类」）。
   *    工具组既折，其诸工具（书架等）入「更多」之「功能」组
   *    （该组置于菜单之首，故「书架」仍在一眼可及之处）。
   * ② **一级目录之通览** —— 按实测之可用宽累加各项目之实宽，
   *    逾其限者折入「更多」。
   *    ⚠ **一项亦不容则全折**（旧法强陈一项，故其宽溢出通览条
   *    而被裁切，读者见「首页」半截 —— 此亦「布局异常」之一）。
   *
   * **可用宽之算** —— 不据实测之通览条宽（其宽随状态而变，
   * 推算另一状态时差一间隙即往复折叠 —— 此坑已踩），
   * 而**自顶栏之构成算之**：内容宽 − 固定诸项之宽 − 间隙 − 工具组之宽。
   * 如此，折叠与复陈之两判据互为反面，故无往复振荡。
   */
  const measureInline = useCallback(() => {
    const bar = barRef.current;
    const strip = navStripRef.current;
    const measure = navMeasureRef.current;
    if (!bar || !strip || !measure || nav.length === 0) return;

    // 量测容器内诸项之实宽（与实陈者同样式，故相符）
    const items = Array.from(measure.children) as HTMLElement[];
    const widths = items.map((el) => el.offsetWidth);
    const first = widths[0] ?? 0;

    // ── 顶栏之构成（据此算可用宽） ──
    const barCs = getComputedStyle(bar);
    const gap = parseFloat(barCs.columnGap || barCs.gap || '0') || 0;
    const barContent =
      bar.clientWidth - parseFloat(barCs.paddingLeft || '0') - parseFloat(barCs.paddingRight || '0');
    /** 固定诸项（品牌、检索、更多、设置）之宽之和（连其外边距） */
    let fixedW = 0;
    /** 顶栏之弹性项数（不含脱流之量测容器） */
    let itemCount = 0;
    for (const el of Array.from(bar.children) as HTMLElement[]) {
      const cs = getComputedStyle(el);
      if (cs.position === 'absolute') continue;
      itemCount += 1;
      if (el === strip || el === toolsRef.current) continue;
      fixedW +=
        el.offsetWidth + parseFloat(cs.marginLeft || '0') + parseFloat(cs.marginRight || '0');
    }

    // 工具组之自然宽（连其外边距；折叠时沿用末次所量）
    const toolsEl = toolsRef.current;
    if (toolsEl && toolsEl.offsetWidth > 0) {
      const cs = getComputedStyle(toolsEl);
      toolsWidthRef.current =
        toolsEl.offsetWidth + parseFloat(cs.marginLeft || '0') + parseFloat(cs.marginRight || '0');
    }
    const toolsW = toolsWidthRef.current;

    // 「工具组平陈」时，目录通览可得之宽（两种状态皆算此一值，
    // 故两判据互为反面，无往复折叠之虞）
    // 间隙之数随项数而变（工具组折叠则少一项、少一间隙）
    const gapsInline = gap * (toolsInline ? itemCount - 1 : itemCount);
    const gapsFolded = gap * (toolsInline ? itemCount - 2 : itemCount - 1);
    const availInline = barContent - fixedW - toolsW - gapsInline;
    const availFolded = barContent - fixedW - gapsFolded;

    // ① 工具组平陈而目录一项亦不容者，折工具组入「更多」
    if (toolsInline && availInline < first) {
      setToolsFolded(true);
      return;
    }

    // ② 工具组已折：若空间已足（容工具组 + 至少一项目录），则复陈之
    if (!toolsInline && isTablet && availInline >= first) {
      setToolsFolded(false);
      return;
    }

    // ③ 一级目录之通览：按可用宽累加（**一项亦不容则全折**，免裁切）
    const avail = Math.max(0, toolsInline ? availInline : availFolded);
    let used = 0;
    let count = 0;
    for (const w of widths) {
      if (used + w > avail) break;
      used += w;
      count += 1;
    }
    setInlineCount(count);
  }, [nav.length, toolsInline, isTablet]);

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
          active: groupHolds(item),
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
   * ⚠ **大家热读／书架／已读／批注／纠错／分享不在此处** ——
   * 六者之入口在**「我的」**（一级目录，其下分六 tab）；
   * 顶栏既陈一级目录之通览，复陈此六之快捷钮则冗，
   * 且挤占顶栏之地（窄屏尤甚）。
   * 今此组唯余「建议」（提交建议，与本地之记录无涉，故仍在顶栏）。
   * 「建议」一项可由 `showSuggest` 隐去（鸿蒙端不显）。
   */
  const moreTools: { key: string; label: string; count?: number; onClick: () => void }[] = [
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
      <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true">
        <circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path d="M12.8 12.8 L17 17" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
      <input
        ref={inputRef}
        value={query}
        onChange={(e) => onQueryChange(e.target.value)}
        onFocus={onFocusSearch}
        /**
         * **回车即检索**（显式触发，不待防抖）。
         *
         * 平时「输入即出结果」（防抖 140 ms），然**回车须另有其事**：
         * 移动端之软键盘「搜索/完成」键遂借此以 —— 读者按之即期结果立现，
         * 且键盘收起（`blur`），免其遮住结果。
         * 此前回车**全无作用**（读者以为「按了没用」）——
         * 且于移动端，键盘之搜索键有时收起键盘而输入框失焦，
         * 读者遂以为「检索不出内容」（此坑已踩，勿复）。
         */
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          onSubmitSearch?.(query);
          if (compact) inputRef.current?.blur();
        }}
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

  /**
   * 顶栏之工具组（**建议**与**卷品目录**）。
   *
   * ⚠ **大家热读／书架／已读／批注／纠错／分享不在此处** ——
   * 六者之入口在**「我的」**（一级目录，其下分六 tab）。
   * 顶栏既陈一级目录之通览（左栏或窄屏之通览条），
   * 复陈此六之快捷钮则冗，且挤占顶栏之地。
   *
   * **平板而顶栏之地不足者，折入「更多」** —— 此时本组移置于
   * **量测容器**之内（脱流而裁剪，不碍版面），以量其自然宽：
   * 俾窗口变宽时得以复陈；且**语言切换后其宽亦变**，
   * 不复量则判据失准（此坑已踩：英文之宽 494px 沿用于中文，
   * 致工具组折而不复）。
   */
  const toolsNode = (
    <div className="titlebar-tools" ref={toolsRef}>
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
  );

  return (
    <header
      ref={barRef}
      className={`titlebar${compact ? ' is-compact' : ''}`}
      data-tauri-drag-region
    >
      <div className="titlebar-brand">
        {/* 品牌 LOGO —— 应用图标之形制（圆相闭环 + 阅字）。
            色值与环半径皆实测自母本 `packages/sutra-shared/public/icon.png`
            （与发布站之站点图标同一描摹），故与应用图标、启动图标同形。 */}
        <span className="titlebar-logo" aria-hidden="true">
          <svg viewBox="0 0 412 412" width="100%" height="100%">
            <rect width="412" height="412" rx="74" fill="#2c3137" />
            <circle cx="206" cy="206" r="153" fill="none" stroke="#68d8c0" strokeWidth="10" />
            <circle cx="206" cy="206" r="121" fill="none" stroke="#3fa995" strokeWidth="3.5" />
            <text
              x="206"
              y="206"
              fontSize="100"
              textAnchor="middle"
              dominantBaseline="central"
              fill="#68d8c0"
              fontFamily="'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans CJK SC', sans-serif"
            >
              阅
            </text>
          </svg>
        </span>
        <span className="titlebar-name">{t('app.name')}</span>
        <span className="titlebar-tag">{t('app.tagline')}</span>
      </div>

      {/* 窄屏：顶栏「通览」—— 一级目录自左至右平陈
          （首页、大藏经、我的、入门、禅宗、专辑、关于），
          宽度不足者折入右侧之「更多」下拉。

          ⚠ **须在品牌之后、工具组之前** —— 一级目录乃读者之主干，
          当居顶栏之**左侧**（紧随品牌），工具组则退居其右。
          曩者工具组在前（平板上工具组平陈，故一级目录被推至顶栏中段偏右，
          读者「找不到分类」—— 此坑已踩，勿复）。 */}
      {compact && (
        <>
          {/* 量测容器：脱离文档流而量各项目之真实宽度 */}
          <div ref={navMeasureRef} className="titlebar-nav-measure" aria-hidden="true">
            {nav.map((item) => (
              <span key={item.key} className="titlebar-nav-item">
                <span className="serif">{item.label}</span>
              </span>
            ))}
            {/* 折叠入「更多」之工具组 —— 移置于此，以量其自然宽
                （脱流而裁剪，故不碍版面；见 `toolsNode` 之注）。 */}
            {toolsFolded && toolsNode}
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
                /* 组（宗门／我的）：点之展其下拉，列其下诸项 */
                <div key={item.key} ref={inlineGroupRef} className="titlebar-nav-group">
                  <button
                    type="button"
                    className={`titlebar-nav-item${inlineOpenKey === item.key ? ' is-open' : ''}${
                      groupHolds(item) ? ' is-active' : ''
                    }`}
                    onClick={(e) => {
                      // 同组则收起，异组则开之（并收起前一组）
                      if (inlineOpenKey === item.key) {
                        setInlineOpenKey(null);
                        setInlinePanelPos(null);
                        return;
                      }
                      // 面板定位：取本钮之实位（fixed，故相对视口）
                      const r = e.currentTarget.getBoundingClientRect();
                      const w = 240;
                      const margin = 12;
                      setInlinePanelPos({
                        left: Math.max(margin, Math.min(r.left, window.innerWidth - w - margin)),
                        top: r.bottom + 6,
                      });
                      setInlineOpenKey(item.key);
                    }}
                    aria-expanded={inlineOpenKey === item.key}
                    title={
                      item.key === 'mine'
                        ? t('titlebar.mineGroup', { label: item.label })
                        : t('titlebar.albumGroup', { label: item.label })
                    }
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

                  {inlineOpenKey === item.key && inlinePanelPos && (
                    <div
                      className="titlebar-nav-group-panel"
                      role="menu"
                      style={{ left: inlinePanelPos.left, top: inlinePanelPos.top }}
                    >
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
                            setInlineOpenKey(null);
                            setInlinePanelPos(null);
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

      {/* 左：大家热读、书架、已读、批注、纠错、建议
          —— 手机（窄屏）则并入「更多」下拉，故此处不显；
             平板则平陈（「书架」直达，不深埋下拉）；
             平板而顶栏实不容之者，折入「更多」（见 `toolsInline`）。
          ⚠ **在窄屏之通览（一级目录）之后** —— 故平板上一级目录居左、
             工具组居右（此坑已踩，勿复）。 */}
      {(!compact || toolsInline) && toolsNode}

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
              <g stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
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

              {/* 功能（自顶栏工具组移来）—— 平板上工具平陈于顶栏，故不复陈于此；
                  唯平板而顶栏实不容之者（`toolsInline` 为假）方陈于此。
                  ⚠ **此组置于「外观与语言」之上** —— 俾其项在一眼可及之处。
                  ⚠ **组为空者不陈**（鸿蒙端无「建议」，则此组全空）——
                  空组之标题（「功能」）孤悬，反成瑕疵。 */}
              {!toolsInline && moreTools.length > 0 && (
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
                {/* 折叠式语言菜单 —— 九档语种平铺则「更多」下拉过长
                    （且窄屏之下拉高度受限），故折叠为「切换语言」一项，
                    展之方见诸语种；当前之语另于项之说明行标出。 */}
                <button
                  type="button"
                  role="menuitem"
                  className="more-menu-item lang-switch-item"
                  aria-expanded={langListOpen}
                  aria-controls="yzj-lang-list-more"
                  onClick={() => setLangListOpen((v) => !v)}
                >
                  <span className="more-menu-label">{t('titlebar.lang.switch')}</span>
                  <span className="more-menu-count">
                    {LOCALES.find((l) => l.id === locale)?.label ?? ''}
                  </span>
                </button>
                {langListOpen && (
                  <div
                    id="yzj-lang-list-more"
                    className="more-menu-group lang-list"
                    role="group"
                    aria-label={t('titlebar.lang.list')}
                  >
                    {LOCALES.map((l) => (
                      <button
                        key={l.id}
                        type="button"
                        role="menuitem"
                        className={`more-menu-item${l.id === locale ? ' is-active' : ''}`}
                        aria-current={l.id === locale ? 'true' : undefined}
                        onClick={() => {
                          setMoreOpen(false);
                          setLangListOpen(false);
                          setLocale(l.id as Locale);
                        }}
                      >
                        <span className="more-menu-label">{l.label}</span>
                        {l.id === locale && <span className="more-menu-count">✓</span>}
                      </button>
                    ))}
                  </div>
                )}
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
              <g stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="8.6" />
                <path d="M3.4 12h17.2M12 3.4c2.4 2.5 3.6 5.4 3.6 8.6s-1.2 6.1-3.6 8.6c-2.4-2.5-3.6-5.4-3.6-8.6S9.6 5.9 12 3.4z" />
              </g>
            </svg>
          </button>
          {langOpen && (
            <div className="titlebar-lang-menu" role="menu" onKeyDown={menuNavKeys}>
              {/* 折叠式语言菜单 —— 九档语种既多，平铺则菜单过长
                  （窄屏尤甚，下拉高度受限，易致溢出）。
                  故折叠为「切换语言」一项，展之方见诸语种；
                  当前之语另于项之说明行标出（不必翻检）。 */}
              <button
                type="button"
                role="menuitem"
                className="settings-menu-item lang-switch-item"
                aria-expanded={langListOpen}
                aria-controls="yzj-lang-list"
                onClick={() => setLangListOpen((v) => !v)}
              >
                <span className="settings-menu-label">{t('titlebar.lang.switch')}</span>
                <span className="settings-menu-desc">
                  {t('titlebar.lang.current', {
                    name: LOCALES.find((l) => l.id === locale)?.label ?? '',
                  })}
                </span>
                <span className="lang-switch-mark" aria-hidden="true">
                  {langListOpen ? '▾' : '▸'}
                </span>
              </button>
              {langListOpen && (
                <div
                  id="yzj-lang-list"
                  className="lang-list"
                  role="group"
                  aria-label={t('titlebar.lang.list')}
                >
                  {LOCALES.map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      role="menuitem"
                      className={`settings-menu-item${l.id === locale ? ' is-active' : ''}`}
                      aria-current={l.id === locale ? 'true' : undefined}
                      onClick={() => {
                        setLocale(l.id as Locale);
                        setLangListOpen(false);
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
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" aria-hidden="true">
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

              {/* 服务模式（基本功能服务 / 全量功能服务）—— 单选 */}
              <div
                className="settings-menu-group"
                role="group"
                aria-label={t('titlebar.serviceMode')}
              >
                <div className="settings-menu-group-title">{t('titlebar.serviceMode')}</div>
                {serviceModeItems.map((it) => (
                  <button
                    key={it.mode}
                    type="button"
                    role="menuitemradio"
                    aria-checked={serviceMode === it.mode}
                    className={`settings-menu-item${
                      serviceMode === it.mode ? ' is-active' : ''
                    }`}
                    onClick={() => {
                      setMenuOpen(false);
                      onServiceModeChange?.(it.mode);
                    }}
                  >
                    <span className="settings-menu-label">
                      <span className="settings-menu-radio-mark" aria-hidden="true">
                        {serviceMode === it.mode ? '●' : '○'}
                      </span>
                      {it.label}
                    </span>
                    <span className="settings-menu-desc">{it.desc}</span>
                  </button>
                ))}
              </div>

              {/* 隐私声明 */}
              {onOpenPrivacy && (
                <button
                  type="button"
                  role="menuitem"
                  className="settings-menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenPrivacy();
                  }}
                >
                  <span className="settings-menu-label">{t('titlebar.menu.privacy')}</span>
                  <span className="settings-menu-desc">{t('titlebar.menu.privacy.desc')}</span>
                </button>
              )}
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
        )}
      </div>
    </header>
  );
}
