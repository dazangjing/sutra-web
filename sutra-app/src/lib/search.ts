/**
 * 移动端检索索引
 *
 * 与桌面端 Rust 侧（`corpus.rs` 之 `tokenize()` 与 `search()`）**严格同法**。
 *
 * **分词与打分之规范**居共享层 `sutra-shared/lib/search-spec.ts`
 * （停用词表与权重表为共享数据，三端皆从此读；
 *   算法之金标准见 `search.test.ts` 与桌面端 `tests/search_test.rs`）。
 * **索引格式之解析**亦居共享层 `sutra-shared/lib/search-index.ts`
 * （与 Rust 侧同法校验魔数、版本、词典区长度与词条数）。
 *
 * 检索三则：
 *   1. 二元组**整体**判定停用词，不可逐字判 —— 否则「般若」因含「若」被弃；
 *   2. 标识类词（字母+数字，如 `T0235`）天生只命中一篇，索引构建时网开一面；
 *   3. 长词主导、字段加权（题名 > 繁体题名 > 编号 > 提要 > 正文）、题名长度归一。
 */

import type { DocMeta, SearchHit } from 'sutra-shared/types';
import { parseIndex, type InvertedIndex } from 'sutra-shared/lib/search-index';
import {
  tokenize,
  fieldFactor,
  titleLengthFactor,
  TERM_WEIGHTS,
  LONG_TERM_MIN,
  COVERAGE_FACTOR,
} from 'sutra-shared/lib/search-spec';
import { readCorpusBuffer } from './corpus-io.ts';

export { tokenize };

/**
 * 索引之装载（惰性，仅 `index.bin`）。
 *
 * **篇目元数据不由此载入** —— `docs-index.json` 与 `manifest.json` 之
 * `docs` 字段**完全重复**（各 1.8 MB、同样 4,745 篇、同样 18 字段），
 * 昔者此处另载一份，遂致同一份数据两度解析、两度常驻内存。
 * 今改由调用方（`api.search`）自 `manifest` 缓存传入（见 `searchIndex`
 * 之 `docs` 参数）—— 省 1.8 MB 语料包体积与一份内存。
 */
let loadedIndex: InvertedIndex | null = null;
let loadingIndex: Promise<InvertedIndex> | null = null;

async function loadIndex(): Promise<InvertedIndex> {
  if (loadedIndex) return loadedIndex;
  if (!loadingIndex) {
    loadingIndex = (async () => {
      const buf = await readCorpusBuffer('index.bin');
      loadedIndex = parseIndex(buf);
      return loadedIndex;
    })();
  }
  return loadingIndex;
}

/**
 * 检索：返回按相关度排序之命中列表。
 *
 * @param query 查询词
 * @param limit 返回条数上限
 * @param docs  篇目元数据（**须与索引同源同序** —— 索引之篇目下标即
 *              此数组之下标；由 `api.search` 自 manifest 缓存传入）
 *
 * 打分要旨（与 Rust 侧一致）：
 *   1. **长词优先**：二元组以上之词远较单字具体，单字权重压得极低，
 *      否则「不存在的词xyzzy」会因「不」「存」「在」等字命中数千篇。
 *   2. **字段加权**：题名命中 > 繁体题名 > 藏经编号 > 提要 > 正文。
 *   3. **整串优先**：查询串若为某篇题名之完整包含，则该篇必居首。
 *   4. **长词主导**：若查询含长词而某篇未命中之，则该篇大幅降权。
 */
export async function searchIndex(
  query: string,
  limit: number,
  docs: DocMeta[],
): Promise<SearchHit[]> {
  const q = query.trim();
  if (!q) return [];

  const index = await loadIndex();
  const lowered = q.toLowerCase();
  const tokens = tokenize(lowered);

  const longScores = new Map<number, number>();
  const shortScores = new Map<number, number>();
  const hitLongTerms = new Map<number, number>();
  let nLong = 0;

  for (const tok of tokens) {
    const ids = index.get(tok);
    if (!ids) continue;
    const len = [...tok].length;
    const weight = TERM_WEIGHTS[len] ?? TERM_WEIGHTS[4];
    if (len >= LONG_TERM_MIN) nLong += 1;
    for (const id of ids) {
      if (len >= 2) {
        longScores.set(id, (longScores.get(id) ?? 0) + weight);
        hitLongTerms.set(id, (hitLongTerms.get(id) ?? 0) + 1);
      } else {
        shortScores.set(id, (shortScores.get(id) ?? 0) + weight);
      }
    }
  }

  // 若查询无长词（如单字「禅」），则退以单字计；
  // 有长词时，单字分数**不引入新候选** —— 否则「不存在的词xyzzy」会因
  // 「不」「存」「在」「之」「词」等字而命中数千篇。
  let scores: Map<number, number>;
  if (nLong === 0) {
    scores = new Map(shortScores);
  } else {
    scores = new Map(longScores);
    for (const [id, s] of shortScores) {
      const v = scores.get(id);
      if (v !== undefined) scores.set(id, v + s);
    }
  }

  const firstLong = tokens.find((t) => [...t].length >= LONG_TERM_MIN) ?? lowered;

  const ranked: { id: number; score: number }[] = [];
  for (const [id, rawScore] of scores) {
    const meta = docs[id];
    if (!meta) continue;

    // 字段加权与题名长度归一 —— 经共享层之 `search-spec.ts`
    // （权重表为共享数据，Rust 侧同表；改一处两端同变）
    const factor = fieldFactor(meta, lowered, firstLong);
    let score = rawScore * factor;

    // 标题长度归一：题名愈短愈切题
    score *= titleLengthFactor([...meta.title].length);

    // 覆盖率：命中长词越多者越前
    if (nLong > 0) {
      const covered = hitLongTerms.get(id) ?? 0;
      score *= 1.0 + (covered / nLong) * COVERAGE_FACTOR;
    }

    ranked.push({ id, score });
  }

  ranked.sort((a, b) => b.score - a.score);

  return ranked.slice(0, limit).map(({ id, score }) => {
    const meta = docs[id];
    return {
      id: meta.id,
      title: meta.title,
      byline: meta.byline,
      canon: meta.canon,
      canonName: meta.canonName,
      division: meta.division,
      summary: meta.summary,
      imageCount: meta.imageCount,
      score,
      snippet: '',
    };
  });
}
