#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""查 shell 脚本中「变量名并入非 ASCII 字符」之隐患。

**为何有此检查** —— bash 在 UTF-8 locale 下，变量引用紧接非 ASCII 字符
（如全角括号 `（`、`）`、全角逗号 `，`）时，会把那些字符**并入变量名**，
致 `$code）` 被解为变量 `code）`，遂报：

    line 90: CODE?: unbound variable

（`?` 为全角括号之首字节。）此坑已踩于
`yuezang-site/fdroid/publish-snapshot.sh`（发布站仓库）与
`sutra_lib_tool/scripts/release-desktop.sh`。

**修法** —— 一律写 `${var}`，使解析止于 `}`。

用法：

    python3 sutra_lib_tool/scripts/check-shell-var.py [目录或档...]
"""

from __future__ import annotations

import os
import re
import sys

#: `$var` 紧接非 ASCII 字符者 —— 即隐患
PATTERN = re.compile(r"\$([A-Za-z_][A-Za-z0-9_]*)([^\x00-\x7F])")

#: 不检查之目录
SKIP_DIRS = {
    ".git", "node_modules", "dist", "build", "target", ".home",
    "__pycache__", ".gradle", "DerivedData", ".hvigor",
}

#: 不检查之扩展名（只查 shell 脚本）
SUFFIXES = (".sh", ".bash", ".zsh")


def iter_scripts(roots: list[str]):
    """遍历所给路径下之 shell 脚本。"""
    for root in roots:
        if os.path.isfile(root):
            if root.endswith(SUFFIXES):
                yield root
            continue
        for dirpath, dirnames, filenames in os.walk(root):
            dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
            for name in filenames:
                if name.endswith(SUFFIXES):
                    yield os.path.join(dirpath, name)


def check(path: str) -> list[tuple[int, str]]:
    """返回该档之隐患清单（行号, 片段）。"""
    try:
        with open(path, encoding="utf-8") as fh:
            text = fh.read()
    except (OSError, UnicodeDecodeError):
        return []
    out = []
    for m in PATTERN.finditer(text):
        line = text[: m.start()].count("\n") + 1
        out.append((line, m.group(0)))
    return out


def main(argv: list[str]) -> int:
    roots = argv[1:] or ["."]
    bad_total = 0
    for path in sorted(iter_scripts(roots)):
        bad = check(path)
        if not bad:
            continue
        bad_total += len(bad)
        print(f"✗ {path}")
        for line, frag in bad:
            ch = frag[-1]
            print(f"    行 {line}: {frag!r}（后随字符 U+{ord(ch):04X}）")
    if bad_total:
        print(
            f"\n共 {bad_total} 处隐患 —— bash 会把非 ASCII 字符并入变量名，"
            f"致「unbound variable」。\n"
            "  修法：写 ${var} 而非 $var（使解析止于 }）。"
        )
        return 1
    print("✓ shell 脚本之变量引用皆无并入非 ASCII 字符之隐患")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
