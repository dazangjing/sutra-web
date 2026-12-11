import { privacyMeta, privacySections, type PrivacySection } from '../config/privacy.ts';
import { useT } from '../i18n/index.ts';
import type { ServiceMode } from '../lib/service-mode.ts';

interface Props {
  /** 当前之服务模式（显示于抬头之下，俾读者知悉应用今作何态） */
  serviceMode?: ServiceMode;
}

/** 一节之渲染（含子节之递归） */
function Section({ sec }: { sec: PrivacySection }) {
  return (
    <section className="prose-section">
      <h2 className="prose-section-title">{sec.title}</h2>
      {sec.body?.map((p, i) => (
        <p key={i} className="prose-para">
          {p}
        </p>
      ))}
      {sec.items && (
        <ul className="prose-list">
          {sec.items.map((it, i) => (
            <li key={i}>{it}</li>
          ))}
        </ul>
      )}
      {sec.subs?.map((sub, i) => (
        <Section key={i} sec={sub} />
      ))}
    </section>
  );
}

/**
 * 隐私声明页 —— 《关于阅藏与隐私的声明》
 *
 * 两端共用（改一处两端同变）。声明之正文居共享层之 `config/privacy.ts`，
 * 与发布站之隐私政策同源同例。
 */
export default function PrivacyStatement({ serviceMode = 'full' }: Props) {
  const t = useT();
  const modeLabel =
    serviceMode === 'basic'
      ? t('titlebar.serviceMode.basic')
      : t('titlebar.serviceMode.full');

  return (
    <div className="page-scroll">
      <article className="prose-page">
        <header className="prose-page-head">
          <h1 className="prose-page-title">{t('privacy.title')}</h1>
          <p className="prose-page-sub">
            {t('privacy.dates', {
              updated: privacyMeta.updated,
              effective: privacyMeta.effective,
            })}
          </p>
        </header>

        {/* 当前服务模式 —— 声明之要点，且可于「设置」中随时更改 */}
        <div className="prose-note">
          {t('privacy.currentMode', { mode: modeLabel })}
          <span className="prose-note-sub">{t('privacy.modeAtSettings')}</span>
        </div>

        {privacySections.map((sec, i) => (
          <Section key={i} sec={sec} />
        ))}
      </article>
    </div>
  );
}
