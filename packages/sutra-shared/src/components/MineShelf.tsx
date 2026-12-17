import { useMemo } from 'react';
import { useT } from '../i18n/index.ts';
import type { DocMeta, LocalState } from '../lib/types.ts';
import ImageMark from './ImageMark';

interface Props {
  docs: DocMeta[];
  local: LocalState;
  onOpenDoc: (id: string) => void;
  /** 移出书架（篇目 id） */
  onRemove: (id: string) => void;
  /** 导出所选之篇为 Markdown */
  onExport: (ids: string[]) => void;
}

/**
 * 「我的 · 书架」——**收藏**与**已读**两栏，横向分隔而各自成列。
 *
 * **为何两栏并列** —— 二者皆为读者自身之痕迹（所藏者、所读过者），
 * 本属一体；分作两页则读者须来回切换，一望不能及。故并列之，
 * 以竖线分隔，各栏自可独立滚动。
 *
 * **各栏之序** —— 收藏在左（最近收藏者在前），已读在右
 * （读得愈多者愈前，与「已读」旧面板之序同）。
 */
export default function MineShelf({ docs, local, onOpenDoc, onRemove, onExport }: Props) {
  const byId = useMemo(() => new Map(docs.map((d) => [d.id, d])), [docs]);

  /** 收藏之篇（最近收藏者在前） */
  const favorites = useMemo(() => {
    return Object.entries(local.shelf)
      .sort((a, b) => b[1] - a[1])
      .map(([id, at]) => ({ doc: byId.get(id), at }))
      .filter((x): x is { doc: DocMeta; at: number } => Boolean(x.doc));
  }, [local.shelf, byId]);

  /** 已读之篇（进度大者在前；进度相同者以最近读者为先） */
  const read = useMemo(() => {
    return Object.entries(local.progress)
      .filter(([, para]) => para > 0)
      .map(([id, para]) => ({ doc: byId.get(id), para }))
      .filter((x): x is { doc: DocMeta; para: number } => Boolean(x.doc))
      .sort((a, b) => b.para - a.para || b.doc.id.localeCompare(a.doc.id));
  }, [local.progress, byId]);

  /** 各篇之总段数（进度百分比之准；语料包 manifest 载之） */
  const paraCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const d of docs) m.set(d.id, d.paragraphCount ?? 0);
    return m;
  }, [docs]);

  const t = useT();

  return (
    <div className="mine-shelf">
      {/* ── 左栏：收藏 ───────────────────────────────────────── */}
      <section className="mine-shelf-col" aria-label={t('mine.shelf.favorites')}>
        <header className="mine-shelf-head">
          <h2 className="mine-shelf-title">
            <span className="serif">{t('mine.shelf.favorites')}</span>
          </h2>
          <div className="mine-shelf-sub">
            {t('panel.shelf.count', { n: favorites.length })}
            {favorites.length > 0 && ` ${t('panel.shelf.exportable')}`}
          </div>
          {favorites.length > 0 && (
            <div className="mine-shelf-actions">
              <button
                type="button"
                className="chip is-active"
                onClick={() => onExport(favorites.map((x) => x.doc.id))}
              >
                {t('panel.shelf.exportAll')}
              </button>
            </div>
          )}
        </header>

        <div className="mine-shelf-list">
          {favorites.length === 0 ? (
            <div className="empty">
              <div className="empty-mark">{t('empty.mark.shelf')}</div>
              <div>{t('panel.shelf.empty')}</div>
              <div style={{ fontSize: 11.5, opacity: 0.75 }}>{t('panel.shelf.hint')}</div>
            </div>
          ) : (
            favorites.map(({ doc }) => (
              <div key={doc.id} className="doc-card" style={{ cursor: 'default' }}>
                <span className="doc-card-body">
                  <button
                    type="button"
                    className="doc-card-title"
                    style={{ width: '100%', textAlign: 'left' }}
                    onClick={() => onOpenDoc(doc.id)}
                  >
                    <span className="doc-card-title-text">{doc.title}</span>
                    {doc.imageCount > 0 && <ImageMark count={doc.imageCount} />}
                  </button>
                  <span className="doc-card-meta">
                    {doc.byline && `${doc.byline} · `}
                    {doc.canon && `${doc.canon} · `}
                    {doc.division && doc.division}
                  </span>
                  {local.progress[doc.id] !== undefined && (
                    <span className="doc-card-tags">
                      <span className="doc-tag">
                        {t('panel.shelf.readTo', { n: local.progress[doc.id] + 1 })}
                      </span>
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  className="annotation-del"
                  style={{ alignSelf: 'center' }}
                  onClick={() => onRemove(doc.id)}
                  title={t('reader.removeShelf')}
                  aria-label={t('reader.removeShelf')}
                >
                  ✕
                </button>
              </div>
            ))
          )}
        </div>
      </section>

      {/* ── 右栏：已读 ───────────────────────────────────────── */}
      <section className="mine-shelf-col" aria-label={t('mine.shelf.read')}>
        <header className="mine-shelf-head">
          <h2 className="mine-shelf-title">
            <span className="serif">{t('mine.shelf.read')}</span>
          </h2>
          <div className="mine-shelf-sub">
            {t('panel.read.count', { n: read.length })}
            {read.length > 0 && ` ${t('panel.read.sorted')}`}
          </div>
        </header>

        <div className="mine-shelf-list">
          {read.length === 0 ? (
            <div className="empty">
              <div className="empty-mark">{t('empty.mark.read')}</div>
              <div>{t('panel.read.empty')}</div>
              <div style={{ fontSize: 11.5, opacity: 0.75 }}>{t('panel.read.hint')}</div>
            </div>
          ) : (
            read.map(({ doc, para }) => (
              <div key={doc.id} className="doc-card" style={{ cursor: 'default' }}>
                <span className="doc-card-body">
                  <button
                    type="button"
                    className="doc-card-title"
                    style={{ width: '100%', textAlign: 'left' }}
                    onClick={() => onOpenDoc(doc.id)}
                  >
                    <span className="doc-card-title-text">{doc.title}</span>
                    {doc.imageCount > 0 && <ImageMark count={doc.imageCount} />}
                  </button>
                  <span className="doc-card-meta">
                    {doc.byline && `${doc.byline} · `}
                    {doc.canon && `${doc.canon} · `}
                    {doc.division && doc.division}
                  </span>
                  <span className="doc-card-tags">
                    <span className="doc-tag">{t('panel.read.readTo', { n: para + 1 })}</span>
                    {paraCount.get(doc.id) ? (
                      <span className="doc-tag">
                        {Math.min(100, Math.round(((para + 1) / paraCount.get(doc.id)!) * 100))}%
                      </span>
                    ) : null}
                  </span>
                </span>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
