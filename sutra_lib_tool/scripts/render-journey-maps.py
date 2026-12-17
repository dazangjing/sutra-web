#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""渲染各祖师之**行迹地图**（高德地图 JS API 2.0）并截图。

## 为何以高德渲染

行迹之图，读者要见的是**真地图** —— 山川、省界、城镇、路网，
俾其知「自长安而南入闽」之所在。此非手绘之略图所能及，
故取**高德地图 JS API 2.0** 渲染（https://lbs.amap.com/api/javascript-api-v2/）。

⚠ **本工具乃出图之器，非应用之组件** —— 应用本身仍守「完全离线」之约
（运行时不发任何网络请求）；此处之联网仅在**构建期／开发期**，
用以产出静态之图（文档、发布站、商店素材皆可取用）。

## 密钥

高德之 **Web 端（JS API）Key** 与**安全密钥**存于 `keys/`：

- `keys/amap-web.key` —— Key
- `keys/amap-security.code` —— 安全密钥（securityJsCode）

⚠ `keys/` 已在 `.gitignore` 之列（其内容为签名材料与令牌），
**密钥不入版本库**。若缺，径自 https://console.amap.com/dev/key/app
申请「Web 端（JS API）」之 Key，取其 Key 与安全密钥置于此二文件。

## 用法

    python3 sutra_lib_tool/scripts/render-journey-maps.py
    python3 sutra_lib_tool/scripts/render-journey-maps.py --only xuefeng,xuanzang
    python3 sutra_lib_tool/scripts/render-journey-maps.py --scale 2 --width 1600

产物：
- `docs/journey-maps/<slug>.png` —— 每祖一张（3200×2240，供文档与发布站用）；
- `packages/sutra-shared/public/images/journey-maps/<slug>.webp` ——
  **应用内所嵌者**（1800 宽，q84；36 张合计 4.1 MB，较 PNG 省 88%）；
  两端之 `public/images/journey-maps/` 另有其副本（须逐字节相同）。

⚠ **应用内嵌静态之图，而不用活地图** —— 高德 JS API 须**运行时联网**
（且 key 必随包分发），与本应用「完全离线」之约相悖，
且鸿蒙端**未声明 `INTERNET` 权限**（不得联网）。
故行迹图于**构建期**渲染成图，随包而携；读者所见与文档同。

## 依赖

- **Playwright**（Python）＋ Chromium —— `pip install playwright && playwright install chromium`
- **Node** 与仓库内之 `tsc`（取行迹数据，自 `config/masters.ts` —— 唯一真源）
"""

from __future__ import annotations

import argparse
import functools
import http.server
import json
import os
import shutil
import socketserver
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
KEY_FILE = REPO_ROOT / "keys" / "amap-web.key"
SEC_FILE = REPO_ROOT / "keys" / "amap-security.code"
MASTERS_TS = REPO_ROOT / "packages" / "sutra-shared" / "src" / "config" / "masters.ts"
OUT_DIR = REPO_ROOT / "docs" / "journey-maps"


def log(msg: str) -> None:
    print(f"[journey] {msg}", flush=True)


# ─────────────────────────────────────────────────────────────────
# 取行迹数据（自唯一真源 masters.ts）
# ─────────────────────────────────────────────────────────────────

def find_tsc() -> Path | None:
    """寻仓库内之 tsc"""
    for rel in ("sutra-app/node_modules/.bin/tsc",
                "sutra-desktop/node_modules/.bin/tsc",
                "packages/sutra-shared/node_modules/.bin/tsc",
                "node_modules/.bin/tsc"):
        p = REPO_ROOT / rel
        if p.exists():
            return p
    return None


def read_journeys() -> list[dict]:
    """自 `config/masters.ts` 取各祖师之行迹"""
    tsc = find_tsc()
    if tsc is None:
        raise SystemExit("✗ 未寻得 tsc —— 须先 `pnpm install`")
    node = shutil.which("node")
    if node is None:
        raise SystemExit("✗ 未寻得 node")
    with tempfile.TemporaryDirectory() as td:
        subprocess.run(
            [str(tsc), str(MASTERS_TS), "--outDir", td,
             "--module", "esnext", "--target", "es2022",
             "--moduleResolution", "bundler", "--skipLibCheck"],
            check=True, capture_output=True, text=True)
        js = next(Path(td).rglob("masters.js"))
        script = """
