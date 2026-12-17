/**
 * 「最近阅读」之共用逻辑（两端同变）
 *
 * 读者开启某篇正文，即记入「最近阅读」之表（最近者在前）。
 * 此表供二处用：
 * - **「我的」之第一目**（`MineRecent`）—— 陈其全表；
 * - **首页之「续读」钮**（`Home`）—— 取其首一篇（TOP1）。
 *
 * @module recent-reads
 */

import type { ReadRecord } from '../types/index.ts';

/** 最近阅读之表之封顶（保留最近之若干篇，余者弃之） */
export const RECENT_READS_MAX = 50;

/**
 * 记入「最近阅读」——**最近者在前**。
 *
 * 同篇再读则**移至其首而不复记**（免重复之项塞于表中）。
 * 表满则弃其末（最旧者）。
 *
 * ⚠ **两端须同此一实现** —— 桌面端之 Rust 侧（`bump_hot`）
 * 与移动端之 JS 侧皆依此之法，故列表之序两端必同。
 * 改此则两端同改（Rust 侧之 `touch_recent`）。
 *
 * @param list 现有之表（可空）
 * @param id 篇目 id
 * @param at 记录时间（毫秒时间戳）
 */
export function touchRecent(
  list: ReadRecord[] | undefined,
  id: string,
  at: number,
): ReadRecord[] {
  const rest = (list ?? []).filter((r) => r.id !== id);
  return [{ id, at }, ...rest].slice(0, RECENT_READS_MAX);
}
