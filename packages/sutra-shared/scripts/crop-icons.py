#!/usr/bin/env python3
"""
自「源图」自动裁剪生成各尺寸之图标（两端共用）。

与 `make-icons.py` 之别：
  - `make-icons.py` 以代码**绘制**图标（圆相 + 阅字），自为形制；
  - 本脚本以既有之 **icon.png（源图）** 为准，按各平台之尺寸规格
    **裁剪 + 缩放**而成，源图一改，两端同变。
故：源图（美术所定之形制）居 `sutra-app/public/icon.png`，
    桌面端 `sutra-desktop/src-tauri/icons/icon.png` 与之同源（逐字节相同）。

产出：
  sutra-desktop/src-tauri/icons/   Tauri 全套（32/128/128@2x/…/icns/ico）
  sutra-app/android/…/mipmap-*     Android 密度档（launcher / round / foreground）
  sutra-app/ios/…/AppIcon.appiconset  iOS 图标集（App Store 1024 无 alpha）
  sutra-app/ohos/…/media           鸿蒙图标（216）

**母本与产物之分**：母本（源图）为 `sutra-app/public/icon.png`，
**脚本绝不覆写之** —— 覆写则每次运行皆以「已裁剪者」为源而再裁，
留边逐次累积（492→482→472…），图标愈裁愈小。故脚本**可重入**：
重跑之，产物逐字节不变。

用法：
  python3 packages/sutra-shared/scripts/crop-icons.py [--source <png>]
                                                    [--out-root <目录>]

依赖 Pillow（DSH 内置 Python 已含）。
"""

from __future__ import annotations

import argparse
import json
import struct
import sys
from io import BytesIO
from pathlib import Path

try:
    from PIL import Image
except ImportError:
    print("需要 Pillow：pip install pillow", file=sys.stderr)
    sys.exit(1)

ROOT = Path(__file__).resolve().parents[3]

DESKTOP_ICONS = ROOT / "sutra-desktop" / "src-tauri" / "icons"
APP_PUBLIC = ROOT / "sutra-app" / "public"
APP_ANDROID = ROOT / "sutra-app" / "android" / "app" / "src" / "main" / "res"
APP_IOS = ROOT / "sutra-app" / "ios" / "App" / "App" / "Assets.xcassets" / "AppIcon.appiconset"
APP_OHOS = ROOT / "sutra-app" / "ohos" / "entry" / "src" / "main" / "resources" / "base" / "media"
OHOS_APP_ICON = ROOT / "sutra-app" / "ohos" / "AppScope" / "resources" / "base" / "media"

# 源图（母本）：移动端之 public/icon.png 为美术所定之形制。
# **母本本身不作产物** —— 脚本绝不覆写之，否则每次运行皆以
# 「已裁剪者」为源而再裁，留边逐次累积（492→482→472…），图标愈裁愈小。
DEFAULT_SOURCE = APP_PUBLIC / "icon.png"

# 裁剪留边（占源图边长之比）—— 源图之圆相外缘近乎贴边，
# 裁去少许以免圆环被切，且各尺寸皆保留同一构图。
CROP_INSET = 0.02

# 桌面端 Tauri 之 PNG 规格：文件名 → 边长（像素）
DESKTOP_PNGS: dict[str, int] = {
    "32x32.png": 32,
    "128x128.png": 128,
    "128x128@2x.png": 256,
    "icon.png": 512,
}

# Windows 之 .ico 内嵌尺寸
ICO_SIZES = [16, 24, 32, 48, 64, 128, 256]

# macOS 之 .icns 内嵌条目：边长 → OSType
ICNS_ENTRIES = [
    (16, b"icp4"),
    (32, b"icp5"),
    (64, b"icp6"),
    (128, b"ic07"),
    (256, b"ic08"),
    (512, b"ic09"),
    (1024, b"ic10"),
]

# Android 之密度档：mipmap 目录 → 常规 launcher 边长
ANDROID_DENSITIES: dict[str, int] = {
    "mipmap-mdpi": 48,
    "mipmap-hdpi": 72,
    "mipmap-xhdpi": 96,
    "mipmap-xxhdpi": 144,
    "mipmap-xxxhdpi": 192,
}

