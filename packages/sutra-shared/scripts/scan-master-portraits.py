#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""**定向寻像** —— 自 Wikimedia Commons 之**分类**与**定向检索**取候选。

## 为何以分类为重

全库检索噪声甚巨（检索「Hui Ke」所得者，多为 19 世纪英文书籍之 PDF，
全不相干）；而 **Commons 之分类**（`Category:Bodhidharma` 等）多由
专家与机构维护，其下所收者**确为该人物之像**。
故本工具以「**分类 → 其下文件**」为主，以「**检索**」为辅，
并优先采信**公版大机构**之藏品。

## ⚠ 工具不代判「是否真容」

所出之候选**皆待人工复核**：某像是否为该祖、是否为同时代之物、
是否「后世想象之标准像」—— 此须人判（**宁缺勿滥**）。
故本工具**不自动改 `masters.ts`**。

## 用法

    python3 packages/sutra-shared/scripts/scan-master-portraits.py
    python3 packages/sutra-shared/scripts/scan-master-portraits.py --only huineng
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
import time
import urllib.parse
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
CANDIDATES = REPO / "packages/sutra-shared/src/config/master-portraits.json"
API = "https://commons.wikimedia.org/w/api.php"

#: **公版大机构**（其藏品多为公版，且著录详确，优先采信）
PRIORITY_SOURCES = [
    "metmuseum", "met museum", "minneapolis", "british museum", "npg",
    "national portrait gallery", "national palace museum", "故宫", "故宫博物院",
    "nepal", "asia.si.edu", "smithsonian", "cleveland", "chicago", "artic",
    "rijksmuseum", "britishlibrary", "loc.gov", "library of congress",
    "ndl.go.jp", "national diet library", "ndl", "treasures of the national",
    "yuki", "dunhuang", "british library", "museum of fine arts",
    "tokyo national museum", "kyoto national museum", "e-museum",
    "tokugawa", "hiroshima", "yamato bunko", "daigoji", "hongwanji",
    "museum rietberg", "statens museum", "kunsthistorisches",
    "gandharan", "bamiyan", "moga",
]

#: 明显无关者（书籍全文、地图、纹样等）—— 标题含之即弃
JUNK = re.compile(
    r"\.pdf$|\.djvu$|\.doc$|\.txt$|dictionary|thesaurus|bibliograph|"
    r"almanac|newspaper|magazine|catalog of|map of|coat of arms|"
    r"the end of religious|religious controversy|fiction|novel|"
    r"glyph|seal of|stamp", re.I)


def api_get(params: dict, tries: int = 5) -> dict:
    """调 Commons API（以 `curl` 为传输 —— 本机 Python 之 TLS 握手恒超时）"""
    params = {"format": "json", **params}
    url = API + "?" + urllib.parse.urlencode(params)
    for i in range(tries):
        out = subprocess.run(
            ["curl", "-s", "--http1.1", "--connect-timeout", "20", "--max-time", "60",
             "-H", "User-Agent: yuezangjing-portrait-fetcher/1.0 (yuezangjing.com)",
             url], capture_output=True, text=True).stdout
        if out.startswith("{"):
            try:
                return json.loads(out)
            except json.JSONDecodeError:
                pass
        time.sleep(1.5 + i * 2)
    return {}


def cat_members(cat: str, limit: int = 30) -> list[str]:
    """取分类下之文件"""
    d = api_get({
        "action": "query", "list": "categorymembers", "cmtitle": f"Category:{cat}",
        "cmtype": "file|subcat", "cmlimit": str(limit),
    })
    return [x["title"] for x in d.get("query", {}).get("categorymembers", [])]


def image_info(titles: list[str]) -> dict:
    """取诸档之许可与著录"""
    if not titles:
        return {}
    d = api_get({
        "action": "query", "titles": "|".join(titles), "prop": "imageinfo",
        "iiprop": "url|extmetadata|mime|size", "iiurlwidth": "1200",
    })
    out = {}
    for page in d.get("query", {}).get("pages", {}).values():
        if page.get("missing"):
            continue
        ii = (page.get("imageinfo") or [{}])[0]
        em = ii.get("extmetadata", {})

        def val(k: str) -> str:
            v = em.get(k, {}).get("value", "")
            return re.sub(r"<[^>]+>", "", str(v)).strip()

        out[page["title"]] = {
            "title": page["title"],
            "url": ii.get("url", ""),
            "mime": ii.get("mime", ""),
            "license": val("LicenseShortName"),
            "license_url": val("LicenseUrl"),
            "artist": val("Artist"),
            "credit": val("Credit"),
            "description": val("ImageDescription")[:400],
            "date": val("DateTimeOriginal"),
            "width": ii.get("width", 0),
            "height": ii.get("height", 0),
        }
    return out


