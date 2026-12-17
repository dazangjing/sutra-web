import { useEffect, useMemo, useRef } from 'react';
import { useT } from '../i18n/index.ts';
import { MASTERS, type Master } from '../config/masters.ts';
import type { Route } from '../lib/types.ts';

interface Props {
  /** 当前之祖（图中之中枢） */
  master: Master;
  /** 入他祖之详情页 */
  onOpenMaster: (slug: string) => void;
  /** 导航（供「详见某祖」之链接） */
  onNavigate?: (r: Route) => void;
}

/** 一节点之几何 */
interface Node {
  slug: string;
  name: string;
  x: number;
  y: number;
  /** 是否为当前之祖 */
  self: boolean;
}

/** 一连线 */
interface Edge {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** 上游（师→徒）抑下游（徒←师） */
  dir: 'up' | 'down';
}

/** 节点之半径 */
const R = 23;
/** 层之间距（横向） */
const DX = 168;
/** 同层之内之间距（纵向） */
const DY = 64;
/** 图之左缘留白 */
const PAD = 34;

export default function LineageGraph({ master, onOpenMaster }: Props) {
  const t = useT();
  const scrollRef = useRef<HTMLDivElement>(null);

  /**
   * 图之构成 —— **上游居左，下游居右，当前之祖居中**。
   *
   * 上游（师承）逐代上溯，为**链**（一人之师，或数师并列）；
   * 下游（弟子）逐世分流，为**树**。
   *
   * ⚠ **每一「列」之节点竖排，列与列之间横排** ——
   * 曩者误将列作竖向累加，故图之高逾数倍而节点皆落于图外（此坑已踩）。
   * 故：列高 =（该列节点数 − 1）× 行距；全图高 = 各列高之**最大者**；
   * 每列之节点**纵向居中**于全图。
   */
  const { nodes, edges, width, height } = useMemo(() => {
    const bySlug = new Map(MASTERS.map((m) => [m.slug, m]));

    /** 自某批祖师之上溯其师（一层） */
    const teachersOf = (list: Master[]): Master[] => {
      const out: Master[] = [];
      for (const m of list) {
        for (const s of m.teachers) {
          const tm = bySlug.get(s);
          if (tm && !out.includes(tm)) out.push(tm);
        }
      }
      return out;
    };

    /** 自某批祖师之下溯其徒（一层） */
    const disciplesOf = (list: Master[]): Master[] => {
      const out: Master[] = [];
      for (const m of list) {
        for (const s of m.disciples) {
          const dm = bySlug.get(s);
          if (dm && !out.includes(dm)) out.push(dm);
        }
      }
      return out;
    };

    // 上游：自师而上溯（**不含本祖**），至最远之师为止
    const upLevels: Master[][] = [];
    let up = teachersOf([master]);
    for (let d = 0; d < 12 && up.length > 0; d++) {
      upLevels.push(up);
      up = teachersOf(up);
    }
    upLevels.reverse(); // 最远之师在最左

    // 下游：自徒而下溯（**不含本祖**）
    const downLevels: Master[][] = [];
    let down = disciplesOf([master]);
    for (let d = 0; d < 12 && down.length > 0; d++) {
      downLevels.push(down);
      down = disciplesOf(down);
    }

    // 列：上游各列 ＋ 本祖 ＋ 下游各列
    const columns: Master[][] = [...upLevels, [master], ...downLevels];

    const colH = columns.map((c) => (c.length - 1) * DY);
    const maxH = Math.max(0, ...colH);

    const ns: Node[] = [];
    columns.forEach((col, ci) => {
      const x = PAD + ci * DX;
      col.forEach((m, mi) => {
        const y = PAD + maxH / 2 + (mi - (col.length - 1) / 2) * DY;
        ns.push({ slug: m.slug, name: m.name, x, y, self: m.slug === master.slug });
      });
    });

    // 连线：师 → 徒（两端皆在图中者方连）
    //
    // ⚠ **师恒居左、徒恒居右**（上游之链亦然 —— 师在上游之列，
    // 徒在其右一列），故连线之向由师之列之左右可辨：
    // 师在本祖之左者曰「上游」，在右者曰「下游」。
    const posOf = new Map(ns.map((n) => [n.slug, n]));
    const selfX = posOf.get(master.slug)?.x ?? 0;
    const es: Edge[] = [];
    for (const m of MASTERS) {
      const a = posOf.get(m.slug);
      if (!a) continue;
      for (const dSlug of m.disciples) {
        const b = posOf.get(dSlug);
        if (!b) continue;
        es.push({
          x1: a.x + R,
          y1: a.y,
          x2: b.x - R,
          y2: b.y,
          dir: a.x < selfX ? 'up' : 'down',
        });
      }
    }

    const w = PAD * 2 + (columns.length - 1) * DX;
    const h = maxH + PAD * 2;
    return { nodes: ns, edges: es, width: w, height: h };
  }, [master]);

  /**
   * 图成之后，横向滚至**本祖** ——
   * 读者入此页，先见其人，而不必自最远之祖一路拉来。
   */
  useEffect(() => {
    const box = scrollRef.current;
    if (!box) return;
    const self = nodes.find((n) => n.self);
    if (!self) return;
    box.scrollLeft = Math.max(0, self.x - box.clientWidth / 2);
  }, [nodes]);

  return (
    <div className="lineage">
      <div className="lineage-head">
        <h3 className="lineage-title">{t('masters.lineage.title')}</h3>
        <p className="lineage-sub">{t('masters.lineage.sub')}</p>
      </div>

      {edges.length === 0 ? (
        <div className="lineage-empty">{t('masters.lineage.empty')}</div>
      ) : (
        <div className="lineage-scroll" ref={scrollRef}>
          <svg
            className="lineage-svg"
            width={width}
            height={height}
            viewBox={`0 0 ${width} ${height}`}
            role="img"
            aria-label={t('masters.lineage.title')}
          >
            {edges.map((e, i) => (
              <path
                key={i}
                className={`lineage-edge is-${e.dir}`}
                d={`M ${e.x1} ${e.y1} C ${e.x1 + 40} ${e.y1}, ${e.x2 - 40} ${e.y2}, ${e.x2} ${e.y2}`}
                fill="none"
              />
            ))}
            {nodes.map((n) => (
              <g
                key={n.slug}
                className={`lineage-node${n.self ? ' is-self' : ''}`}
                transform={`translate(${n.x}, ${n.y})`}
                onClick={() => !n.self && onOpenMaster(n.slug)}
                role="button"
                tabIndex={n.self ? -1 : 0}
                aria-label={n.name}
              >
                <circle className="lineage-node-ring" r={R} />
                {/* 圈内镌其名之首字（如印章），全名置于其下 */}
                <text className="lineage-node-text" textAnchor="middle" dy="0.36em">
                  {n.name.charAt(0)}
                </text>
                <text className="lineage-node-name" textAnchor="middle" dy={R + 16}>
                  {n.name}
                </text>
              </g>
            ))}
          </svg>
        </div>
      )}

      <div className="lineage-legend">
        <span className="lineage-legend-item">
          <i className="lineage-swatch is-up" />
          {t('masters.lineage.up')}
        </span>
        <span className="lineage-legend-item">
          <i className="lineage-swatch is-down" />
          {t('masters.lineage.down')}
        </span>
        <span className="lineage-legend-item">
          <i className="lineage-swatch is-self" />
          {t('masters.lineage.self')}
        </span>
      </div>
    </div>
  );
}
