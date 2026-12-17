import { aboutSections, techStack } from '../config/info.ts';
import { useT } from '../i18n/index.ts';

interface Props {
  /**
   * 资源之绝对 URL 前缀（`asset://localhost/<绝对路径>/`）。
   *
   * Tauri 之 `asset://` 协议以请求之 `uri.path()` 与 scope（绝对路径 glob）
   * 比对，故须以此绝对前缀拼接，不能自造相对路径。
   * 浏览器预览时无此前缀（空串），故退回同源之路径。
   */
  assetPrefix?: string;
  /** 开启「隐私声明」页（不传则不陈其钮） */
  onOpenPrivacy?: () => void;
}

/** 关于页：缘起、来源、结构、体例、技术与致谢 */
export default function About({ assetPrefix = '', onOpenPrivacy }: Props) {
  const t = useT();
  // 桌面端走 asset:// 绝对 URL；预览时走同源路径
  const wechatSrc = assetPrefix
    ? `${assetPrefix}site/wechat.png`
    : '/images/wechat.png';
  // 读者群之二维码 —— 置于公众号之下
  // ⚠ **文件名皆用 ASCII** —— 桌面端以 `asset://` 协议取之，
  //   非 ASCII 之名须经 URL 编码，易生意外（故不用中文名）。
  const groupSrc = assetPrefix
    ? `${assetPrefix}site/wechat-group.webp`
    : '/images/wechat-group.webp';

  return (
    <div className="page-scroll">
      <article className="prose-page">
        <header className="prose-page-head">
          <h1 className="prose-page-title">{t('about.title')}</h1>
          <p className="prose-page-sub">{t('about.subtitle')}</p>
        </header>

        {/* 微信：搜一搜「阅藏经」即得 —— **置于最上**（标题之下、各节之上），
            读者一入此页即可见公众号之二维码，无须翻至末段。 */}
        <section className="prose-section">
          <h2 className="prose-section-title">{t('about.wechat')}</h2>
          <p className="prose-para">
            {t('about.wechatBody')}
          </p>
          <figure className="about-wechat">
            <img
              src={wechatSrc}
              alt={t('about.wechatAlt')}
              width={1710}
              height={624}
              loading="lazy"
              decoding="async"
            />
            <figcaption>{t('about.wechatDesc')}</figcaption>
          </figure>
          {/* 读者群 —— 置于公众号之下：公众号为「阅藏经」，
              群聊则供读者相与讨论、切磋。 */}
          <figure className="about-wechat about-wechat-group">
            <img
              src={groupSrc}
              alt={t('about.groupAlt')}
              width={555}
              height={673}
              loading="lazy"
              decoding="async"
            />
            <figcaption>{t('about.groupDesc')}</figcaption>
          </figure>
        </section>

        {aboutSections.map((s) => (
          <section key={s.title} className="prose-section">
            <h2 className="prose-section-title">{s.title}</h2>
            {s.body.map((p, i) => (
              <p key={i} className="prose-para">
                {p}
              </p>
            ))}
          </section>
        ))}

        {/* 发布方与联系方式 —— 各商店之申报亦用此一组信息 */}
        <section className="prose-section">
          <h2 className="prose-section-title">{t('about.publisher')}</h2>
          <p className="prose-para">{t('about.publisherDesc')}</p>
        </section>

        <section className="prose-section">
          <h2 className="prose-section-title">{t('about.tech')}</h2>
          <dl className="tech-list">
            {techStack.map((t) => (
              <div key={t.k} className="tech-item">
                <dt>{t.k}</dt>
                <dd>{t.v}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="prose-section">
          <h2 className="prose-section-title">{t('about.license')}</h2>
          <p className="prose-para">
            {t('about.licenseBody')}
          </p>
          {/* 隐私声明 —— 各商店之合规审核亦取此页 */}
          {onOpenPrivacy && (
            <button type="button" className="prose-link-btn" onClick={onOpenPrivacy}>
              {t('titlebar.menu.privacy')}
            </button>
          )}
        </section>
      </article>
    </div>
  );
}
