import { albums, normalizedCollections, type NormalizedCollection } from './collections.ts';
import type { Route } from './types.ts';

/** 取文案之函数（由 `useT()` 提供；传之则导航项之标签随界面语言而变） */
export type Translate = (key: string) => string;

/**
 * 左侧一级目录
 *
 * 一级目录六项：首页、大藏经、入门、禅宗、专辑、关于。
 * 「专辑」为可展开之组，其余皆为直达之一叶。
 *
 * 其中「入门」即佛学入门指南专辑，自专辑组中提出而列于一级；
 * 禅宗一级者为固定分类（诸宗部），专辑之禅宗仍存于专辑组内。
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
 * 一级目录之构建（静态结构，篇数计数于运行时另行填充）。
 *
 * @param t 取文案之函数（缺省则标签为中文）—— 一级目录之六项之标签
 *          （首页／大藏经／入门／禅宗／专辑／关于）皆界面文字，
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

  const albumChildren: NavLeaf[] = albums
    .filter((c) => c.slug !== BEGINNERS_SLUG)
    .map((c) =>
      leaf(`album:${c.slug}`, c.name, c.glyph, { kind: 'collection', slug: c.slug }, c.accent),
    );

  const label = (key: string, fallback: string) => t?.(key) ?? fallback;

  return [
    leaf('home', label('nav.home', '首页'), '阅', { kind: 'home' }),
    leaf(
      'cat:tripitaka',
      label('nav.tripitaka', '大藏经'),
      '藏',
      { kind: 'collection', slug: 'tripitaka' },
      'jade',
    ),
    leaf(
      `album:${BEGINNERS_SLUG}`,
      label('nav.beginners', '入门'),
      '入',
      { kind: 'collection', slug: BEGINNERS_SLUG },
      'jade',
    ),
    leaf('cat:chan', label('nav.chan', '禅宗'), '禅', { kind: 'collection', slug: 'chan' }, 'jade'),
    {
      kind: 'group',
      key: 'albums',
      label: label('nav.albums', '专辑'),
      glyph: '辑',
      children: albumChildren,
    },
    leaf('about', label('nav.about', '关于'), '述', { kind: 'about' }),
  ];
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

/** 路由是否为某集合之列表页 */
export function routeOfCollection(route: Route): string | null {
  return route.kind === 'collection' ? route.slug : null;
}
