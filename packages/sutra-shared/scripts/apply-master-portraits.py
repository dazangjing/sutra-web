#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""**入档祖师之肖像** —— 依人工核定之清单，下载、转 WebP、置三处、写数据。

## 分工

- **寻像**（`scan-master-portraits.py`）—— 出候选，**不代判**；
- **核定**（`master-portraits-approved.json`）—— **人判**「此像是谁、是否真容、
  出自何处、许可为何」，逐条录之；
- **入档**（本工具）—— 照核定清单行事，**不生判断**。

## 三条硬约束（宁缺勿滥）

1. **许可须可再分发** —— 非公有领域／自由许可者即拒（工具自 Commons
   实取许可，非以核定档所书为凭）；
2. **图须实取** —— 自 Commons 下载原档，转 WebP，**不得以他图充之**；
3. **真伪之注须随像** —— 核定档之 `note` 必写入数据，
   读者见「后世想象之标准像」之语，方不误以为真容。

## 用法

    python3 packages/sutra-shared/scripts/apply-master-portraits.py            # 全量
    python3 packages/sutra-shared/scripts/apply-master-portraits.py --only huineng
    python3 packages/sutra-shared/scripts/apply-master-portraits.py --dry-run   # 只核，不落地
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
APPROVED = REPO / "packages/sutra-shared/src/config/master-portraits-approved.json"
MASTERS = REPO / "packages/sutra-shared/src/config/masters.ts"
API = "https://commons.wikimedia.org/w/api.php"
OUT_DIRS = [
    REPO / "packages/sutra-shared/public/images/portraits",
    REPO / "sutra-app/public/images/portraits",
    REPO / "sutra-desktop/public/images/portraits",
]


def api_get(params: dict, tries: int = 5) -> dict:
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


def strip_tags(s: str) -> str:
    return re.sub(r"<[^>]+>", "", s or "").strip()


def fetch_meta(title: str) -> dict | None:
    """自 Commons 实取该档之许可与著录"""
    d = api_get({"action": "query", "titles": title, "prop": "imageinfo",
                 "iiprop": "url|extmetadata|mime", "iiurlwidth": "1400"})
    for page in d.get("query", {}).get("pages", {}).values():
        if page.get("missing"):
            return None
        ii = (page.get("imageinfo") or [{}])[0]
        em = ii.get("extmetadata", {})

        def val(k: str) -> str:
            return strip_tags(em.get(k, {}).get("value", ""))

        return {
            "url": ii.get("url", ""),
            "thumburl": ii.get("thumburl", ""),
            "mime": ii.get("mime", ""),
            "license": val("LicenseShortName"),
            "license_url": val("LicenseUrl"),
            "artist": val("Artist"),
            "credit": val("Credit"),
            "description": val("ImageDescription")[:300],
            "date": val("DateTimeOriginal"),
        }
    return None


def is_free(meta: dict) -> bool:
    s = (meta.get("license") or "").lower()
    u = (meta.get("license_url") or "").lower()
    if any(k in s for k in ("public domain", "cc0", "cc-zero", "cc-by", "attribution")):
        return True
    if "creativecommons.org" in u and ("by/" in u or "by-sa/" in u or "zero/" in u):
        return True
    if u.startswith("https://creativecommons.org/publicdomain/"):
        return True
    return False


def crop_from_scroll(src: Path, spec: str, dest_png: Path) -> bool:
    """自一巨幅卷中裁出其一尊

    `spec` 格式：`幅序:x0,x1,y0,y1` —— 幅序自右向左（卷之展次），
    坐标皆以**该幅之宽／高之十分之一**计（故与原图之分辨率无关）。
    """
    try:
        from PIL import Image
    except ImportError:
        print("    ✗ 缺 Pillow（pip install pillow）")
        return False
    try:
        panel, _, box = spec.partition(":")
        x0, x1, y0, y1 = (float(v) for v in box.split(","))
        im = Image.open(src)
        W, H = im.size
        n = 6                      # 《梵像卷》此六开为六幅
        fw = W // n
        idx = int(panel)
        bx = fw * idx
        rect = (bx + int(x0 / 10 * fw), int(y0 / 10 * H),
                bx + int(x1 / 10 * fw), int(y1 / 10 * H))
        im.crop(rect).convert("RGB").save(dest_png, "PNG")
        return True
    except Exception as e:  # noqa: BLE001
        print(f"    ✗ 裁切失败：{e}")
        return False


def download(url: str, dest: Path) -> bool:
    r = subprocess.run(
        ["curl", "-sL", "--http1.1", "--connect-timeout", "20", "--max-time", "180",
         "-H", "User-Agent: yuezangjing-portrait-fetcher/1.0 (yuezangjing.com)",
         "-o", str(dest), url], capture_output=True, text=True)
    return r.returncode == 0 and dest.is_file() and dest.stat().st_size > 0


