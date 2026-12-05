/**
 * 检索摘录之**共享实现**（移动端 JS 侧）
 *
 * 与桌面端 Rust 侧 `corpus.rs` 之 `snippet()` **同法**：
 *   1. 逐段寻**整串**（查询串全等）—— 命中即取；
 *   2. 无整串命中，则逐词寻之（长词优先，单字跳过）；
 *   3. 皆无命中，取首段；
 *   4. 命中处以 `<mark>` 高亮，前后各留 `radius` 字，两端截断加「…」。
 *
 * **此前移动端恒返空摘录**（`snippet: ''`）—— 而两端之检索面板
 * 皆渲染 `hit.snippet`，故移动端之检索结果恒无摘要。
 * 此为重复实现所致之缺陷，今上提共享层，两端同法。
 */

import { tokenize } from './search-spec.ts';
import { stripTags } from './export.ts';

/**
 * 取摘录（命中词高亮）。
 *
 * @param paragraphs 该篇之段落（已转 HTML；此处取其纯文本）
 * @param query      查询串
 * @param radius     命中前后各留之字数
 */
export function buildSnippet(
  paragraphs: { t: string }[],
  query: string,
  radius = 40,
): string {
  const lowered = query.toLowerCase();
  const tokens = tokenize(lowered);
  const plains = paragraphs.map((p) => stripTags(p.t));

  // 无词：取首段
  if (tokens.length === 0) {
    return plains[0] ?? '';
  }

  // 1. 逐段寻整串
  for (const plain of plains) {
    const pos = plain.toLowerCase().indexOf(lowered);
    if (pos >= 0) {
      return highlight(plain, pos, pos + lowered.length, radius);
    }
  }

  // 2. 逐词寻之（长词优先，单字跳过）
  for (const tok of tokens) {
    if ([...tok].length < 2) continue;
    for (const plain of plains) {
      const pos = plain.toLowerCase().indexOf(tok);
      if (pos >= 0) {
        return highlight(plain, pos, pos + tok.length, radius);
      }
    }
  }

  // 3. 皆无命中：取首段
  return plains[0] ?? '';
}

/**
 * 截取并高亮：命中处作 `<mark>`，前后各留 `radius` 字，
 * 两端截断则加「…」。
 */
export function highlight(text: string, start: number, end: number, radius: number): string {
  const chars = [...text];
  const s = Math.min(start, chars.length);
  const e = Math.min(end, chars.length);
  const headStart = Math.max(s - radius, 0);
  const tailEnd = Math.min(e + radius, chars.length);

  let out = '';
  if (headStart > 0) out += '…';
  out += chars.slice(headStart, s).join('');
  out += '<mark>';
  out += chars.slice(s, e).join('');
  out += '</mark>';
  out += chars.slice(e, tailEnd).join('');
  if (tailEnd < chars.length) out += '…';
  return out;
}
