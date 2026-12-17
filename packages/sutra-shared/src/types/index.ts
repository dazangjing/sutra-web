/**
 * 共享类型
 *
 * 两端（桌面 / 移动）共用之数据结构。
 * 桌面端之 Rust 侧以 serde 序列化，字段名皆为 camelCase，
 * 故此处亦然 —— 改字段名须同步改 Rust 侧之 `#[serde(rename_all)]` 结构。
 */

/** 篇目元数据（不含正文） */
export interface DocMeta {
  /** 篇目 id（如 T0235） */
  id: string;
  /** 简体题名 */
  title: string;
  /** 繁体题名 */
  titleTrad: string;
  /** 著者／译者 */
  byline: string;
  /** 著者／译者之标签（如「译者」「编者」） */
  bylineLabel: string;
  /** 朝代 */
  dynasty: string;
  /** 部类（如「诸宗部」） */
  division: string;
  /** 藏经编号（如 T0235） */
  canon: string;
  /** 藏经名称（如「大正藏」） */
  canonName: string;
  /** 藏之第几册（如「第 8 册」）—— 具体目录之一 */
  book?: string;
  /** 卷数 */
  juanCount: number;
  /** 字数 */
  textLength: number;
  /** 配图数 */
  imageCount: number;
  /** 提要 */
  summary: string;
  /** 标签 */
  tags: string[];
  /** 排序位次 */
  order: number;
  /** 导读（共享层 `content/guide/` 之手写导读并入正文后之题名；首页「精选导读」用之） */
  guide?: string;
  /** 段落数（语料包之 manifest 载之；进度百分比之准） */
  paragraphCount?: number;
}

/** 正文段落 */
export interface Paragraph {
  /** 段落文本（已转 HTML） */
  t: string;
  /** 标题层级：0 = 正文，2–5 = 各级标题 */
  level: number;
  /** 独占一行之图（渲染时居中） */
  img?: boolean;
  /** 无序列表项（渲染时作 <li>） */
  li?: boolean;
  /** 引用块（渲染时作 <blockquote>） */
  quote?: boolean;
}

/** 篇目（正文 + 元数据） */
export interface Doc extends DocMeta {
  paragraphs: Paragraph[];
  /**
   * 章节目录（依古制章节法）
   *
   * 自篇首档（`head.json`）并入 —— 故须随 `head` 一并传下。
   * 缺者（旧语料包）则下拉目录退为卷／品两级。
   */
  chapters?: ChapterItem[];
}

/**
 * 章节目录之一项（**依古制章节法**）
 *
 * 自 CBETA XML 直抽（工具链 `md chapters`），故含古制之章节名类：
 * 序文／品／分（流通分、序分……）／章／节／卷／跋。
 *
 * 与 `DocHead.toc` 之别：后者自阅读版之标题（h2/h3）派生，只分卷／品
 * 两级；本者层级更细，且**逐项锚定正文段落**（`para`），
 * 故点击目录即滚至其处。
 */
export interface ChapterItem {
  /** 层级（1 为最上：序文／跋；2 为卷；3 为分；4 为品／章；5 为节／科判） */
  level: number;
  /** 章节之类目（序文／品／分／章／节／卷／跋／经／论／科判……） */
  kind: string;
  /** 题文 */
  text: string;
  /** 所锚之正文段落序号（-1 为锚定不着 —— 点击不移） */
  para: number;
}

/**
 * 篇首档（单篇之元数据与结构）
 *
 * 正文分块存储，故取文须先取此档（知块数与篇目），
 * 再按需取其块 —— 无须一次载入全文。
 */
export interface DocHead extends DocMeta {
  /** 块数 */
  chunks: number;
  /** 标题目次（深度、文字） */
  toc: { level: number; text: string }[];
  /**
   * **章节目录**（依古制章节法；较 `toc` 更细，且逐项锚定段落）
   *
   * 缺则读者于下拉目录中只见卷／品两级 —— 故新语料包方有其。
   */
  chapters?: ChapterItem[];
  /**
   * 每档所含之块数 —— **归组格式**者有之，缺则每档一块
   *
   * 正文分块之档有二式：按块分档（每块一档 `<n>.json`）与
   * 归组（每若干块并作一档 `g<k>.json`，内容为块数组）。
   * 移动端为归组式（APK／HAP 为 zip 容器，条目上限 65535）；
   * 桌面端本地为按块分档式。
   * 两端之取文各依其档式而行（前端不预知此值，径由各端之数据层释之）。
   */
  chunksPerFile?: number;
}

/** 语料概况 */
export interface CorpusInfo {
  docCount: number;
  assetCount: number;
  totalChars: number;
  totalJuan: number;
  version: number;
  /**
   * 资源之绝对 URL 前缀。
   *
   * 桌面端 Tauri 之 `asset://` 协议以请求之 `uri.path()` 与 scope
   * （绝对路径 glob）比对，故前端不能自造相对路径，须以此绝对前缀拼接。
   */
  assetPrefix: string;
}

/** 检索命中 */
export interface SearchHit {
  id: string;
  title: string;
  byline: string;
  canon: string;
  canonName: string;
  division: string;
  summary: string;
  imageCount: number;
  score: number;
  snippet: string;
}

