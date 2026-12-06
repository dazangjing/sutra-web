import { useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../i18n/index.ts';
import {
  buildFallbackText,
  cooldownRemaining,
  submitSuggestion,
  SUGGEST_ISSUES_URL,
  type SuggestInput,
} from '../lib/suggest.ts';

interface Props {
  /** 应用版本（附于 issue 正文） */
  appVersion?: string;
  /** 复制文本至剪贴板（平台各异，由外注入） */
  onCopy?: (text: string) => Promise<boolean> | boolean;
  /** 打开外部链接（平台各异，由外注入） */
  onOpenUrl?: (url: string) => void;
}

/** 提交之态 */
type Status =
  | { kind: 'idle' }
  | { kind: 'sending' }
  | { kind: 'done'; url: string }
  | { kind: 'failed'; message: string; text: string };

/** 时限之显示（秒 → 分秒）—— 经 i18n 之键 */
function fmtCooldown(ms: number, t: (key: string, vars?: Record<string, string | number>) => string): string {
  const total = Math.ceil(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m > 0 ? t('suggest.minutes', { m, s }) : t('suggest.seconds', { s });
}

/**
 * 建议提交页。
 *
 * 含任务所定之四项：提议人、标题、建议内容、系统时间。
 * 提交则自动创建 GitHub issue（`dazangjing/sutra-web`）；
 * 五分钟内仅许提交一次；失败时给出可复制之文本，俾自行提交。
 *
 * **无「返回」钮** —— 离开本页即关闭本页（故 `onBack` 遂废）。
 */
export default function SuggestPanel({ appVersion, onCopy, onOpenUrl }: Props) {
  const t = useT();
  const [proposer, setProposer] = useState('');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  /** 提交之时刻（ISO 8601）—— 随页面开启而定，不随输入而变 */
  const [time] = useState(() => new Date().toISOString());
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  /** 剩余时限（毫秒） */
  const [cooldown, setCooldown] = useState(() => cooldownRemaining());
  const timerRef = useRef<number | undefined>(undefined);

  // 倒计时（时限至则可复提）
  useEffect(() => {
    const tick = () => {
      const left = cooldownRemaining();
      setCooldown(left);
      if (left <= 0) window.clearInterval(timerRef.current);
    };
    tick();
    timerRef.current = window.setInterval(tick, 1000);
    return () => window.clearInterval(timerRef.current);
  }, []);

  const canSubmit = useMemo(
    () =>
      cooldown <= 0 &&
      status.kind !== 'sending' &&
      title.trim().length > 0 &&
      content.trim().length > 0,
    [cooldown, status.kind, title, content],
  );

  const doSubmit = async () => {
    if (!canSubmit) return;
    const input: SuggestInput = {
      proposer: proposer.trim(),
      title: title.trim(),
      content: content.trim(),
      time,
      appVersion,
    };
    setStatus({ kind: 'sending' });
    const res = await submitSuggestion(input);
    if (res.ok) {
      setStatus({ kind: 'done', url: res.url });
    } else {
      setStatus({
        kind: 'failed',
        message: res.message,
        text: buildFallbackText(input),
      });
    }
  };

  const copyText = async (text: string) => {
    if (onCopy) {
      await onCopy(text);
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // 剪贴板不可用（鸿蒙非安全源等）—— 静默
    }
  };

  return (
    <div className="suggest-panel">
      <header className="suggest-head">
        <h2 className="suggest-title">{t('panel.suggest.title')}</h2>
      </header>

      <div className="suggest-body">
        {status.kind === 'done' ? (
          <div className="suggest-done">
            <p className="suggest-done-mark">✓</p>
            <p>{t('panel.suggest.done')}</p>
            {onOpenUrl && (
              <button
                type="button"
                className="suggest-link"
                onClick={() => onOpenUrl(status.kind === 'done' ? status.url : '')}
              >
                查看所建之 issue
              </button>
            )}
          </div>
        ) : (
          <>
            <label className="suggest-field">
              <span className="suggest-label">
                {t('panel.suggest.proposer')} <em>{t('panel.suggest.sign')}</em>
              </span>
              <input
                className="suggest-input"
                value={proposer}
                onChange={(e) => setProposer(e.target.value)}
                placeholder={t('panel.suggest.namePlaceholder')}
                maxLength={60}
              />
            </label>

            <label className="suggest-field">
              <span className="suggest-label">{t('panel.suggest.fieldTitle')}</span>
              <input
                className="suggest-input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t('panel.suggest.titlePlaceholder')}
                maxLength={120}
              />
            </label>

            <label className="suggest-field">
              <span className="suggest-label">{t('panel.suggest.fieldBody')}</span>
              <textarea
                className="suggest-textarea"
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder={t('panel.suggest.bodyPlaceholder')}
                rows={9}
                maxLength={4000}
              />
              <span className="suggest-count mono">{content.length} / 4000</span>
            </label>

            <div className="suggest-time">
              <span className="suggest-label">{t('panel.suggest.fieldTime')}</span>
              <span className="mono">{time.replace('T', ' ').slice(0, 19)}</span>
            </div>

            {status.kind === 'failed' && (
              <div className="suggest-error">
                <p className="suggest-error-msg">{status.message}</p>
                <div className="suggest-error-actions">
                  <button
                    type="button"
                    className="suggest-ghost"
                    onClick={() => void copyText(status.kind === 'failed' ? status.text : '')}
                  >
                    复制 issue 文本
                  </button>
                  {onOpenUrl && (
                    <button
                      type="button"
                      className="suggest-link"
                      onClick={() => onOpenUrl(SUGGEST_ISSUES_URL)}
                    >
                      打开 issues 页面
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="suggest-actions">
              <button
                type="button"
                className="suggest-submit"
                onClick={() => void doSubmit()}
                disabled={!canSubmit}
              >
                {status.kind === 'sending'
                  ? t('panel.suggest.submitting')
                  : cooldown > 0
                    ? t('suggest.cooldown', { t: fmtCooldown(cooldown, t) })
                    : t('panel.suggest.submit')}
              </button>
              {cooldown > 0 && (
                <span className="suggest-cooldown">
                  {t('suggest.rateLimit', { t: fmtCooldown(cooldown, t) })}
                </span>
              )}
            </div>

            <p className="suggest-note">
              提交将创建 issue 至{' '}
              <span className="mono">{SUGGEST_ISSUES_URL}</span>
              。
              应用完全离线，此提交须联网。
            </p>
          </>
        )}
      </div>
    </div>
  );
}
