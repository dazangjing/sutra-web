import { useMemo } from 'react';
import { useT } from '../i18n/index.ts';
import type { DocMeta, LocalState } from '../lib/types.ts';
import ImageMark from './ImageMark';

interface Props {
  docs: DocMeta[];
  local: LocalState;
  /** 开启某篇正文（读者之进度自动复其位） */
  onOpenDoc: (id: string) => void;
}

/** 日期之简写（年-月-日） */
function dateText(ts: number): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * 「我的 · 最近阅读」——读者所读之篇，由近及远。
 *
 * **记法** —— 读者开启某篇正文即前移其位（同篇再读则移而不复记）；
 * 记于本地（两端同法，见共享层 `lib/recent-reads.ts`）。
 * 故此表所陈者为**读者自身之足迹**，非众人之共读。
 *
 * **与「已读」之别** —— 「已读」一栏（书架之下）列**一切**读过之篇，
 * 依进度之多寡而序；此表则列**最近所读**者，依时之先后而序。
 * 二者并存：读者欲「接着读」则看此，欲「重温旧篇」则看彼。
 */
export default function MineRecent({ docs, local, onOpenDoc }: Props) {
  const byId = useMemo(() => new Map(docs.map((d) => [d.id, d])), [docs]);

  const items = useMemo(() => {
    return (local.recentReads ?? [])
      .map((r) => ({ rec: r, doc: byId.get(r.id) }))
      .filter((x): x is { rec: typeof x.rec; doc: DocMeta } => Boolean(x.doc));
  }, [local.recentReads, byId]);

  /** 各篇之总段数（进度百分比之准；语料包 manifest 载之） */
  const paraCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const d of docs) m.set(d.id, d.paragraphCount ?? 0);
    return m;
  }, [docs]);

  const t = useT();

  return (
    <>
      <div className="panel-head">
        <div className="panel-title">{t('mine.recent.title')}</div>
        <div className="panel-sub">
          {t('mine.recent.count', { n: items.length })}
          {items.length > 0 && ` ${t('mine.recent.sorted')}`}
        </div>
      </div>

      <div className="panel-scroll">
        {items.length === 0 ? (
          <div className="empty">
            <div className="empty-mark">{t('empty.mark.recent')}</div>
            <div>{t('mine.recent.empty')}</div>
            <div style={{ fontSize: 11.5, opacity: 0.75 }}>{t('mine.recent.hint')}</div>
          </div>
        ) : (
          <div className="doc-columns">
            {items.map(({ rec, doc }) => {
              const para = local.progress[doc.id];
              const total = paraCount.get(doc.id);
              return (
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
                      {para !== undefined && para > 0 && (
                        <span className="doc-tag">{t('panel.read.readTo', { n: para + 1 })}</span>
                      )}
                      {para !== undefined && para > 0 && total ? (
                        <span className="doc-tag">
                          {Math.min(100, Math.round(((para + 1) / total) * 100))}%
                        </span>
                      ) : null}
                      <span className="doc-tag">{dateText(rec.at)}</span>
                    </span>
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
