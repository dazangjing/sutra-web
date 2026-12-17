import { useMemo, useRef } from 'react';
import { useT } from '../i18n/index.ts';
import { collections } from '../lib/collections.ts';
import { useSpacePaging } from '../lib/space-paging.ts';
import { computeDivisionRows, computeGroupStats, GROUP_I18N_KEY } from '../lib/stats.ts';
import type { CorpusInfo, DocMeta, LocalState, Route } from '../lib/types.ts';
import ImageMark from './ImageMark';

interface Props {
  corpus: CorpusInfo | null;
  docs: DocMeta[];
  counts: Map<string, number>;
  /** 本地状态（取「最近阅读」，以显续读之篇） */
  local: LocalState;
  onNavigate: (r: Route) => void;
  /** 展开侧栏之专辑组 */
  onExpandAlbums: () => void;
}

/**
 * 首页之各板块，**两端共用**（桌面／移动）。
 *
 * ⚠ **曩者两端各存一份**（桌面 `src/components/Home.tsx` 与移动端同名者
 * 逐行几乎相同 —— 实测 529 行中 528 行相同，仅差一句注释），
 * 故改一处须改两处。今上提共享层，两端各留一薄壳。
 *
 * 平台之差异（桌面展侧栏之专辑组／移动开「更多」下拉）**经 prop 注入**
 * （`onExpandAlbums`），故组件本身无平台之分。
 *
 * 文案皆取自共享层之 i18n，故随界面语言而变；
 * 「引文」（VERSE）则为**经文引用**，不作国际化（保留原文）。
 */
/**
 * HERO 之诸钮
 *
 * ⚠ **「检索目录」之钮已删** —— 曩者其三钮（开始阅读／藏经统计／检索目录），
 * 然「检索」之功已由**顶栏之检索框**任之（读者于任何页皆可检索），
 * 首页复设一钮乃重复。今以其位**易为「续读」**——
 * 陈读者**最近阅读之 TOP1**（点之即续读该篇）。
 */
const HERO_ACTIONS: { labelKey: string; kind: 'primary' | 'ghost'; route?: Route }[] = [
  { labelKey: 'home.cta.read', kind: 'primary', route: { kind: 'collection', slug: 'tripitaka' } },
  { labelKey: 'home.cta.stats', kind: 'ghost' },
];

/** 引文：经文原文，不作国际化 */
const VERSE = ['自性本来是佛，恁麽事却要修。', '本自天真，不假修成。'];
const VERSE_CITE = '— 六祖大师 · 无相颂';

/** 主题色 → CSS 变量 */
const ACCENT: Record<string, string> = {
  jade: 'var(--yzj-jade)',
  gold: 'var(--yzj-gold)',
  violet: 'var(--yzj-violet)',
  cinnabar: 'var(--yzj-cinnabar)',
  slate: 'var(--yzj-ink-3)',
};