def is_free(info: dict) -> bool:
    s = (info.get("license") or "").lower()
    u = (info.get("license_url") or "").lower()
    if any(k in s for k in ("public domain", "cc0", "cc-zero", "cc-by", "attribution")):
        return True
    if "creativecommons.org" in u and ("by/" in u or "by-sa/" in u or "zero/" in u):
        return True
    if u.startswith("https://creativecommons.org/publicdomain/"):
        return True
    return False


def priority(info: dict) -> int:
    """其来源之权威度（分高者先）"""
    blob = " ".join([info.get("artist", ""), info.get("credit", ""),
                      info.get("description", ""), info.get("title", "")]).lower()
    for i, key in enumerate(PRIORITY_SOURCES):
        if key in blob:
            return len(PRIORITY_SOURCES) - i
    return 0


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--only")
    ap.add_argument("--out", default="/tmp/portrait-candidates.md")
    args = ap.parse_args()

    cands = json.loads(CANDIDATES.read_text(encoding="utf-8"))
    items = [(k, v) for k, v in cands.items() if not args.only or k == args.only]

    report = ["# 祖师肖像之候选（**待人工复核后方可入档**）", "",
              "> 采信之序：Commons 分类 > 定向检索；公版大机构之藏品优先。", ""]
    total = 0
    for slug, c in items:
        cats = c.get("categories", [])
        terms = c.get("terms", [])
        titles: list[str] = []
        for cat in cats:
            titles.extend(cat_members(cat))
            time.sleep(0.15)
        for term in terms:
            d = api_get({"action": "query", "list": "search", "srsearch": term,
                         "srnamespace": "6", "srlimit": "6"})
            titles.extend(x["title"] for x in d.get("query", {}).get("search", []))
            time.sleep(0.15)
        # 去重
        seen, uniq = set(), []
        for t in titles:
            if t not in seen:
                seen.add(t)
                uniq.append(t)
        uniq = [t for t in uniq if not JUNK.search(t)]
        if not uniq:
            print(f"【{slug}】{c.get('name','')} —— 无候选")
            report.append(f"## {slug}（{c.get('name','')}）—— **无候选**")
            report.append("")
            continue
        infos = image_info(uniq[:40])
        rows = []
        for t, info in infos.items():
            if not info.get("mime", "").startswith("image/"):
                continue
            if not is_free(info):
                continue
            rows.append((priority(info), t, info))
        rows.sort(key=lambda r: -r[0])
        total += len(rows)
        print(f"【{slug}】{c.get('name','')} —— 候选 {len(rows)}（检索得 {len(uniq)}）")
        report.append(f"## {slug}（{c.get('name','')}）")
        report.append("")
        report.append(f"- **当求何像**：{c.get('expect', '（未定）')}")
        report.append(f"- **真伪之判**：{c.get('authenticity', '（待核）')}")
        report.append("")
        if not rows:
            report.append("（无可再分发者）")
            report.append("")
            continue
        for pr, t, info in rows[:6]:
            print(f"    [{pr:2d}] {t}｜{info['license']}")
            report.append(f"- **{t}**")
            report.append(f"  - 许可：{info['license']}（可再分发）")
            report.append(f"  - 作者／来源：{info['artist'] or info['credit'] or '（未载）'}")
            if info["date"]:
                report.append(f"  - 年代：{info['date']}")
            if info["description"]:
                report.append(f"  - 说明：{info['description']}")
            report.append(f"  - 档页：https://commons.wikimedia.org/wiki/"
                          f"{urllib.parse.quote(t.replace(' ', '_'))}")
            report.append("")
    Path(args.out).write_text("\n".join(report), encoding="utf-8")
    print(f"\n=== 共得 {total} 个可再分发之候选；清单：{args.out} ===")
    return 0


if __name__ == "__main__":
    sys.exit(main())