import { MASTERS, MASTER_SCHOOLS } from '%s';
const bySchool = Object.fromEntries(MASTER_SCHOOLS.map(s => [s.slug, s]));
const out = MASTERS.filter(m => m.journey && m.journey.length).map(m => {
  const sc = bySchool[m.school] || {};
  return {
    slug: m.slug, name: m.name,
    school: sc.name || m.school, schoolEn: sc.en || '',
    summary: (m.summary || '').replace(/\\*\\*/g, ''),
    journey: m.journey.map(s => ({
      place: s.place, year: s.year, note: s.note, at: s.at, kind: s.kind,
    })),
  };
});
process.stdout.write(JSON.stringify(out));
""" % js.as_posix()
        res = subprocess.run([node, "--input-type=module", "-e", script],
                             check=True, capture_output=True, text=True)
    return json.loads(res.stdout)


# ─────────────────────────────────────────────────────────────────
# 页面（模板）
# ─────────────────────────────────────────────────────────────────

PAGE = r"""<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>行迹图谱</title>
<script>window._AMapSecurityConfig = { securityJsCode: "__SEC__" };</script>
<script src="https://webapi.amap.com/maps?v=2.0&key=__KEY__"></script>
<style>
  html, body { margin: 0; padding: 0; height: 100%; background: #eef1f5; }
  #map { position: absolute; inset: 0; }
  /* ⚠ 高德之 `Marker` 必显默认之蓝色图钉（`showMarker:false` 与 `content:''`
     *   皆不能除之）—— 故径以 CSS 隐之（其类名为 `amap-marker`）。
     *   站点之实心点与标签皆由吾辈自绘于像素层，故隐之无妨。 */
  #map .amap-marker { display: none !important; }
  .card {
    position: absolute; z-index: 10;
    background: rgba(255,255,255,.96);
    border: 1px solid rgba(22,32,43,.12);
    border-radius: 10px;
    box-shadow: 0 6px 24px rgba(22,32,43,.14);
    font-family: "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif;
    color: #16202b;
  }
  /* ⚠ **图内不烘焙行程表** —— 组件另有一份可交互、可滚动之行程表
   *   （点其站即高亮），烘焙则两处重复，且图内之表不可交互、窄屏亦不可读。 */
  #itinerary { display: none; }
  /* ⚠ **底图署名不可除** —— 高德授权之要求（「© 高德地图 AutoNavi」）。
   *   故题头虽移出，署名仍留图内右下。 */
  #credit {
    position: absolute; right: 10px; bottom: 8px; z-index: 8;
    font-size: 11px; color: #5a6672; background: rgba(255,255,255,.72);
    padding: 2px 7px; border-radius: 5px;
  }
  #itinerary h2 {
    margin: 0; padding: 14px 18px 10px; font-size: 15px; font-weight: 600;
    border-bottom: 1px solid rgba(22,32,43,.10); letter-spacing: 1px;
  }
  #itinerary ol { margin: 0; padding: 6px 18px 8px 18px; list-style: none; }
  #itinerary li { position: relative; padding: 9px 0 9px 30px; border-bottom: 1px dashed rgba(22,32,43,.09); }
  #itinerary li:last-child { border-bottom: none; }
  #itinerary li .no {
    position: absolute; left: 0; top: 9px; width: 20px; height: 20px; border-radius: 50%;
    background: #6c4bd6; color: #fff; font-size: 11.5px; line-height: 20px; text-align: center;
  }
  #itinerary li .pl { font-size: 14.5px; font-weight: 600; }
  #itinerary li .yr { font-size: 11.5px; color: #8a5a12; margin-left: 6px; font-weight: 400; }
  #itinerary li .nt {
    font-size: 12px; color: #4d5762; line-height: 1.6; margin-top: 3px;
    display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden;
  }
  /* 站点之标注（自绘于像素层） */
  .anno-layer .lb {
    display: flex; align-items: center; gap: 7px;
    background: rgba(255,255,255,.96); border: 1px solid rgba(108,75,214,.35);
    border-radius: 8px; padding: 5px 10px 6px 5px; white-space: nowrap;
    box-shadow: 0 2px 8px rgba(22,32,43,.16);
    font-family: "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif;
    text-align: center; white-space: nowrap;
  }
  .anno-layer .lb .pl { display: block; font-size: 15.5px; font-weight: 600; color: #16202b; line-height: 1.25; }
  .anno-layer .lb .yr { display: block; font-size: 12px; color: #8a5a12; line-height: 1.3; margin-top: 1px; }
  .anno-layer .lb .no {
    flex: none; width: 23px; height: 23px; border-radius: 50%;
    background: #6c4bd6; color: #fff; font-size: 13px; font-weight: 600;
    line-height: 23px; text-align: center;
  }
  .anno-layer .lb .tx { display: block; text-align: left; }
  .anno-layer .dot {
    width: 13px; height: 13px; border-radius: 50%;
    background: #6c4bd6; border: 2.5px solid #fff;
    box-shadow: 0 2px 6px rgba(22,32,43,.4);
  }
  /* ⚠ **生／卒／所经三者必可辨** —— 形状与颜色皆异：
   *   生＝**金方**（方形）、卒＝**赭圆**、所经＝紫圆。 */
  .anno-layer .dot.is-death { background: #b4472e; }
  .anno-layer .dot.is-birth {
    background: #c8891b; border-radius: 3px;
    width: 15px; height: 15px; border-color: #fff8e6;
  }
  .anno-layer .lb .no.is-birth { background: #c8891b; }
  .anno-layer .lb .no.is-death { background: #b4472e; }
  /* 图例 */
  /* ⚠ **图例置于左上** —— 高德之商标恒居左下、底图署名居右下，
   *   若图例亦居左下则与商标相叠（此坑已踩）。 */
  #legend {
    position: absolute; left: 10px; top: 10px; z-index: 8;
    display: flex; align-items: center; gap: 12px;
    font-size: 12px; color: #2b3540;
    background: rgba(255,255,255,.88);
    padding: 5px 11px; border-radius: 7px;
    font-family: "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif;
  }
  #legend .li { display: flex; align-items: center; gap: 5px; }
  #legend .sw {
    width: 11px; height: 11px; background: #6c4bd6;
    border: 2px solid #fff; box-shadow: 0 1px 3px rgba(22,32,43,.3);
  }
  #legend .sw.round { border-radius: 50%; }
  #legend .sw.death { background: #b4472e; border-radius: 50%; }
  #legend .sw.birth { background: #c8891b; border-radius: 2px; border-color: #fff8e6; }
  /* 方向之箭 */
  .arrow { width: 16px; height: 16px; }
</style>
</head>
<body>
<div id="map"></div>
<div id="legend">
  <span class="li"><span class="sw birth"></span>出生地</span>
  <span class="li"><span class="sw round"></span>所经之地</span>
  <span class="li"><span class="sw death"></span>圆寂地</span>
</div>
<div id="credit"></div>
<!-- ⚠ **图内不置题头与行程表** —— 题头遮北边之站点（如幽州），
     行程表则与组件之一份重复。故二者皆移出，由组件自渲染。 -->
<script>
/* ── 坐标之换算：WGS-84 → GCJ-02（火星坐标）──
 * 高德之底图为火星坐标，吾之数据为 WGS-84，
 * 二者在中国境内相去约百至六百米 —— 于大范围之图不可辨，
 * 于小范围之图则可观，故正之（算法为公开之标准式）。 */
const PI = Math.PI, A = 6378245.0, EE = 0.00669342162296594323;
function outOfChina(lon, lat) { return lon < 72.004 || lon > 137.8347 || lat < 0.8293 || lat > 55.8271; }
function tLat(x, y) {
  let r = -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  r += (20 * Math.sin(6 * x * PI) + 20 * Math.sin(2 * x * PI)) * 2 / 3;
  r += (20 * Math.sin(y * PI) + 40 * Math.sin(y / 3 * PI)) * 2 / 3;
  r += (160 * Math.sin(y / 12 * PI) + 320 * Math.sin(y * PI / 30)) * 2 / 3;
  return r;
}
function tLon(x, y) {
  let r = 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  r += (20 * Math.sin(6 * x * PI) + 20 * Math.sin(2 * x * PI)) * 2 / 3;
  r += (20 * Math.sin(x * PI) + 40 * Math.sin(x / 3 * PI)) * 2 / 3;
  r += (150 * Math.sin(x / 12 * PI) + 300 * Math.sin(x / 30 * PI)) * 2 / 3;
  return r;
}
function wgs2gcj(lon, lat) {
  if (outOfChina(lon, lat)) return [lon, lat];
  let dLat = tLat(lon - 105, lat - 35), dLon = tLon(lon - 105, lat - 35);
  const rad = lat / 180 * PI;
  let magic = Math.sin(rad);
  magic = 1 - EE * magic * magic;
  const sq = Math.sqrt(magic);
  dLat = (dLat * 180) / ((A * (1 - EE)) / (magic * sq) * PI);
  dLon = (dLon * 180) / (A / sq * Math.cos(rad) * PI);
  return [lon + dLon, lat + dLat];
}

/* ── 标注之错叠之避 ──
 * 诸站相近者，其标相叠而不可读（福州一带五站相去数十公里，
 * 于全景之缩放下不过数像素）。故：
 * ① 量其像素之位，相近者归为一群；
 * ② 群中诸标**侧列**（如引例之竖排），俾彼此不相叠；
 * ③ 每标引一线至其站。
 *
 * ⚠ **标注皆自绘于像素层**（非高德之 Marker 之 content）——
 *   高德 v2 之 `Marker.getContent()` 所返者未必为 DOM 节点，
 *   取其 `.lb` 则常落空，标注遂不动（此坑已踩）。
 *   故徽标、标签、引线三者皆由吾辈自绘，位置自
 *   `map.lngLatToContainer()` 换算而得（此函数无误）。
 */
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

/** 经纬度之极值 —— 及其稍加宽裕，免站点贴边
 *
 * ⚠ **单站者须另加最小幅面** —— 一站之经纬度皆同，极值亦同，
 *   则视界缩至一点（放大至街巷级，其上无他物可见）。
 *   故设最小之幅面（约一个府之广），俾读者知其处于何地。 */
const MIN_SPAN = 0.42;   /* 度（约四十余公里） */
function boundsOf(pts) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  pts.forEach(p => {
    x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]);
    y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]);
  });
  let padX = Math.max((x1 - x0) * 0.16, 0.55);
  let padY = Math.max((y1 - y0) * 0.16, 0.45);
  if (x1 - x0 + padX * 2 < MIN_SPAN) {
    const d = (MIN_SPAN - (x1 - x0)) / 2;
    x0 -= d; x1 += d; padX = 0;
  }
  if (y1 - y0 + padY * 2 < MIN_SPAN) {
    const d = (MIN_SPAN - (y1 - y0)) / 2;
    y0 -= d; y1 += d; padY = 0;
  }
  return {
    sw: new AMap.LngLat(y0 - padY, x0 - padX),
    ne: new AMap.LngLat(y1 + padY, x1 + padX),
  };
}