/** 检索结果 */
export interface SearchResult {
  hits: SearchHit[];
  total: number;
  elapsedMs: number;
}

/** 主题色 */
export type AccentColor = 'jade' | 'gold' | 'violet' | 'cinnabar';

/** 批注 */
export interface Annotation {
  /** 段落序号 */
  paragraph: number;
  /** 选中之原文 */
  quote: string;
  /** 批注内容 */
  note: string;
  /** 颜色标记 */
  color: AccentColor;
  /** 是否为划线（选中之文字加横线；旧数据无此字段，故为可选） */
  underline?: boolean;
  /** 创建时间（毫秒时间戳） */
  createdAt: number;
}

/**
 * 纠错：读者所指出之正文讹误。
 *
 * 与批注同类而异用 —— 批注为随读随记，纠错则关乎正文之正误，
 * 故另设「纠错」通览之门，汇列全站之纠错以待修订。
 */
export interface Errata {
  /** 唯一随机标识（如「e-7f3a9c2b」），供引用与去重 */
  id: string;
  /** 篇目 id */
  doc: string;
  /** 篇名（冗余存之，通览时不须逐篇查表） */
  title: string;
  /** 段落序号（定位锚点） */
  paragraph: number;
  /** 被选中的原文 */
  quote: string;
  /** 纠错之言 */
  note: string;
  /** 创建时间（毫秒时间戳） */
  createdAt: number;
}

/** 一条阅读记录（篇目 id 与记录时间） */
export interface ReadRecord {
  /** 篇目 id */
  id: string;
  /** 记录时间（毫秒时间戳） */
  at: number;
}

/** 最后所读之篇（单一锚点） */
export type LastRead = ReadRecord;

/** 本地状态（书架 / 进度 / 热度 / 批注 / 纠错） */
export interface LocalState {
  shelf: Record<string, number>;
  progress: Record<string, number>;
  /** 热度：篇目 id → 本机阅读次数（『大家热度』之本机记录，上报通道既通后并入汇总） */
  hot?: Record<string, number>;
  annotations: Record<string, Annotation[]>;
  /** 纠错：篇目 id → 纠错列表 */
  errata?: Record<string, Errata[]>;
  /** 最后所读之篇（启动时续读） */
  lastRead?: LastRead | null;
  /**
   * 最近阅读之篇（**最近者在前**；封顶 `RECENT_READS_MAX` 篇）
   *
   * 曩者唯记「最后所读之篇」（`lastRead`，单一锚点）——
   * 一锚不足陈「最近阅读」之列表，故另记此表：
   * 读者开启某篇正文即前移其位（同篇再读则移而不复记）。
   */
  recentReads?: ReadRecord[];
}

/** 导出结果 */
export interface ExportResult {
  path: string;
  bytes: number;
  docs: number;
}

/**
 * 「我的」之二级 tab
 *
 * 一级目录之「我的」项下之六目：最近阅读、大家热读、书架、批注、纠错、分享。
 * 其序即陈列之序（`nav.ts` 之 `MINE_TABS` 与此相应）。
 */
export type MineTab = 'recent' | 'hot' | 'shelf' | 'notes' | 'errata' | 'share';

/**
 * 内容区路由
 *
 * 内容区可呈现任意内容：首页、集合列表页、正文页、检索结果、
 * 「我的」（其下分大家热读／书架／批注／纠错／分享五 tab）、
 * 关于与隐私声明。左侧一级目录择定者，即为其路由。
 *
 * `suggest`（建议提交页）为**顶栏所启**之页，非左侧目录之项。
 * 其生命周期随路由而定 —— 点「建议」则入此路由而开其页，
 * 往他处（任何导航）则路由既变，其页自闭。故**无「返回」钮**：
 * 返回即他往，往即闭也。
 */
export type Route =
  | { kind: 'home' }
  | { kind: 'collection'; slug: string }
  | { kind: 'doc'; id: string }
  | { kind: 'search' }
  | { kind: 'mine'; tab: MineTab }
  | { kind: 'masters' }
  | { kind: 'master'; slug: string }
  | { kind: 'suggest' }
  | { kind: 'about' }
  | { kind: 'privacy' };

/**
 * 两路由是否**同一页**（判据含其标识，非仅其种类）。
 *
 * 历史栈之「同页则不重复入栈」之判据。
 *
 * **不可仅判 `kind`** —— 集合页皆为 `kind: 'collection'`，唯 `slug` 异，
 * 故仅判种类则自「大藏经」往「入门」皆被判为「同类」而遭弃，
 * 点击遂无应（此坑已踩 —— 移动端顶栏「通览」平陈诸目录项，
 * 读者连点两个集合而后者不现，即由此而来）。
 * 「我的」亦然 —— 五目皆为 `kind: 'mine'`，唯 `tab` 异，
 * 故换 tab 即换页，须别之。
 */
export function sameRoute(a: Route, b: Route): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'collection' && b.kind === 'collection') return a.slug === b.slug;
  if (a.kind === 'doc' && b.kind === 'doc') return a.id === b.id;
  if (a.kind === 'mine' && b.kind === 'mine') return a.tab === b.tab;
  if (a.kind === 'master' && b.kind === 'master') return a.slug === b.slug;
  return true;
}