# iOS 图标集：文件名 → 边长
IOS_ICONS: dict[str, int] = {
    "Icon-20@2x.png": 40,
    "Icon-20@3x.png": 60,
    "Icon-29@2x.png": 58,
    "Icon-29@3x.png": 87,
    "Icon-40@2x.png": 80,
    "Icon-40@3x.png": 120,
    "Icon-60@2x.png": 120,
    "Icon-60@3x.png": 180,
    "Icon-76@1x.png": 76,
    "Icon-76@2x.png": 152,
    "Icon-83.5@2x.png": 167,
    "Icon-1024.png": 1024,
}


def load_source(path: Path) -> tuple[Image.Image, Image.Image, bytes]:
    """读源图，返回（母本，裁剪后，母本原始字节）。

    母本：正方化而已，不动其边 —— 桌面端 `icon.png` 存此。
    裁剪后：留边裁剪（源图之圆相外缘近乎贴边，裁去少许以免圆环被切），
        各尺寸皆自此缩放而得，构图一致。
    原始字节：源图若本已是正方，桌面端 `icon.png` 直拷之（不重编码），
        与移动端源图同一 sha256，可证同源；非正方则存正方化后之重编码本。
    """
    if not path.exists():
        print(f"源图不存在：{path}", file=sys.stderr)
        sys.exit(1)
    raw = path.read_bytes()
    img = Image.open(path).convert("RGBA")

    # 取中心正方（源图若非正方，则裁其宽高之较小者）
    w, h = img.size
    side = min(w, h)
    left = (w - side) // 2
    top = (h - side) // 2
    master = img.crop((left, top, left + side, top + side))

    inset = round(side * CROP_INSET)
    cropped = master
    if inset > 0:
        cropped = master.crop((inset, inset, side - inset, side - inset))

    # 源图本已是正方，则直拷原始字节（保 sha256 一致）
    master_bytes = raw if (w == h == side) else png_bytes(master)
    return master, cropped, master_bytes


def scaled(src: Image.Image, size: int) -> Image.Image:
    """按目标边长缩放（Lanczos）。"""
    if src.size == (size, size):
        return src.copy()
    return src.resize((size, size), Image.LANCZOS)


def png_bytes(img: Image.Image) -> bytes:
    buf = BytesIO()
    img.save(buf, format="PNG", optimize=True)
    return buf.getvalue()


def write_ico(src: Image.Image, path: Path) -> None:
    """写 Windows 之 .ico（内嵌多档 PNG）。"""
    path.parent.mkdir(parents=True, exist_ok=True)
    src.save(path, format="ICO", sizes=[(s, s) for s in ICO_SIZES])


def write_icns(src: Image.Image, path: Path) -> None:
    """写 macOS 之 .icns（内嵌 PNG 若干档）。"""
    path.parent.mkdir(parents=True, exist_ok=True)
    blobs: list[bytes] = []
    for size, ostype in ICNS_ENTRIES:
        buf = png_bytes(scaled(src, size))
        blobs.append(ostype + struct.pack(">I", len(buf) + 8) + buf)
    out = b"icns" + struct.pack(">I", 8 + len(b"".join(blobs))) + b"".join(blobs)
    path.write_bytes(out)


def write_desktop(src: Image.Image, out_root: Path, master_bytes: bytes) -> None:
    """桌面端：Tauri 全套。

    `icon.png` 存**母本**（未裁剪之 512×512），且为母本之**逐字节副本**
    （直拷文件，不经重编码）—— 故与移动端源图同一 sha256，可证同源；
    其余尺寸则自裁剪后之构图缩放而得。
    """
    icons = out_root / "sutra-desktop" / "src-tauri" / "icons"
    icons.mkdir(parents=True, exist_ok=True)
    for name, size in DESKTOP_PNGS.items():
        if name == "icon.png":
            # 母本之逐字节副本（不重编码，以保与移动端源图同一 sha256）
            (icons / name).write_bytes(master_bytes)
            continue
        scaled(src, size).save(icons / name, format="PNG", optimize=True)
    write_ico(src, icons / "icon.ico")
    write_icns(src, icons / "icon.icns")
    print(f"桌面端图标 → {icons}")


