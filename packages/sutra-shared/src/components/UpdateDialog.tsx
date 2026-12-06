import { useCallback, useEffect, useState } from 'react';
import { useT } from '../i18n/index.ts';
import {
  checkForUpdate,
  CURRENT_VERSION,
  MANUAL_UPDATE_LINKS,
  TAGS_URL,
  formatVersion,
  type UpdateCheckResult,
} from '../lib/version.ts';

interface Props {
  /** 本地版本号（缺省取构建期常量） */
  currentVersion?: string;
  /** 打开外部链接（平台各异，由外注入） */
  onOpenUrl?: (url: string) => void;
  /** 关闭弹窗 */
  onClose: () => void;
}

/** 检查更新之态 */
type Phase =
  | { kind: 'checking' }
  | { kind: 'done'; result: UpdateCheckResult };

/**
 * 检查更新弹窗
 *
 * 开启即自动检查一次（取仓库最新 tag，与本地版本比较）；
 * 结果分为「已是最新」「有新版本」「检查失败」三者。
 *
 * **手动更新链接恒在** —— 检查失败（离线）时亦可由此自行下载。
 */
export default function UpdateDialog({
  currentVersion = CURRENT_VERSION,
  onOpenUrl,
  onClose,
}: Props) {
  const t = useT();
  const [phase, setPhase] = useState<Phase>({ kind: 'checking' });

  const runCheck = useCallback(async () => {
    setPhase({ kind: 'checking' });
    const result = await checkForUpdate(currentVersion);
    setPhase({ kind: 'done', result });
  }, [currentVersion]);

  // 开启即检查一次
  useEffect(() => {
    void runCheck();
  }, [runCheck]);

  // Escape 关闭
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const open = (url: string) => {
    if (onOpenUrl) onOpenUrl(url);
    else window.open(url, '_blank', 'noopener');
  };

  return (
    <div className="modal-mask" onClick={onClose}>
      <div
        className="modal-card update-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t('dialog.update.title')}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="modal-head">
          <h2 className="modal-title">{t('dialog.update.title')}</h2>
          <button
            type="button"
            className="modal-close"
            onClick={onClose}
            aria-label={t('app.close')}
            title={t('app.close')}
          >
            ✕
          </button>
        </header>

        <div className="modal-body">
          <div className="update-status">
            <span className="update-status-label">{t('dialog.update.current')}</span>
            <span className="mono update-version">{formatVersion(currentVersion)}</span>
          </div>

          {phase.kind === 'checking' && (
            <p className="update-message">{t('dialog.update.checking')}</p>
          )}

          {phase.kind === 'done' && phase.result.kind === 'latest' && (
            <div className="update-result is-latest">
              <p className="update-result-mark">✓</p>
              <p className="update-message">{t('dialog.update.latest')}</p>
              <p className="update-hint">
                远端最新为 <span className="mono">{formatVersion(phase.result.version)}</span>。
              </p>
            </div>
          )}

          {phase.kind === 'done' && phase.result.kind === 'outdated' && (
            <div className="update-result is-outdated">
              <p className="update-result-mark">!</p>
              <p className="update-message">{t('dialog.update.found')}</p>
              <p className="update-hint">
                最新为 <span className="mono">{formatVersion(phase.result.latest)}</span>
                （当前 <span className="mono">{formatVersion(phase.result.version)}</span>），
                请于下方下载安装。
              </p>
            </div>
          )}

          {phase.kind === 'done' && phase.result.kind === 'error' && (
            <div className="update-result is-error">
              <p className="update-result-mark">✕</p>
              <p className="update-message">检查失败：{phase.result.message}</p>
              <p className="update-hint">
                应用的其余功能皆可离线使用；升级请自行前往下方链接下载。
              </p>
            </div>
          )}

          <section className="update-section">
            <h3 className="update-section-title">{t('dialog.update.manual')}</h3>
            <div className="update-links">
              {MANUAL_UPDATE_LINKS.map((l) => (
                <button
                  key={l.label}
                  type="button"
                  className="update-link"
                  onClick={() => open(l.url)}
                >
                  <span className="update-link-label">{l.label}</span>
                  <span className="update-link-desc">{l.desc}</span>
                  <span className="update-link-url mono">{l.url}</span>
                </button>
              ))}
              <button
                type="button"
                className="update-link"
                onClick={() => open(TAGS_URL)}
              >
                <span className="update-link-label">{t('dialog.update.tag')}</span>
                <span className="update-link-desc">{t('dialog.update.allTags')}</span>
                <span className="update-link-url mono">{TAGS_URL}</span>
              </button>
            </div>
          </section>

          {phase.kind === 'done' && (
            <button type="button" className="update-recheck" onClick={() => void runCheck()}>
              重新检查
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
