#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""阅读版交付前校验：一次跑完三套检查，全通过方为合格。

三套检查（简繁两版皆查）：

  1. 资源链接 —— 两版之 ``assets`` 链接（指向 ``sutra_assets/``）须完好；
     正文之每一处图片引用（``![…](…)``）须能解析到实际文件。
  2. 正文非空 —— 每篇剥离抬头（标题、引用块、目录）后须有正文；
     近空篇（正文内容字数过少）即列明。
     此护栏之由来：Web 站导入器曾以单档体量上限（``--max-bytes``）
     静默略过逾千篇大档（如 T0848），致读者所见正文为空。
  3. 繁简配对 —— 简体版之每篇于繁体版须有其对应档（只报告，
     繁体版自底本重建，少量篇目仅存于简体属预期，不作阻断）。

用法：

    python3 main.py md verify            # 简繁两版
    python3 main.py md verify --quick    # 只查简体（调试用）
"""
from __future__ import annotations

import argparse
import os
import re
import sys

from . import paths

#: 图片引用（Markdown 形态）
IMG_RE = re.compile(r'!\[[^\]]*\]\(([^)\s]+)')

#: 正文近空之判准：剥离抬头、目录与标记后，内容字数少于此值即报。
#: 计**一切**内容字符（含梵文转写、数字、标点），不独 CJK ——
#: 陀罗尼类正文纯为 IAST 罗马转写（如 T0944B），CJK 判准则误报。
#: 取 15 —— 现存最短之真篇为藏外辑之「鸣谢」页（正文 28–32 字）；
#: 而真空档（仅有抬头／目录残留，如孤立之编号行）至多十余字，
#: 此值足以界分二者。
MIN_BODY_CHARS = 15

#: 剥离之标记：图片／链接语法、标题井、引用号、分隔线残留、纯空白
_MARKUP_RE = re.compile(
    r'!\[[^\]]*\]\([^)]*\)'      # 图片
    r'|\[[^\]]*\]\([^)]*\)'      # 链接
    r'|[#>*`~_-]{1,3}\s'          # 标题井／引用号／标记符（后随空白）
    r'|\s+'
)


def _tw_root() -> str:
    """繁体阅读版根：环境变数 → 简体根之同级 ``sutra_md_tw``。"""
    env = os.environ.get("SUTRA_MD_ROOT_TW")
    if env:
        return os.path.abspath(env)
    return os.path.join(os.path.dirname(os.path.abspath(paths.MD_ROOT)), "sutra_md_tw")


def _strip_header(text: str) -> str:
    """剥离抬头：首标题、引用块、分隔线、目录区，返回正文部分。

    目录区之终点为**任意层级**之标题行（``#`` 起首）——
    有之篇正文自卷题（h2/h3）起，无标题结构者（平铺正文）
    则目录后之全部文字皆属正文。
    """
    lines = text.split("\n")
    i, n = 0, len(lines)
    while i < n and not lines[i].startswith("# "):
        i += 1
    i += 1  # 标题行
    while i < n and (lines[i].startswith(">") or lines[i].strip() == ""):
        i += 1
    if i < n and lines[i].strip() in ("## 目录", "## 目錄"):
        # 目录区之终：其后遇分隔线（正文自分隔线后起）或标题（正文自标题起）。
        # 无标题结构之平铺正文（如 T0366），目录后无 ``#`` 行，
        # 故以分隔线为界，否则正文尽被目录吞去而误判近空。
        i += 1
        while i < n:
            s = lines[i].strip()
            if s == "---" or lines[i].startswith("#"):
                if s == "---":
                    i += 1
                break
            i += 1
    return "\n".join(lines[i:])


def _content_len(body: str) -> int:
    """正文之内容字数：剥离标记与空白后之字符总数（含梵文转写）。"""
    plain = _MARKUP_RE.sub("", body)
    return len(plain)


def check_assets_link(root: str, assets: str, problems: list[str]) -> bool:
    """检查阅读版根之 ``assets`` 链接指向资源根。"""
    link = os.path.join(root, "assets")
    if not os.path.lexists(link):
        problems.append(f"资源链接缺失：{link}（应为指向 {os.path.basename(assets)}/ 之链接）")
        return False
    if os.path.islink(link):
        target = os.path.realpath(link)
        if target != os.path.realpath(assets):
            problems.append(f"资源链接指向异常：{link} → {target}（应为 {assets}）")
            return False
        return True
    if os.path.isdir(link) and os.path.realpath(link) == os.path.realpath(assets):
        return True
    problems.append(f"资源链接异常：{link}（非指向 {assets} 之链接或目录）")
    return False


#: 语料库之文档档（README／CHANGELOG）—— 其示例链接按部类目录书写，
#: 非正文引用，不于图片校验之列。
DOC_FILES = ("README.md", "CHANGELOG.md")


def check_images(root: str, label: str, problems: list[str],
                 warn: list[str]) -> int:
    """检查该版之全部图片引用可解析。返回引用总数。"""
    total = 0
    for base, _dirs, files in os.walk(os.path.join(root, "sutra_md")):
        for name in files:
            if not name.endswith(".md") or name in DOC_FILES:
                continue
            f = os.path.join(base, name)
            try:
                text = open(f, encoding="utf-8").read()
            except OSError as e:
                problems.append(f"读取失败：{f}（{e}）")
                continue
            for m in IMG_RE.finditer(text):
                url = m.group(1).strip()
                total += 1
                if url.startswith(("http://", "https://", "asset://", "data:")):
                    continue
                p = os.path.realpath(os.path.join(base, url.split("#")[0]))
                if not os.path.isfile(p):
                    problems.append(
                        f"{label} 图片缺失：{os.path.relpath(f, root)} → {url}")
    return total


def check_body(root: str, label: str, problems: list[str],
               report: list[tuple[str, int, int]]) -> int:
    """检查该版之每篇正文非空。返回篇数。"""
    count = 0
    for base, _dirs, files in os.walk(os.path.join(root, "sutra_md")):
        for name in files:
            if not name.endswith(".md") or name in ("README.md", "CHANGELOG.md"):
                continue
            f = os.path.join(base, name)
            try:
                text = open(f, encoding="utf-8").read()
            except OSError as e:
                problems.append(f"读取失败：{f}（{e}）")
                continue
            count += 1
            n = _content_len(_strip_header(text))
            report.append((os.path.relpath(f, root), n, len(text)))
            if n < MIN_BODY_CHARS:
                problems.append(
                    f"{label} 正文近空：{os.path.relpath(f, root)}"
                    f"（正文内容 {n} 字，全档 {len(text)} 字节）")
    return count


def check_pairing(zh_root: str, tw_root: str, report: list[str]) -> int:
    """报告简体版中于繁体版无对应档者（不阻断）。"""
    def ids(root: str) -> set[str]:
        out = set()
        for base, _dirs, files in os.walk(os.path.join(root, "sutra_md")):
            for name in files:
                if name.endswith(".md") and name not in ("README.md", "CHANGELOG.md"):
                    out.add(os.path.splitext(name)[0].upper())
        return out

    if not os.path.isdir(tw_root):
        report.append(f"繁体版目录不存在：{tw_root}（--quick 时不查配对）")
        return 0
    missing = sorted(ids(zh_root) - ids(tw_root))
    report.append(f"繁简配对：简体 {len(ids(zh_root))} 篇，"
                  f"繁体版缺 {len(missing)} 篇"
                  + (f"（{', '.join(missing[:20])}"
                     f"{'…' if len(missing) > 20 else ''}）") if missing else "（一一相符）")
    return len(missing)


#: 两版之图片引用数比值下限 —— 繁体版低于此值即阻断。
#:
#: 此前繁体版图片引用为 **0**（而简体版有 4,574 处），
#: 而 `check_images` 只遍历 `![…](…)` 语法 —— 繁体正文既无图标记，
#: 故检查形同虚设，校验「通过」而读者只见裂图。
#: 故增此比值下限，使「繁体图片全缺」必被发现。
MIN_TW_IMAGE_RATIO = 0.9


def check_image_ratio(n_zh: int, n_tw: int, problems: list[str]) -> None:
    """检查繁体版之图片引用数与简体版之比值（不低于下限）。"""
    if n_zh == 0:
        return
    ratio = n_tw / n_zh
    if ratio < MIN_TW_IMAGE_RATIO:
        problems.append(
            f"繁体版图片引用过少：{n_tw:,} 处，简体版 {n_zh:,} 处"
            f"（比值 {ratio:.1%}，下限 {MIN_TW_IMAGE_RATIO:.0%}）"
            "—— 繁体正文之图片链接恐未改指"
            "（繁体版曾全无图片：0 处 vs 4,574 处）")


#: 繁简结构配对之标题数容差 —— 差至此数即列入报告（不阻断）。
#:
#: 繁体版之卷级结构曾整体缺失（如 T0001 之 h2：简体 23、繁体 1），
#: 且抬头「卷／品」计数与简体不符 —— 致繁简对照模式无法逐段对齐。
#: 此差异无人拦截，故增此项检查（先只报告）。
STRUCT_DIFF_REPORT_LIMIT = 20


def check_structure_pairing(zh_root: str, tw_root: str, report: list[str]) -> int:
    """
    检查繁简两版之标题结构是否对齐（只报告，不阻断）。

    比对同档号之 `##`／`###` 数与抬头「卷／品」值，
    不符者列入报告 —— 供人工审视（结构差异之成因有二：
    一为繁体底本之原貌（如卷级标题之排印差异），
    二为两版生成路径不同源（前者为主因）。
    """
    def headings(path: str) -> tuple[int, int, str]:
        try:
            text = open(path, encoding="utf-8", errors="replace").read()
        except OSError:
            return (0, 0, "")
        h2 = len(re.findall(r"^## ", text, re.M))
        h3 = len(re.findall(r"^### ", text, re.M))
        m = re.search(r"\*\*卷／品\*\*：(\d+)\s*卷\s*·\s*(\d+)\s*品", text)
        jp = f"{m.group(1)}/{m.group(2)}" if m else ""
        return (h2, h3, jp)

    def index(root: str) -> dict[str, str]:
        out = {}
        for base, _dirs, files in os.walk(os.path.join(root, "sutra_md")):
            for name in files:
                if name.endswith(".md") and name not in DOC_FILES:
                    out[os.path.splitext(name)[0].upper()] = os.path.join(base, name)
        return out

    if not os.path.isdir(tw_root):
        return 0
    zh = index(zh_root)
    tw = index(tw_root)
    diffs: list[str] = []
    for canon, zh_path in zh.items():
        tw_path = tw.get(canon)
        if not tw_path:
            continue
        zh_h2, zh_h3, zh_jp = headings(zh_path)
        tw_h2, tw_h3, tw_jp = headings(tw_path)
        if zh_h2 != tw_h2 or zh_h3 != tw_h3 or (zh_jp and tw_jp and zh_jp != tw_jp):
            diffs.append(
                f"{canon}：h2 {zh_h2}↔{tw_h2}、h3 {zh_h3}↔{tw_h3}"
                + (f"、卷／品 {zh_jp}↔{tw_jp}" if zh_jp and tw_jp and zh_jp != tw_jp else ""))
    if diffs:
        report.append(
            f"繁简结构配对：{len(diffs):,} / {len(zh):,} 篇之标题数不一致"
            "（繁简对照模式无法逐段对齐；成因多为两版生成路径不同源）")
        for d in diffs[:STRUCT_DIFF_REPORT_LIMIT]:
            report.append(f"    {d}")
        if len(diffs) > STRUCT_DIFF_REPORT_LIMIT:
            report.append(f"    … 其余 {len(diffs) - STRUCT_DIFF_REPORT_LIMIT} 篇略")
    else:
        report.append(f"繁简结构配对：{len(zh):,} 篇之标题数皆相符")
    return len(diffs)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(
        prog="main.py md verify",
        description="阅读版交付前校验：资源链接、正文非空、繁简配对。")
    ap.add_argument("--quick", action="store_true", help="只查简体（调试用）")
    args = ap.parse_args(argv)

    zh_root = paths.MD_ROOT
    tw_root = _tw_root()
    assets = paths.ASSETS

    problems: list[str] = []
    report: list[str] = []
    body_report: list[tuple[str, int, int]] = []

    print(f"简体阅读版：{zh_root}")
    print(f"资源根目录：{assets}")
    if args.quick:
        roots = [(zh_root, "简体")]
    else:
        roots = [(zh_root, "简体"), (tw_root, "繁体")]

    img_counts: dict[str, int] = {}
    for root, label in roots:
        if not os.path.isdir(os.path.join(root, "sutra_md")):
            problems.append(f"{label}阅读版不存在：{root}/sutra_md")
            continue
        print(f"\n── {label} ──")
        if not check_assets_link(root, assets, problems):
            print("  资源链接：✗")
        else:
            print("  资源链接：✓")
        n_img = check_images(root, label, problems, report)
        img_counts[label] = n_img
        print(f"  图片引用：{n_img:,} 处")
        n_docs = check_body(root, label, problems, body_report)
        print(f"  篇目：{n_docs:,} 篇")

    if not args.quick:
        check_pairing(zh_root, tw_root, report)
        # 繁体图片比值下限 —— 此前繁体全无图片（0 vs 4,574）而校验通过
        if "简体" in img_counts and "繁体" in img_counts:
            check_image_ratio(img_counts["简体"], img_counts["繁体"], problems)
        # 繁简结构配对（只报告）—— 卷级结构曾整体缺失
        check_structure_pairing(zh_root, tw_root, report)

    for line in report:
        print(line)

    print()
    if problems:
        print(f"✗ 校验未通过：{len(problems)} 项问题")
        for p in problems[:50]:
            print(f"  - {p}")
        if len(problems) > 50:
            print(f"  … 其余 {len(problems) - 50} 项略")
        return 1
    print("✓ 校验通过：资源链接完好、正文非空、引用皆实。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
