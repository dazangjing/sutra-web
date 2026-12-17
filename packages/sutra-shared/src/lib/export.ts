/**
 * 导出格式之**共享规范与实现**（两端共用）
 *
 * 导出之内容格式与平台无关（皆为 Markdown 文本），
 * 惟**落盘与分享**两端不同（桌面「另存为」对话框／移动系统分享面板）
 * —— 故格式归此共享，两端各只须交付文本。
 *
 * **为何上提**：此前两端各写一份，同一格式却已出现差异 ——
 * 桌面端之批注导出含题署行（`*{byline_label}：{byline}*`），
 * 移动端无之（此差异即重复实现之代价，已实测）。
 * 上提后两端必同，改一处两端同变。
 */

import type { Annotation, DocMeta, Errata, LocalState } from './types.ts';

/** 一篇之批注（连其篇目元数据） */
export interface AnnotatedDoc {
  meta: DocMeta;
  list: Annotation[];
}

/**
 * 批注导出之文本（Markdown）。
 *
 * 格式：
 * ```
 * # 摘录与批注
 *
 * ## 篇名
 *
 * *题署：著者*
 *
 * > 引文（划线者作 `> <u>引文</u>`）
 *
 * 批注之言
 * ```
 */
export function renderAnnotations(docs: AnnotatedDoc[]): string {
  let out = '# 摘录与批注\n\n';
  for (const { meta, list } of docs) {
    if (!list.length) continue;
    out += `## ${meta.title}\n\n`;
    // 题署行（此前桌面端有、移动端无 —— 重复实现所致之差异）
    if (meta.byline) {
      out += `*${meta.bylineLabel}：${meta.byline}*\n\n`;
    }
    for (const ann of list) {
      // 划线者以 <u> 记之（Markdown 通用下划线之记法）
      out += ann.underline ? `> <u>${ann.quote}</u>\n\n` : `> ${ann.quote}\n\n`;
      if (ann.note) out += `${ann.note}\n\n`;
    }
  }
  return out;
}

/** 一篇之纠错（连其篇目元数据） */
export interface ErrataDoc {
  meta: DocMeta;
  list: Errata[];
}

/**
 * 纠错导出之文本（Markdown）。
 *
 * 格式：
 * ```
 * # 纠错
 *
 * ## 篇名
 *
 * *题署：著者*
 *
 * > 引文
 *
 * 纠错之言
 * ```
 */
export function renderErrata(docs: ErrataDoc[]): string {
  let out = '# 纠错\n\n';
  for (const { meta, list } of docs) {
    if (!list.length) continue;
    out += `## ${meta.title}\n\n`;
    if (meta.byline) {
      out += `*${meta.bylineLabel}：${meta.byline}*\n\n`;
    }
    for (const e of list) {
      out += `> ${e.quote}\n\n`;
      if (e.note) out += `${e.note}\n\n`;
    }
  }
  return out;
}

/**
 * 正文导出之文本（Markdown）。
 *
 * 格式（与桌面端 Rust 侧 `export_markdown` **逐字同**，改一处两端同变）：
 * ```
 * # <标题>
 *
 * ---
 *
 * # <篇名>
 *
 * *题署：著者*
 *
 * > 藏经 T0235 · 部类 经疏部 · 3 卷
 *
 * <正文段落>
 * ```
 */
export function renderMarkdown(
  docs: { meta: DocMeta; paragraphs: { t: string; level: number; li?: boolean; quote?: boolean }[] }[],
  title?: string,
): string {
  let out = '';
  if (title) out += `# ${title}\n\n`;
  for (const { meta, paragraphs } of docs) {
    out += `---\n\n# ${meta.title}\n\n`;
    if (meta.byline) {
      out += `*${meta.bylineLabel}：${meta.byline}*\n\n`;
    }
    const bits: string[] = [];
    if (meta.canon) bits.push(`藏经 ${meta.canon}`);
    if (meta.division) bits.push(`部类 ${meta.division}`);
    if (meta.juanCount > 0) bits.push(`${meta.juanCount} 卷`);
    if (bits.length) out += `> ${bits.join(' · ')}\n\n`;
    for (const p of paragraphs) {
      // 标题层级（h2–h3 之正文内标题保留）
      if (p.level >= 2 && p.level <= 3) {
        out += `${'#'.repeat(p.level)} ${stripTags(p.t)}\n\n`;
      } else {
        out += `${stripTags(p.t)}\n\n`;
      }
    }
  }
  return out;
}

/**
 * 正文导出之纯文本（无 Markdown 记号）。
 *
 * 格式（与桌面端 Rust 侧 `export_text` 逐字同）：
 * ```
 * <篇名>
 * ======
 *
 * <段落>
 * ```
 */
export function renderText(
  docs: { meta: DocMeta; paragraphs: { t: string; level: number }[] }[],
): string {
  let out = '';
  for (const { meta, paragraphs } of docs) {
    const title = meta.title;
    out += `${title}\n${'='.repeat([...title].length)}\n\n`;
    for (const p of paragraphs) {
      out += `${stripTags(p.t)}\n\n`;
    }
  }
  return out;
}

/** 「导出我的」之 JSON（单一文件，按功能类别区分） */
export function renderLocalState(local: LocalState, app: string): string {
  return JSON.stringify(
    {
      app,
      exportedAt: new Date().toISOString(),
      shelf: local.shelf ?? {},
      progress: local.progress ?? {},
      hot: local.hot ?? {},
      annotations: local.annotations ?? {},
      errata: local.errata ?? {},
      lastRead: local.lastRead ?? null,
      recentReads: local.recentReads ?? [],
    },
    null,
    2,
  );
}

/**
 * 剥除 HTML 记号，仅留文字。
 *
 * 与桌面端 Rust 侧之 `strip_tags` **逐字同**（金标准见
 * `export.test.ts` 与 `tests/export_test.rs`）：
 *   * 遇标签：`br` → 换行；`p` 之结束 → 换行；其余 → 略；
 *   * 标签外之文字留存；
 *   * 最后还原实体。
 *
 * 注：`</p><br>` 相邻时产生**两个**换行（两端同）——
 * 故夹具之期望值亦含此。改此须两端同改，且改夹具。
 */
export function stripTags(html: string): string {
  let out = '';
  let rest = html;
  for (;;) {
    const open = rest.indexOf('<');
    if (open < 0) break;
    out += rest.slice(0, open);
    const after = rest.slice(open);
    const close = after.indexOf('>');
    if (close < 0) {
      // 未闭合之「<」当作文字
      out += after;
      rest = '';
      break;
    }
    const tag = after.slice(1, close);
    const closing = tag.startsWith('/');
    const name = tag
      .replace(/^\//, '')
      .split(/[\s/]/)[0]
      .toLowerCase();
    if (name === 'br') {
      out += '\n';
    } else if (name === 'p' && closing) {
      // 段落之结束 → 换行
      out += '\n';
    }
    rest = after.slice(close + 1);
  }
  out += rest;
  return out
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}
