#!/usr/bin/env python3
"""
检索分词之**金标准测试**（Python 侧 —— 写索引者）。

**为何须此** —— 分词有三份实现（Python 写索引／Rust 检索／JS 检索），
语言不同，难以共用一份代码，故以**夹具**为准绳：同一输入必得同一输出。

⚠ **曩者 Python 侧无任何断言** —— 其虽为**实际写索引者**（索引之
正确性系于它），却无金标准可对；JS 与 Rust 各有夹具而 Python 无，
遂成「三份分词相左」之最危险之形态：**漂移发生在写索引者，而校验
发生在另两端** —— 索引一旦按错之规则写入，读者所见即为「检索不出
某些词」，而两端之测试皆绿。

例：JS 侧旧用 `/[a-zA-Z0-9]/`（纯 ASCII），Python／Rust 则含变音
字母，故 `āḥ`、`nāmo` 于 JS 无词而于 Python／Rust 有词 ——
语料前 1,500 篇含 8,832 个不同的变音拉丁词，故此非小事。

**夹具之单一真源**：`packages/sutra-shared/src/lib/search-golden.json`
（JS 侧 `src/lib/search.test.ts`、Rust 侧 `tests/export_test.rs`
读同此一档）—— 三端共读，故欲改则三端同时改，且各自之测试即时报警。

用法：

    python3 packages/sutra-shared/scripts/test_tokenize.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

_HERE = Path(__file__).resolve().parent
#: 共享层之根（`packages/sutra-shared/`）
_SHARED_ROOT = _HERE.parent
#: 桌面端构建脚本（分词之 Python 实现居其中）
_DESKTOP_SCRIPTS = _SHARED_ROOT.parent.parent / "sutra-desktop" / "scripts"
#: 金标准夹具（单一真源）
_GOLDEN_PATH = _SHARED_ROOT / "src" / "lib" / "search-golden.json"


def _load_python_tokenize():
    """取 Python 侧之分词实现（自桌面端构建脚本载入）。

    ⚠ 脚本之名含连字符（`build-corpus.py`），故不可 `import build_corpus`
    —— 须以 `importlib` 按路径载入（`spec_from_file_location`）。
    """
    import importlib.util

    if str(_DESKTOP_SCRIPTS) not in sys.path:
        sys.path.insert(0, str(_DESKTOP_SCRIPTS))
    script = _DESKTOP_SCRIPTS / "build-corpus.py"
    if not script.is_file():
        raise FileNotFoundError(f"找不到桌面端构建脚本 {script}")
    spec = importlib.util.spec_from_file_location("_yzj_build_corpus", script)
    if spec is None or spec.loader is None:
        raise ImportError(f"无法载入 {script}")
    mod = importlib.util.module_from_spec(spec)
    # 登记于 sys.modules —— 脚本内若有自引用或 dataclass 之类则需之
    sys.modules[spec.name] = mod
    spec.loader.exec_module(mod)

    return mod.tokenize, mod.STOP_CHARS


def main() -> int:
    if not _GOLDEN_PATH.is_file():
        print(f"错误：找不到金标准夹具 {_GOLDEN_PATH}", file=sys.stderr)
        return 2
    golden = json.loads(_GOLDEN_PATH.read_text(encoding="utf-8"))

    try:
        tokenize, stop_chars = _load_python_tokenize()
    except Exception as e:  # noqa: BLE001
        print(f"错误：导入桌面端构建脚本失败：{e}", file=sys.stderr)
        return 2

    failures: list[str] = []

    # ── 停用词表：三端读同一串 ────────────────────────────────
    # ⚠ Python 侧者为 `set`，JS／Rust 侧为字符串 —— 故比其**字符集**
    # （串中之「之」重复数次，故字符集较串为少一字，此乃预期）。
    want_stop = golden["stopChars"]
    if set(stop_chars) != set(want_stop):
        only_here = sorted(set(stop_chars) - set(want_stop))
        only_there = sorted(set(want_stop) - set(stop_chars))
        failures.append(
            f"停用词表与共享层夹具不符：\n"
            f"    本侧多出：{''.join(only_here) or '（无）'}\n"
            f"    夹具多出：{''.join(only_there) or '（无）'}\n"
            f"  （三端读同一串，改一处须三处同改）"
        )

    # ── 分词用例 ─────────────────────────────────────────────
    for case in golden["tokenizeCases"]:
        src = case["input"]
        expect = list(case["expect"])
        got = tokenize(src)
        if got != expect:
            failures.append(f"tokenize({src!r}) = {got!r}，期望 {expect!r}")

    if failures:
        print(f"✗ 检索分词金标准测试失败（{len(failures)} 项）：\n", file=sys.stderr)
        for f in failures:
            print(f"  · {f}", file=sys.stderr)
        return 1

    n = len(golden["tokenizeCases"])
    print(f"✓ 检索分词金标准测试通过（分词 {n} 例／停用词表相符）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
