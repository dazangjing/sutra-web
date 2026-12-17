import { useT } from '../i18n/index.ts';
import { MINE_TABS } from '../lib/nav.ts';
import type { DocMeta, LocalState, MineTab } from '../lib/types.ts';
import ErrataPanel from './ErrataPanel';
import HotPanel from './HotPanel';
import MineRecent from './MineRecent';
import MineShelf from './MineShelf';
import NotesPanel from './NotesPanel';
import SharePanel from './SharePanel';

interface Props {
  /** 当前之二级 tab */
  tab: MineTab;
  /** 切换二级 tab（路由既变，故自 App 传入 `navigate`） */
  onTabChange: (tab: MineTab) => void;
  docs: DocMeta[];
  local: LocalState;
  /** 开启某篇正文 */
  onOpenDoc: (id: string) => void;
  /** 开启某篇正文并定位至指定段落（纠错通览用之） */
  onOpenDocAt: (id: string, paragraph?: number) => void;
  /** 移出书架（篇目 id） */
  onRemoveShelf: (id: string) => void;
  /** 导出书架所选之篇为 Markdown */
  onExportShelf: (ids: string[]) => void;
  /** 删除批注（篇目 id、批注之序） */
  onRemoveAnnotation: (id: string, index: number) => void;
  /** 导出批注为 Markdown */
  onExportNotes: () => void;
  /** 删除纠错（篇目 id、纠错唯一标识） */
  onRemoveErrata: (docId: string, errataId: string) => void;
  /** 导出纠错为 Markdown */
  onExportErrata: () => void;
  /** 生成分享图并分享 */
  onShare: () => void;
  /** 分享图生成中 */
  shareBusy?: boolean;
}

/**
 * 「我的」——一级目录之一项，其下分六目
 * （最近阅读／大家热读／书架／批注／纠错／分享）。
 *
 * **二 tab 之别** —— 一级目录之「我的」可展为二级（侧栏与窄屏顶栏皆然），
 * 而此页又以**页内之 tab 条**陈其六目：读者于窄屏（无左栏）亦可
 * 径见诸目，且当前所在一目一目了然。
 *
 * **页内 tab 与目录之二级同源** —— 二者皆取 `nav.ts` 之 `MINE_TABS`，
 * 故名与序必同（勿于别处另写一份）。
 */
export default function MinePanel({
  tab,
  onTabChange,
  docs,
  local,
  onOpenDoc,
  onOpenDocAt,
  onRemoveShelf,
  onExportShelf,
  onRemoveAnnotation,
  onExportNotes,
  onRemoveErrata,
  onExportErrata,
  onShare,
  shareBusy = false,
}: Props) {
  const t = useT();

  /** 各 tab 之计数（供 tab 条上之徽数） */
  const counts: Partial<Record<MineTab, number>> = {
    shelf: Object.keys(local.shelf).length,
    notes: Object.values(local.annotations).reduce((n, list) => n + list.length, 0),
    errata: Object.values(local.errata ?? {}).reduce((n, list) => n + list.length, 0),
  };

  return (
    <div className="mine">
      <div className="mine-tabs" role="tablist" aria-label={t('mine.tabs.aria')}>
        {MINE_TABS.map((m) => {
          const n = counts[m.tab];
          const active = tab === m.tab;
          return (
            <button
              key={m.tab}
              type="button"
              role="tab"
              className={`mine-tab${active ? ' is-active' : ''}`}
              aria-selected={active}
              onClick={() => onTabChange(m.tab)}
            >
              <span className="serif">{t(m.labelKey)}</span>
              {n !== undefined && n > 0 && <span className="mine-tab-count">{n}</span>}
            </button>
          );
        })}
      </div>

      <div className="mine-body">
        {tab === 'recent' && (
          <MineRecent docs={docs} local={local} onOpenDoc={onOpenDoc} />
        )}

        {tab === 'hot' && <HotPanel docs={docs} onOpenDoc={onOpenDoc} />}

        {tab === 'shelf' && (
          <MineShelf
            docs={docs}
            local={local}
            onOpenDoc={onOpenDoc}
            onRemove={onRemoveShelf}
            onExport={onExportShelf}
          />
        )}

        {tab === 'notes' && (
          <NotesPanel
            docs={docs}
            local={local}
            onOpenDoc={onOpenDoc}
            onRemove={onRemoveAnnotation}
            onExport={onExportNotes}
          />
        )}

        {tab === 'errata' && (
          <ErrataPanel
            local={local}
            onOpenDoc={onOpenDocAt}
            onRemove={onRemoveErrata}
            onExport={onExportErrata}
          />
        )}

        {tab === 'share' && <SharePanel onShare={onShare} busy={shareBusy} />}
      </div>
    </div>
  );
}
