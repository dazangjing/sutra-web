import type { Doc } from '../lib/types.ts';
import { useT } from '../i18n/index.ts';

interface Props {
  docCount: number;
  corpus: { docCount: number; assetCount: number; totalChars: number; totalJuan: number } | null;
  currentDoc: Doc | null;
  progress?: number;
  /**
   * 窄屏模式：仅陈固定之题识，不陈各项统计。
   *
   * 手机之宽不足以陈「篇目／卷数／万字／当前／段／读至」诸项，
   * 且其中多为语料之统计（每篇皆同，非随时有变者）——
   * 故窄屏之下删之，**唯余题识**「遍阅大藏 · 云水禅心」。
   * 桌面端不传此，故仍陈旧之全部统计。
   */
  compact?: boolean;
}

export default function StatusBar({
  docCount,
  corpus,
  currentDoc,
  progress,
  compact = false,
}: Props) {
  const t = useT();
  // 窄屏：唯余题识（居中）
  if (compact) {
    return (
      <footer className="statusbar is-compact">
        <span className="statusbar-motto">{t('app.tagline')}</span>
      </footer>
    );
  }

  return (
    <footer className="statusbar">
      <span>
        {t('statusbar.works')} <b>{docCount.toLocaleString('en-US')}</b>
      </span>
      {corpus && (
        <>
          <span>
            {t('statusbar.juan')} <b>{corpus.totalJuan.toLocaleString('en-US')}</b>
          </span>
          <span>
            <b>{(corpus.totalChars / 10000).toFixed(1)}</b> {t('statusbar.chars')}
          </span>
        </>
      )}
      <span className="statusbar-spacer" />
      {currentDoc ? (
        <>
          <span>
            {t('statusbar.current')} <b>{currentDoc.title}</b>
          </span>
          <span>
            {t('statusbar.paras')} <b>{currentDoc.paragraphs.length}</b>
          </span>
          {progress !== undefined && (
            <span>
              {t('statusbar.readTo')} <b>{progress + 1}</b>
            </span>
          )}
        </>
      ) : (
        <span>{t('statusbar.noDoc')}</span>
      )}
      <span>{t('statusbar.corpus')}</span>
    </footer>
  );
}
