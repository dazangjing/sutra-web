import { useState } from 'react';
import { useT } from '../i18n/index.ts';
import type { Master } from '../config/masters.ts';

interface Props {
  master: Master;
}

/**
 * 一生行迹 —— **以高德地图渲染之图**（静态，随包而携）
 *
 * ## 为何以「图」而非「活地图」
 *
 * 高德地图 JS API 2.0 须**运行时联网**（且 Key 必随包分发），
 * 与本应用「**完全离线**」之约相悖；且鸿蒙端**未声明 `INTERNET` 权限**
 * （不得联网），Android／iOS 之 WebView 亦未必容其加载外域脚本。
 * 故行迹图于**构建期**以高德渲染成静态之图，随包而携
 * （渲染之器：`sutra_lib_tool/scripts/render-journey-maps.py`，
 * 产物 `public/images/journey-maps/<slug>.webp`）——
 * 读者所见与文档、发布站所载者完全相同。
 *
 * ⚠ **底图 © 高德地图（AMap）** —— 其署名不可除
 * （高德之授权条款要求标注来源）。
 *
 * ## 图中之要素
 *
 * - **路线** —— 紫线，每站之间有**方向之箭**（行之所向）；
 * - **站点** —— 三者必可辨（形状与颜色皆异）：
 *   **金方＝出生之地**，**赭圆＝圆寂之地**，紫圆＝一生所经之地；
 * - **标注** —— 生／卒者以「生」「卒」单字为徽标，余者以序号；
 *   旁载地点与年号；相近之站，其标侧列而引线相系
 *   （福州一带五站相去数十公里，不避则叠而不可读）；
 * - **图例** —— 图之左下，示生／所经／卒三者之别；
 * - **行程表** —— 于图下，逐站列其年与事，生／卒者亦标之。
 *
 * 坐标已由 WGS-84 换算为**火星坐标**（GCJ-02，高德之底图所用），
 * 换算之式见渲染工具。
 */
export default function JourneyMap({ master }: Props) {
  const t = useT();
  const [active, setActive] = useState<number | null>(null);

  const stops = master.journey ?? [];

  if (stops.length === 0) {
    return (
      <div className="journey">
        <div className="lineage-head">
          <h3 className="lineage-title">{t('masters.journey.title')}</h3>
        </div>
        <div className="lineage-empty">{t('masters.journey.empty')}</div>
      </div>
    );
  }

  return (
    <div className="journey">
      <div className="lineage-head">
        <h3 className="lineage-title">{t('masters.journey.title')}</h3>
        <p className="lineage-sub">{t('masters.journey.sub')}</p>
      </div>

      <div className="journey-figure">
        <img
          className="journey-image"
          src={`images/journey-maps/${master.slug}.webp`}
          alt={t('masters.journey.alt', { name: master.name })}
          loading="lazy"
          decoding="async"
        />
        <p className="journey-hint">{t('masters.journey.hint')}</p>
        <p className="journey-credit">{t('masters.journey.credit')}</p>
      </div>

      <ol className="journey-list">
        {stops.map((s, i) => (
          <li
            key={`${s.place}-${i}`}
            className={`journey-item${active === i ? ' is-active' : ''}`}
            onMouseEnter={() => setActive(i)}
            onMouseLeave={() => setActive(null)}
            onFocus={() => setActive(i)}
            onBlur={() => setActive(null)}
            tabIndex={0}
          >
            <span
              className={
                s.kind === 'birth'
                  ? 'journey-item-no is-birth'
                  : s.kind === 'death'
                    ? 'journey-item-no is-death'
                    : 'journey-item-no'
              }
            >
              {s.kind === 'birth' ? t('masters.journey.birth') : s.kind === 'death' ? t('masters.journey.death') : i + 1}
            </span>
            <div className="journey-item-body">
              <div className="journey-item-head">
                <span className="journey-item-place">{s.place}</span>
                {s.year && <span className="journey-item-year">{s.year}</span>}
              </div>
              {s.note && (
                <p className="journey-item-note">
                  {/* ⚠ **圆寂之地者冠以「圆寂之地：」** —— 其 `year` 乃
                      「行至此」之年，未必即其卒年（德山卒于咸通元年，
                      而其「澧州德山」一站作「长庆年间」），
                      故须明示，免读者以站年误为卒年。 */}
                  {s.kind === 'death' && !s.note.includes('圆寂')
                    ? `${t('masters.journey.deathPlace')}：`
                    : ''}
                  {s.note}
                </p>
              )}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
