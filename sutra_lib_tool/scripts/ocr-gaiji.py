#!/usr/bin/env python3
"""
OCR 解析 CBETA 生僻字字形图（gaiji-CB），建立「字形图 → 最高置信度之字」对照表。

用途
----
`sutra_assets/gaiji-CB/<xx>/CBxxxxx.gif` 之字形图与字符之对应，
现只可从 XML 语料档头声明得知（`sutra-desktop/scripts/build-gaiji.py`
之对照表即取自那里）。本脚本以 OCR 直接识读字形图，
取置信度最高之候补，于 gaiji-CB 目录内生成独立对照表，
可与 XML 声明互校（字形集若误号，于此可见）。

**识别之性质**：生僻字多在扩展 B／C 区与 PUA，OCR 词表（PP-OCRv4，
约 1.8 万常用字）不收之，故识别结果恒为**形近之常用字**（「视觉指纹」），
而非声明字本身 —— 同一字形重复识别之结果应稳定，此即互校之依据。

依赖
----
- python3 环境须有 `rapidocr`（onnxruntime 引擎，模型随包内置，离线）
  —— DSH 运行时之 anaconda 环境已备；
- Pillow（GIF → 条带预处理）
- 预处理：白底合成 → 裁暗像素包围盒 → 高度归一 48px → 左右白衬边，
  直接喂识别模型（**不用检测模型** —— 单字方框之检测失准率高）。

用法
----
    python3 sutra_lib_tool/scripts/ocr-gaiji.py            # 全量（28,000+ 件，数分钟）
    python3 sutra_lib_tool/scripts/ocr-gaiji.py --limit 50 # 试跑 50 件

产出（居 gaiji-CB 目录内）
----
- ocr-table.json  {"CB00003": {"char","cp","conf","file","decl" [...]}}
- ocr-table.csv   编号／文件／OCR字／码位／置信度／XML声明
"""

from __future__ import annotations

import argparse
import csv
import json
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image

SCRIPTS = Path(__file__).resolve().parent
ROOT = SCRIPTS.parents[1]


def resolve_assets_root() -> Path:
    sys.path.insert(0, str(ROOT / "packages" / "sutra-shared" / "scripts"))
    from corpus_paths import resolve_assets_root  # noqa: E402

    return Path(resolve_assets_root())


def make_engine():
    from rapidocr import RapidOCR  # 延迟导入：无依赖时给清晰错误

    engine = RapidOCR()
    engine.use_det = False  # 不用检测：整图即一条字带
    engine.use_cls = False
    engine.use_rec = True
    return engine


def rec_line(gif_path: Path) -> np.ndarray | None:
    """GIF → 48px 高之白底条带（RGB ndarray）；无暗色像素则 None。"""
    try:
        im = Image.open(gif_path)
        im.load()
        rgba = im.convert("RGBA")
    except Exception:
        return None
    bg = Image.new("RGB", rgba.size, (255, 255, 255))
    bg.paste(rgba, mask=rgba.getchannel("A"))
    g = np.array(bg.convert("L"))
    ys, xs = np.where(g < 128)
    if xs.size == 0:
        return None
    g = g[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    h, w = g.shape
    nw = max(1, round(w * 48 / h))
    line = Image.fromarray(g).resize((nw, 48), Image.LANCZOS)
    canvas = Image.new("L", (max(nw, int(nw * 1.2)), 48), 255)
    canvas.paste(line, ((canvas.width - nw) // 2, 0))
    return np.stack([np.array(canvas)] * 3, axis=-1)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--limit", type=int, default=0, help="仅处理前 N 件（试跑）")
    ap.add_argument("--assets-root", default=None, help="资源根（默认自语料库定位）")
    args = ap.parse_args()

    assets = Path(args.assets_root) if args.assets_root else resolve_assets_root()
    gaiji = assets / "gaiji-CB"
    gifs = sorted(gaiji.glob("*/*.gif"))
    if args.limit:
        gifs = gifs[: args.limit]
    if not gifs:
        print(f"错误：{gaiji} 下未找到字形图", file=sys.stderr)
        return 1
    print(f"字形图共 {len(gifs):,} 件")

    # XML 声明（现有 build-gaiji 对照表）作互校参照
    old = ROOT / "sutra-desktop" / "src" / "data" / "gaiji.json"
    file2char: dict[str, str] = {}
    if old.is_file():
        char2file = json.loads(old.read_text(encoding="utf-8"))
        file2char = {v.rsplit("/", 1)[-1][: -len(".gif")]: k for k, v in char2file.items()}
        print(f"XML 声明参照（现有对照表）：{len(file2char):,} 字")

    engine = make_engine()
    table: dict[str, dict] = {}
    empty = hit = miss = 0
    t0 = time.time()
    for i, g in enumerate(gifs):
        if (i + 1) % 5000 == 0 or i + 1 == len(gifs):
            print(f"  [{i + 1:,}/{len(gifs):,}] 用时 {time.time() - t0:.0f}s", flush=True)
        cb = g.name[: -len(".gif")]
        arr = rec_line(g)
        ch, conf = "", 0.0
        if arr is not None:
            res = engine(arr)
            txts = res.txts or [""]
            scores = res.scores or [0.0]
            ch = txts[0] or ""
            conf = float(scores[0]) if scores else 0.0
        if not ch:
            empty += 1
        entry = {
            "char": ch,
            "cp": ("U+%X" % ord(ch[0])) if len(ch) == 1 else "",
            "conf": round(conf, 3),
            "file": g.relative_to(gaiji).as_posix(),
        }
        decl = file2char.get(cb)
        if decl:
            entry["decl"] = decl
            if ch and ch[0] == decl:
                hit += 1
            elif ch:
                miss += 1
        table[cb] = entry

    table = dict(sorted(table.items()))
    out_json = gaiji / "ocr-table.json"
    out_json.write_text(
        json.dumps(table, ensure_ascii=False, indent=1) + "\n", encoding="utf-8"
    )
    out_csv = gaiji / "ocr-table.csv"
    with out_csv.open("w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["编号", "文件", "OCR字", "码位", "置信度", "XML声明"])
        for cb, e in table.items():
            w.writerow(
                [cb, e["file"], e["char"], e["cp"], f'{e["conf"]:.3f}', e.get("decl", "")]
            )

    recognized = len(table) - empty
    confs = sorted(e["conf"] for e in table.values() if e["char"])
    print(f"\n对照表：{len(table):,} 件 → {out_json}")
    print(f"  有识别 {recognized:,} 件，无识别 {empty:,} 件")
    if confs:
        print(
            f"  置信度：均值 {sum(confs) / len(confs):.3f}，"
            f"中位 {confs[len(confs) // 2]:.3f}，"
            f"≥0.7 者 {sum(1 for c in confs if c >= 0.7):,} 件"
        )
    if hit or miss:
        print(
            f"  与 XML 声明互校：一致 {hit:,}，不一致 {miss:,}"
            f"（不一致为预期 —— 声明字不在 OCR 词表，识别者为形近常用字）"
        )
    print(f"  用时 {time.time() - t0:.0f}s")
    return 0


if __name__ == "__main__":
    sys.exit(main())
