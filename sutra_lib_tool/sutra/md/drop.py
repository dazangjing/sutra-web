#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""自阅读版中**删除指定藏经**之全部档案，并同步其索引。

**缘由** —— CBETA 之「类别 B」四部（印顺法师佛学著作集 `Y`、吕澂佛学
著作集 `LC`、太虚大师全书 `TX`、演培法师全集 `YP`）**不适用** CBETA 之
CC BY-NC-SA 条款，权利各归其著作权人，故阅藏不收录之。

**判定以「藏经栏」为权威** —— 每档抬头之 `**藏经**`（繁体作 `**藏經**`）
栏载其所属藏经名；档号前缀与之**交叉验证**（二者相左即报错，
不擅断）。

**一并更新索引** —— 根 `index.json` 之 `directories[].works[]` 载各档
著录，删档后须移除对应条目并重算 `work_count`／`file_count`／
`total_works`／`total_files`。

**引用之清理不在此** —— 专题档（`sutra_subject/recipe/`）与专题附录
（`sutra/md/subjects.py`）中之链接，须另行处理（本工具列出待清理者）。

用法::

    python3 main.py md drop --canon Y,LC,TX,YP --dry-run   # 只演算
    python3 main.py md drop --canon Y,LC,TX,YP             # 实删
"""

from __future__ import annotations

import argparse
import json
import os
import pathlib
import re
import sys

#: 藏经名（简体／繁体）→ 藏经代码
#: ⚠ **繁简各用己名** —— 繁体版之抬头作「藏經」，且藏经名亦为繁体
#: （如「印順法師佛學著作集」）。此坑已踩：只匹配简体名者，
#: 繁体全库 0 篇命中。
CANON_NAMES = {
    "印顺法师佛学著作集": "Y",
    "印順法師佛學著作集": "Y",
    "吕澂佛学著作集": "LC",
    "呂澂佛學著作集": "LC",
    "太虚大师全书": "TX",
    "太虛大師全書": "TX",
    "演培法师全集": "YP",
    "演培法師全集": "YP",
}

#: 抬头之藏经栏（「藏经」／「藏經」皆可）
HEAD_CANON_RE = re.compile(r"\*\*藏[经經]\*\*[：:]\s*([^（\n]+)")

#: 档号前缀（校验用）—— 变体档之编号为「字母＋三位数」（如 `TXa001`）
ID_PREFIX_RE = re.compile(r"^([A-Z]+)")


def _md_roots() -> list[tuple[str, pathlib.Path]]:
    """取简繁两版之阅读版根（`sutra_md/`）。

    繁体根亦经共享层之单一真源定位（`resolve_corpus_root("sutra_md_tw")`），
    故环境变数 `SUTRA_MD_ROOT_TW` 覆写有效。
    """
    from sutra.common import resolve_corpus_root
    from sutra.md.paths import MD_OUT

    roots = []
    for label, base in (
        ("简体", MD_OUT),
        ("繁体", os.path.join(resolve_corpus_root("sutra_md_tw"), "sutra_md")),
    ):
        p = pathlib.Path(base)
        if p.is_dir():
            roots.append((label, p))
    return roots


def _canon_of(head: str) -> str | None:
    """自抬头取藏经代码（简繁皆可）。"""
    m = HEAD_CANON_RE.search(head)
    if not m:
        return None
    name = m.group(1).strip()
    for canon_name, code in CANON_NAMES.items():
        if name == canon_name or canon_name in name:
            return code
    return None


def _indexed_ids(root: pathlib.Path) -> set[str]:
    """取根 `index.json` 所载之档号。"""
    idx_path = root / "index.json"
    if not idx_path.is_file():
        return set()
    try:
        with open(idx_path, encoding="utf-8") as fh:
            idx = json.load(fh)
    except (OSError, json.JSONDecodeError):
        return set()
    ids = set()
    for d in idx.get("directories", []):
        for w in d.get("works", []):
            iid = w.get("item_id")
            if iid:
                ids.add(iid)
    return ids


def scan(root: pathlib.Path, codes: set[str]) -> tuple[list[str], list[str]]:
    """扫出属指定藏经之档号；返回（命中者, 档号前缀相左者）。

    **兼察「索引载有而档已不存在」者** —— 如此本工具可**幂等重跑**
    （前次已删档而索引未及更新者，本次补之）。
    """
    hits: list[str] = []
    mismatch: list[str] = []
    for dirpath, _dirs, files in os.walk(root):
        for fn in files:
            if not fn.endswith(".md"):
                continue
            item_id = fn[:-3]
            path = os.path.join(dirpath, fn)
            try:
                with open(path, encoding="utf-8") as fh:
                    head = fh.read(2000)
            except OSError:
                continue
            code = _canon_of(head)
            if code is None:
                continue
            if code not in codes:
                continue
            # 交叉验证：档号前缀应与藏经代码相合
            m = ID_PREFIX_RE.match(item_id)
            prefix = m.group(1) if m else ""
            if prefix != code:
                mismatch.append(f"{item_id}（藏经栏作 {code}，档号前缀作 {prefix}）")
                continue
            hits.append(item_id)

    # 索引载有而档已不存在者 —— 前次删除遗留（幂等重跑）
    present = set(hits)
    for item_id in sorted(_indexed_ids(root)):
        if item_id in present:
            continue
        if not list(root.rglob(f"{item_id}.md")):
            hits.append(item_id)
    return sorted(set(hits)), sorted(mismatch)


#: 专题档中之典籍链接（`[题名](../../sutra_md_zh/sutra_md/<部类>/<档号>.md)`）
RECIPE_LINK_RE = re.compile(
    r"^.*?\]\((?P<path>\.\.?/[^)]*?/(?P<id>[A-Za-z]+\d+[a-z]?)\.md)\).*$")


def clean_recipe(recipe_dir: pathlib.Path, corpus_roots: list[pathlib.Path],
                 dry_run: bool = False) -> tuple[int, list[str]]:
    """自专题档中移除**指向不存在之档**的链接行。

    专题档之篇目以**档号**为准（`sutra_subject/recipe/` → `albums.ts`），
    故档删除后其链接须一并清理 —— 否则专辑指向不存在的档。

    **判定以「链接目标是否存在」为据**（非「已知被删集合」）——
    如此本工具可**幂等重跑**，且能顺带清理历史遗留之失效链接。
    """
    n = 0
    touched: list[str] = []
    if not recipe_dir.is_dir():
        return 0, touched

    def _exists(path_part: str) -> bool:
        """链接目标是否存在（相对专题档之所在处解之）。"""
        cand = (recipe_dir / path_part).resolve()
        if cand.is_file():
            return True
        # 链接多以 `../../sutra_md_zh/...` 相对仓库根书写，故亦试之
        alt = (recipe_dir.parent.parent / path_part).resolve()
        return alt.is_file()

    for md in sorted(recipe_dir.glob("*.md")):
        lines = md.read_text(encoding="utf-8").splitlines(keepends=True)
        keep = []
        removed_here = 0
        for line in lines:
            m = RECIPE_LINK_RE.match(line)
            if m and not _exists(m.group("path")):
                removed_here += 1
                continue
            keep.append(line)
        if not removed_here:
            continue
        n += removed_here
        touched.append(f"{md.name}（{removed_here} 行）")
        if not dry_run:
            md.write_text("".join(keep), encoding="utf-8")
    return n, touched


def update_index(root: pathlib.Path, removed: set[str]) -> tuple[int, int]:
    """自根 `index.json` 移除被删之著录并重算计数；返回（移除条数, 原总数）。"""
    idx_path = root / "index.json"
    if not idx_path.is_file():
        return 0, 0
    with open(idx_path, encoding="utf-8") as fh:
        idx = json.load(fh)
    n = 0
    for d in idx.get("directories", []):
        works = d.get("works", [])
        keep = [w for w in works if w.get("item_id") not in removed]
        n += len(works) - len(keep)
        d["works"] = keep
        d["work_count"] = len(keep)
        # ⚠ **两版之 `files` 形态不同** —— 简体为**数量**（int，如 23），
        #   繁体为**文件清单**（list，如 ['A1505.txt']）。故分别取之。
        d["file_count"] = sum(
            (len(f) if isinstance(f, list) else int(f or 0))
            for f in (w.get("files", 0) for w in keep)
        )
    idx["total_works"] = sum(int(d.get("work_count", 0)) for d in idx.get("directories", []))
    idx["total_files"] = sum(int(d.get("file_count", 0)) for d in idx.get("directories", []))
    with open(idx_path, "w", encoding="utf-8") as fh:
        json.dump(idx, fh, ensure_ascii=False, indent=2)
        fh.write("\n")
    return n, len(removed)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(
        prog="main.py md drop",
        description="删除指定藏经之全部档案，并同步索引。")
    ap.add_argument("--canon", required=True,
                    help="藏经代码，逗号分隔（如 Y,LC,TX,YP）")
    ap.add_argument("--dry-run", action="store_true", help="只演算不写盘")
    args = ap.parse_args(argv)

    codes = {c.strip().upper() for c in args.canon.split(",") if c.strip()}
    if not codes:
        print("✗ 未给藏经代码", file=sys.stderr)
        return 2

    roots = _md_roots()
    if not roots:
        print("✗ 未找到阅读版根（sutra_md/）", file=sys.stderr)
        return 1

    # `hits` 者皆待清理之档号；`files` 仅记**实际存在**之档
    # （幂等重跑时文件已删而索引未清，故二者须分列）
    hits_by_label: dict[str, list[str]] = {}
    files: list[tuple[str, pathlib.Path, str]] = []
    for label, root in roots:
        hits, mismatch = scan(root, codes)
        if mismatch:
            print(f"✗ {label}：档号前缀与藏经栏相左者 {len(mismatch)} 处 —— 不擅断：",
                  file=sys.stderr)
            for x in mismatch:
                print(f"    {x}", file=sys.stderr)
            return 1
        hits_by_label[label] = hits
        for item_id in hits:
            for f in root.rglob(f"{item_id}.md"):
                files.append((label, f, item_id))
        print(f"▸ {label}：属 {', '.join(sorted(codes))} 者 {len(hits)} 篇"
              f"（其中档文件尚存者 {sum(1 for _l, _f, i in files if i in set(hits) and _l == label)} 篇）")

    if not any(hits_by_label.values()):
        print("· 无可删之档")
        # 仍清理专题档中之失效链接（幂等重跑时亦然）
        from sutra.md.paths import RECIPE

        n_lines, touched = clean_recipe(pathlib.Path(RECIPE),
                                         [r for _l, r in roots])
        if touched:
            print(f"✓ 专题档移除 {n_lines} 行指向不存在之档的链接：")
            for x in touched:
                print(f"    {x}")
        return 0

    # ── 引用之清理（列出，不擅改）──────────────────────────────
    from sutra.md.paths import MD_ROOT

    removed_ids = {i for v in hits_by_label.values() for i in v}
    repo_root = pathlib.Path(MD_ROOT).parent
    recipe_dir = repo_root / "sutra_subject" / "recipe"
    if recipe_dir.is_dir():
        stale = []
        for md in sorted(recipe_dir.glob("*.md")):
            text = md.read_text(encoding="utf-8")
            for item_id in sorted(removed_ids):
                if f"/{item_id}.md" in text or f"({item_id})" in text:
                    stale.append(f"{md.name} → {item_id}")
        if stale:
            print(f"\n⚠ 专题档中尚有指向被删档之链接（须另行清理）：")
            for x in stale:
                print(f"    {x}")

    if args.dry_run:
        print(f"\n演算完毕：将删 {len(files)} 个档、清索引 "
              f"{sum(len(v) for v in hits_by_label.values())} 条（未写盘）")
        return 0

    # ── 实删 ────────────────────────────────────────────────────
    for _label, path, _item_id in files:
        os.remove(path)
    print(f"\n✓ 已删 {len(files)} 个档"
          + ("" if len(files) else "（文件已删 —— 幂等重跑）"))

    # ── 同步索引 ────────────────────────────────────────────────
    for label, root in roots:
        ids = set(hits_by_label.get(label, []))
        if not ids:
            continue
        n, total = update_index(root, ids)
        print(f"✓ {label}：索引移除 {n} 条著录（涉 {total} 篇）")

    # ── 清理专题档中之链接 ──────────────────────────────────────
    from sutra.md.paths import RECIPE

    n_lines, touched = clean_recipe(pathlib.Path(RECIPE), [r for _l, r in roots])
    if touched:
        print(f"✓ 专题档移除 {n_lines} 行指向被删档之链接：")
        for x in touched:
            print(f"    {x}")

    print(f"\n尚须另行处理者：")
    print("  · 专题档（sutra_subject/recipe/）中之链接 —— 删后须重跑 "
          "`build-albums.py`")
    print("  · 专题附录（sutra/md/subjects.py）之「已收者」清单")
    print("  · 重建两端语料包（build-dist.mjs corpus）")
    return 0
