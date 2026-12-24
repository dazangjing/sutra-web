"""阅藏 · 分发环节（publish）。

分两类渠道：

- **自动渠道**（`channel='auto'`）—— GitHub Releases 与发布站。
  GitHub Releases 复用既有之 `scripts/release.mjs`（版本同步、推 tag、
  云端出 Windows、上传、定稿、部署发布站皆在其内），本模组只代为调用；
- **人工渠道**（`channel='manual'`）—— 平台账号、资质与人工上传，
  管线**不代传**，只备齐材料与指引（`bundle.write_upload_guide`）。

末尾出 `report.md` 与 `report.json`，记本次发布之全貌，可归档留痕。
"""

from __future__ import annotations

import json
import os
import subprocess
from dataclasses import dataclass, field

from . import platforms as platforms_mod


@dataclass
class ChannelResult:
    """一渠道之结果。"""

    id: str
    name: str
    channel: str
    status: str  # 'done' | 'skipped' | 'failed' | 'manual'
    detail: str = ""
    artifacts: list[str] = field(default_factory=list)


def _run(cmd: list[str], cwd: str, env: dict | None = None) -> tuple[int, str]:
    try:
        res = subprocess.run(cmd, cwd=cwd, env=env or os.environ.copy(),
                             text=True, capture_output=True, timeout=7200)
        return res.returncode, ((res.stdout or "") + (res.stderr or ""))
    except (OSError, subprocess.SubprocessError) as exc:
        return 1, str(exc)


def publish_github(root: str, version: str, extra_args: list[str] | None = None,
                   dry_run: bool = False) -> ChannelResult:
    """发布至 GitHub Releases（并顺带部署发布站）—— 复用 `release.mjs`。

    Args:
        root: 仓库根。
        version: 目标版本（不含 v）。
        extra_args: 追加于 `release.mjs` 之选项（如 `--no-ci`）。
        dry_run: 真则只报「将做什么」，不执行。

    Returns:
        渠道结果。
    """
    script = os.path.join(root, "sutra_lib_tool", "scripts", "release.mjs")
    args = ["node", script, version, "--no-build"] + list(extra_args or [])
    if dry_run:
        return ChannelResult("github", "GitHub Releases", "auto", "skipped",
                             "将执行：" + " ".join(args))
    env = os.environ.copy()
    if os.path.isdir("/opt/homebrew/bin"):
        # macOS 须 Homebrew 之 node（DSH 运行时之 node 无 Team ID）
        env["PATH"] = "/opt/homebrew/bin:" + env.get("PATH", "")
    code, out = _run(args, root, env)
    if code != 0:
        return ChannelResult("github", "GitHub Releases", "auto", "failed",
                             out.strip()[-800:] or f"退出码 {code}")
    return ChannelResult("github", "GitHub Releases", "auto", "done",
                         "已发布（release.mjs 之流程全成）")


def publish_site(root: str, dry_run: bool = False) -> ChannelResult:
    """同步发布站 —— 独立仓库 `dazangjing/yuezang-site`（默认兄弟目录）。

    调用该仓库之 `sync-release.mjs`：自 GitHub Releases 生成清单、
    更新首页版本号与下载地址，提交并推送。

    ⚠ **CI 内不做同步** —— `GITHUB_TOKEN` 仅对当前仓库有效，
    无 `dazangjing/yuezang-site` 之写权限，推送必败（403）；
    且线上托管于腾讯云 COS，Pages 部署本就不显现于该域名。
    故站点同步由**本地发版流程**承担（`release.mjs` 第 7 步），
    再由 `deploy-cos.sh` 上传至 COS。
    """
    site_dir = platforms_mod.site_dir(root)
    script = os.path.join(site_dir, "sync-release.mjs")
    if not os.path.exists(script):
        return ChannelResult("site", "发布站 www.yuezangjing.com", "auto", "failed",
                             f"找不到同步脚本：{script}"
                             "（发布站为独立仓库 dazangjing/yuezang-site，"
                             "默认检出於 ../yuezang-site）")
    cmd = ["node", script]
    if dry_run:
        return ChannelResult("site", "发布站 www.yuezangjing.com", "auto", "skipped",
                             "将执行：" + " ".join(cmd))
    if os.environ.get("CI") or os.environ.get("GITHUB_ACTIONS"):
        return ChannelResult("site", "发布站 www.yuezangjing.com", "auto", "skipped",
                             "CI 内无发布站仓库之写权限（GITHUB_TOKEN 仅限当前仓库），"
                             "站点同步由本地发版流程承担（release.mjs 第 7 步）")
    code, out = _run(cmd, root)
    if code != 0:
        return ChannelResult("site", "发布站 www.yuezangjing.com", "auto", "failed",
                             out.strip()[-500:] or f"退出码 {code}")
    return ChannelResult("site", "发布站 www.yuezangjing.com", "auto", "done", "发布站已同步")


