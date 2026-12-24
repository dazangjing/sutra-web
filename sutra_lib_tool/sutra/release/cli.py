"""阅藏 · 一键发布管线（release 模块之命令行实现）。

独立入口为 `scripts/publish.py`（不经 main.py）：

    python3 sutra_lib_tool/scripts/publish.py <版本> [选项]

管线五阶段（`--stage` 可截断）：

1. **preflight（校验）** —— 版本一致、产物齐备、签名有效、语料授权范围、
   版权声明与实际授权相符、上架说明页与免责声明俱在、目标平台之资质闸门齐备。
   有阻断项即止，不往下走。
2. **build（构建）** —— 复用 `scripts/build-dist.mjs`（产物命名规范同之）。
3. **bundle（发行包）** —— 择取产物、计大小与 SHA-256、出 `manifest.json`
   与 `UPLOAD.md`；安卓另可出 AAB。
4. **listing（上架文案）** —— 出中英文之标题、描述、关键词、分类、
   内容分级、数据安全说明、审核备注、免责声明、许可声明。
5. **publish（分发）** —— 自动渠道（GitHub Releases、发布站）实发；
   人工渠道只备材料；末尾出 `report.md` 与 `report.json`。
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys

from . import bundle as bundle_mod
from . import listing as listing_mod
from . import platforms as pf
from . import preflight
from . import publish as publish_mod

STAGES = ("preflight", "build", "bundle", "listing", "publish")


def _read_json(path: str) -> dict:
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, json.JSONDecodeError):
        return {}


def _banner(text: str) -> None:
    print(f"\n── {text} " + "─" * max(0, 58 - len(text)))


def main(argv: list[str] | None = None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    ap = argparse.ArgumentParser(
        prog="publish.py",
        description="阅藏 · 一键发布管线（校验 → 构建 → 发行包 → 上架文案 → 分发）",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=(
            "例：\n"
            "  scripts/publish.py 1.0.0                      # 全平台全流程\n"
            "  scripts/publish.py 1.0.0 --stage preflight    # 只跑校验（不发布）\n"
            "  scripts/publish.py 1.0.0 --platforms github,app-store --dry-run\n"
            "  scripts/publish.py 1.0.0 --aab --no-github    # 出 AAB，不发 GitHub\n"
        ),
    )
    ap.add_argument("version", nargs="?", default=None,
                    help="目标版本（如 1.0.2，不带 v）；**省略则取真源**"
                         "（仓库根之 `version` 文件）")
    ap.add_argument("--platforms", default="all",
                    help="目标平台，逗号分隔，或 all（默认）。"
                         f"已知：{'、'.join(pf.BY_ID)}。"
                         "显式点名之平台不受 --tier 过滤")
    ap.add_argument("--tier", default="required", choices=("required", "optional", "all"),
                    help="取何分级：required（必选：现阶段即可上架，默认）／"
                         "optional（可选：现阶段发不了）／all")
    ap.add_argument("--stage", default="all",
                    help=f"执行至何阶段为止（默认 all）。可选：{'、'.join(STAGES)}")
    ap.add_argument("--scope", default="all", choices=("all", "cn", "global"),
                    help="本轮所面向之市场（仅收窄「两岸三地皆发」之平台）："
                         "all（默认）／cn（大陆）／global（海外）。"
                         "闸门之地域适用性以各平台自身之 region 为准")
    ap.add_argument("--out", default=None, help="输出目录（默认 dist/publish）")
    ap.add_argument("--no-build", action="store_true", help="跳过构建阶段")
    ap.add_argument("--no-github", action="store_true", help="不发布至 GitHub Releases")
    ap.add_argument("--no-site", action="store_true", help="不重新部署发布站")
    ap.add_argument("--aab", action="store_true", help="出安卓 AAB（Google Play 只收 AAB）")
    ap.add_argument("--copy", action="store_true",
                    help="将产物实际复制到输出目录（默认只记路径，免耗磁盘）")
    ap.add_argument("--dry-run", action="store_true", help="只演算，不执行发布动作")
    args = ap.parse_args(argv)

    version = (args.version or "").strip().lstrip("vV")
    if not version:
        # 版本号之唯一真源：仓库根之 `version` 文件
        from .preflight import _root_version  # 单一真源所在之模组

        version = _root_version(preflight.repo_root()) or ""
        if not version:
            print("缺版本真源（仓库根之 `version` 文件）—— 请建之并写入 x.y.z",
                  file=sys.stderr)
            return 2
    if not all(p in "0123456789." for p in version) or version.count(".") != 2:
        print("版本号须为 x.y.z 形式", file=sys.stderr)
        return 2
    if args.stage != "all" and args.stage not in STAGES:
        print(f"未知阶段：{args.stage}（可选：{'、'.join(STAGES)}）", file=sys.stderr)
        return 2

    try:
        tier = None if args.tier == "all" else args.tier
        targets = pf.resolve(args.platforms, tier)
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    if not targets:
        print(f"无平台属分级「{args.tier}」", file=sys.stderr)
        return 2

    root = preflight.repo_root()
    out_dir = args.out or os.path.join(root, "dist", "publish")
    stages = STAGES[: STAGES.index(args.stage) + 1] if args.stage != "all" else list(STAGES)
    gates_state = _read_json(pf.gates_state_path(root))
    publisher = _read_json(pf.publisher_path(root))

    print(f"\n═══ 阅藏 发布管线 v{version} ═══")
    print(f"仓库：{root}")
    print(f"输出：{out_dir}")
    for p in targets:
        mark = "必选" if p.tier == "required" else "可选"
        print(f"  · {mark}　{p.id}：{p.name}"
              + (f"（阻塞：{p.blocked_by}）" if p.blocked_by else ""))
    print(f"阶段：{' → '.join(stages)}")

    # ── 1. 校验 ────────────────────────────────────────────────────────
    _banner("1/5 发布前校验")
    checks, unmet = preflight.run(root, version, targets, args.scope)
    print(preflight.summarize(checks))
    blocking = [c for c in checks if c.blocking]
    if blocking:
        print("\n✗ 有阻断项，未通过 —— 不予发布：")
        for c in blocking:
            print(f"  · {c.title}：{c.detail}")
        print("\n  修正后复跑；或以 --stage 指定较后阶段以跳过（不建议）。")
        return 1
    if unmet:
        print("\n  ⚠ 下列平台因**外部资质未齐**而本轮不予上架（材料仍会备齐）：")
        for pid, gates in unmet.items():
            names = "、".join(g.title for g in gates)
            print(f"    · {pid}：{names}")
        print("    （取得后登记于 docs/publish-gates.json，复跑即通）")
    if "preflight" not in stages:
        print("  （按 --stage 跳过校验）")

    # ── 2. 构建 ────────────────────────────────────────────────────────
    if "build" in stages and not args.no_build:
        _banner("2/5 构建")
        if args.dry_run:
            print("  将执行：node sutra_lib_tool/scripts/build-dist.mjs all")
        else:
            script = os.path.join(root, "sutra_lib_tool", "scripts", "build-dist.mjs")
            res = subprocess.run(["node", script, "all"], cwd=root, text=True)
            if res.returncode != 0:
                print("✗ 构建失败 —— 中止", file=sys.stderr)
                return 1
    else:
        _banner("2/5 构建")
        print("  跳过（--no-build 或阶段未含 build）")

    # ── 3. 发行包 ──────────────────────────────────────────────────────
    _banner("3/5 发行包准备")
    artifacts: dict[str, list[str]] = {}
    for p in targets:
        pdir = os.path.join(out_dir, p.id)
        arts = bundle_mod.find_artifacts(root, version, p)
        if p.id == "google-play" and args.aab and not args.dry_run:
            aab = bundle_mod.build_aab(root, version)
            if aab:
                arts.append(bundle_mod.Artifact(
                    "google-play", aab, os.path.basename(aab),
                    os.path.getsize(aab), bundle_mod.sha256_of(aab)))
            else:
                print(f"  ⚠ {p.id}：AAB 未出（gradle 失败或环境不足）")
        if args.copy and arts:
            os.makedirs(pdir, exist_ok=True)
            import shutil
            for a in arts:
                shutil.copy2(a.path, os.path.join(pdir, a.name))
        bundle_mod.write_manifest(pdir, version, p, arts)
        if p.store:
            bundle_mod.write_upload_guide(pdir, version, p, arts, gates_state, args.scope,
                                          publisher)
            listing_mod.write(pdir, p, version=version)
            bundle_mod.copy_store_assets(root, pdir)
            # 华为 AGC 要求图标分前景／背景两层（各 1024×1024，无圆角、无内间距）
            if p.id == "huawei":
                bundle_mod.write_agc_layered_icons(root, pdir)
        artifacts[p.id] = [a.path for a in arts]
        if arts:
            for a in arts:
                print(f"  ✓ {p.id}：{a.name}（{a.size / 1048576:,.1f} MB）")
        elif not p.artifact_ready:
            print(f"  — {p.id}：产物形态 .{p.ext} 待建管线（本工程暂不产出）")
        elif not p.store:
            print(f"  — {p.id}：无独立产物（分发渠道，由 release.mjs／yuezang-site 同步处置）")
        else:
            print(f"  — {p.id}：本轮无产物")

    # ── 4. 上架文案 ────────────────────────────────────────────────────
    _banner("4/5 上架文案")
    for p in targets:
        if not p.store:
            continue
        pdir = os.path.join(out_dir, p.id)
        print(f"  · {p.id}：listing.zh-CN.md、listing.en.md")

    # ── 5. 分发 ────────────────────────────────────────────────────────
    _banner("5/5 分发")
    results: list[publish_mod.ChannelResult] = []
    if "publish" in stages:
        for p in targets:
            if p.id in unmet:
                gates = "、".join(g.title for g in unmet[p.id])
                results.append(publish_mod.ChannelResult(
                    p.id, p.name, p.channel, "gated",
                    f"外部资质未齐（{gates}）—— 本轮不予上架，材料已备"))
                continue
            if p.channel != "auto":
                results.append(publish_mod.ChannelResult(
                    p.id, p.name, "manual", "manual",
                    f"材料已备（dist/publish/{p.id}/），待人工上传"))
                continue
            if p.id == "github":
                if args.no_github:
                    results.append(publish_mod.ChannelResult(
                        p.id, p.name, "auto", "skipped", "--no-github"))
                else:
                    results.append(publish_mod.publish_github(
                        root, version, dry_run=args.dry_run))
            elif p.id == "site":
                if args.no_site:
                    results.append(publish_mod.ChannelResult(
                        p.id, p.name, "auto", "skipped", "--no-site"))
                else:
                    results.append(publish_mod.publish_site(root, dry_run=args.dry_run))
            else:
                results.append(publish_mod.ChannelResult(
                    p.id, p.name, p.channel, "skipped", "无自动发布动作"))
    else:
        results = [publish_mod.ChannelResult(p.id, p.name, p.channel, "skipped",
                                             "阶段未含 publish")
                   for p in targets]

    for r in results:
        mark = {"done": "✅", "failed": "❌", "skipped": "—", "manual": "📌",
                "gated": "🔒"}.get(r.status, "·")
        print(f"  {mark} {r.name}：{r.detail}")

    md, js = publish_mod.write_report(out_dir, version, results, artifacts, gates_state)
    print(f"\n报告：{os.path.relpath(md, root)}")
    print(f"      {os.path.relpath(js, root)}")

    failed = [r for r in results if r.status == "failed"]
    if failed:
        print(f"\n✗ 有 {len(failed)} 个渠道失败", file=sys.stderr)
        return 1
    print("\n═══ 管线完成 ═══")
    return 0
