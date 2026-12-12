/**
 * 倒排索引之**格式解析**（移动端 JS 侧）
 *
 * 格式之**规范**居共享层 `packages/sutra-shared/scripts/binary_index.py`
 * （Python 之写入端，兼格式之权威说明），桌面端 Rust 侧之解析见
 * `sutra-desktop/src-tauri/src/corpus.rs` 之 `InvertedIndex::parse`。
 *
 * 三者（Python 写、Rust 读、JS 读）**格式完全一致**，
 * 故两端产出之 `index.bin` 字节相同、可互换、可互校。
 *
 * **本文件为 JS 侧之严格实现** —— 与 Rust 侧同法校验：
 *   * 魔数须为 `YZJI`；
 *   * 版本须为 1；
 *   * 词典区长度须以 `dict_len` 为界（**不以前移之 `n_terms` 循环**，
 *     否则格式升版时静默错位 —— 此坑已踩：JS 侧曾不读 `dict_len`
 *     亦不校验版本，Rust 侧则二者皆有，两端行为相左）。
 *
 * 格式（小端）：
 * ```text
 * magic   : 4B  "YZJI"
 * version : 4B  u32 = 1
 * n_terms : 4B  u32  词条总数
 * dict_len: 4B  u32  词典区字节数
 * ── 词典区（dict_len 字节）──
 * 每词：term_len u8 | term_bytes | n_docs u32 | doc_ids(delta varint)
 * ```
 *
 * ## 惰性解析（内存之要）
 *
 * 全量解析（每词建 `number[]`）之代价：214 万词条、6,387 万倒排项，
 * 实测占 **681 MB** JS 堆（`Map<string, number[]>`）—— 移动端 WebView
 * 持此量级极易 OOM 崩溃（此坑已踩）。
 *
 * 故今改为**惰性**：
 *   1. 装载时仅**扫描**词典区，建两张紧凑表 —— `termStart`（u32，词
 *      字节之偏移）与 `termLen`（u8，词之字节数）。倒排项**不解码**，
 *      仅跳过（读续位即知其长）。
 *   2. 检索时按词**二分查找**得词条序号，再**按需**解码其倒排。
 *
 * 词条之排序（见 `binary_index.py` 之 `sorted(kept.keys(),
 * key=lambda t: (-len(t), t))`）为「**码点数降序，同码点数按码点序升序**」，
 * 故可二分；且 UTF-8 之**字节序即码点序**，故比较可径以字节为之，
 * 无须解码为字符串（免去每次比较之字符串分配）。
 *
 * 内存：97 MB 原始缓冲 + 约 11 MB 目录表（214 万 × (4+1) 字节）
 * ≈ **108 MB**，较 681 MB 减 **84%**。
 */

/** 格式之魔数与版本 */
export const INDEX_MAGIC = 'YZJI';
export const INDEX_VERSION = 1;

/**
 * 倒排索引（惰性）：词 → 篇目下标列表。
 *
 * `get()` 于首次命中某词时解码其倒排并**缓存**（有上限，见
 * `POSTINGS_CACHE_MAX`），故同词复检不重复解码。
 */
export interface InvertedIndex {
  /** 词条总数 */
  readonly size: number;
  /** 取某词之倒排（篇目下标，升序）；无此词则 `undefined` */
  get(term: string): number[] | undefined;
  /** 是否有某词 */
  has(term: string): boolean;
}

/** 已解码倒排之缓存上限（条）—— 防长词之倒排占满内存 */
const POSTINGS_CACHE_MAX = 256;

/** UTF-8 编码器（查询词 → 字节，以与词典区之字节比较） */
const encoder = new TextEncoder();

/**
 * 解析二进制倒排索引（惰性）。
 *
 * @param buf 索引字节（**须保留引用** —— 倒排按需自其中解码）
 * @throws 格式不符时抛错（魔数、版本、长度、词条数、varint 溢出皆在焉）
 */