def write_report(out_dir: str, version: str, results: list[ChannelResult],
                 artifacts: dict[str, list[str]], gates: dict) -> tuple[str, str]:
    """出发布报告（Markdown 与 JSON）。"""
    os.makedirs(out_dir, exist_ok=True)
    md = os.path.join(out_dir, "report.md")
    js = os.path.join(out_dir, "report.json")

    auto = [r for r in results if r.channel == "auto"]
    manual = [r for r in results if r.channel == "manual"]

    lines = [
        f"# 阅藏 v{version} · 发布报告",
        "",
        f"生成时间：{__import__('datetime').datetime.now().isoformat(timespec='seconds')}",
        "",
        "## 一、自动渠道",
        "",
        "| 渠道 | 状态 | 说明 |",
        "| --- | --- | --- |",
    ]
    for r in auto:
        mark = {"done": "✅ 已发布", "skipped": "— 已跳过", "failed": "❌ 失败",
                "gated": "🔒 待资质"}.get(r.status, r.status)
        lines.append(f"| {r.name} | {mark} | {r.detail} |")
    lines += ["", "## 二、人工渠道（材料已备，待上传）", "",
              "| 渠道 | 产物 | 上架指引 |", "| --- | --- | --- |"]
    for r in manual:
        files = "、".join(f"`{os.path.basename(a)}`" for a in artifacts.get(r.id, [])) or "—"
        mark = "🔒 待资质" if r.status == "gated" else "📌 待上传"
        lines.append(f"| {r.name}（{mark}） | {files} | `dist/publish/{r.id}/UPLOAD.md` |")

    lines += ["", "## 三、分级", "",
              "| 分级 | 平台 | 现阶段可发？ | 阻塞 |", "| --- | --- | --- | --- |"]
    for p in platforms_mod.PLATFORMS:
        tier = "**必选**" if p.tier == "required" else "可选"
        can = "可" if p.tier == "required" else "否"
        lines.append(f"| {tier} | {p.name} | {can} | {p.blocked_by or '—'} |")

    lines += ["", "## 四、资质登记", ""]
    listed = 0
    for k, v in gates.items():
        if k.startswith("_"):
            continue
        num = v.get("number") if isinstance(v, dict) else v
        lines.append(f"- `{k}`：{num or '（未登记）'}")
        listed += 1
    if not listed:
        lines.append("- （`docs/publish-gates.json` 尚无登记）")

    lines += ["", "## 五、下一步", "",
              "1. 依各 `UPLOAD.md` 逐店上传（人工渠道）；",
              "2. 上架后回填商店链接与新取得之资质编号于 `docs/publish-gates.json`；",
              "3. 版本更新时复跑本管线（`scripts/publish.py <版本>`），"
              "清单与校验随语料指纹而变。",
              ""]
    with open(md, "w", encoding="utf-8") as fh:
        fh.write("\n".join(lines))

    with open(js, "w", encoding="utf-8") as fh:
        json.dump({
            "version": version,
            "channels": [
                {"id": r.id, "name": r.name, "channel": r.channel,
                 "status": r.status, "detail": r.detail}
                for r in results
            ],
            "artifacts": artifacts,
            "gates": gates,
        }, fh, ensure_ascii=False, indent=2)
    return md, js