def to_webp(src: Path, dest: Path) -> bool:
    try:
        from PIL import Image
    except ImportError:
        print("    ✗ 缺 Pillow（pip install pillow）")
        return False
    try:
        im = Image.open(src).convert("RGB")
        # ⚠ **限 560 宽、q82** —— 祖师像多作立轴，560 宽已足清，
        #   而 q82 之 WebP 约 120–165 KB/幅（六幅约 0.8 MB，可携）。
        if im.width > 560:
            im = im.resize((560, round(im.height * 560 / im.width)), Image.LANCZOS)
        im.save(dest, "WEBP", quality=82, method=6)
        return True
    except Exception as e:  # noqa: BLE001
        print(f"    ✗ 转 WebP 失败：{e}")
        return False


def apply_to_masters(entries: dict[str, dict]) -> None:
    """于 `masters.ts` 之各祖块中写入 `portrait` 字段"""
    text = MASTERS.read_text(encoding="utf-8")
    for slug, e in entries.items():
        i = text.find(f"slug: '{slug}'")
        if i < 0:
            print(f"  ✗ {slug}：masters.ts 中无此祖")
            continue
        # 置于 `source:` 之前（档案之末）
        j = text.find("\n    source:", i)
        if j < 0:
            print(f"  ✗ {slug}：未寻得其 `source:` 字段")
            continue
        # 先除去旧之 portrait 段
        k = text.find("\n    portrait: {", i)
        if k >= 0 and k < j:
            end = text.find("\n    },", k)
            if end > 0:
                text = text[:k] + text[end + len("\n    },"):]
                j = text.find("\n    source:", i)
        note = e.get("note", "")
        block = (
            "\n    portrait: {\n"
            f"      src: '{e['src']}',\n"
            f"      title: '{e['title']}',\n"
            f"      source: '{e['source']}',\n"
            f"      license: '{e['license']}',\n"
            + (f"      note: '{note}',\n" if note else "")
            + "    },"
        )
        text = text[:j] + block + text[j:]
    MASTERS.write_text(text, encoding="utf-8")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--only")
    ap.add_argument("--dry-run", action="store_true", help="只核，不落地")
    args = ap.parse_args()

    if not APPROVED.is_file():
        print(f"✗ 缺核定清单：{APPROVED}")
        print("  （格式：{\"<slug>\": {\"file\": \"File:…\", \"title\": …, "
              "\"source\": …, \"license\": …, \"note\": …}}）")
        return 1
    approved = json.loads(APPROVED.read_text(encoding="utf-8"))
    # ⚠ **以 `_` 开头者为注（非条目）** —— 勿当祖处理
    items = [(k, v) for k, v in approved.items()
             if not k.startswith("_") and isinstance(v, dict)
             and (not args.only or k == args.only)]
    if not items:
        print("（核定清单为空 —— 宁缺勿滥，无可核者不录）")
        return 0

    entries: dict[str, dict] = {}
    for slug, a in items:
        title = a["file"]
        print(f"\n【{slug}】{title}")
        src = Path("/tmp") / f"portrait-{slug}.bin"
        meta: dict = {}
        if a.get("local"):
            # ⚠ **已下载者** —— 免再取网络（网络不可用时亦可入档）
            lp = Path(a["local"])
            if not lp.is_file():
                print(f"  ✗ 本地档不在：{lp}")
                continue
            src = lp
            print(f"  · 用本地档：{lp.name}（{lp.stat().st_size // 1024} KB）")
        else:
            meta = fetch_meta(title)
            if not meta:
                print("  ✗ Commons 无此档（名有误？或网络不通？）")
                continue
            if not is_free(meta):
                print(f"  ✗ 许可「{meta['license']}」不可再分发 —— 弃")
                continue
            if not meta.get("mime", "").startswith("image/"):
                print(f"  ✗ 非图像（{meta.get('mime')}）—— 弃")
                continue
            if not download(meta["url"], src):
                continue
        lic = a.get("license") or meta.get("license", "（未载）")
        print(f"  ✓ 许可：{lic}")
        if args.dry_run:
            continue
        fname = f"{slug}.webp"
        # ⚠ **须写全部三处**（共享层与两端）—— **逐字节相同**；
        #   曩者一成功即 `break`，只写首处，两端遂无此图（此坑已踩，勿复）。
        ok = True
        png = Path("/tmp") / f"portrait-{slug}-crop.png"
        if a.get("crop"):
            # 自巨幅卷裁其尊 → 先裁出 PNG，再转 WebP
            ok = crop_from_scroll(src, a["crop"], png)
            if not ok:
                continue
        for d in OUT_DIRS:
            d.mkdir(parents=True, exist_ok=True)
            if not to_webp(png if a.get("crop") else src, d / fname):
                ok = False
        if not ok:
            print(f"    ✗ 未能写全三处")
            continue
        entries[slug] = {
            "src": fname,
            "title": a.get("title") or (meta.get("description", "")[:40] or title),
            "source": a.get("source") or meta.get("credit") or meta.get("artist") or "Wikimedia Commons",
            "license": lic,
            "note": a.get("note", ""),
        }
        print(f"    ✓ 已置 {fname}（{len(entries)} 位）")

    if entries and not args.dry_run:
        apply_to_masters(entries)
        print(f"\n=== 已入档 {len(entries)} 位于 {MASTERS.name} ===")
    else:
        print(f"\n=== 待入档 {len(entries)} 位 ===")
    return 0


if __name__ == "__main__":
    sys.exit(main())
