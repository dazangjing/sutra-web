import { useMemo } from 'react';
import { useT } from '../i18n/index.ts';
import { masterBySlug, schoolBySlug, type Master } from '../config/masters.ts';
import { MASTER_WORK_DOCS } from '../config/master-works.ts';
import type { Route } from '../lib/types.ts';
import JourneyMap from './JourneyMap';
import LineageGraph from './LineageGraph';

interface Props {
  /** 当前之祖之 slug */
  slug: string;
  /** 入他祖之详情页 */
  onOpenMaster: (slug: string) => void;
  /** 导航（供「返回传灯」与「入某宗之专辑」之链接） */
  onNavigate: (r: Route) => void;
  /** 开大藏经之一篇（供「著作」之链接） */
  onOpenDoc?: (id: string) => void;
}

/** 宗门 → 专辑之 slug */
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
 * 祖师之详情页
 *
 * 所陈者七：生平简介、著作、师承关系、开悟契机、修行法门特征、
 * 上下游法脉（图）、一生行迹（图）。
 */
export default function MasterDetail({ slug, onOpenMaster, onNavigate, onOpenDoc }: Props) {
  const t = useT();
  const master = masterBySlug(slug);

  const school = useMemo(
    () => (master ? schoolBySlug(master.school) : undefined),
    [master],
  );

  if (!master) {
    return (
      <>
        <div className="panel-head">
          <div className="panel-title">{t('masters.notFound.title')}</div>
        </div>
        <div className="panel-scroll">
          <div className="empty">
            <div className="empty-mark">{t('masters.notFound.mark')}</div>
            <div>{t('masters.notFound.desc')}</div>
          </div>
        </div>
      </>
    );
  }

  const teachers = master.teachers.map((s) => masterBySlug(s)).filter(Boolean) as Master[];
  const disciples = master.disciples.map((s) => masterBySlug(s)).filter(Boolean) as Master[];

  return (
    <>
      <div className="panel-head master-head">
        <button
          type="button"
          className="master-back"
          onClick={() => onNavigate({ kind: 'masters' })}
          aria-label={t('masters.back')}
        >
          ‹ {t('masters.back')}
        </button>
        <div className="master-title-row">
          <h1 className="master-name">{master.name}</h1>
          <span className="master-epithet">{master.epithet}</span>
        </div>
        <div className="master-meta">
          <span>{master.era}</span>
          <span>{master.years}</span>
          <span>{master.birthplace}</span>
          <span>
            {t('masters.surname', { name: master.surname })}
          </span>
          {school && (
            <button
              type="button"
              className="master-school"
              onClick={() =>
                onNavigate({ kind: 'collection', slug: SCHOOL_ALBUM[master.school] })
              }
            >
              {school.name}
            </button>
          )}
        </div>
      </div>

      <div className="panel-scroll">
        {/* ① 肖像 —— **无则不陈**（无可信之像者，宁阙勿滥；
               其「像」若为后世想象之标准像，须于附注中明言） */}
        {master.portrait && (
          <figure className="master-portrait">
            <img
              src={`images/portraits/${master.portrait.src}`}
              alt={t('masters.portrait.alt', { name: master.name })}
              loading="lazy"
              decoding="async"
            />
            <figcaption>
              <span className="master-portrait-title">{master.portrait.title}</span>
              <span className="master-portrait-source">{master.portrait.source}</span>
              {master.portrait.note && (
                <span className="master-portrait-note">{master.portrait.note}</span>
              )}
              <span className="master-portrait-license">{master.portrait.license}</span>
            </figcaption>
          </figure>
        )}

        {/* ② 生平简介 */}
        <section className="master-sec">
          <h2 className="master-sec-title">{t('masters.sec.biography')}</h2>
          <p className="master-sec-body">{master.summary}</p>
        </section>

        {/* ③ 著作 */}
        <section className="master-sec">
          <h2 className="master-sec-title">
            {t('masters.sec.works')}
            <span className="master-sec-count">{master.works.length}</span>
          </h2>
          <ul className="master-works">
            {master.works.map((w) => {
              /* 著作若见于本藏（大藏经），则其名可点，径入该篇。
               * 映射之键为著作名之规范式（去书名号），见
               * `config/master-works.ts`（生成物）。 */
              const norm = w.title.match(/《([^》]+)》/)?.[1] ?? '';
              const doc = norm ? MASTER_WORK_DOCS[norm] : undefined;
              const title = (
                <b className={doc ? 'master-work-title is-link' : 'master-work-title'}>
                  {w.title}
                </b>
              );
              return (
                <li key={w.title} className="master-work">
                  {doc && onOpenDoc ? (
                    <button
                      type="button"
                      className="master-work-link"
                      onClick={() => onOpenDoc(doc.id)}
                      title={t('masters.works.open', { title: doc.title })}
                    >
                      {title}
                      <span className="master-work-badge">{doc.id}</span>
                    </button>
                  ) : (
                    title
                  )}
                  <span className="master-work-note">{w.note}</span>
                </li>
              );
            })}
          </ul>
        </section>

        {/* ④ 师承关系 */}
        <section className="master-sec">
          <h2 className="master-sec-title">{t('masters.sec.lineage')}</h2>
          <div className="master-teachers">
            <div className="master-lineage-col">
              <div className="master-lineage-label">{t('masters.teachers')}</div>
              {teachers.length === 0 ? (
                <span className="master-none">{t('masters.noTeachers')}</span>
              ) : (
                teachers.map((m) => (
                  <button
                    key={m.slug}
                    type="button"
                    className="master-chip"
                    onClick={() => onOpenMaster(m.slug)}
                  >
                    {m.name}
                  </button>
                ))
              )}
            </div>
            <div className="master-lineage-col">
              <div className="master-lineage-label">{t('masters.disciples')}</div>
              {disciples.length === 0 ? (
                <span className="master-none">{t('masters.noDisciples')}</span>
              ) : (
                disciples.map((m) => (
                  <button
                    key={m.slug}
                    type="button"
                    className="master-chip"
                    onClick={() => onOpenMaster(m.slug)}
                  >
                    {m.name}
                  </button>
                ))
              )}
            </div>
          </div>
        </section>

        {/* ⑤ 开悟契机 */}
        <section className="master-sec master-sec-accent">
          <h2 className="master-sec-title">{t('masters.sec.awakening')}</h2>
          <p className="master-sec-body">{master.awakening}</p>
        </section>

        {/* ⑥ 修行法门特征 */}
        <section className="master-sec">
          <h2 className="master-sec-title">{t('masters.sec.practice')}</h2>
          <p className="master-sec-body">{master.practice}</p>
        </section>

        {/* ⑦ 上下游法脉（图） */}
        <section className="master-sec">
          <LineageGraph master={master} onOpenMaster={onOpenMaster} />
        </section>

        {/* ⑧ 一生行迹（图） */}
        <section className="master-sec">
          <JourneyMap master={master} />
        </section>

        {/* 史料出处 */}
        <section className="master-sec master-sec-source">
          <h2 className="master-sec-title">{t('masters.sec.source')}</h2>
          <p className="master-sec-body master-source">{master.source}</p>
        </section>
      </div>
    </>
  );
}