def write_mobile(src: Image.Image, out_root: Path, source: Path) -> None:
    """移动端：Android / iOS / 鸿蒙。

    **不写 `public/icon.png`** —— 彼乃母本（源图），覆写之则
    每次运行皆以「已裁剪者」为源而再裁，留边逐次累积，
    图标愈裁愈小（故有 `--source` 另指他处时之护栏，见 `main()`）。
    """
    # ── Android：密度档 ───────────────────────────────────────
    res = out_root / "sutra-app" / "android" / "app" / "src" / "main" / "res"
    for folder, size in ANDROID_DENSITIES.items():
        target = res / folder
        if not target.parent.exists():
            continue  # Android 工程未生成时略过
        target.mkdir(parents=True, exist_ok=True)
        scaled(src, size).save(target / "ic_launcher.png", format="PNG", optimize=True)
        # round 与 foreground 稍大，留系统裁切与自适应图标之余地
        big = round(size * 1.5)
        scaled(src, big).save(target / "ic_launcher_round.png", format="PNG", optimize=True)
        scaled(src, big).save(target / "ic_launcher_foreground.png", format="PNG", optimize=True)
    if (res / "mipmap-mdpi").exists():
        print(f"Android 图标 → {res}")

    # ── iOS：图标集 ───────────────────────────────────────────
    ios = out_root / "sutra-app" / "ios" / "App" / "App" / "Assets.xcassets" / "AppIcon.appiconset"
    if ios.parent.exists():
        ios.mkdir(parents=True, exist_ok=True)
        images = []
        for name, size in IOS_ICONS.items():
            img = scaled(src, size)
            if name == "Icon-1024.png":
                # App Store 之 1024 不得含 alpha 通道
                bg = Image.new("RGB", img.size, (43, 47, 53))
                bg.paste(img, mask=img.split()[3])
                img = bg
            img.save(ios / name, format="PNG", optimize=True)
            images.append(
                {
                    "filename": name,
                    "idiom": "universal",
                    "platform": "ios",
                    "size": f"{size:g}x{size:g}",
                }
            )
        (ios / "Contents.json").write_text(
            json.dumps({"images": images, "info": {"version": 1, "author": "xcode"}}, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        print(f"iOS 图标 → {ios}")

    # ── 鸿蒙：图标 ────────────────────────────────────────────
    for folder in (
        out_root / "sutra-app" / "ohos" / "entry" / "src" / "main" / "resources" / "base" / "media",
        out_root / "sutra-app" / "ohos" / "AppScope" / "resources" / "base" / "media",
    ):
        if not folder.parent.exists():
            continue
        folder.mkdir(parents=True, exist_ok=True)
        scaled(src, 216).save(folder / "app_icon.png", format="PNG", optimize=True)
    print("鸿蒙图标 → 已更新")


def main() -> int:
    ap = argparse.ArgumentParser(description="自 icon.png 裁剪生成各尺寸图标")
    ap.add_argument("--source", type=Path, default=None, help="源图（默认 sutra-app/public/icon.png）")
    ap.add_argument("--out-root", type=Path, default=ROOT, help="输出根目录（默认为仓库根）")
    ap.add_argument("--desktop-only", action="store_true", help="只生成桌面端 icons/")
    args = ap.parse_args()

    source = (args.source or DEFAULT_SOURCE).resolve()
    master, src, master_bytes = load_source(source)
    print(f"源图：{source}（母本 {master.size[0]}×{master.size[1]}，裁剪后 {src.size[0]}×{src.size[1]}）")

    # 护栏：产物不可覆写源图 —— 否则每次运行皆以「已裁剪者」为源而再裁，
    # 留边逐次累积，图标愈裁愈小（故桌面端之 icon.png 亦另指母本）。
    desktop_icon = (args.out_root / "sutra-desktop" / "src-tauri" / "icons" / "icon.png").resolve()
    if desktop_icon == source:
        print(
            "源图即桌面端 icon.png —— 不可覆写源图。\n"
            "请以 `--source` 另指母本（如 sutra-app/public/icon.png）。",
            file=sys.stderr,
        )
        return 1

    write_desktop(src, args.out_root, master_bytes)
    if not args.desktop_only:
        write_mobile(src, args.out_root, source)
    return 0


if __name__ == "__main__":
    sys.exit(main())
