#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""**按中文名精确寻像** —— 只取标题中**确含该祖之名**者。

## 何以此另有其法

前法（`scan-master-portraits.py`）以分类与宽搜取候选，噪声甚巨
（检索「Hui Ke」所得者为 19 世纪英文书籍；检索「Zhaoqing」所得者为风景照）。
故本工具：
① **检索词含该祖之全名**（「玄奘大師像」「惠能像」……）；
② **只保留标题中确含该祖之名**者（如「玄奘大師像」之「玄奘」）；
③ **只取图像且许可可再分发**者。

如此所得，虽少，却**十有八九对题**。

## 用法

    python3 packages/sutra-shared/scripts/scan-master-portraits-cn.py
    python3 packages/sutra-shared/scripts/scan-master-portraits-cn.py --only xuanzang
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
CANDIDATES = REPO / "packages/sutra-shared/src/config/master-portraits.json"
API = "https://commons.wikimedia.org/w/api.php"
UA = ("YuezangjingPortraitFetcher/1.0 "
      "(https://www.yuezangjing.com/; yuezangjing@users.noreply.github.com) curl/8.7.1")

#: 各祖之**别名**（标题中见其一即算对题）
ALIASES = {
    "damo": ["达摩", "達磨", "菩提达摩", "Bodhidharma"],
    "huke": ["慧可", "慧克"],
    "sengcan": ["僧璨", "僧参"],
    "daoxin": ["道信", "道因"],
    "hongren": ["弘忍", "弘仁"],
    "huineng": ["慧能", "惠能", "六祖"],
    "shenxiu": ["神秀"],
    "deshan": ["德山", "宣鉴"],
    "longtan": ["龙潭", "崇信"],
    "mazu": ["马祖", "道一"],
    "huairang": ["怀让", "懷讓"],
    "guishan": ["圭峰", "宗密"],
    "xuefeng": ["雪峰", "义存"],
    "xuan sha": ["玄沙", "师备"],
    "fayan": ["法眼", "文益"],
    "yunmen": ["云门", "文偃"],
    "gushan": ["鼓山", "神晏"],
    "shizhao": ["招庆", "慧棱"],
    "dongyan": ["洞岩", "可休"],
    "ehu": ["鹅湖", "智孚"],
    "baoji": ["宝彻", "保慈"],
    "tianyi": ["天衣", "义怀"],
    "zhiyi": ["智顗", "智者大师", "智顗大師"],
    "huisi": ["慧思", "思大"],
    "guanding": ["灌顶", "灌頂", "章安"],
    "fali": ["法砺", "法礪"],
    "fazang": ["法藏"],
    "chengguan": ["澄观", "澄觀"],
    "zhiyan": ["智俨", "智儼"],
    "xuanzang": ["玄奘", "玄奘大師", "Xuanzang"],
    "kuiji": ["窥基", "窺基"],
    "jizang": ["吉藏"],
    "huiyuan": ["慧远", "慧遠"],
    "daoxuan": ["道宣"],
    "yixing": ["一行"],
    "shanwuyou": ["善无畏", "善無畏"],
}

#: 明显无关者（书籍全文等）
JUNK = re.compile(r"\.pdf$|\.djvu$|\.doc$|dictionary|thesaurus|almanac|"
                   r"newspaper|magazine|panoramio|festival|street|park|"
                   r"landscape for|landscape with|sound of spring", re.I)


def api_get(params: dict, tries: int = 5) -> dict:
    params = {"format": "json", **params}
    url = API + "?" + urllib.parse.urlencode(params)
    for i in range(tries):
        out = subprocess.run(
            ["curl", "-s", "--http1.1", "--connect-timeout", "25", "--max-time", "90",
             "-H", "User-Agent: " + UA, url], capture_output=True, text=True).stdout
        if out.startswith("{"):
            try:
                return json.loads(out)
            except json.JSONDecodeError:
                pass
        time.sleep(1.5 + i * 2)
    return {}


