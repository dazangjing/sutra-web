import { useEffect } from 'react';
import { useT } from '../i18n/index.ts';
import { CURRENT_VERSION, RELEASES_URL, UPDATE_REPO, formatVersion } from '../lib/version.ts';

interface Props {
  /** 应用版本号（缺省取构建期常量） */
  version?: string;
  /** 应用名 */
  appName?: string;
  /** 平台名（桌面端 / 移动端） */
  platform?: string;
  /** 打开外部链接（平台各异，由外注入） */
  onOpenUrl?: (url: string) => void;
  /**
   * 是否显示「建议提交」之述（缺省显之）。
   *
   * 鸿蒙端无「建议」入口，故其「须联网」之说明亦随之删去。
   */
  showSuggest?: boolean;
  /**
   * 当前是否为「基本功能服务」（缺省否）。
   *
   * 基本档之下应用全离线、不发任何网络请求，故其说明另作一语
   * （既非「检查更新须联网」，亦无「建议提交」）。
   */
  basicMode?: boolean;
  /** 关闭弹窗 */
  onClose: () => void;
}

/**
 * 关于软件弹窗
 *
 * 弹出版本信息：应用名、版本、平台、仓库。
 * 与侧栏之「关于」页不同 —— 后者述缘起与体例（长文），
 * 此仅陈版本之信息（短）。
 */
export default function AboutSoftwareDialog({
  version = CURRENT_VERSION,
  appName,
  platform,
  onOpenUrl,
  showSuggest = true,
  basicMode = false,
  onClose,
}: Props) {
  const t = useT();
  // 应用名缺省取 `app.name`（品牌名，各语种有定译）
  const name = appName ?? t('app.name');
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
        className="modal-card about-software-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t('dialog.aboutSoftware')}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="modal-head">
          <h2 className="modal-title">{t('dialog.aboutSoftware')}</h2>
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
          <div className="about-software-mark" aria-hidden="true">
            <svg viewBox="0 0 44 44" width="100%" height="100%">
              <circle
                cx="22"
                cy="22"
                r="18"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.3"
                strokeLinecap="round"
              />
              <circle
                cx="22"
                cy="22"
                r="14.6"
                fill="none"
                stroke="currentColor"
                strokeWidth="0.9"
                opacity="0.5"
              />
            </svg>
          </div>

          <dl className="about-software-list">
            <div className="about-software-item">
              <dt>{t('dialog.about.name')}</dt>
              <dd>{name}</dd>
            </div>
            <div className="about-software-item">
              <dt>{t('dialog.about.version')}</dt>
              <dd className="mono">{formatVersion(version)}</dd>
            </div>
            {platform && (
              <div className="about-software-item">
                <dt>{t('dialog.about.platform')}</dt>
                <dd>{platform}</dd>
              </div>
            )}
            <div className="about-software-item">
              <dt>{t('dialog.about.type')}</dt>
              <dd>{t('dialog.about.typeValue')}</dd>
            </div>
            <div className="about-software-item">
              <dt>{t('dialog.about.repo')}</dt>
              <dd>
                <button
                  type="button"
                  className="about-software-link mono"
                  onClick={() => open(`https://github.com/${UPDATE_REPO}`)}
                >
                  github.com/{UPDATE_REPO}
                </button>
              </dd>
            </div>
            <div className="about-software-item">
              <dt>{t('dialog.about.download')}</dt>
              <dd>
                <button
                  type="button"
                  className="about-software-link mono"
                  onClick={() => open(RELEASES_URL)}
                >
                  {RELEASES_URL}
                </button>
              </dd>
            </div>
            <div className="about-software-item">
              <dt>{t('dialog.about.author')}</dt>
              <dd>{t('dialog.about.authorValue')}</dd>
            </div>
            <div className="about-software-item">
              <dt>{t('dialog.about.contact')}</dt>
              <dd className="mono">yuezangjing@163.com</dd>
            </div>
            <div className="about-software-item">
              <dt>{t('dialog.about.license')}</dt>
              <dd>{t('dialog.about.licenseValue')}</dd>
            </div>
          </dl>

          <p className="about-software-note">
            {basicMode
              ? t('dialog.about.offlineNoteBasic')
              : showSuggest
                ? t('dialog.about.offlineNote')
                : t('dialog.about.offlineNoteShort')}
          </p>
        </div>
      </div>
    </div>
  );
}