function drawStops(map, cont, stops, pts) {
  const NS = 'http://www.w3.org/2000/svg';
  const W = cont.clientWidth, H = cont.clientHeight;
  const layer = document.createElement('div');
  layer.className = 'anno-layer';
  layer.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:6;';

  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('style', 'position:absolute;left:0;top:0;width:' + W + 'px;height:' + H + 'px;');
  layer.appendChild(svg);

  const items = pts.map((pt, i) => ({ i, pt, px: map.lngLatToContainer(pt) }));
  const labelAt = new Map();   /* 各站之标之位 */

  /* 标签之位 —— **逐个贪心择位**（避冲突方止）
   *
   * ⚠ **曩者用「聚群＋侧列」** —— 然群与群之交叠、列与列之交叠，
   *   遂使数标相压（福州一带尤甚）。今改为**逐标择位**：
   *   ① 先置要者（首站、末站），次置其余；
   *   ② 每标于若干候选位中，取**第一个不与人相犯者**；
   *   ③ 皆犯则取其犯 least 者，旁加引线以指其站。
   */
  /* 标签之约宽高 —— ⚠ **宽须从宽** —— 地名长短不一（「那烂陀寺（印度）」
   *   甚长），估窄则其标出图（此坑已踩）。 */
  const LW = 190, LH = 44;
  const placed = [];                /* 已占之矩形 */
  const overlap = (r, q) =>
    r.x < q.x + q.w + 6 && r.x + r.w + 6 > q.x && r.y < q.y + q.h + 4 && r.y + r.h + 4 > q.y;
  const inBox = (r) => r.x >= 4 && r.y >= 4 && r.x + r.w <= W - 4 && r.y + r.h <= H - 4;

  /* 候选位：上、下、左、右、四对角、远四方 */
  const CAND = [];
  for (const d of [0, 52, 104, 156]) {
    CAND.push({ dx: 0, dy: -d, side: 'up' });
    CAND.push({ dx: 0, dy: d, side: 'down' });
    CAND.push({ dx: d, dy: 0, side: 'right' });
    CAND.push({ dx: -d, dy: 0, side: 'left' });
    CAND.push({ dx: d * 0.72, dy: -d * 0.72, side: 'right' });
    CAND.push({ dx: -d * 0.72, dy: -d * 0.72, side: 'left' });
    CAND.push({ dx: d * 0.72, dy: d * 0.72, side: 'right' });
    CAND.push({ dx: -d * 0.72, dy: d * 0.72, side: 'left' });
  }

  /** 择位 —— 返回 {x,y,side}（x,y 为标签之中心） */
  function place(px, py, w, h) {
    let best = null, bestCost = Infinity;
    for (const c of CAND) {
      const cx = px + c.dx, cy = py + c.dy;
      const r = { x: cx - w / 2, y: cy - h / 2, w, h };
      if (!inBox(r)) continue;
      const cost = placed.reduce((acc, q) =>
        acc + (overlap(r, q) ? (Math.min(r.x + r.w, q.x + q.w) - Math.max(r.x, q.x))
          * (Math.min(r.y + r.h, q.y + q.h) - Math.max(r.y, q.y)) : 0), 0);
      if (cost === 0) return { x: cx, y: cy, side: c.side };
      if (cost < bestCost) { bestCost = cost; best = { x: cx, y: cy, side: c.side }; }
    }
    if (best) return best;
    const cy = clamp(py - 54, 26, H - 26);
    return { x: clamp(px, 80, W - 80), y: cy, side: 'up' };
  }

  /* ① 站点之点先占其地（令其标签不压点） */
  items.forEach(it => {
    placed.push({ x: it.px.x - 9, y: it.px.y - 9, w: 18, h: 18 });
  });

  /* ① 甲 图例亦占其地（令其标签不压图例）
   *   ⚠ 图例与标注层同以页面左上为原点（两者皆 inset:0 之绝对定位），
   *   故其矩形可径以标注层之坐标计。 */
  const lg = document.getElementById('legend');
  if (lg) {
    const r = lg.getBoundingClientRect();
    const host = map.getContainer().getBoundingClientRect();
    placed.push({ x: r.left - host.left, y: r.top - host.top, w: r.width, h: r.height });
  }

  /* ② 逐标择位 —— 先置首末（其要也），次置其余 */
  const order = items.map(it => it.i);
  order.sort((a2, b2) => {
    const w2 = (a2 === 0 || a2 === items.length - 1 ? 0 : 1);
    const w3 = (b2 === 0 || b2 === items.length - 1 ? 0 : 1);
    return w2 - w3;
  });
  for (const i of order) {
    const it = items[i];
    const st = stops[it.i];
    const w = LW, h = LH;
    const L = place(it.px.x, it.px.y, w, h);
    labelAt.set(it.i, L);
    placed.push({ x: L.x - w / 2, y: L.y - h / 2, w, h });
  }

  /* 引线 —— 自站至其标 */
  items.forEach(it => {
    const L = labelAt.get(it.i);
    if (!L) return;
    if (Math.abs(L.x - it.px.x) < 16 && Math.abs(L.y - it.px.y) < 20) return;
    const ln = document.createElementNS(NS, 'line');
    ln.setAttribute('x1', it.px.x); ln.setAttribute('y1', it.px.y);
    ln.setAttribute('x2', L.x); ln.setAttribute('y2', L.y);
    ln.setAttribute('stroke', '#6c4bd6');
    ln.setAttribute('stroke-width', '1.2');
    ln.setAttribute('opacity', '.55');
    svg.appendChild(ln);
  });

  /* 标签 */
  items.forEach(it => {
    const L = labelAt.get(it.i);
    const st = stops[it.i];
    const el = document.createElement('div');
    const kind = st.kind || 'stay';
    /* ⚠ **生／卒之徽标用「生」「卒」单字** —— 序列号亦随之省之，
     *   读者一眼即知其为何地。 */
    const badge = kind === 'birth' ? '生' : (kind === 'death' ? '卒' : String(it.i + 1));
    const cls = 'no' + (kind === 'birth' ? ' is-birth' : (kind === 'death' ? ' is-death' : ''));
    el.className = 'lb';
    el.innerHTML = '<span class="' + cls + '">' + badge + '</span>'
      + '<span class="tx"><span class="pl">' + st.place + '</span>'
      + '<span class="yr">' + (st.year || '') + '</span></span>';
    el.style.cssText = 'position:absolute;left:' + L.x + 'px;top:' + L.y + 'px;'
      + 'transform:translate(-50%,-50%);';
    layer.appendChild(el);
  });

  /* 站点之点（实心小圆，示其确切所在） */
  items.forEach(it => {
    const el = document.createElement('div');
    const k = stops[it.i].kind || 'stay';
    el.className = 'dot' + (k === 'birth' ? ' is-birth' : (k === 'death' ? ' is-death' : ''));
    el.style.cssText = 'position:absolute;left:' + it.px.x + 'px;top:' + it.px.y + 'px;'
      + 'transform:translate(-50%,-50%);';
    layer.appendChild(el);
  });

  cont.appendChild(layer);
}