def image_info(titles: list[str]) -> dict:
    if not titles:
        return {}
    out = {}
    for i in range(0, len(titles), 20):
        d = api_get({"action": "query", "titles": "|".join(titles[i:i + 20]),
                     "prop": "imageinfo", "iiprop": "url|extmetadata|mime|size"})
        for page in d.get("query", {}).get("pages", {}).values():
            if page.get("missing"):
                continue
            ii = (page.get("imageinfo") or [{}])[0]
            em = ii.get("extmetadata", {})

            def val(k: str) -> str:
                return re.sub(r"<[^>]+>", "", str(em.get(k, {}).get("value", ""))).strip()

            out[page["title"]] = {
                "title": page["title"], "url": ii.get("url", ""),
                "mime": ii.get("mime", ""), "license": val("LicenseShortName"),
                "license_url": val("LicenseUrl"), "artist": val("Artist"),
                "credit": val("Credit"), "description": val("ImageDescription")[:300],
                "date": val("DateTimeOriginal"),
                "width": ii.get("width", 0), "height": ii.get("height", 0),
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


def one(slug: str, c: dict) -> list:
    """取一祖之对题候选"""
    names = ALIASES.get(slug, [])
    if not names:
        return []
    titles: list[str] = []
    for term in c.get("terms", [])[:2]:
        d = api_get({"action": "query", "list": "search", "srsearch": term,
                     "srnamespace": "6", "srlimit": "20"})
        titles.extend(x["title"] for x in d.get("query", {}).get("search", []))
    for nm in names:
        d = api_get({"action": "query", "list": "search", "srsearch": f'"{nm}"',
                     "srnamespace": "6", "srlimit": "30"})
        titles.extend(x["title"] for x in d.get("query", {}).get("search", []))
    # 只留标题中确含该祖之名者
    hit = []
    for t in titles:
        if any(nm in t for nm in names) and not JUNK.search(t):
            if t not in hit:
                hit.append(t)
    if not hit:
        return []
    infos = image_info(hit[:40])
    rows = []
    for t, info in infos.items():
        if not info.get("mime", "").startswith("image/"):
            continue
        if not is_free(info):
            continue
        rows.append(info)
    return rows


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--only")
    ap.add_argument("--out", default="/tmp/portrait-cn.md")
    args = ap.parse_args()
    cands = json.loads(CANDIDATES.read_text(encoding="utf-8"))
    items = [(k, v) for k, v in cands.items() if not args.only or k == args.only]

    results: dict[str, list] = {}
    with ThreadPoolExecutor(max_workers=8) as pool:
        futs = {pool.submit(one, s, c): s for s, c in items}
        for fut, slug in futs.items():
            try:
                results[slug] = fut.result()
            except Exception as e:  # noqa: BLE001
                print(f"【{slug}】失败：{e}")
                results[slug] = []

    out = ["# 祖师肖像之对题候选（待人工复核）", ""]
    total = 0
    for slug, c in items:
        rows = results.get(slug, [])
        total += len(rows)
        print(f"【{slug}】{c.get('name','')} —— 对题候选 {len(rows)}")
        out.append(f"## {slug}（{c.get('name','')}）")
        out.append("")
        if not rows:
            out.append("（无对题者）")
            out.append("")
            continue
        for info in rows[:5]:
            print(f"    {info['title']}｜{info['license']}｜{info['width']}×{info['height']}")
            out.append(f"- **{info['title']}**")
            out.append(f"  - 许可：{info['license']}｜{info['width']}×{info['height']}")
            out.append(f"  - 作者／来源：{info['artist'] or info['credit'] or '（未载）'}")
            if info["description"]:
                out.append(f"  - 说明：{info['description']}")
            out.append(f"  - 档页：https://commons.wikimedia.org/wiki/"
                       f"{urllib.parse.quote(info['title'].replace(' ', '_'))}")
            out.append("")
    Path(args.out).write_text("\n".join(out), encoding="utf-8")
    print(f"\n=== 对题候选共 {total} 个；清单：{args.out} ===")
    return 0


if __name__ == "__main__":
    sys.exit(main())
