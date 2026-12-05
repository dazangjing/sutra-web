/**
 * LRU 缓存（最近最少使用淘汰）
 *
 * 依 `Map` 之插入序实现 —— `Map` 保序，故「删而复置」即移至末（最新），
 * 首键即最久未用者。无须链表，O(1) 取／置／淘汰。
 *
 * ## 何以需要
 *
 * 语料正文与检索索引皆体量巨大（最长一篇 231,651 段；索引 6,778 万倒排项）。
 * 若缓存无上限，则读者翻阅愈久、检索愈多，内存愈涨 —— 移动端 WebView
 * 终至 OOM 崩溃（此坑已踩）。
 *
 * 故凡「可重取」之数据（正文块、全文、倒排）皆须有界。
 */

/** LRU 缓存 */
export class LruCache<K, V> {
  /** 底层存储：键按「最近使用」之序排列（首为最久未用） */
  private readonly map = new Map<K, V>();

  /**
   * @param max 条目上限（须为正整数；超出则淘汰最久未用者）
   */
  constructor(private readonly max: number) {
    if (!Number.isInteger(max) || max < 1) {
      throw new Error(`LruCache 之上限须为正整数（得 ${max}）`);
    }
  }

  /** 当前条目数 */
  get size(): number {
    return this.map.size;
  }

  /** 条目上限 */
  get capacity(): number {
    return this.max;
  }

  /**
   * 取值（命中则刷新其「最近使用」之序）。
   *
   * @returns 值；无此键则 `undefined`
   */
  get(key: K): V | undefined {
    const hit = this.map.get(key);
    if (hit === undefined && !this.map.has(key)) return undefined;
    // 刷新次序：删而复置则移至末
    this.map.delete(key);
    this.map.set(key, hit as V);
    return hit;
  }

  /** 是否有此键（**不**刷新其次序 —— 仅查询） */
  has(key: K): boolean {
    return this.map.has(key);
  }

  /**
   * 存值（刷新其次序；超出上限则淘汰最久未用者）。
   *
   * @returns 被淘汰之键（若有）
   */
  set(key: K, value: V): K | undefined {
    if (this.map.has(key)) {
      this.map.delete(key);
    } else if (this.map.size >= this.max) {
      // 先淘汰腾位，勿使瞬时超限
      const oldest = this.map.keys().next().value as K;
      this.map.delete(oldest);
      this.map.set(key, value);
      return oldest;
    }
    this.map.set(key, value);
    return undefined;
  }

  /** 删某键 */
  delete(key: K): boolean {
    return this.map.delete(key);
  }

  /** 清空 */
  clear(): void {
    this.map.clear();
  }
}
