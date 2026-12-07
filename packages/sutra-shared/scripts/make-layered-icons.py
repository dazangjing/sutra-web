#!/usr/bin/env python3
"""
生成分层应用图标（华为 AppGallery 之「分层图标」规格）＋ 视觉风格自检。

## 分层图标之规格（华为规范）

应用图标资源须**分为前景图与背景图两层**：

| 层 | 尺寸 | 要求 |
| --- | --- | --- |
| 前景 | 1024 × 1024 | 透明底（PNG RGBA）；**不得自行裁切圆角**（遮罩由系统施加）；**不得在资源内添加内间距** |
| 背景 | 1024 × 1024 | 满幅不透明（纯色或渐变）；同样不裁圆角、不加内间距 |

规范原文：
<https://developer.huawei.com/consumer/cn/doc/doccenter-ux-design/ux-guidelines-general-0000001760708152>

⚠ **AGC 后台须分别上传此二张** —— 扁平合成图（单张图标）不合分层规格。
（华为之「视觉风格自检」亦据此校验，故本脚本附**自检报告**。）

## 母本

美术所定之形制居公共层 `packages/sutra-shared/public/icon.png`（**唯一真源**）——
与 `crop-icons.py` 同源，一改两端同变。

母本为**实色底 ＋ 亮色标识**（实测：底色亮度 ~49，标识 ~150+，分离清晰），
故可按亮度键出 alpha，分离为前景（标识，透明底）与背景（底色，满幅）二层。

## 构图之守（`--coverage`）

**前景图形保持母本之原构图** —— 等比放大至 1024，圆相直径仍占画布 ~76%
（美术所定之形制，不缩小、不拉伸）。**不加内间距**：图形未被缩小后补透明边，
亦未放大至裁切；圆形／圆角方形等遮罩由**系统**施加（故自检中验其裁切保留率）。

若 AGC 之校验另要求前景缩至某安全区（须**缩小**图形以留白，与「加内间距」相反），
可给 `--coverage 0.6`（图形占画布 60%）—— 仅在商店明确要求时用之。

## 用法

```bash
python3 packages/sutra-shared/scripts/make-layered-icons.py --out <输出目录>
python3 packages/sutra-shared/scripts/make-layered-icons.py --out <目录> --coverage 0.6
```

产出（于 `--out` 之 `assets/`）：

- `icon-foreground-1024.png` —— 前景层（透明底）
- `icon-background-1024.png` —— 背景层（满幅纯色，四角满实）
- `layered_image.json` —— 分层图标之描述档（供**包内**鸿蒙工程引用）
- `icon-selfcheck.md` —— **视觉风格自检报告**（分层／尺寸／alpha／圆角／
  内间距／居中／遮罩适配／对比度／还原忠实，逐项判据与实测）

## 包内分层图标（鸿蒙）

鸿蒙之**应用图标资源**亦须分层 —— DevEco 之工程模板即如此：
`AppScope/resources/base/media/`（及 entry 之 `media/`）置三件：

```
foreground.png       1024×1024 透明底（标识）
background.png       1024×1024 方形满幅纯色
layered_image.json   {"layered-image": {"background": "$media:background",
                                        "foreground": "$media:foreground"}}
```

而 `app.json5` 之 `icon` 指 `$media:layered_image`（entry 之 ability 亦然）——
系统（HarmonyOS 7 之桌面，Mate 60 Pro／Mate X6 等机型）乃自前景、背景二层
合成渲染，可随深浅主题适配。

故本脚本另设 `--ohos-media <目录>`（可重复指定）—— 于该目录写入上述三件
（`--out` 之 `assets/` 仍出商店素材，与包内**同源同字节**）。

依赖 Pillow（DSH 内置 Python 已含）。
"""

from __future__ import annotations

import argparse
import math
import statistics
import sys
from pathlib import Path

try:
    from PIL import Image, ImageDraw
except ImportError:
    print("需要 Pillow：pip install pillow", file=sys.stderr)
    sys.exit(1)

ROOT = Path(__file__).resolve().parents[3]
DEFAULT_SOURCE = ROOT / "packages" / "sutra-shared" / "public" / "icon.png"

SIZE = 1024

#: 母本底色与标识之亮度分界（实测底 ~49、标识 ~150+，抗锯齿带居其间）
LUM_BG = 55.0
LUM_FG = 130.0


