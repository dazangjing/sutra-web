import { useMemo } from 'react';
import { useT } from '../i18n/index.ts';
import type { DocMeta, LocalState } from '../lib/types.ts';

interface Props {
  docs: DocMeta[];
  local: LocalState;
  onOpenDoc: (id: string) => void;
  onRemove: (id: string, index: number) => void;
  onExport: () => void;
}

export default function NotesPanel({ docs, local, onOpenDoc, onRemove, onExport }: Props) {
  const byId = useMemo(() => new Map(docs.map((d) => [d.id, d])), [docs]);

  const groups = useMemo(() => {
    return Object.entries(local.annotations)
      .filter(([, list]) => list.length > 0)
      .map(([id, list]) => ({ doc: byId.get(id), list }))
      .filter((g): g is { doc: DocMeta; list: NonNullable<typeof g.list> } => Boolean(g.doc));
  }, [local.annotations, byId]);

  const total = groups.reduce((n, g) => n + g.list.length, 0);

  const t = useT();

  return (
    <>
      <div className="panel-head">
        <div className="panel-title">{t('panel.notes.title')}</div>
        <div className="panel-sub">
          {t('panel.notes.count', { n: total, m: groups.length })}
          {total > 0 && ` ${t('panel.notes.exportable')}`}
        </div>
        {total > 0 && (
          <div style={{ marginTop: 11 }}>
            <button type="button" className="chip is-active" onClick={onExport}>
              {t('panel.notes.export')}
            </button>
          </div>
        )}
      </div>

      <div className="panel-scroll">
        {groups.length === 0 ? (
          <div className="empty">
            <div className="empty-mark">{t('empty.mark.notes')}</div>
            <div>{t('panel.notes.empty')}</div>
            <div style={{ fontSize: 11.5, opacity: 0.75 }}>
              {t('panel.notes.hint')}
            </div>
          </div>
        ) : (
          groups.map((g) => (
            <div key={g.doc.id} style={{ marginBottom: 20 }}>
              <button
                type="button"
                className="doc-card-title"
                style={{ width: '100%', textAlign: 'left', marginBottom: 6 }}
                onClick={() => onOpenDoc(g.doc.id)}
              >
                <span className="doc-card-title-text">{g.doc.title}</span>
              </button>
              <div className="annotation-list">
                {g.list.map((a, i) => (
                  <div key={i} className="annotation-item">
                    <div className="annotation-quote">
                      <div className={a.underline ? 'annotation-text is-underlined' : 'annotation-text'}>
                        「{a.quote}」
                      </div>
                      {a.underline && <div className="annotation-tag">{t('panel.notes.underline')}</div>}
                      {a.note && <div className="annotation-note">{a.note}</div>}
                      <div className="mono" style={{ marginTop: 5, fontSize: 10.5, opacity: 0.6 }}>
                        {t('reader.paragraphNo', { n: a.paragraph + 1 })}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="annotation-del"
                      onClick={() => onRemove(g.doc.id, i)}
                      title={t('panel.notes.delete')}
                      aria-label={t('panel.notes.delete')}
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    </>
  );
}
