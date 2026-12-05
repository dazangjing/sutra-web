import { useEffect } from 'react';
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
  appName = '阅藏',
  platform,
  onOpenUrl,
  showSuggest = true,
  onClose,
}: Props) {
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
        aria-label="关于软件"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="modal-head">
          <h2 className="modal-title">关于软件</h2>
          <button
            type="button"
            className="modal-close"
            onClick={onClose}
            aria-label="关闭"
            title="关闭"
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
              <dt>软件名称</dt>
              <dd>{appName}</dd>
            </div>
            <div className="about-software-item">
              <dt>版本号</dt>
              <dd className="mono">{formatVersion(version)}</dd>
            </div>
            {platform && (
              <div className="about-software-item">
                <dt>运行平台</dt>
                <dd>{platform}</dd>
              </div>
            )}
            <div className="about-software-item">
              <dt>软件类型</dt>
              <dd>大藏经离线阅读器（完全开源公益）</dd>
            </div>
            <div className="about-software-item">
              <dt>源码仓库</dt>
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
              <dt>下载地址</dt>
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
              <dt>作者</dt>
              <dd>传魁居士</dd>
            </div>
            <div className="about-software-item">
              <dt>联系方式</dt>
              <dd className="mono">yuezangjing@163.com</dd>
            </div>
            <div className="about-software-item">
              <dt>许可</dt>
              <dd>代码 MIT；语料依 CBETA 整理本，学习研究自由引用</dd>
            </div>
          </dl>

          <p className="about-software-note">
            {showSuggest
              ? '应用完全离线可用；「检查更新」与「建议提交」须联网。'
              : '应用完全离线可用；「检查更新」须联网。'}
          </p>
        </div>
      </div>
    </div>
  );
}
