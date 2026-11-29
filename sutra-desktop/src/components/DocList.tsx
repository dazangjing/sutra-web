import { useEffect, useMemo, useRef, useState } from 'react';
import type { Collection } from '../lib/collections';
import type { DocMeta } from '../lib/types';
import ImageMark from './ImageMark';

interface Props {
  docs: DocMeta[];
  onOpenDoc: (id: string) => void;
  title: string;
  subtitle: string;
  /** 集合定义；含分部类者，按部类分组陈列 */
  collection?: Collection | null;
}

/** 首屏与每次续载之篇数（动态分页：默认每次 20 条） */
const PAGE = 20;
const GROUP_PAGE = 20;
/** 滚动距底多少像素之内即自动续载 */
const NEAR_BOTTOM = 400;

export default function DocList({ docs, onOpenDoc, title, subtitle, collection }: Props) {
  const [shown, setShown] = useState(PAGE);
  const [filter, setFilter] = useState('');
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  const scrollRef = useRef<HTMLDivElement>(null);
  /** 续载闸门：滚动事件高频触发，一次渲染未落定前不重复累加 */
  const pendingMore = useRef(false);

  useEffect(() => {
    setShown(PAGE);
    scrollRef.current?.scrollTo({ top: 0 });
  }, []);

  useEffect(() => {
    pendingMore.current = false;
  }, [shown]);

  /** 滚动至近底自动续载一批（动态分页） */
  const onScroll = () => {
    const el = scrollRef.current;
    if (!el || pendingMore.current || shown >= filtered.length) return;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - NEAR_BOTTOM) {
      pendingMore.current = true;
      setShown((s) => Math.min(s + PAGE, filtered.length));
    }
  };

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return docs;
    return docs.filter(
      (d) =>
        d.title.toLowerCase().includes(q) ||
        d.titleTrad.toLowerCase().includes(q) ||
        d.byline.toLowerCase().includes(q) ||
        d.canon.toLowerCase().includes(q) ||
        d.division.toLowerCase().includes(q),
    );
  }, [docs, filter]);

  /** 按集合之部类分组；无部类者返回 null（平铺陈列） */
  const groups = useMemo(() => {
    const sections = collection?.sections ?? [];
    if (sections.length === 0) return null;
    const byCode = new Map(filtered.map((d) => [d.id.toUpperCase(), d]));
    const used = new Set<string>();
    const list = sections
      .map((s) => {
        const items = s.codes
          .map((code) => byCode.get(code.toUpperCase()))
          .filter((d): d is DocMeta => Boolean(d));
        items.forEach((d) => used.add(d.id));
        return { key: s.title, title: s.title, items };
      })
      .filter((g) => g.items.length > 0);
    const rest = filtered.filter((d) => !used.has(d.id));
    if (rest.length > 0) list.push({ key: '__rest', title: '其他', items: rest });
    return list;
  }, [collection, filtered]);

  const visible = filtered.slice(0, shown);

  const renderCard = (d: DocMeta, i: number) => (
    <button
      key={d.id}
      type="button"
      className="doc-card"
      onClick={() => onOpenDoc(d.id)}
    >
      <span className="doc-card-no">{String(i + 1).padStart(3, '0')}</span>
      <span className="doc-card-body">
        <span className="doc-card-title">
          <span className="doc-card-title-text">{d.title}</span>
          {d.imageCount > 0 && <ImageMark count={d.imageCount} />}
        </span>
        <span className="doc-card-meta">
          {d.byline && `${d.byline} · `}
          {d.canon && `${d.canon} · `}
          {d.division && `${d.division} · `}
          {d.juanCount > 0 && `${d.juanCount} 卷`}
        </span>
      </span>
    </button>
  );

  return (
    <>
      <div className="panel-head">
        <div className="panel-title">{title}</div>
        <div className="panel-sub">{subtitle}</div>
        <div className="search-box" style={{ marginTop: 11 }}>
          <svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true" style={{ color: 'var(--yzj-ink-3)', flexShrink: 0 }}>
            <circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
            <path d="M12.8 12.8 L17 17" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          <input
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setShown(PAGE);
            }}
            placeholder="在本篇目内过滤（篇名 / 译者 / 藏经编号 / 部类）"
            aria-label="过滤篇目"
          />
          {filter && (
            <button
              type="button"
              className="tool-text"
              onClick={() => {
                setFilter('');
                setShown(PAGE);
              }}
            >
              清空
            </button>
          )}
        </div>
      </div>

      <div className="panel-scroll" ref={scrollRef} onScroll={onScroll}>
        {filtered.length === 0 ? (
          <div className="empty">
            <div className="empty-mark">空</div>
            <div>无匹配篇目</div>
          </div>
        ) : groups ? (
          <div className="doc-groups">
            {groups.map((g) => {
              const expanded = expandedGroups[g.key];
              const items = expanded ? g.items : g.items.slice(0, GROUP_PAGE);
              return (
                <section key={g.key} className="doc-group">
                  <h3 className="doc-group-title">
                    <span className="doc-group-title-text">{g.title}</span>
                    <span className="doc-group-count">{g.items.length}</span>
                  </h3>
                  <div className="doc-group-items doc-columns">{items.map((d, i) => renderCard(d, i))}</div>
                  {!expanded && g.items.length > GROUP_PAGE && (
                    <div className="doc-group-more">
                      <button
                        type="button"
                        className="chip"
                        onClick={() =>
                          setExpandedGroups((prev) => ({ ...prev, [g.key]: true }))
                        }
                      >
                        展开其余 {(g.items.length - GROUP_PAGE).toLocaleString('en-US')} 篇
                      </button>
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        ) : (
          <div className="doc-columns">{visible.map((d, i) => renderCard(d, i))}</div>
        )}

        {!groups && shown < filtered.length && (
          <div style={{ display: 'flex', justifyContent: 'center', padding: '18px 0 6px' }}>
            <button
              type="button"
              className="chip"
              onClick={() => {
                pendingMore.current = true;
                setShown((s) => Math.min(s + PAGE, filtered.length));
              }}
            >
              载入更多（尚余 {(filtered.length - shown).toLocaleString('en-US')} 篇）
            </button>
          </div>
        )}
      </div>
    </>
  );
}
