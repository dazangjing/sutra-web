#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""阅藏 · 一键发布管线之独立入口（不经 main.py）。

用法：
    python3 sutra_lib_tool/scripts/publish.py <版本> [选项]

选项与五阶段（校验→构建→发行包→上架文案→分发）之说明，
见 `python3 sutra_lib_tool/scripts/publish.py --help`。
"""

import os
import sys

# 工具根入 sys.path —— 使本脚本可自任何工作目录直接执行
_HERE = os.path.dirname(os.path.abspath(__file__))
_ROOT = os.path.dirname(_HERE)
if _ROOT not in sys.path:
    sys.path.insert(0, _ROOT)

from sutra.release.cli import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main())