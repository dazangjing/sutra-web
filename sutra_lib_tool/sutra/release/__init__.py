"""阅藏 · 发布管线（release 模块）。

一键发布之编排：校验 → 构建 → 发行包 → 上架文案 → 分发。

- `platforms` —— 各分发平台之登记表与资质闸门（单一真源）
- `preflight` —— 发布前校验
- `bundle` —— 发行包准备（清单、校验和、上架指引）
- `listing` —— 上架文案生成（中英双语）
- `publish` —— 分发（自动渠道实发、人工渠道备料、出报告）
- `cli` —— 管线之命令行实现

用法：`python3 sutra_lib_tool/scripts/publish.py <版本>`（独立入口，不经 main.py）
"""

from __future__ import annotations

__all__ = ["platforms", "preflight", "bundle", "listing", "publish", "cli"]
