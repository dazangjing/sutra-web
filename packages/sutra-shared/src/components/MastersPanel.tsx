import { useMemo } from 'react';
import { useT } from '../i18n/index.ts';
import { MASTERS, MASTER_SCHOOLS, mastersOfSchool } from '../config/masters.ts';
import type { Route } from '../lib/types.ts';

interface Props {
  /** 入某祖之详情页 */
  onOpenMaster: (slug: string) => void;
  /** 导航（供「入某宗之专辑」之链接） */
  onNavigate?: (r: Route) => void;
}

/** 宗门 → 专辑之 slug（专辑组内「禅宗」专辑等） */
const SCHOOL_ALBUM: Record<string, string> = {
  chan: 'chan-masters',
  tiantai: 'tiantai',
  huayan: 'huayan',
  yogacara: 'yogacara',
  madhyamaka: 'madhyamaka',
  pureland: 'pure-land',
  vinaya: 'vinaya-school',
  esoteric: 'esoteric',
};

/**
 * 「祖师图谱」之列表 —— **按宗门分类**。
 *
 * 一级分类为宗门（禅宗、天台宗……），宗门之下列其祖师；
 * 祖师之侧另陈其时代与生卒，点之即入其详情页。
 */
export default function MastersPanel({ onOpenMaster, onNavigate }: Props) {
  const t = useT();

  const groups = useMemo(
    () =>
      MASTER_SCHOOLS.map((school) => ({
        school,
        masters: mastersOfSchool(school.slug),
      })).filter((g) => g.masters.length > 0),
    [],
  );

  const total = MASTERS.length;

  return (
    <>
      <div className="panel-head">
        <div className="panel-title">{t('masters.title')}</div>
        <div className="panel-sub">
          {t('masters.sub', { n: total, schools: groups.length })}
        </div>
      </div>

      <div className="panel-scroll">
        <div className="masters-intro">{t('masters.intro')}</div>

        {groups.map((g) => (
          <section key={g.school.slug} className="masters-school">
            <header className="masters-school-head">
              <h2 className="masters-school-name">
                <span className="masters-school-glyph">{g.school.name.charAt(0)}</span>
                {g.school.name}
              </h2>
              <p className="masters-school-desc">{g.school.desc}</p>
              <span className="masters-school-count">
                {t('masters.schoolCount', { n: g.masters.length })}
              </span>
            </header>

            <ul className="masters-list">
              {g.masters.map((m) => (
                <li key={m.slug}>
                  <button
                    type="button"
                    className="masters-item"
                    onClick={() => onOpenMaster(m.slug)}
                  >
                    <span className="masters-item-main">
                      <span className="masters-item-name">
                        {m.name}
                        {m.foreign && (
                          <span className="masters-item-flag">{t('masters.foreign')}</span>
                        )}
                      </span>
                      <span className="masters-item-meta">
                        {m.era} · {m.years}
                        {m.epithet && ` · ${m.epithet}`}
                      </span>
                      <span className="masters-item-summary">{m.summary.slice(0, 62)}…</span>
                    </span>
                    <span className="masters-item-arrow" aria-hidden="true">
                      ›
                    </span>
                  </button>
                </li>
              ))}
            </ul>

            {onNavigate && SCHOOL_ALBUM[g.school.slug] && (
              <button
                type="button"
                className="masters-school-more"
                onClick={() =>
                  onNavigate({ kind: 'collection', slug: SCHOOL_ALBUM[g.school.slug] })
                }
              >
                {t('masters.schoolAlbum', { name: g.school.name })}
              </button>
            )}
          </section>
        ))}
      </div>
    </>
  );
}
