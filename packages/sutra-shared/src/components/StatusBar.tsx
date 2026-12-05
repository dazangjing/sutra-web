import type { Doc } from '../lib/types.ts';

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

/** 题识（题字 + 副题）—— 窄屏之状态栏唯陈此 */
const MOTTO = '遍阅大藏 · 云水禅心';

export default function StatusBar({
  docCount,
  corpus,
  currentDoc,
  progress,
  compact = false,
}: Props) {
  // 窄屏：唯余题识（居中）
  if (compact) {
    return (
      <footer className="statusbar is-compact">
        <span className="statusbar-motto">{MOTTO}</span>
      </footer>
    );
  }

  return (
    <footer className="statusbar">
      <span>
        篇目 <b>{docCount.toLocaleString('en-US')}</b>
      </span>
      {corpus && (
        <>
          <span>
            卷数 <b>{corpus.totalJuan.toLocaleString('en-US')}</b>
          </span>
          <span>
            <b>{(corpus.totalChars / 10000).toFixed(1)}</b> 万字
          </span>
        </>
      )}
      <span className="statusbar-spacer" />
      {currentDoc ? (
        <>
          <span>
            当前 <b>{currentDoc.title}</b>
          </span>
          <span>
            段 <b>{currentDoc.paragraphs.length}</b>
          </span>
          {progress !== undefined && (
            <span>
              读至 <b>{progress + 1}</b>
            </span>
          )}
        </>
      ) : (
        <span>未选篇目</span>
      )}
      <span>本地语料 · 离线可用</span>
    </footer>
  );
}
