import { useT } from '../i18n/index.ts';
import { SITE_URL, WECHAT_NAME } from '../lib/share-poster.ts';

interface Props {
  /** 生成分享图并交平台分享（两端不同：桌面另存为／移动系统分享） */
  onShare: () => void;
  /** 生成中（按钮禁用，防重复触发） */
  busy?: boolean;
}

/**
 * 「我的 · 分享」——荐阅藏于人。
 *
 * 所生之图乃**首页实景**（上）与**公众号二维码**（下）合成之海报，
 * 版式与生成之法居共享层 `share-poster.ts`（两端同）。
 * 落盘与分享两端不同，故此处只置其钮，实现在各端之 `App.tsx`。
 */
export default function SharePanel({ onShare, busy = false }: Props) {
  const t = useT();

  return (
    <>
      <div className="panel-head">
        <div className="panel-title">{t('panel.share.title')}</div>
        <div className="panel-sub">{t('panel.share.subtitle')}</div>
      </div>

      <div className="panel-scroll">
        <div className="share-card">
          <figure className="share-qr">
            <img
              src="images/wechat-qr.png"
              alt={t('panel.share.qrAlt')}
              width={171}
              height={171}
              loading="lazy"
              decoding="async"
            />
            <figcaption>{t('panel.share.wechatDesc')}</figcaption>
          </figure>

          <div className="share-info">
            <div className="share-wechat">
              <span className="share-wechat-label">{t('panel.share.wechatLabel')}</span>
              <span className="share-wechat-name serif">{WECHAT_NAME}</span>
            </div>
            <div className="share-site">
              <span className="share-site-label">{t('panel.share.siteLabel')}</span>
              <span className="share-site-url mono">{SITE_URL}</span>
            </div>
            <div className="share-actions">
              <button
                type="button"
                className="chip is-active"
                onClick={onShare}
                disabled={busy}
                title={t('titlebar.share.title')}
              >
                {busy ? t('panel.share.busy') : t('panel.share.action')}
              </button>
            </div>
            <div className="share-hint">{t('panel.share.hint')}</div>
          </div>
        </div>
      </div>
    </>
  );
}
