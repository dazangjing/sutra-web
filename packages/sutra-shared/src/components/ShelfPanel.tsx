import { useMemo } from 'react';
import { useT } from '../i18n/index.ts';
import type { DocMeta, LocalState } from '../lib/types.ts';
import ImageMark from './ImageMark';

interface Props {
  docs: DocMeta[];
  local: LocalState;
  onOpenDoc: (id: string) => void;
  onRemove: (id: string) => void;
  onExport: (ids: string[]) => void;
}

export default function ShelfPanel({ docs, local, onOpenDoc, onRemove, onExport }: Props) {
  const byId = useMemo(() => new Map(docs.map((d) => [d.id, d])), [docs]);

  const items = useMemo(() => {
    return Object.entries(local.shelf)
      .sort((a, b) => b[1] - a[1])
      .map(([id, at]) => ({ doc: byId.get(id), at }))
      .filter((x): x is { doc: DocMeta; at: number } => Boolean(x.doc));
  }, [local.shelf, byId]);

  const t = useT();

  return (
    <>
      <div className="panel-head">
        <div className="panel-title">{t('panel.shelf.title')}</div>
        <div className="panel-sub">
          {t('panel.shelf.count', { n: items.length })}
          {items.length > 0 && ` ${t('panel.shelf.exportable')}`}
        </div>
        {items.length > 0 && (
          <div style={{ marginTop: 11, display: 'flex', gap: 7 }}>
            <button
              type="button"
              className="chip is-active"
              onClick={() => onExport(items.map((x) => x.doc.id))}
            >
              {t('panel.shelf.exportAll')}
            </button>
          </div>
        )}
      </div>

      <div className="panel-scroll">
        {items.length === 0 ? (
          <div className="empty">
            <div className="empty-mark">{t('empty.mark.shelf')}</div>
            <div>{t('panel.shelf.empty')}</div>
            <div style={{ fontSize: 11.5, opacity: 0.75 }}>
              {t('panel.shelf.hint')}
            </div>
          </div>
        ) : (
          <div className="doc-columns">
            {items.map(({ doc }) => (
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
            ))}
          </div>
        )}
      </div>
    </>
  );
}
