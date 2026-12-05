#!/usr/bin/env python3
"""
资源复制之**共享实现**（两端语料构建器共用）
====================================================

把语料所引之资源（正文插图、生僻字字形图）复制入语料包。

**为何共享**：此前桌面端与移动端各写一份，护栏强度相左 ——
桌面端「缺档即构建失败」（`build-corpus.py` 之 `missing_assets` 检查），
移动端却「缺档静默跳过」（`continue`）—— 故移动端可能整体裂图
而构建仍绿。此坑已踩，故今上提，两端同一实现、同一护栏。

**护栏**：所引资源有缺档者，即以错误退出（退出码 1）——
缺资源之包不能读（正文裂图），缺者不可放出。

用法：
    python3 copy_assets.py --assets <资源根> --dest <语料包资源目录> \
        [--wanted <清单文件>] [--no-strict]

清单文件之格式：每行一个相对路径（空行与以 # 开头者略过）。
若不传 `--wanted`，则复制资源根下之全部文件。
"""

from __future__ import annotations

import argparse
import shutil
import sys
from pathlib import Path


def read_wanted(path: Path) -> set[str]:
    """读所引资源之清单（相对路径，一行一个）。"""
    wanted: set[str] = set()
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        wanted.add(line)
    return wanted


def copy_assets(
    assets_dir: Path,
    dest_dir: Path,
    wanted: set[str],
    strict: bool = True,
) -> tuple[int, list[str]]:
    """
    复制所引之资源。

    :param assets_dir 资源根（`sutra_assets/`）
    :param dest_dir   目标目录（语料包之 `assets/`）
    :param wanted     所引资源之相对路径集合
    :param strict     缺档是否即失败（True：缺档即报错退出）
    :returns (已复制之件数, 缺档之相对路径列表)
    """
    copied = 0
    missing: list[str] = []
    dest_dir.mkdir(parents=True, exist_ok=True)
    for rel in sorted(wanted):
        src = assets_dir / rel
        if not src.is_file():
            missing.append(rel)
            continue
        dst = dest_dir / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)
        copied += 1
    if missing and strict:
        preview = "、".join(missing[:20]) + ("…" if len(missing) > 20 else "")
        print(
            f"错误：{len(missing)} 个正文所引资源缺档（正文将现裂图）：{preview}",
            file=sys.stderr,
        )
    return copied, missing


def main() -> int:
    ap = argparse.ArgumentParser(description="复制语料所引之资源")
    ap.add_argument("--assets", required=True, help="资源根目录")
    ap.add_argument("--dest", required=True, help="目标目录（语料包之 assets/）")
    ap.add_argument("--wanted", help="所引资源之清单文件（相对路径，一行一个）")
    ap.add_argument(
        "--no-strict",
        action="store_true",
        help="缺档仅警告而不失败（勿用于发布构建）",
    )
    args = ap.parse_args()

    assets_dir = Path(args.assets)
    dest_dir = Path(args.dest)
    if not assets_dir.is_dir():
        print(f"错误：找不到资源目录 {assets_dir}", file=sys.stderr)
        return 1

    if args.wanted:
        wanted = read_wanted(Path(args.wanted))
    else:
        wanted = {
            str(p.relative_to(assets_dir))
            for p in assets_dir.rglob("*")
            if p.is_file()
        }

    copied, missing = copy_assets(
        assets_dir, dest_dir, wanted, strict=not args.no_strict
    )
    print(f"资源：{copied:,} / {len(wanted):,} 个已复制")
    if missing:
        print(f"警告：{len(missing)} 个缺档", file=sys.stderr)
        if not args.no_strict:
            return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
