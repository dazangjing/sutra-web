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
}

/** 关于页：缘起、来源、结构、体例、技术与致谢 */
export default function About({ assetPrefix = '' }: Props) {
  const t = useT();
  // 桌面端走 asset:// 绝对 URL；预览时走同源路径
  const wechatSrc = assetPrefix
    ? `${assetPrefix}site/wechat.png`
    : '/images/wechat.png';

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
            微信搜一搜「阅藏经」，即可关注本站之公众号。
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
            语料：CBETA 中華電子佛典協會 整理本，繁体底本，逐字未改。
            生僻字字形图：CBETA <code>gaiji-CB</code>。
            桌面端与站点代码：MIT。
          </p>
        </section>
      </article>
    </div>
  );
}