/* ── 方位角（自北顺时针）── */
function bearing(lon1, lat1, lon2, lat2) {
  const R = PI / 180;
  const dx = (lon2 - lon1) * Math.cos(((lat1 + lat2) / 2) * R) * 111320;
  const dy = (lat2 - lat1) * 110540;
  let a = Math.atan2(dx, dy) / R;
  if (a < 0) a += 360;
  return a;
}

/* ── 沿线之箭（按弧长均布，避首尾）── */
function arrowsOn(path, every) {
  const segs = [];
  let total = 0;
  for (let i = 1; i < path.length; i++) {
    const d = Math.hypot((path[i][0] - path[i - 1][0]) * Math.cos(path[i][1] * PI / 180) * 111320,
                         (path[i][1] - path[i - 1][1]) * 110540);
    segs.push(d); total += d;
  }
  const out = [];
  if (total < 1) return out;
  let acc = 0, next = every;
  for (let i = 1; i < path.length; i++) {
    let s = segs[i - 1];
    while (next <= acc + s && next < total - every * 0.6) {
      const t = (next - acc) / s;
      const lon = path[i - 1][0] + (path[i][0] - path[i - 1][0]) * t;
      const lat = path[i - 1][1] + (path[i][1] - path[i - 1][1]) * t;
      out.push({ at: [lon, lat], br: bearing(path[i - 1][0], path[i - 1][1], path[i][0], path[i][1]) });
      next += every;
    }
    acc += s;
  }
  return out;
}