export function parseIndex(buf: ArrayBuffer): InvertedIndex {
  if (buf.byteLength < 16) throw new Error('索引文件过短');
  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);

  // 魔数校验
  const magic = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  if (magic !== INDEX_MAGIC) throw new Error('索引魔数不符');

  // 版本校验（与 Rust 侧同 —— 格式升版时须显式失败，勿静默错位）
  const version = view.getUint32(4, true);
  if (version !== INDEX_VERSION) throw new Error(`不支持的索引版本 ${version}`);

  const nTerms = view.getUint32(8, true);
  const dictLen = view.getUint32(12, true);
  if (buf.byteLength < 16 + dictLen) throw new Error('索引长度不符');

  const end = 16 + dictLen;

  // ── 扫描词典区：建词条目录（倒排不解码，仅跳过）──────────────
  const termStart = new Uint32Array(nTerms);
  const termLen = new Uint8Array(nTerms);

  let pos = 16;
  let i = 0;
  while (pos < end) {
    if (i >= nTerms) throw new Error('索引词条数超出声明');
    const tLen = bytes[pos];
    if (pos + 1 + tLen + 4 > end) throw new Error('索引字典区截断');
    termStart[i] = pos + 1;
    termLen[i] = tLen;
    pos += 1 + tLen;

    const count = view.getUint32(pos, true);
    pos += 4;

    // 跳过 count 个 varint —— 只需知其字节长（读续位即得），无须解其值
    for (let j = 0; j < count; j += 1) {
      if (pos >= end) throw new Error('索引倒排区截断');
      let b = bytes[pos];
      pos += 1;
      let shift = 7;
      while ((b & 0x80) !== 0) {
        if (pos >= end) throw new Error('索引倒排区截断');
        b = bytes[pos];
        pos += 1;
        shift += 7;
        if (shift >= 32) throw new Error('varint 过长');
      }
    }
    i += 1;
  }

  // 词条数之校验（与写入端 `n_terms` 相符，且须恰好扫至词典区之末）
  if (i !== nTerms) {
    throw new Error(`索引词条数不符（声明 ${nTerms}，实得 ${i}）`);
  }
  if (pos !== end) throw new Error('索引词典区长度不符');

  // ── 词条查找：二分（码点数降序，同码点数按字节序升序）──────
  /**
   * 某段 UTF-8 字节之码点数 —— 非续位字节（`0b11xxxxxx` 或 `0b0xxxxxxx`）
   * 之个数即码点数。免解码。
   *
   * @param arr   字节来源（词典区 `bytes` 或查询词 `q`）
   * @param start 起始偏移
   * @param len   字节数
   */
  const codePoints = (arr: Uint8Array, start: number, len: number): number => {
    let n = 0;
    for (let k = start; k < start + len; k += 1) {
      if ((arr[k] & 0xc0) !== 0x80) n += 1;
    }
    return n;
  };

  /**
   * 查询词（字节）与第 `idx` 词条之次序比较 —— 返回负/零/正。
   *
   * 排序键为 `(-码点数, 码点序)`，故码点数大者在前；码点数同则按
   * UTF-8 字节序（**即码点序**）升序。
   */
  const compare = (q: Uint8Array, idx: number): number => {
    const s = termStart[idx];
    const l = termLen[idx];
    const qCp = codePoints(q, 0, q.length);
    const tCp = codePoints(bytes, s, l);
    if (qCp !== tCp) return qCp > tCp ? -1 : 1;
    // 码点数同则字节数必同，故径比字节（UTF-8 字节序即码点序）
    for (let k = 0; k < l; k += 1) {
      const a = q[k];
      const b = bytes[s + k];
      if (a !== b) return a < b ? -1 : 1;
    }
    return 0;
  };

  const find = (q: Uint8Array): number => {
    let lo = 0;
    let hi = nTerms - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      const c = compare(q, mid);
      if (c === 0) return mid;
      if (c < 0) hi = mid - 1;
      else lo = mid + 1;
    }
    return -1;
  };

  // ── 倒排按需解码（有上限之缓存）──────────────────────────────
  const cache = new Map<string, number[]>();

  const decodePostings = (idx: number): number[] => {
    const s = termStart[idx] + termLen[idx];
    const count = view.getUint32(s, true);
    const ids: number[] = new Array(count);
    let p = s + 4;
    let acc = 0;
    for (let j = 0; j < count; j += 1) {
      let value = 0;
      let shift = 0;
      for (;;) {
        if (p >= end) throw new Error('varint 截断');
        const b = bytes[p];
        p += 1;
        value += (b & 0x7f) * 2 ** shift;
        if ((b & 0x80) === 0) break;
        shift += 7;
        if (shift >= 32) throw new Error('varint 过长');
      }
      acc += value;
      ids[j] = acc;
    }
    return ids;
  };

  return {
    size: nTerms,
    get(term: string): number[] | undefined {
      const hit = cache.get(term);
      if (hit) {
        // 刷新 LRU 次序（Map 保插入序：删而复置则移至末）
        cache.delete(term);
        cache.set(term, hit);
        return hit;
      }
      const idx = find(encoder.encode(term));
      if (idx < 0) return undefined;
      const ids = decodePostings(idx);
      cache.set(term, ids);
      if (cache.size > POSTINGS_CACHE_MAX) {
        // 淘汰最久未用者（Map 之首键）
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
      }
      return ids;
    },
    has(term: string): boolean {
      return cache.has(term) || find(encoder.encode(term)) >= 0;
    },
  };
}