export default function Home({
  corpus,
  docs,
  counts,
  local,
  onNavigate,
  onExpandAlbums,
}: Props) {
  const t = useT();
  const pageRef = useRef<HTMLDivElement>(null);
  // 空格＝首页向下翻一页（一屏），Shift+空格 向上（见 space-paging.ts）
  useSpacePaging(pageRef);

  const rows = useMemo(() => computeDivisionRows(docs), [docs]);
  const groups = useMemo(() => computeGroupStats(rows), [rows]);
  const totalChars = rows.reduce((s, r) => s + r.chars, 0);
  const totalWorks = rows.reduce((s, r) => s + r.works, 0);
  const totalJuan = rows.reduce((s, r) => s + r.juan, 0);

  const fixed = collections.filter((c) => c.kind === 'category');
  const albums = collections.filter((c) => c.kind === 'album');

  /** 精选导读：附本站义理提要者，依语料之序取前八篇 */
  const featured = useMemo(
    () => docs.filter((d) => d.guide).slice(0, 8),
    [docs],
  );

  /**
   * **续读之篇** —— 读者最近阅读之 TOP1。
   *
   * 「最近阅读」之表由近及远（读者开启某篇即前移其位），
   * 故其首一篇即 TOP1；语料中已无者（版本更迭而删其篇）则跳过。
   *
   * 点之即续读该篇（正文自动复其已读之位，见 `ReaderCore` 之
   * 「篇目切换：滚回上次读到的位置」）。
   */
  const resumeDoc = useMemo(() => {
    const byId = new Map(docs.map((d) => [d.id, d]));
    for (const r of local.recentReads ?? []) {
      const d = byId.get(r.id);
      if (d) return d;
    }
    return null;
  }, [docs, local.recentReads]);

  /**
   * 归类名之译文 —— 归类（经／律／论…）在 `DIVISION_GROUP` 中为中文，
   * 界面须显示译文，故取 `GROUP_I18N_KEY` 之键译之。
   * 未知之归类则**原样显示**（不致因缺译而空）。
   */
  const groupLabel = (group: string): string => {
    const key = GROUP_I18N_KEY[group];
    return key ? t(key) : group;
  };

  /**
   * 专辑／分类之**介绍文字** —— 取 i18n 译文（`album.<slug>.desc`），
   * 无译文者则**回落**原 `desc`（中文）。
   *
   * **为何须译** —— 介绍文字乃面向读者之说明，非专名
   * （专辑名、宗派名、部类名方是专名，不译）；
   * 英文界面下留中文整段，即成「同页中英混显」
   * （AGC 机器检测即报此）。
   */
  const albumDesc = (slug: string, fallback: string): string => {
    const key = `album.${slug}.desc`;
    const v = t(key);
    // `t()` 对未定义之键返回其键本身 —— 故须判断
    return v === key ? fallback : v;
  };

  const openDoc = (id: string) => onNavigate({ kind: 'doc', id });

  return (
    <div className="page-scroll" ref={pageRef}>
      <div className="home">
        {/* ══ HERO ══ */}
        <section className="home-hero">
          <div className="home-hero-main">
            <p className="home-badge">
              <span className="home-badge-dot" />
              {t('home.badge')}
            </p>

            <h1 className="home-title">
              {'阅藏'.split('').map((ch, i) => (
                <span key={i} className="home-title-char" style={{ animationDelay: `${0.05 + i * 0.11}s` }}>
                  {ch}
                </span>
              ))}
            </h1>

            <p className="home-motto serif">{t('home.motto')}</p>

            <p className="home-lead">{t('home.heroLead')}</p>

            <div className="home-actions">
              {HERO_ACTIONS.map((a) => (
                <button
                  key={a.labelKey}
                  type="button"
                  className={`home-action${a.kind === 'primary' ? ' is-primary' : ''}`}
                  onClick={() => {
                    if (a.route) onNavigate(a.route);
                    else if (a.labelKey === 'home.cta.stats') {
                      document.getElementById('home-statistics')?.scrollIntoView({
                        behavior: 'smooth',
                        block: 'start',
                      });
                    }
                  }}
                >
                  {t(a.labelKey)}
                  {a.kind === 'primary' && (
                    <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
                      <path
                        d="M4 10h11M10.5 5.5 15 10l-4.5 4.5"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  )}
                </button>
              ))}

              {/*
                「续读」——**最近阅读之 TOP1**。
                点之即续读该篇（正文自动复其已读之位）。
                无阅读记录者则不显此钮（免一不能点之钮）。
              */}
              {resumeDoc && (
                <button
                  type="button"
                  className="home-action is-resume"
                  onClick={() => onNavigate({ kind: 'doc', id: resumeDoc.id })}
                  title={resumeDoc.title}
                >
                  <span className="home-resume-label">{t('home.cta.resume')}</span>
                  <span className="home-resume-title">{resumeDoc.title}</span>
                </button>
              )}
            </div>

            <ul className="home-stats">
              {[
                { value: corpus?.docCount ?? totalWorks, unit: t('home.stat.works') },
                { value: corpus?.totalJuan ?? totalJuan, unit: t('home.stat.juan') },
                {
                  value: Math.round((corpus?.totalChars ?? totalChars) / 1e4),
                  unit: t('home.stat.chars'),
                },
                { value: albums.length, unit: t('home.stat.albums') },
              ].map((item) => (
                <li key={item.unit}>
                  <b className="mono">{item.value.toLocaleString('en-US')}</b>
                  <span>{item.unit}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* 圆相：闭环 */}
          <div className="home-enso" aria-hidden="true">
            <svg viewBox="0 0 200 200" width="100%" height="100%">
              <circle
                className="enso-path"
                cx="100"
                cy="100"
                r="78"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                pathLength="100"
              />
            </svg>
            <div className="home-enso-rings">
              <span />
              <span />
              <span />
            </div>
          </div>
        </section>

        {/* ══ 大藏经统计 ══ */}
        <section id="home-statistics" className="home-section">
          <div className="home-section-head">
            <h2>{t('home.stats.title')}</h2>
            <span className="home-section-rule" />
            <span className="home-section-meta mono">
              {t('home.stats.meta', {
                works: totalWorks.toLocaleString('en-US'),
                juan: totalJuan.toLocaleString('en-US'),
                chars: totalChars.toLocaleString('en-US'),
              })}
            </span>
          </div>

          <div className="home-stats-grid">
            <div className="home-table-wrap">
              <table className="home-table">
                <thead>
                  <tr>
                    <th>{t('home.statTable.division')}</th>
                    <th>{t('home.statTable.group')}</th>
                    <th className="ta-r">{t('home.statTable.works')}</th>
                    <th className="ta-r">{t('home.statTable.juan')}</th>
                    <th className="ta-r">{t('home.statTable.chars')}</th>
                    <th className="home-table-bar-col">{t('home.statTable.charsPct')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.name}>
                      <td>
                        <strong className="serif">{row.name}</strong>
                      </td>
                      <td>
                        <span className="mono home-table-group">{groupLabel(row.group)}</span>
                      </td>
                      <td className="ta-r mono">{row.works}</td>
                      <td className="ta-r mono home-dim">{row.juan || '—'}</td>
                      <td className="ta-r mono">
                        {(row.chars / 1e4).toLocaleString('en-US', { maximumFractionDigits: 1 })}{' '}
                        {t('home.unit.wan')}
                      </td>
                      <td>
                        <span className="home-bar-cell">
                          <span className="home-bar">
                            <i
                              style={{
                                width: `${totalChars ? ((row.chars / totalChars) * 100).toFixed(2) : '0'}%`,
                              }}
                            />
                          </span>
                          <span className="mono home-bar-pct">
                            {totalChars ? ((row.chars / totalChars) * 100).toFixed(1) : '0.0'}%
                          </span>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td>
                      <strong className="serif home-total">{t('home.statTable.total')}</strong>
                    </td>
                    <td>
                      <span className="mono home-table-group">{t('home.statTable.allGroups')}</span>
                    </td>
                    <td className="ta-r mono">{totalWorks.toLocaleString('en-US')}</td>
                    <td className="ta-r mono">{totalJuan.toLocaleString('en-US')}</td>
                    <td className="ta-r mono">
                      {(totalChars / 1e4).toLocaleString('en-US', { maximumFractionDigits: 1 })}{' '}
                      {t('home.unit.wan')}
                    </td>
                    <td>
                      <span className="home-bar-cell">
                        <span className="home-bar">
                          <i className="is-total" style={{ width: '100%' }} />
                        </span>
                        <span className="mono home-bar-pct">100%</span>
                      </span>
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <aside className="home-aside">
              {/* 归类环图 */}
              <div className="home-donut-card">
                <p className="home-card-label mono">{t('home.donut.label')}</p>
                <div className="home-donut">
                  <svg viewBox="0 0 120 120" width="100%" height="100%" role="img" aria-label={t('home.donut.aria')}>
                    <circle cx="60" cy="60" r="46" fill="none" stroke="var(--yzj-line-2)" strokeWidth="13" />
                    {groups.map((g, i) => {
                      const total = groups.reduce((s, x) => s + x.value, 0);
                      const frac = total ? g.value / total : 0;
                      // 环按序首尾相接
                      const offsets = groups
                        .slice(0, i)
                        .reduce((s, x) => s + (total ? x.value / total : 0), 0);
                      const C = 2 * Math.PI * 46;
                      return (
                        <circle
                          key={g.name}
                          cx="60"
                          cy="60"
                          r="46"
                          fill="none"
                          stroke={ACCENT[g.key === 'misc' ? 'slate' : g.key === 'sutra' ? 'jade' : g.key === 'vinaya' ? 'gold' : g.key === 'shastra' ? 'violet' : 'cinnabar']}
                          strokeWidth="13"
                          strokeDasharray={`${(C * frac).toFixed(2)} ${C.toFixed(2)}`}
                          strokeDashoffset={(-C * offsets).toFixed(2)}
                          transform="rotate(-90 60 60)"
                        />
                      );
                    })}
                    <text x="60" y="58" textAnchor="middle" className="home-donut-num mono">
                      {totalWorks.toLocaleString('en-US')}
                    </text>
                    <text x="60" y="74" textAnchor="middle" className="home-donut-label">
                      {t('home.unit.works')}
                    </text>
                  </svg>
                </div>
                <ul className="home-donut-legend">
                  {groups.map((g) => (
                    <li key={g.name}>
                      <span>{groupLabel(g.name)}</span>
                      <span className="mono">{g.value}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* 部类一览 */}
              <div className="home-card">
                <p className="home-card-label mono">TRIPITAKA SECTIONS</p>
                <ul className="home-section-list">
                  {groups.map((g) => (
                    <li key={g.name}>
                      <span className="home-section-tag">{groupLabel(g.name)}</span>
                      <span className="home-section-desc">{g.desc}</span>
                      <span className="mono home-section-count">{g.value}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </aside>
          </div>

          <p className="home-note">
            {t('home.stats.note')}
          </p>
        </section>

        {/* ══ 藏经来源脉络 ══ */}
        <section className="home-section">
          <div className="home-section-head">
            <h2>{t('home.lineage.title')}</h2>
            <span className="home-section-rule" />
            <span className="home-section-meta mono">{t('home.lineage.legend')}</span>
          </div>

          <figure className="home-lineage">
            <img
              src="images/sutra-lineage.webp"
              alt={t('home.lineage.alt')}
              loading="lazy"
              decoding="async"
              width={2560}
              height={1277}
            />
          </figure>
        </section>

        {/* ══ 一级分类 ══ */}
        <section className="home-section">
          <div className="home-section-head">
            <h2>{t('home.cats.title')}</h2>
            <span className="home-section-rule" />
            <span className="home-section-meta mono">{t('home.cats.legend')}</span>
          </div>

          {/* ⚠ **一级分类今唯「大藏经」一卡**（「禅宗」已并入宗门之禅宗）——
              故令其横贯全幅，勿孤零零占一隅 */}
          <div className={`home-cat-grid${fixed.length === 1 ? ' is-solo' : ''}`}>
            {fixed.map((col) => {
              const accent = ACCENT[col.accent] ?? ACCENT.jade;
              const count = counts.get(col.slug) ?? 0;
              // ⚠ **一级分类今唯「大藏经」** —— 「禅宗」已并入宗门之禅宗
              const first = docs.filter((d) =>
                col.slug === 'tripitaka'
                  ? true
                  : d.canon.startsWith('YP') || d.canon.startsWith('TX'),
              );
              return (
                <article
                  key={col.slug}
                  className="home-cat"
                  style={{ ['--accent' as string]: accent }}
                >
                  <div className="home-cat-top">
                    <span className="home-cat-glyph serif">{col.glyph}</span>
                    <span className="mono home-cat-count">
                      {count.toLocaleString('en-US')} {t('home.unit.works')}
                    </span>
                  </div>
                  <h3 className="home-cat-name serif">{col.name}</h3>
                  <p className="home-cat-en mono">{col.en}</p>
                  <p className="home-cat-desc">{albumDesc(col.slug, col.desc)}</p>
                  <ul className="home-cat-docs">
                    {first.slice(0, 3).map((d) => (
                      <li key={d.id}>
                        <button type="button" onClick={() => openDoc(d.id)}>
                          <span>{d.title}</span>
                          <em className="mono">{d.byline}</em>
                        </button>
                      </li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    className="home-cat-enter"
                    onClick={() => onNavigate({ kind: 'collection', slug: col.slug })}
                  >
                    {t('home.cat.enter')}
                    <svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true">
                      <path
                        d="M4 10h11M10.5 5.5 15 10l-4.5 4.5"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </button>
                </article>
              );
            })}
          </div>

          {/* 专辑（宗门）：与大藏经同为一级，故另起一段，同等分量陈之 */}
          <div className="home-albums">
            <div className="home-section-head home-section-head-sub">
              <h3>{t('home.albumsTitle')}</h3>
              <span className="home-section-rule" />
              <span className="home-section-meta mono">
                {t('home.albums.meta', { n: albums.length })}
              </span>
            </div>

            <p className="home-albums-intro">{t('home.albumsIntro')}</p>

            <div className="home-album-grid">
              {albums.map((a) => {
                const accent = ACCENT[a.accent] ?? ACCENT.jade;
                return (
                  <button
                    key={a.slug}
                    type="button"
                    className="home-album"
                    style={{ ['--accent' as string]: accent }}
                    onClick={() => onNavigate({ kind: 'collection', slug: a.slug })}
                  >
                    <span className="home-album-glyph serif">{a.glyph}</span>
                    <span className="home-album-body">
                      <span className="home-album-top">
                        <span className="home-album-name serif">{a.name}</span>
                        <span className="mono home-album-count">
                          {(counts.get(a.slug) ?? 0).toLocaleString('en-US')}
                        </span>
                      </span>
                      <span className="home-album-en mono">{a.en}</span>
                      <span className="home-album-desc">{albumDesc(a.slug, a.desc)}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="home-center">
              <button type="button" className="home-chip" onClick={onExpandAlbums}>
                {t('home.allAlbums')}
              </button>
            </div>
          </div>
        </section>

        {/* ══ 精选导读 ══ */}
        {featured.length > 0 && (
          <section className="home-section">
            <div className="home-section-head">
              <h2>{t('home.featured.title')}</h2>
              <span className="home-section-rule" />
              <span className="home-section-meta mono">{t('home.featured.legend')}</span>
            </div>

            <ol className="home-featured">
              {featured.map((d, i) => (
                <li key={d.id}>
                  <button type="button" className="home-feature-doc" onClick={() => openDoc(d.id)}>
                    <span className="home-feature-no mono">{String(i + 1).padStart(2, '0')}</span>
                    <span className="home-feature-body">
                      <span className="home-feature-name serif">
                        {d.title}
                        {d.imageCount > 0 && <ImageMark count={d.imageCount} size={14} />}
                      </span>
                      <span className="home-feature-meta mono">
                        {d.canon} · {d.division}
                        {d.juanCount > 0 && ` · ${t('home.featured.juan', { n: d.juanCount })}`}
                      </span>
                      {d.summary && <span className="home-feature-summary">{d.summary}</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          </section>
        )}

        {/* ══ 禅意引文 ══ */}
        <section className="home-section">
          <div className="home-verse">
            <span className="home-verse-ring" />
            <span className="home-verse-ring is-spin" />
            <blockquote>
              {VERSE.map((v) => (
                <p key={v} className="serif">
                  {v}
                </p>
              ))}
            </blockquote>
            <cite className="mono">{VERSE_CITE}</cite>
          </div>
        </section>
      </div>
    </div>
  );
}
