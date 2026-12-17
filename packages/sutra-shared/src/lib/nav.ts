import { albums, normalizedCollections, type NormalizedCollection } from './collections.ts';
import type { MineTab, Route } from './types.ts';

/** 取文案之函数（由 `useT()` 提供；传之则导航项之标签随界面语言而变） */
export type Translate = (key: string) => string;

/**
 * 左侧一级目录
 *
 * 一级目录七项：首页、大藏经、我的、入门、传灯、宗门、关于。
 * 「宗门」与「我的」为可展开之组，其余皆为直达之一叶。
 *
 * - **「入门」** 即佛学入门指南专辑，自专辑组中提出而列于一级；
 * - **「传灯」** 乃祖师之档案（生卒、师承、开悟、行迹），
 *   **非语料之专辑**，故自专辑组中提出而列于一级（居「入门」之后）；
 * - ⚠ **一级之「禅宗」已删**（2026-12-17）—— 曩者一级目录有「禅宗」
 *   （固定分类，其内容即语料之「诸宗部」）；今其内容**并入宗门之「禅宗」**
 *   （`chan-masters`）—— 故一级目录为七项，不再别立「禅宗」。
 *
 * ⚠ **「宗门」组者，旧名「专辑」** —— 专辑者皆按宗派、门类所分之
 * 读本集合（净土宗、华严宗、天台宗……），故组名改曰「宗门」。
 *
 * 捐助页已移除（桌面与移动端之组件皆删）；
 * 捐助之数据仍存于共享层（Web 站之 /donate/ 仍用之）。
 */

export interface NavLeaf {
  kind: 'leaf';
  key: string;
  label: string;
  glyph: string;
  route: Route;
  /** 主题色键（对应 collections 的 accent） */
  accent?: string;
}

export interface NavGroup {
  kind: 'group';
  key: string;
  label: string;
  glyph: string;
  children: NavLeaf[];
}

export type NavItem = NavLeaf | NavGroup;

/** 佛学入门指南：自专辑组提出，列于一级 */
export const BEGINNERS_SLUG = 'beginners-guide';

/**
 * 「我的」之二级 tab（其序即陈列之序）
 *
 * 六目：最近阅读、大家热读、书架、批注、纠错、分享。
 * 「书架」之下又分**收藏**与**已读**两栏（横向分隔之列表）——
 * 故二级 tab 与栏之层次不同，勿混。
 */
export const MINE_TABS: { tab: MineTab; key: string; labelKey: string; glyph: string }[] = [
  { tab: 'recent', key: 'mine:recent', labelKey: 'mine.tab.recent', glyph: '读' },
  { tab: 'hot', key: 'mine:hot', labelKey: 'mine.tab.hot', glyph: '热' },
  { tab: 'shelf', key: 'mine:shelf', labelKey: 'mine.tab.shelf', glyph: '架' },
  { tab: 'notes', key: 'mine:notes', labelKey: 'mine.tab.notes', glyph: '注' },
  { tab: 'errata', key: 'mine:errata', labelKey: 'mine.tab.errata', glyph: '校' },
  { tab: 'share', key: 'mine:share', labelKey: 'mine.tab.share', glyph: '享' },
];

/**
 * 一级目录之构建（静态结构，篇数计数于运行时另行填充）。
 *
 * @param t 取文案之函数（缺省则标签为中文）—— 一级目录之七项之标签
 *          （首页／大藏经／我的／入门／禅宗／专辑／关于）皆界面文字，
 *          故随界面语言而变；专辑组内诸专辑之名则为**专名**（典籍之属），
 *          不译。
 */
export function buildNav(t?: Translate): NavItem[] {
  const leaf = (
    key: string,
    label: string,
    glyph: string,
    route: Route,
    accent?: string,
  ): NavLeaf => ({ kind: 'leaf', key, label, glyph, route, accent });

  const label = (key: string, fallback: string) => t?.(key) ?? fallback;

  const albumChildren: NavLeaf[] = albums
    .filter((c) => c.slug !== BEGINNERS_SLUG)
    .map((c) =>
      leaf(`album:${c.slug}`, c.name, c.glyph, { kind: 'collection', slug: c.slug }, c.accent),
    );

  /** 「我的」之六目（二级 tab） */
  const mineChildren: NavLeaf[] = MINE_TABS.map((m) =>
    leaf(m.key, label(m.labelKey, fallbackLabel(m.tab)), m.glyph, { kind: 'mine', tab: m.tab }),
  );

  return [
    leaf('home', label('nav.home', '首页'), '阅', { kind: 'home' }),
    leaf(
      'cat:tripitaka',
      label('nav.tripitaka', '大藏经'),
      '藏',
      { kind: 'collection', slug: 'tripitaka' },
      'jade',
    ),
    {
      kind: 'group',
      key: 'mine',
      label: label('nav.mine', '我的'),
      glyph: '我',
      children: mineChildren,
    },
    leaf(
      `album:${BEGINNERS_SLUG}`,
      label('nav.beginners', '入门'),
      '入',
      { kind: 'collection', slug: BEGINNERS_SLUG },
      'jade',
    ),
    /**
     * 「传灯」—— **一级目录之一项**（列于「入门」之后）。
     *
     * ⚠ **非语料之专辑** —— 专辑者，皆语料之集合（以档号为准）；
     * 传灯者，乃**祖师之档案**（生卒、师承、开悟、行迹），
     * 其数据居共享层 `config/masters.ts`，与语料无涉。
     * 故自专辑（宗门）组中提出而列于一级 —— 读者于「入门」既已
     * 入佛学之门，次即见历代传灯之祖。
     */
    leaf('masters', label('nav.masters', '传灯'), '灯', { kind: 'masters' }, 'violet'),
    {
      kind: 'group',
      key: 'albums',
      label: label('nav.albums', '宗门'),
      glyph: '辑',
      children: albumChildren,
    },
    leaf('about', label('nav.about', '关于'), '述', { kind: 'about' }),
  ];
}

/**
 * 「我的」六目之中文默认名（无 `t()` 时用之）
 */
function fallbackLabel(tab: MineTab): string {
  switch (tab) {
    case 'recent':
      return '最近阅读';
    case 'hot':
      return '大家热读';
    case 'shelf':
      return '书架';
    case 'notes':
      return '批注';
    case 'errata':
      return '纠错';
    case 'share':
      return '分享';
  }
}

/**
 * 依 slug 取集合定义（归一后之型：`codes` 与 `sections` 必存）。
 *
 * 取**归一后**之集合，故 `desc` 已去粗体记号、`codes` 恒为数组，
 * 调用方无须判空或自行剥记号。
 */
export function collectionBySlug(slug: string): NormalizedCollection | undefined {
  return normalizedCollections.find((c) => c.slug === slug);
}
