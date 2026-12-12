import { useMemo } from 'react';
import { useT } from '../i18n/index.ts';
import type { Errata, LocalState } from '../lib/types.ts';

interface Props {
  local: LocalState;
  /** 开启某篇正文（定位至所纠之段） */
  onOpenDoc: (id: string, paragraph?: number) => void;
  /** 删除纠错（篇目 id、纠错唯一标识） */
  onRemove: (docId: string, errataId: string) => void;
  /**
   * 导出纠错（Markdown）。
   *
   * ⚠ **曩者无此入口** —— 纠错乃读者反馈之正式通道，
   * 而共享层 `export.ts` 之 `renderErrata` 有格式而无消费者，
   * 读者遂无从带走其所指出之讹误。今接线。
   */
  onExport: () => void;
}

/** 日期之简写（年-月-日） */
function dateText(ts: number): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * 纠错通览：汇列全站之纠错。
 *
 * 与批注分立 —— 批注为随读随记，纠错则关乎正文之正误，
 * 故此处平铺列出（不按篇目分组），一望即知所纠何事、何人之言。
 * 每条纠错带唯一随机标识，便于引用与后续修订时对勘。
 */
export default function ErrataPanel({ local, onOpenDoc, onRemove, onExport }: Props) {
  const items = useMemo(() => {
    const all: Errata[] = [];
    for (const list of Object.values(local.errata ?? {})) {
      for (const e of list) all.push(e);
    }
    // 新者在前；同刻者依标识定序（标识随机，故序亦随机而稳定）
    return all.sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id));
  }, [local.errata]);

  const docCount = useMemo(() => new Set(items.map((e) => e.doc)).size, [items]);

  const t = useT();

  return (
    <>
      <div className="panel-head">
        <div className="panel-title">{t('panel.errata.title')}</div>
        <div className="panel-sub">
          {t('panel.errata.count', { n: items.length, m: docCount })}
        </div>
        {items.length > 0 && (
          <div style={{ marginTop: 11 }}>
            <button type="button" className="chip is-active" onClick={onExport}>
              {t('panel.errata.export')}
            </button>
          </div>
        )}
      </div>

      <div className="panel-scroll">
        {items.length === 0 ? (
          <div className="empty">
            <div className="empty-mark">{t('empty.mark.errata')}</div>
            <div>{t('panel.errata.empty')}</div>
            <div style={{ fontSize: 11.5, opacity: 0.75 }}>
              {t('panel.errata.hint')}
            </div>
          </div>
        ) : (
          <div className="errata-list">
            {items.map((e) => (
              <div key={e.id} className="errata-item">
                <div className="errata-head">
                  <button
                    type="button"
                    className="errata-doc"
                    onClick={() => onOpenDoc(e.doc, e.paragraph)}
                    title={t('errata.openDoc', { title: e.title })}
                  >
                    {e.title}
                  </button>
                  <span className="errata-id mono" title={t('panel.errata.unique')}>
                    {e.id}
                  </span>
                  <button
                    type="button"
                    className="annotation-del"
                    onClick={() => onRemove(e.doc, e.id)}
                    title={t('panel.errata.delete')}
                    aria-label={t('panel.errata.delete')}
                  >
                    ✕
                  </button>
                </div>
                <div className="errata-quote">「{e.quote}」</div>
                {e.note && <div className="errata-note">{e.note}</div>}
                <div className="errata-meta mono">
                  {t('reader.paragraphNo', { n: e.paragraph + 1 })} · {dateText(e.createdAt)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