const DATA = __DATA__;
const slug = new URLSearchParams(location.search).get('slug');
const m = DATA.find(x => x.slug === slug);
window.__ERR = [];

function render() {
  const map = new AMap.Map('map', {
    viewMode: '2D',
    zoom: 5,
    center: [116.4, 39.9],
    mapStyle: 'amap://styles/whitesmoke',
    showLabel: true,
    resizeEnable: true,
  });
  const pts = m.journey.map(s => wgs2gcj(s.at[0], s.at[1]));

  /* 线：底线作晕，其上主色 */
  map.add(new AMap.Polyline({
    path: pts, strokeColor: '#ffffff', strokeWeight: 9, strokeOpacity: .85,
    lineJoin: 'round', lineCap: 'round', zIndex: 20,
  }));
  map.add(new AMap.Polyline({
    path: pts, strokeColor: '#6c4bd6', strokeWeight: 4.5, strokeOpacity: .95,
    lineJoin: 'round', lineCap: 'round', zIndex: 21,
  }));

  /* 向之箭 */
  const arrows = arrowsOn(pts, 260000);   /* 每 260 公里一箭 */
  arrows.forEach(a => {
    const mk = new AMap.Marker({
      position: a.at,
      anchor: 'center',
      zIndex: 22,
      content: '<div class="arrow" style="transform:rotate(' + a.br.toFixed(1) + 'deg)">'
        + '<svg viewBox="0 0 16 16" width="16" height="16">'
        + '<path d="M8 1.5 L13.4 13 L8 10.4 L2.6 13 Z" fill="#6c4bd6" stroke="#ffffff" stroke-width="1.1"/>'
        + '</svg></div>',
    });
    map.add(mk);
  });

  /* 站点之标注：自绘于像素层（故此处只备其位） */

  document.getElementById('credit').textContent = '底图 © 高德地图（AMap）AutoNavi';

  map.on('complete', () => {
    /* AMap 之 avoid 序为 [上, 右, 下, 左] —— 图内无所遮，四边留少许即可 */
    const AVOID = [46, 46, 46, 46];
    /* ⚠ 高德之 `Marker` 必显默认之蓝色图钉（`showMarker:false` 无效），
     *   故以 `content:''` 代之（空内容之标记，不显图钉而仍可入
     *   `setFitView`）—— 站点之徽标与标签皆由吾辈自绘于像素层。
     *   ⚠ **勿用 `setBounds`** —— 其参数为 GCJ-02 坐标而底图之
     *   视界另有一套换算，混用则底图错位（此坑已踩）。 */
    const marks = pts.map(p => new AMap.Marker({
      position: p, content: '', zIndex: 1,
    }));
    marks.forEach(mk => map.add(mk));
    map.setFitView(marks, false, AVOID, 12);
    setTimeout(() => {
      map.setFitView(marks, false, AVOID, 12);
      setTimeout(() => {
        drawStops(map, map.getContainer(), m.journey, pts);
        setTimeout(() => { window.__READY = true; }, 260);
      }, 300);
    }, 520);
  });
}

