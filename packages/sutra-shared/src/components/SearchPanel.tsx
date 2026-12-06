import { useEffect, useRef, useState } from 'react';
import { useT } from '../i18n/index.ts';
import type { SearchHit } from '../lib/types.ts';
import ImageMark from './ImageMark';

interface Props {
  query: string;
  hits: SearchHit[];
  total: number;
  elapsedMs: number;
  searching: boolean;
  onOpenDoc: (id: string) => void;
  onFocusSearch: () => void;
  /**
   * 按需取某条命中之摘录（命中词高亮）。
   *
   * **摘录须取全文而后寻命中处**，代价高昂（实测：200 条命中各取全文
   * 须下载 73 MB、耗时 8 秒）。故 `api.search` 仅为首屏之若干条预取，
   * 其余由本面板于**卡片滚入视口时**索取 —— 读者所见者方取之。
   *
   * 不传则不按需取（命中若已带 `snippet` 则径显之）。
   */
  onRequestSnippet?: (id: string) => Promise<string>;
  /** 语料之篇数（空态提示用；不传则不陈具体篇数） */
  docCount?: number;
}

/** 距视口多远即预取摘录（px）—— 略提前，免滚至时方始取 */
const SNIPPET_ROOT_MARGIN = 240;

/** 检索结果区（检索词输入于顶栏） */
export default function SearchPanel({
  query,
  hits,
  total,
  elapsedMs,
  searching,
  onOpenDoc,
  onFocusSearch,
  onRequestSnippet,
  docCount,
}: Props) {
  const t = useT();
  const scrollRef = useRef<HTMLDivElement>(null);
  /** 卡片元素（id → 元素），供 IntersectionObserver 观察 */
  const cardRefs = useRef(new Map<string, HTMLElement>());
  /** 已按需取到之摘录（id → 摘录） */
  const [snippets, setSnippets] = useState<Record<string, string>>({});
  /** 已请求之 id（免重复请求） */
  const requested = useRef(new Set<string>());

  // 换检索词则重来（摘录随词而异）
  useEffect(() => {
    setSnippets({});
    requested.current.clear();
  }, [query]);

  // 卡片滚入视口（及其前 SNIPPET_ROOT_MARGIN）即取其摘录
  useEffect(() => {
    const root = scrollRef.current;
    if (!onRequestSnippet || !query || !root) return;

    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          const id = (e.target as HTMLElement).dataset.hitId;
          if (!id || requested.current.has(id)) continue;
          requested.current.add(id);
          onRequestSnippet(id)
            .then((s) => {
              if (s) setSnippets((prev) => ({ ...prev, [id]: s }));
            })
            .catch(() => {
              // 取摘录失败不影响结果陈示
            });
        }
      },
      { root, rootMargin: `${SNIPPET_ROOT_MARGIN}px 0px` },
    );

    for (const el of cardRefs.current.values()) io.observe(el);
    return () => io.disconnect();
  }, [hits, query, onRequestSnippet]);

  /** 登记卡片元素（回调 ref：元素挂载／卸载皆经之） */
  const cardRef = (id: string) => (el: HTMLElement | null) => {
    if (el) cardRefs.current.set(id, el);
    else cardRefs.current.delete(id);
  };

  return (
    <>
      <div className="panel-head">
        <div className="panel-title">{t('panel.search.title')}</div>
        <div className="panel-sub">
          {t('panel.search.corpus', { n: total.toLocaleString('en-US') })}
        </div>
        {query && (
          <div className="search-meta">
            <span>
              {searching
                ? t('panel.search.searching')
                : t('panel.search.hits', { n: total.toLocaleString('en-US') })}
            </span>
            {!searching && total > 0 && <span>· {elapsedMs} ms</span>}
            {hits.length < total && !searching && (
              <span>· 显示前 {hits.length} 篇</span>
            )}
          </div>
        )}
      </div>

      <div className="panel-scroll" ref={scrollRef}>
        {!query ? (
          <div className="empty">
            <div className="empty-mark">{t('empty.mark.search')}</div>
            <div>
              {t('panel.search.hint')}
              {docCount !== undefined
                ? ` ${t('panel.search.inText', { n: docCount.toLocaleString('en-US') })}`
                : ''}
            </div>
            <div style={{ fontSize: 11.5, opacity: 0.75 }}>
              支持篇名、繁体题名、译者、藏经编号、部类与正文全文
            </div>
            <button type="button" className="chip" onClick={onFocusSearch}>
              聚焦检索框（⌘K）
            </button>
          </div>
        ) : hits.length === 0 && !searching ? (
          <div className="empty">
            <div className="empty-mark">{t('empty.mark.empty')}</div>
            <div>{t('panel.search.empty')}</div>
          </div>
        ) : (
          <div className="doc-columns">
            {hits.map((h, i) => {
              // 预取者（api.search 所补）与按需取者（滚至可见）二者合一
              const snippet = snippets[h.id] || h.snippet;
              return (
                <button
                  key={h.id}
                  ref={cardRef(h.id)}
                  data-hit-id={h.id}
                  type="button"
                  className="doc-card"
                  onClick={() => onOpenDoc(h.id)}
                >
                  <span className="doc-card-no">{String(i + 1).padStart(3, '0')}</span>
                  <span className="doc-card-body">
                    <span className="doc-card-title">
                      <span className="doc-card-title-text">{h.title}</span>
                      {h.imageCount > 0 && <ImageMark count={h.imageCount} />}
                    </span>
                    <span className="doc-card-meta">
                      {h.byline && `${h.byline} · `}
                      {h.canon && `${h.canon} · `}
                      {h.division && h.division}
                    </span>
                    {snippet && (
                      <span
                        className="doc-card-snippet"
                        dangerouslySetInnerHTML={{ __html: snippet }}
                      />
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
