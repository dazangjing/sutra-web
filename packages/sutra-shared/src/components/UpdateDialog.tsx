import { useEffect } from 'react';
import { useT } from '../i18n/index.ts';
import {
  CURRENT_VERSION,
  MANUAL_UPDATE_LINKS,
  RELEASES_URL,
  formatVersion,
} from '../lib/version.ts';

interface Props {
  /** 本地版本号（缺省取构建期常量） */
  currentVersion?: string;
  /** 打开外部链接（平台各异，由外注入） */
  onOpenUrl?: (url: string) => void;
  /** 关闭弹窗 */
  onClose: () => void;
}

/**
 * 更新弹窗 —— **离线模式**（不请求网络）
 *
 * **为何离线** —— 本应用之定位为「**完全离线**」之阅读器，
 * 功能上并无须联网检查版本；且「检查更新」之网络请求在
 * **无网络权限**之环境下（鸿蒙端未声明 `ohos.permission.INTERNET`）
 * 恒失败，只会让读者见到「检查失败：网络不通」之无益提示
 * （AGC 机器检测即据此报「功能异常」—— HarmonyOS 7.0.0.111／nova 14）。
 * 故**改为不请求网络**：径列当前版本与手动更新方式，
 * 由读者自行下载安装。
 *
 * **手动更新链接恒在** —— GitHub Releases 与百度网盘二者。
 *
 * ⚠ **两端同变** —— 桌面端亦同此（皆不联网）。
 */
export default function UpdateDialog({
  currentVersion = CURRENT_VERSION,
  onOpenUrl,
  onClose,
}: Props) {
  const t = useT();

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

  /** 各手动更新方式之说明（依链接之标识取对应之文案键） */
  const descOf = (label: string): string => {
    if (label === 'Baidu Netdisk' || label === '百度网盘') {
      return t('dialog.update.link.pan', { code: 'dywe' });
    }
    return t('dialog.update.link.releases');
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
            <span className="update-status-label">{t('dialog.update.currentLabel')}</span>
            <span className="mono update-version">{formatVersion(currentVersion)}</span>
          </div>

          <p className="update-hint">{t('dialog.update.offlineNote')}</p>

          <section className="update-section">
            <h3 className="update-section-title">{t('dialog.update.manual')}</h3>
            <p className="update-hint">{t('dialog.update.manualDesc')}</p>
            <div className="update-links">
              {MANUAL_UPDATE_LINKS.map((l) => (
                <button
                  key={l.label}
                  type="button"
                  className="update-link"
                  onClick={() => open(l.url)}
                >
                  <span className="update-link-label">{l.label}</span>
                  <span className="update-link-desc">{descOf(l.label)}</span>
                  <span className="update-link-url mono">{l.url}</span>
                </button>
              ))}
              <button
                type="button"
                className="update-link"
                onClick={() => open(RELEASES_URL)}
              >
                <span className="update-link-label">{t('dialog.update.tag')}</span>
                <span className="update-link-desc">{t('dialog.update.allTags')}</span>
                <span className="update-link-url mono">{RELEASES_URL}</span>
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