window.addEventListener('error', e => { window.__ERR.push(String(e.message)); });
setTimeout(() => {
  try { render(); }
  catch (e) { window.__ERR.push('RENDER ' + e.message); }
}, 900);
</script>
</body>
</html>
"""


# ─────────────────────────────────────────────────────────────────
# 出图
# ─────────────────────────────────────────────────────────────────

def serve(dirpath: Path) -> tuple[socketserver.TCPServer, int]:
    """起一本地之 HTTP 服务（高德 key 之域名白名单须容 localhost）"""
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):  # noqa: D102 —— 静默（免乱屏）
            pass

    handler = functools.partial(Quiet, directory=str(dirpath))
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
    httpd.allow_reuse_address = True
    port = httpd.server_address[1]
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, port


def browser_args() -> dict:
    """启动参数 —— **优先用系统之 Chrome／Edge**（免下载 bundled chromium）

    ⚠ **曩者以 `shutil.which("google-chrome")` 判之** —— 然 macOS 之
      Chrome 在 `/Applications/Google Chrome.app/` 之内，**不在 PATH**，
      故判为「无」，遂回落至 bundled chromium（未下载）而失败
      （此坑已踩，勿复）。故此处**径寻其可执行文件**。
    """
    for name in ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser"):
        path = shutil.which(name)
        if path:
            return {"executable_path": path}
    for cand in (
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        "/usr/bin/google-chrome",
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser",
    ):
        if Path(cand).is_file():
            return {"executable_path": cand}
    return {}


def main() -> int:
    ap = argparse.ArgumentParser(description="以高德地图渲染各祖师之行迹图并截图")
    ap.add_argument("--only", default="", help="仅出此等 slug（逗号分隔）")
    ap.add_argument("--width", type=int, default=1600)
    ap.add_argument("--height", type=int, default=1120)
    ap.add_argument("--scale", type=float, default=2.0, help="像素倍率（清晰度）")
    ap.add_argument("--out", default=str(OUT_DIR))
    ap.add_argument("--no-headless", action="store_true")
    ap.add_argument("--webp-width", type=int, default=1800,
                    help="应用内 WebP 之宽（像素）")
    ap.add_argument("--no-app-assets", action="store_true",
                    help="不出应用内之 WebP（仅出文档用之 PNG）")
    args = ap.parse_args()

    for f, what in ((KEY_FILE, "高德 Key"), (SEC_FILE, "高德安全密钥")):
        if not f.exists():
            log(f"✗ 缺 {what}（{f.relative_to(REPO_ROOT)}）")
            log("  须自 https://console.amap.com/dev/key/app 申请「Web 端（JS API）」之 Key，")
            log("  取其 Key 与安全密钥分置此二文件（keys/ 不入版本库）。")
            return 1

    key = KEY_FILE.read_text(encoding="utf-8").strip()
    sec = SEC_FILE.read_text(encoding="utf-8").strip()

    log("读行迹数据（自 config/masters.ts）……")
    masters = read_journeys()
    if args.only:
        want = {s.strip() for s in args.only.split(",") if s.strip()}
        masters = [m for m in masters if m["slug"] in want]
    log(f"有行迹之祖师 {len(masters)} 位，站 {sum(len(m['journey']) for m in masters)} 个")

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory() as td:
        page = (Path(td) / "journey.html")
        page.write_text(
            PAGE.replace("__KEY__", key).replace("__SEC__", sec)
                .replace("__DATA__", json.dumps(masters, ensure_ascii=False)),
            encoding="utf-8")
        httpd, port = serve(Path(td))
        log(f"本地服务 http://127.0.0.1:{port}/journey.html")

        try:
            from playwright.sync_api import sync_playwright
        except ImportError:
            log("✗ 缺 playwright —— `pip install playwright && playwright install chromium`")
            return 1

        ok = fail = 0
        with sync_playwright() as p:
            browser = p.chromium.launch(
                **browser_args(),
                headless=not args.no_headless,
            )
            ctx = browser.new_context(
                viewport={"width": args.width, "height": args.height},
                device_scale_factor=args.scale,
                locale="zh-CN",
            )
            for m in masters:
                page_ = ctx.new_page()
                errs = []
                page_.on("pageerror", lambda e: errs.append(str(e)))
                try:
                    page_.goto(f"http://127.0.0.1:{port}/journey.html?slug={m['slug']}",
                               wait_until="networkidle", timeout=60000)
                    page_.wait_for_function("() => window.__READY === true", timeout=45000)
                    page_.wait_for_timeout(900)
                    dst = out_dir / f"{m['slug']}.png"
                    page_.screenshot(path=str(dst), full_page=False)
                    kb = dst.stat().st_size / 1024
                    log(f"  ✓ {m['slug']:14} {m['name']:8} {len(m['journey']):>3} 站  {kb:7.0f} KB")
                    ok += 1
                except Exception as e:  # noqa: BLE001
                    log(f"  ✗ {m['slug']:14} {m['name']:8} 失败：{e}")
                    if errs:
                        log(f"      页面错误：{errs[:2]}")
                    fail += 1
                finally:
                    page_.close()
            browser.close()
        httpd.shutdown()

    log(f"成 {ok} 张，败 {fail} 张，产物在 {out_dir}")

    # ── 应用内所嵌者（WebP，较 PNG 省 88%）──
    if not args.no_app_assets:
        try:
            make_webp(out_dir, args.webp_width)
        except ImportError:
            log("⚠ 缺 Pillow —— 跳过 WebP（应用内将无图）")

    return 0 if fail == 0 else 1


def make_webp(src_dir: Path, width: int = 1800) -> None:
    """自 PNG 出 WebP，分置两端之 `public/images/journey-maps/`

    ⚠ **两端之副本须逐字节相同** —— 故自同一批文件写出，
      不各端各转（各转则编码参数或版本稍异即不同）。
    """
    from PIL import Image

    targets = [
        REPO_ROOT / "packages" / "sutra-shared" / "public" / "images" / "journey-maps",
        REPO_ROOT / "sutra-desktop" / "public" / "images" / "journey-maps",
        REPO_ROOT / "sutra-app" / "public" / "images" / "journey-maps",
    ]
    tmp = Path(tempfile.mkdtemp()) / "out"
    tmp.mkdir(parents=True, exist_ok=True)
    total = 0
    for p in sorted(src_dir.glob("*.png")):
        im = Image.open(p)
        w, h = im.size
        nh = round(h * width / w)
        im = im.resize((width, nh), Image.LANCZOS)
        out = tmp / f"{p.stem}.webp"
        im.save(out, "WEBP", quality=84, method=6)
        total += out.stat().st_size
    for t in targets:
        t.mkdir(parents=True, exist_ok=True)
        for f in tmp.glob("*.webp"):
            shutil.copy2(f, t / f.name)
    log(f"WebP（{width}px 宽，q84）：{len(list(tmp.glob('*.webp')))} 张，"
        f"合计 {total / 1024 / 1024:.2f} MB，分置 {len(targets)} 处")


if __name__ == "__main__":
    sys.exit(main())
