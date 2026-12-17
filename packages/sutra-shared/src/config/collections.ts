/**
 * 集合定义：一级分类。
 *
 * 一级分类有二，皆为导航与首页之顶层：
 *   1. **固定分类**（`kind: 'category'`）：大藏经 / 禅宗
 *      —— 依部类、藏经编号划分，涵盖全站。
 *   2. **专辑**（`kind: 'album'`）：按宗派、门类组织的跨部类读本集合。
 *      —— 专辑与固定分类**同为一级**，不再从属其下；
 *      每一专辑在导航、首页各占一席，篇数以资料库专题档为准。
 *
 * 固定分类之匹配规则（Rule）各组之间为「或」关系：
 *   divisions  部类命中（语料二十七部）
 *   canon      藏经编号命中（精确）
 *   title      题名含关键词
 *   canonName  藏经名称含关键词
 *   exclude    题名排除词
 *
 * 专辑之篇目**以专题档 `sutra_subject/recipe/` 为准**（见 `./albums.ts`，
 * 由 `sutra_lib_tool/scripts/build-albums.py` 生成），逐档列明，故与专题档一一相符，
 * 无须于站点复以题名关键词猜测归属。
 */

import { albums as albumSource, type Album, type AlbumSection } from './albums';

export type Accent = 'jade' | 'gold' | 'violet' | 'cinnabar' | 'slate';

export type Rule = {
  divisions?: string[];
  canon?: string[];
  title?: string[];
  canonName?: string[];
  exclude?: string[];
};

export type Collection = {
  slug: string;
  name: string;
  en: string;
  glyph: string;
  accent: Accent;
  desc: string;
  /** 一级分类之别：category = 固定分类（按部类等划分），album = 专辑（按宗派门类） */
  kind: 'category' | 'album';
  keywords: string[];
  rule: Rule;
  /** 专辑内以配图多寡为序（图像特多者先出） */
  sortByImages?: boolean;
  /** 专辑之档号集合（专辑以此为准，非以规则匹配） */
  codes?: string[];
  /** 分节（专辑档之节目，各节含其档号） */
  sections?: AlbumSection[];
};

/**
 * 归一后之一级分类：`codes` 与 `sections` 必存（缺者补空数组）。
 *
 * 固定分类本无档号清单，故原始 `Collection` 之此二字段为可选；
 * 归一后恒为数组，调用方无须处处判空。
 */
export type NormalizedCollection = Omit<Collection, 'codes' | 'sections'> & {
  /** 档号清单（固定分类为空数组） */
  codes: string[];
  /** 分节（固定分类为空数组） */
  sections: AlbumSection[];
};


export const collections: Collection[] = [
  /* ── 固定分类 ───────────────────────────────────────────── */
  {
    slug: 'tripitaka',
    name: '大藏经',
    en: 'THE CANON',
    glyph: '藏',
    accent: 'jade',
    desc: '佛经三藏之总汇。自第一次结集以降，历朝历代、东西国别，皆有整理与翻译；本站依经、律、论与注疏分科，收入 CBETA 整理本三千余篇，逐篇以 Markdown 呈现。',
    kind: 'category',
    keywords: ['经', '律', '论', '注疏', '史传', '目录'],
    rule: {},
  },
  /* ── 专辑：自资料库之专题档，与固定分类同为一级 ─────────── */
  ...albumSource.map((a: Album): Collection => ({
    slug: a.slug,
    name: a.name,
    en: a.en,
    glyph: a.glyph,
    accent: a.accent,
    desc: a.desc,
    kind: 'album',
    keywords: a.keywords,
    rule: {},
    codes: a.codes,
    sections: a.sections,
    // 图文并茂以配图多寡为序——图像特多者先出
    sortByImages: a.slug === 'illustrated',
  })),
];

/** 固定分类：按部类、藏经编号划分 */
export const fixedCategories = collections.filter((c) => c.kind === 'category');
/** 专辑：按宗派与门类组织的跨部类读本集合，与固定分类同为一级 */
export const albums = collections.filter((c) => c.kind === 'album');
/** 旧称 topics（专辑）之别名，存旧以兼容既有引用 */
export const topics = albums;

/* ── 归一 ─────────────────────────────────────────────────── */

/**
 * 去 Markdown 粗体记号，仅留文字。
 *
 * 专辑之 `desc`（由 `build-albums.py` 自专题档生成）含 `**…**` 粗体记号，
 * 而两端皆以**纯文本**渲染（首页专辑卡片等），故须剥除 ——
 * 否则移动端会显示字面的 `**`（此坑已踩：移动端曾漏剥，桌面端有剥）。
 */
export const stripMd = (text: string): string => text.replace(/\*\*(.+?)\*\*/g, '$1');

/**
 * 归一化一级分类：剥除 `desc` 之粗体记号，并补齐可选字段。
 *
 * 两端共用此一处，故两端渲染结果必同。
 */
export const normalizeCollection = (c: Collection): NormalizedCollection => ({
  ...c,
  desc: stripMd(c.desc),
  codes: c.codes ?? [],
  sections: c.sections ?? [],
});

/** 归一后之全部一级分类（固定分类与专辑同列） */
export const normalizedCollections: NormalizedCollection[] = collections.map(normalizeCollection);
/** 归一后之固定分类 */
export const normalizedFixedCategories: NormalizedCollection[] =
  fixedCategories.map(normalizeCollection);
/** 归一后之专辑 */
export const normalizedAlbums: NormalizedCollection[] = albums.map(normalizeCollection);
/** 归一后之 topics（旧称别名） */
export const normalizedTopics: NormalizedCollection[] = normalizedAlbums;