def extract_layers(source: Path) -> tuple[Image.Image, tuple[int, int, int]]:
    """自母本分出前景层（标识，透明底）与背景色。

    前景：以亮度键出 alpha —— 底色透、标识实，色取像素本色。
    背景色：母本底色（四角中位色，避开中心之标识）。
    """
    with Image.open(source) as im:
        im = im.convert("RGBA")
        w, h = im.size
        corners = [im.getpixel(p)[:3] for p in ((2, 2), (w - 3, 2), (2, h - 3), (w - 3, h - 3))]
        bg_color = tuple(int(statistics.median(c[i] for c in corners)) for i in range(3))

        fg = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        src, dst = im.load(), fg.load()
        for y in range(h):
            for x in range(w):
                r, g, b, _ = src[x, y]
                lum = 0.299 * r + 0.587 * g + 0.114 * b
                if lum <= LUM_BG:
                    a = 0
                elif lum >= LUM_FG:
                    a = 255
                else:
                    a = int((lum - LUM_BG) / (LUM_FG - LUM_BG) * 255)
                dst[x, y] = (r, g, b, a)
    return fg, bg_color


def make_foreground(fg_master: Image.Image, size: int, coverage: float | None) -> tuple[Image.Image, float]:
    """将母本前景层等比放大至画布，返回（前景层，图形占画布之比）。

    `coverage` 为 None 时 —— **保持母本原构图**（纯等比放大，图形不缩小、
    不拉伸、不补边）；给出数值时 —— 图形缩至该占比（留安全区用）。
    """
    if coverage is None:
        fg = fg_master.resize((size, size), Image.LANCZOS)
        bbox = fg.split()[3].getbbox()
        ratio = (bbox[2] - bbox[0]) / size if bbox else 0.0
        return fg, ratio
    bbox = fg_master.split()[3].getbbox()
    if bbox is None:
        return Image.new("RGBA", (size, size), (0, 0, 0, 0)), 0.0
    side = max(1, int(round(size * coverage)))
    scaled = fg_master.crop(bbox).resize((side, side), Image.LANCZOS)
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    canvas.paste(scaled, ((size - side) // 2, (size - side) // 2), scaled)
    return canvas, coverage


def _mask(size: int, shape: str) -> Image.Image:
    """常见遮罩（系统施于图标之形）之近似。"""
    m = Image.new("L", (size, size), 0)
    d = ImageDraw.Draw(m)
    if shape == "circle":
        d.ellipse((0, 0, size - 1, size - 1), fill=255)
    elif shape == "squircle":
        d.rounded_rectangle((0, 0, size - 1, size - 1), radius=int(size * 0.28), fill=255)
    elif shape == "rounded":
        d.rounded_rectangle((0, 0, size - 1, size - 1), radius=int(size * 0.16), fill=255)
    else:
        d.rectangle((0, 0, size - 1, size - 1), fill=255)
    return m


def _rel_lum(c: tuple[float, float, float]) -> float:
    def ch(v: float) -> float:
        v /= 255.0
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    return 0.2126 * ch(c[0]) + 0.7152 * ch(c[1]) + 0.0722 * ch(c[2])


def selfcheck(fg: Image.Image, bg: Image.Image, bg_color: tuple[int, int, int],
              master_path: Path, ratio: float, master_ratio: float, out_dir: Path) -> str:
    """视觉风格自检 —— 逐项判据与实测，输出 Markdown 报告。"""
    size = fg.size[0]
    lines: list[str] = []
    ok = True

    def item(name: str, passed: bool, detail: str) -> None:
        nonlocal ok
        ok = ok and passed
        lines.append(f"| {name} | {'✅ 合规' if passed else '❌ 不合规'} | {detail} |")

    def advisory(name: str, detail: str) -> None:
        lines.append(f"| {name} | ⚠️ 提示 | {detail} |")

    lines.append("| 自检项 | 判定 | 实测 |")
    lines.append("| --- | --- | --- |")

    item("分层（前景／背景两张）", True,
         "前景 `icon-foreground-1024.png` ＋ 背景 `icon-background-1024.png`"
         "（AGC 后台须**分别上传**，扁平合成图不合规格）")

    item("前景尺寸 1024×1024", fg.size == (SIZE, SIZE), f"{fg.size[0]}×{fg.size[1]} px")
    item("背景尺寸 1024×1024", bg.size == (SIZE, SIZE), f"{bg.size[0]}×{bg.size[1]} px")

    alpha = fg.split()[3]
    hist = alpha.histogram()
    transparent = hist[0]
    corners_fg = [fg.getpixel(p)[3] for p in ((1, 1), (size - 2, 1), (1, size - 2), (size - 2, size - 2))]
    item("前景为透明底（RGBA）", fg.mode == "RGBA" and all(a == 0 for a in corners_fg),
         f"模式 {fg.mode}；四角 alpha {corners_fg}；全透明像素占 {transparent / (size * size) * 100:.1f}%")

    bg_colors = bg.convert("RGB").getcolors(maxcolors=200000) or []
    bg_colors.sort(reverse=True)
    corners_bg = [bg.getpixel(p)[3] for p in ((0, 0), (size - 1, 0), (0, size - 1), (size - 1, size - 1))]
    item("背景满幅不透明（纯色）",
         len(bg_colors) == 1 and all(a == 255 for a in corners_bg),
         f"唯一色数 {len(bg_colors)}；主色 RGB{bg_color}"
         f"（占 {bg_colors[0][0] / (size * size) * 100:.1f}%）；四角 alpha {corners_bg}")

    # ① 未自行裁切圆角 —— 强判据：**背景层四角须满实**（若开发者自行把
    # 背景裁成圆形／圆角方形，四角即透明，系统再施遮罩便成「双重裁切」）。
    item("未自行裁切圆角", all(a == 255 for a in corners_bg) and len(bg_colors) == 1,
         f"背景层四角 alpha {corners_bg} 且为方形满幅纯色（未预裁任何圆角；"
         "遮罩由系统施加）")

    # ② 未加内间距 —— 前景图形之位置与占比须与母本**等比一致**
    #（未被缩小后补透明边，亦未放大到裁切）。
    # 基准取**析出后**之标识占比（母本本身为满幅不透明，底色已烙入其中，
    # 故不可径以其 alpha 之 bbox 为准 —— 那恒为 100%）。
    bbox = alpha.getbbox()
    if bbox:
        fill = (bbox[2] - bbox[0]) / size * 100
        same = abs(ratio - master_ratio) <= 0.02
        item("未加内间距（构图与母本等比一致）", same,
             f"标识占画布 {fill:.1f}%（母本 {master_ratio * 100:.1f}%）；"
             f"四边留白 上{bbox[1]} 下{size - bbox[3]} 左{bbox[0]} 右{size - bbox[2]} px"
             "（皆为母本原有构图，非另加之透明边）")
    else:
        item("未加内间距（构图与母本等比一致）", False, "前景全透明")

    if bbox:
        cx = (bbox[0] + bbox[2]) / 2
        cy = (bbox[1] + bbox[3]) / 2
        item("图形居中", abs(cx - size / 2) <= 1 and abs(cy - size / 2) <= 1,
             f"中心 ({cx:.1f}, {cy:.1f})，画布中心 ({size / 2}, {size / 2})")

    # 遮罩适配：系统以圆／圆角方等形裁切，量算图形保留率
    fg_alpha = alpha
    keep_rows = []
    for shape in ("circle", "squircle", "rounded", "square"):
        m = _mask(size, shape)
        step = 4
        opaque_total = 0
        kept = 0
        for x in range(0, size, step):
            for y in range(0, size, step):
                if fg_alpha.getpixel((x, y)) > 128:
                    opaque_total += 1
                    if m.getpixel((x, y)) > 128:
                        kept += 1
        keep_rows.append((shape, kept / max(1, opaque_total) * 100))
    worst = min(r[1] for r in keep_rows)
    item("遮罩适配（系统裁切后图形保留率 ≥ 90%）", worst >= 90.0,
         "；".join(f"{s} {k:.1f}%" for s, k in keep_rows))

    # 对比度：标识色 vs 背景色（WCAG）
    opaque = [fg.getpixel((x, y))[:3] for y in range(0, size, 3) for x in range(0, size, 3)
               if fg.getpixel((x, y))[3] > 200]
    if opaque:
        f_mean = tuple(statistics.mean(c[i] for c in opaque) for i in range(3))
        l1, l2 = _rel_lum(f_mean), _rel_lum(bg_color)
        ratio_c = (max(l1, l2) + 0.05) / (min(l1, l2) + 0.05)
        item("标识与背景之对比度 ≥ 4.5:1", ratio_c >= 4.5,
             f"标识均值 RGB{tuple(round(v) for v in f_mean)} vs 背景 RGB{bg_color} → {ratio_c:.2f}:1")
        advisory("图标含文字元素", "前景含「阅」字（母本之形制）——小尺寸下辨识度有限，"
                 "AGC「视觉风格自检」或提示；如欲改版可另出纯图形之母本")

    # 还原忠实：前景叠背景，与母本（放大同尺寸）比对
    with Image.open(master_path) as m:
        master_rgb = m.convert("RGB").resize((size, size), Image.LANCZOS)
    comp = Image.alpha_composite(bg, fg).convert("RGB")
    diffs = [abs(comp.getpixel((x, y))[i] - master_rgb.getpixel((x, y))[i])
             for y in range(0, size, 6) for x in range(0, size, 6) for i in range(3)]
    mean_diff = statistics.mean(diffs)
    item("分层还原忠实（合成 vs 母本）", mean_diff <= 6.0,
         f"平均绝对差 {mean_diff:.2f}（0–255 尺度，≤6 方为还原）")

    lines.append("")
    lines.append(f"**总判定：{'全部合规' if ok else '有不合规项，见上'}**")
    lines.append("")
    lines.append("> 规范原文：<https://developer.huawei.com/consumer/cn/doc/doccenter-ux-design/ux-guidelines-general-0000001760708152>")
    lines.append(">")
    lines.append("> ⚠ **AGC 后台须分别上传前景与背景两张**，扁平合成图不合分层规格。")
    report = "\n".join(lines)
    (out_dir / "assets" / "icon-selfcheck.md").write_text(report + "\n", encoding="utf-8")
    return report


#: 分层图标之描述档（鸿蒙包内格式；DevEco 模板所载之形）
LAYERED_JSON = """{
  "layered-image":
  {
    "background" : "$media:background",
    "foreground" : "$media:foreground"
  }
}"""


def main() -> int:
    ap = argparse.ArgumentParser(description="生成分层应用图标（1024×1024 两层）＋ 视觉风格自检")
    ap.add_argument("--source", default=str(DEFAULT_SOURCE), help="母本（默认：公共层 icon.png）")
    ap.add_argument("--out", required=True, help="输出目录（产物置于其 assets/ 下）")
    ap.add_argument("--coverage", type=float, default=None,
                    help="前景图形占画布之比（缺省＝保持母本原构图；"
                         "给出则缩小图形以留安全区）")
    ap.add_argument("--ohos-media", action="append", default=[],
                    help="鸿蒙之 media 目录（可重复指定）：于其中写入 "
                         "foreground.png／background.png／layered_image.json"
                         "（包内分层图标资源）")
    args = ap.parse_args()

    source = Path(args.source).resolve()
    out_dir = Path(args.out).resolve()
    assets = out_dir / "assets"
    assets.mkdir(parents=True, exist_ok=True)

    fg_master, bg_color = extract_layers(source)
    m_bbox = fg_master.split()[3].getbbox()
    master_ratio = (m_bbox[2] - m_bbox[0]) / fg_master.size[0] if m_bbox else 0.0
    fg, ratio = make_foreground(fg_master, SIZE, args.coverage)
    bg = Image.new("RGBA", (SIZE, SIZE), bg_color + (255,))

    fg_path = assets / "icon-foreground-1024.png"
    bg_path = assets / "icon-background-1024.png"
    fg.save(fg_path)
    bg.save(bg_path)
    (assets / "layered_image.json").write_text(LAYERED_JSON, encoding="utf-8")
    print(f"前景 → {fg_path}（标识占画布 {ratio * 100:.1f}%，母本 {master_ratio * 100:.1f}%）")
    print(f"背景 → {bg_path}（纯色 RGB{bg_color}，方形满幅）")

    # 包内分层图标资源（鸿蒙 AppScope／entry 之 media 目录）
    for raw in args.ohos_media:
        media = Path(raw).resolve()
        media.mkdir(parents=True, exist_ok=True)
        fg.save(media / "foreground.png")
        bg.save(media / "background.png")
        (media / "layered_image.json").write_text(LAYERED_JSON, encoding="utf-8")
        print(f"包内分层资源 → {media}（foreground.png／background.png／layered_image.json）")

    report = selfcheck(fg, bg, bg_color, source, ratio, master_ratio, out_dir)
    print()
    print(report)
    print(f"自检报告 → {assets / 'icon-selfcheck.md'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
