#!/usr/bin/env python3
"""
自「源图」自动裁剪生成各尺寸之图标（两端共用）。

与 `make-icons.py` 之别：
  - `make-icons.py` 以代码**绘制**图标（圆相 + 阅字），自为形制；
  - 本脚本以既有之 **icon.png（母本）** 为准，按各平台之尺寸规格
    **裁剪 + 缩放**而成，母本一改，两端同变。
故：**母本（美术所定之形制）居共享层**
    `packages/sutra-shared/public/icon.png`（公共层者，两端共用之唯一真源）；
    两端各持母本之**逐字节副本**（移动端 `sutra-app/public/icon.png`、
    桌面端 `sutra-desktop/src-tauri/icons/icon.png`），皆为**产物**。

产出：
  sutra-app/public/icon.png          移动端之母本副本（逐字节）
  sutra-desktop/src-tauri/icons/     Tauri 全套（32/128/128@2x/…/icns/ico）
  sutra-app/android/…/mipmap-*       Android 密度档（launcher / round / foreground）
  sutra-app/ios/…/AppIcon.appiconset  iOS 图标集（App Store 1024 无 alpha）
  sutra-app/ohos/…/media             鸿蒙图标（216）

**母本与产物之分**：母本为 `packages/sutra-shared/public/icon.png`，
**脚本绝不覆写之** —— 覆写则每次运行皆以「已裁剪者」为源而再裁，
留边逐次累积（492→482→472…），图标愈裁愈小。产物中唯母本之**逐字节副本**
（两端之 `icon.png`）不裁剪，其余皆自裁剪后之构图缩放而得。
故脚本**可重入**：重跑之，产物逐字节不变。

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

# 母本（源图）居**公共层** —— 两端共用之唯一真源
SHARED_PUBLIC = ROOT / "packages" / "sutra-shared" / "public"

DESKTOP_ICONS = ROOT / "sutra-desktop" / "src-tauri" / "icons"
APP_PUBLIC = ROOT / "sutra-app" / "public"
APP_ANDROID = ROOT / "sutra-app" / "android" / "app" / "src" / "main" / "res"
APP_IOS = ROOT / "sutra-app" / "ios" / "App" / "App" / "Assets.xcassets" / "AppIcon.appiconset"
APP_OHOS = ROOT / "sutra-app" / "ohos" / "entry" / "src" / "main" / "resources" / "base" / "media"
OHOS_APP_ICON = ROOT / "sutra-app" / "ohos" / "AppScope" / "resources" / "base" / "media"

# 母本（美术所定之形制）：公共层之 `public/icon.png`。
# **母本本身不作产物** —— 脚本绝不覆写之，否则每次运行皆以
# 「已裁剪者」为源而再裁，留边逐次累积（492→482→472…），图标愈裁愈小。
DEFAULT_SOURCE = SHARED_PUBLIC / "icon.png"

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

# iOS 图标集中**写而不列**之文件（`Contents.json` 不引用者）——
# Xcode 模板之遗留孤儿文件，仍一并刷新，免得仓中留旧图。
IOS_UNLISTED: dict[str, int] = {
    "AppIcon-512@2x.png": 1024,
}


def load_source(path: Path) -> tuple[Image.Image, Image.Image, bytes]:
    """读母本，返回（母本，裁剪后，母本原始字节）。

    母本：正方化而已，不动其边 —— 两端之 `icon.png` 各存此。
    裁剪后：留边裁剪（母本之圆相外缘近乎贴边，裁去少许以免圆环被切），
        各尺寸皆自此缩放而得，构图一致。
    原始字节：母本若本已是正方，两端之 `icon.png` 直拷之（不重编码），
        与母本同一 sha256，可证同源；非正方则存正方化后之重编码本。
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

    `icon.png` 存**母本**（未裁剪之方图），且为母本之**逐字节副本**
    （直拷文件，不经重编码）—— 故与母本同一 sha256，可证同源；
    其余尺寸则自裁剪后之构图缩放而得。
    """
    icons = out_root / "sutra-desktop" / "src-tauri" / "icons"
    icons.mkdir(parents=True, exist_ok=True)
    for name, size in DESKTOP_PNGS.items():
        if name == "icon.png":
            # 母本之逐字节副本（不重编码，以保与母本同一 sha256）
            (icons / name).write_bytes(master_bytes)
            continue
        scaled(src, size).save(icons / name, format="PNG", optimize=True)
    write_ico(src, icons / "icon.ico")
    write_icns(src, icons / "icon.icns")
    print(f"桌面端图标 → {icons}")


def write_mobile(src: Image.Image, out_root: Path, master_bytes: bytes) -> None:
    """移动端：移动端母本副本 / Android / iOS / 鸿蒙。

    `public/icon.png` 为母本之**逐字节副本**（母本既在公共层，
    此处仅为移动端之持有之副本）；其余产物皆自裁剪后之构图缩放而得。
    """
    # ── 移动端之母本副本（逐字节，不重编码）────────────────────
    app_public = out_root / "sutra-app" / "public"
    app_public.mkdir(parents=True, exist_ok=True)
    (app_public / "icon.png").write_bytes(master_bytes)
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

        def save_ios(name: str, size: int) -> None:
            """存 iOS 图标；1024 者去 alpha（App Store 之校验）。"""
            img = scaled(src, size)
            if size == 1024:
                bg = Image.new("RGB", img.size, (43, 47, 53))
                bg.paste(img, mask=img.split()[3])
                img = bg
            img.save(ios / name, format="PNG", optimize=True)

        images = []
        for name, size in IOS_ICONS.items():
            save_ios(name, size)
            images.append(
                {
                    "filename": name,
                    "idiom": "universal",
                    "platform": "ios",
                    "size": f"{size:g}x{size:g}",
                }
            )
        # 写而不列者（Xcode 模板遗留之孤儿文件）—— 不入 `Contents.json`
        for name, size in IOS_UNLISTED.items():
            save_ios(name, size)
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
    ap = argparse.ArgumentParser(description="自母本 icon.png 裁剪生成各尺寸图标")
    ap.add_argument(
        "--source",
        type=Path,
        default=None,
        help="母本（默认 packages/sutra-shared/public/icon.png）",
    )
    ap.add_argument("--out-root", type=Path, default=ROOT, help="输出根目录（默认为仓库根）")
    ap.add_argument("--desktop-only", action="store_true", help="只生成桌面端 icons/")
    args = ap.parse_args()

    source = (args.source or DEFAULT_SOURCE).resolve()
    master, src, master_bytes = load_source(source)
    print(f"母本：{source}（{master.size[0]}×{master.size[1]}，裁剪后 {src.size[0]}×{src.size[1]}）")

    # 护栏：产物不可覆写母本 —— 否则每次运行皆以「已裁剪者」为源而再裁，
    # 留边逐次累积，图标愈裁愈小（故母本独居公共层，两端之 icon.png
    # 皆为产物 —— 虽内容与母本逐字节相同，然经裁剪则失其真）。
    for product in (
        (args.out_root / "sutra-desktop" / "src-tauri" / "icons" / "icon.png"),
        (args.out_root / "sutra-app" / "public" / "icon.png"),
    ):
        if product.resolve() == source:
            print(
                f"母本即产物（{product}）—— 不可覆写母本。\n"
                "请以 `--source` 另指母本（如 packages/sutra-shared/public/icon.png）。",
                file=sys.stderr,
            )
            return 1

    write_desktop(src, args.out_root, master_bytes)
    if not args.desktop_only:
        write_mobile(src, args.out_root, master_bytes)
    return 0


if __name__ == "__main__":
    sys.exit(main())
