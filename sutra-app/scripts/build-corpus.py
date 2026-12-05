#!/usr/bin/env python3
"""
移动端语料构建器
=================

把语料库之 Markdown 打包成移动端可直接装载的静态数据集：

    sutra-app/public/corpus/
        manifest.json      索引：全部篇目的元数据（依简体所建）
        index.bin          倒排索引（二进制 YZJI + delta varint，依简体所建）
        sutra/zh/<id>/head.json + <n>.json   正文分块（简体阅读版）
        sutra/tw/<id>/head.json + <n>.json   正文分块（繁体阅读版，CBETA 底本原貌）
        assets/…          配图（原样复制）

正文以简繁两式分置 `sutra/zh` 与 `sutra/tw` 之下；检索索引与
manifest 恒依简体所建，读者所读之语言由 `SUTRA_DOC_LANG` 定之
（见共享层 `config/sutra.ts`）。

与桌面端之别
------------
索引格式**完全相同**（magic YZJI + delta varint），
故两端之索引可互校，检索行为亦必一致。

唯解析之处不同：桌面端于 Rust 侧，移动端于 WebView 内之 JS
（`src/lib/search.ts` 之 `parseIndex()`）。

**分词与打分之算法必须与桌面端严格一致** —— 故本脚本
复用桌面端之 `build-corpus.py` 解析与分词逻辑（直接 import，
不另写一份），改者只须改一处。

用法：
    python3 sutra-app/scripts/build-corpus.py \
        --out sutra-app/public/corpus
"""

from __future__ import annotations

import argparse
import array
import importlib.util
import json
import re
import shutil
import sys
import time
from pathlib import Path

# ── 复用桌面端之解析与分词逻辑 ─────────────────────────────────────
#
# 移动端与桌面端之分词、段落化、HTML 内联处理皆须一致，
# 故直接引入桌面端脚本，而非另写一份 —— 免得日后两处相左。
_REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(_REPO_ROOT / "packages" / "sutra-shared" / "scripts"))

from copy_assets import copy_assets  # noqa: E402
from corpus_fingerprint import fingerprint_corpus  # noqa: E402
from corpus_paths import (  # noqa: E402
    CORPUS_TW,
    CORPUS_ZH,
    resolve_assets_root,
    resolve_corpus_root,
)


def _load_desktop_corpus():
    """载入桌面端之 build-corpus.py（其文件名为连字符，故以 importlib 取之）。"""
    path = _REPO_ROOT / "sutra-desktop" / "scripts" / "build-corpus.py"
    spec = importlib.util.spec_from_file_location("desktop_build_corpus", path)
    if spec is None or spec.loader is None:
        raise ImportError(f"无法载入 {path}")
    module = importlib.util.module_from_spec(spec)
    sys.modules["desktop_build_corpus"] = module
    spec.loader.exec_module(module)
    return module


bc = _load_desktop_corpus()


def _read_chunks_per_file() -> int:
    """
    取每档 g<k>.json 所含块数 —— **单一真源**：
    共享层 `packages/sutra-shared/src/lib/corpus-constants.ts`。

    为何合并：APK／HAP 为 zip 容器，单档条目上限 65,535；按块分档
    时简繁两版合计逾 12 万条，`assembleDebug` 遂报「Too many zip
    entries」。每 20 块一档后仅约 2.3 万条，且仍保按需取块之设计
    （桌面端为裸目录无此限制，仍按块分档）。

    此前此常数于本脚本与 `sutra-app/src/lib/api.ts` 各存一份，
    「改一处必改另一处」—— 故今自共享层之 TS 常量读之。
    """
    src = (
        _REPO_ROOT
        / "packages"
        / "sutra-shared"
        / "src"
        / "lib"
        / "corpus-constants.ts"
    )
    text = src.read_text(encoding="utf-8")
    m = re.search(r"CHUNKS_PER_FILE\s*=\s*(\d+)", text)
    if not m:
        raise RuntimeError(f"共享层之 CHUNKS_PER_FILE 未见于 {src}")
    return int(m.group(1))


CHUNKS_PER_FILE = _read_chunks_per_file()


def write_index(path: Path, inverted: dict[str, "set[int] | array.array"], min_docs: int) -> dict:
    """
    倒排索引落盘 —— **二进制**（magic YZJI + delta varint）。

    与桌面端同格式、同算法（见共享层 `binary_index.py`），
    故两端之索引可互校，检索行为亦必一致。

    为何用二进制：文本格式（朴素 JSON 337 MB、列式 237 MB）
    于移动端之应用包中不可接受；同一数据之二进制仅 97 MB。

    JS 侧之解析见 `sutra-app/src/lib/search.ts` 之 `parseIndex()`。
    """
    from binary_index import write_binary_index

    return write_binary_index(path, inverted, min_docs)


def _resolve(root: Path, path: str) -> Path:
    """相对路径相对仓库根解析，绝对路径原样返回。"""
    p = Path(path)
    return p if p.is_absolute() else (root / p)


def regroup_chunks(lang_dir: Path) -> int:
    """
    将各篇按块分档之 `<n>.json` 归组为每 `CHUNKS_PER_FILE` 块一档
    之 `g<k>.json`（块数组），并删去原分块档、于 head.json 补记
    `chunksPerFile`。

    仅移动端所需（APK／HAP 之 zip 条目上限，见 CHUNKS_PER_FILE 注）。
    返回归组之篇数。
    """
    count = 0
    for doc_dir in sorted(p for p in lang_dir.iterdir() if p.is_dir()):
        nums = sorted(int(f.stem) for f in doc_dir.glob("*.json") if f.stem.isdigit())
        if not nums:
            continue
        for k, start in enumerate(range(0, len(nums), CHUNKS_PER_FILE)):
            part = nums[start : start + CHUNKS_PER_FILE]
            group = [
                json.loads((doc_dir / f"{n}.json").read_text(encoding="utf-8"))
                for n in part
            ]
            (doc_dir / f"g{k}.json").write_text(
                json.dumps(group, ensure_ascii=False, separators=(",", ":")),
                encoding="utf-8",
            )
            for n in part:
                (doc_dir / f"{n}.json").unlink()
        head_p = doc_dir / "head.json"
        if head_p.is_file():
            head = json.loads(head_p.read_text(encoding="utf-8"))
            head["chunksPerFile"] = CHUNKS_PER_FILE
            head_p.write_text(
                json.dumps(head, ensure_ascii=False, separators=(",", ":")),
                encoding="utf-8",
            )
        count += 1
    return count


def build_from_desktop(
    desktop_dir: Path, out_dir: Path, assets_dir: Path, args
) -> int:
    """
    复用桌面端语料包，产出移动端语料包。

    为何可复用：两端之**正文数据完全相同** —— 同自一份 md 源
    （`sutra_md_zh`／`sutra_md_tw`）、同用一份解析与分词逻辑
    （移动端脚本 import 桌面端模块）、同用一份生僻字表。
    两端之差异仅一处，皆在此处补齐：
      1. **分块归组** —— 移动端每 20 块一档 `g<k>.json`
         （APK／HAP 之 zip 条目上限，见 CHUNKS_PER_FILE 注）。
    （昔另有 `docs-index.json` —— 篇目元数据之简表；其与 manifest 之
      `docs` 完全重复，今检索改由 `api.search` 自 manifest 传入，故废。）

    故此处不重跑解析与索引，只复制、归组、补档 ——
    省去约 39 分钟之重复构建（实测）。

    **校验**：桌面端产物须与当前语料源相符（比**内容指纹**，非 mtime），
    否则复用即产出陈旧语料 —— 故不符则报错退出，
    宁构建失败，勿静默产出旧包。
    """
    started = time.time()

    manifest_src = desktop_dir / "manifest.json"
    index_src = desktop_dir / "index.bin"
    if not manifest_src.is_file() or not index_src.is_file():
        print(
            f"错误：桌面端语料包不完整（缺 manifest.json 或 index.bin）：{desktop_dir}",
            file=sys.stderr,
        )
        return 1

    # ── 新鲜度校验：桌面端产物须与语料源相符 ──────────────────
    #
    # 旧法以 mtime 判之（遍历语料源求最新 md 之时间戳，与 manifest 之
    # 时间戳相较）—— 然 mtime 非内容之真相：重新 checkout／复制即改之
    # 而内容不变，遂误判为「已陈旧」，拒绝复用（迫使重跑全量构建）。
    #
    # 故改以**内容指纹**：桌面端 manifest 所记之 `sourceFingerprint`
    # 与当前语料源之指纹相较 —— 不符则桌面端包陈旧，不可复用。
    # 指纹算法居共享层 `corpus_fingerprint.py`（单一真源）。
    zh_root = _resolve(_REPO_ROOT, args.sutra)
    tw_root = _resolve(_REPO_ROOT, args.sutra_tw)

    manifest_data = json.loads(manifest_src.read_text(encoding="utf-8"))
    recorded_fp = manifest_data.get("sourceFingerprint")
    current_fp = fingerprint_corpus(zh_root, tw_root)

    if not recorded_fp:
        print(
            "错误：桌面端语料包之 manifest 无源指纹（旧版产物）—— 不可复用。\n"
            f"  桌面端产物：{manifest_src}\n"
            "  请先构建桌面端语料包（build-dist.mjs corpus），再复用之。",
            file=sys.stderr,
        )
        return 1
    if recorded_fp != current_fp:
        print(
            "错误：桌面端语料包已陈旧（源内容已变，指纹不符）—— 不可复用。\n"
            f"  桌面端产物：{manifest_src}\n"
            f"  指纹：{recorded_fp} → {current_fp}\n"
            "  请先构建桌面端语料包（build-dist.mjs corpus），再复用之。",
            file=sys.stderr,
        )
        return 1

    # 解析逻辑之输入（脚本与生僻字表）—— 一改则桌面端包虽内容相符
    # 亦须重建，故此处仍校其 mtime（脚本变动本不频繁）。
    #
    # **只校桌面端自身之输入**（桌面端脚本与生僻字表）——
    # 移动端脚本（`sutra-app/scripts/build-corpus.py`）所主者
    # **归组与 docs-index**（派生之步骤），与桌面端包之产出无关；
    # 校之则改一次移动端脚本即迫使重建桌面端全量语料
    # （16–20 分钟）—— 徒劳，故不校。
    built_at = manifest_src.stat().st_mtime
    for p in (
        _REPO_ROOT / "sutra-desktop" / "scripts" / "build-corpus.py",
        _resolve(_REPO_ROOT, args.gaiji),
    ):
        if p.is_file() and p.stat().st_mtime > built_at:
            print(
                "错误：桌面端语料包之解析逻辑已变（构建脚本或生僻字表更新）—— 不可复用。\n"
                f"  桌面端产物：{manifest_src}\n"
                "  请先构建桌面端语料包（build-dist.mjs corpus），再复用之。",
                file=sys.stderr,
            )
            return 1

    print(f"复用桌面端语料包：{desktop_dir}（源指纹 {current_fp} 相符）")

    # ── 复制语料包（正文、资源、索引）─────────────────────────
    if out_dir.exists():
        shutil.rmtree(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    # 正文：简繁两式
    src_sutra = desktop_dir / "sutra"
    if not src_sutra.is_dir():
        print(f"错误：桌面端语料包缺正文目录 {src_sutra}", file=sys.stderr)
        return 1
    print("复制正文（简繁两式）…")
    shutil.copytree(src_sutra, out_dir / "sutra")

    # 索引：两端字节完全一致（同一格式、同一算法），直接复制
    print("复制倒排索引（index.bin，两端字节一致）…")
    shutil.copy2(index_src, out_dir / "index.bin")

    # 资源：桌面端已按「正文所引 + 生僻字字形图」复制过，直接复用
    src_assets = desktop_dir / "assets"
    if src_assets.is_dir():
        print("复制资源…")
        shutil.copytree(src_assets, out_dir / "assets")

    # manifest：桌面端之 manifest 即移动端之 manifest（字段同构）
    shutil.copy2(manifest_src, out_dir / "manifest.json")

    # ── 归组（zip 条目上限之故，仅移动端）──────────────────────
    print(f"归组分块文件（g<k>.json，每档 {CHUNKS_PER_FILE} 块）…")
    zh_dir = out_dir / "sutra" / "zh"
    tw_dir = out_dir / "sutra" / "tw"
    n_zh = regroup_chunks(zh_dir)
    n_tw = regroup_chunks(tw_dir)
    print(f"归组完成：简体 {n_zh:,} 篇 / 繁体 {n_tw:,} 篇")

    # ── docs-index.json 已废 ───────────────────────────────────
    # 昔者另出「篇目元数据之简表」，供检索索引按下标引用。今检索
    # （`src/lib/search.ts`）改由 `api.search` 自 `manifest.json` 之
    # `docs` 传入 —— 二者**完全重复**（各 1.8 MB、同样 4,849 篇、
    # 同样 18 字段），故不再产出：语料包省 1.8 MB，运行时省一次解析。
    # 见 `src/lib/api.ts` 之 `search` 与 `src/lib/search.ts` 之 `searchIndex`。
    manifest = json.loads((out_dir / "manifest.json").read_text(encoding="utf-8"))
    entries = manifest.get("docs", [])

    # **manifest 之 mtime 置为此刻** —— `shutil.copy2` 保留源文件之
    # mtime，故移动端 manifest 之时间戳原为**桌面端**构建之时；
    # 打包时以之与移动端脚本之 mtime 相较以判「归组逻辑是否已变」，
    # 遂致移动端脚本一改即每次皆重新派生（纵语料内容未变）。
    # 置为此刻，则移动端 manifest 之时间戳即「移动端包之构建时刻」，
    # 判之方准。
    (out_dir / "manifest.json").touch()

    size = sum(f.stat().st_size for f in out_dir.rglob("*") if f.is_file())
    print(
        f"完成（复用桌面端）：{len(entries):,} 篇 / {size / 1024 / 1024:.1f} MB / "
        f"用时 {time.time() - started:.1f}s"
    )
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description="构建移动端语料包")
    ap.add_argument(
        "--sutra",
        default=str(resolve_corpus_root(CORPUS_ZH) / "sutra_md"),
        help="简体 Markdown 语料目录（默认共享层所定之 sutra_md_zh/sutra_md/）",
    )
    ap.add_argument(
        "--sutra-tw",
        default=str(resolve_corpus_root(CORPUS_TW) / "sutra_md"),
        help="繁体 Markdown 语料目录（默认共享层所定之 sutra_md_tw/sutra_md/）",
    )
    ap.add_argument("--no-tw", action="store_true", help="不构建繁体正文（调试用）")
    ap.add_argument(
        "--assets",
        default=str(resolve_assets_root()),
        help="资源目录（默认共享层所定之 sutra_assets/）",
    )
    ap.add_argument(
        "--out",
        default="sutra-app/public/corpus",
        help="输出目录（相对仓库根）",
    )
    ap.add_argument(
        "--gaiji",
        default="sutra-desktop/src/data/gaiji.json",
        help="生僻字对照表（字符 → 字形图相对路径）",
    )
    ap.add_argument("--no-assets", action="store_true", help="不复制资源（调试用）")
    ap.add_argument(
        "--min-docs",
        type=int,
        default=2,
        help="词条最少命中篇数；标识类词网开一面",
    )
    ap.add_argument(
        "--from-desktop",
        metavar="桌面端语料包目录",
        default=None,
        help=(
            "复用桌面端语料包（不再重跑解析与索引）—— "
            "自其复制正文、资源与 index.bin，再做移动端特有之归组。"
            "两端正文数据完全相同（同一份 md 源、同一份脚本），"
            "故此路径省去约 39 分钟之重复构建。"
        ),
    )
    args = ap.parse_args()

    root = _REPO_ROOT
    sutra_dir = _resolve(root, args.sutra)
    assets_dir = _resolve(root, args.assets)
    out_dir = _resolve(root, args.out)
    gaiji_path = _resolve(root, args.gaiji)

    # ── 复用桌面端语料包（--from-desktop）──────────────────────
    if args.from_desktop:
        return build_from_desktop(
            _resolve(root, args.from_desktop), out_dir, assets_dir, args
        )

    if not sutra_dir.is_dir():
        print(f"错误：找不到简体语料目录 {sutra_dir}", file=sys.stderr)
        return 1

    # 简繁两式缺一不可（发布契约）—— 校验先于输出目录之清除，
    # 以免校验失败反把既有语料包删去。
    tw_sutra_dir = None
    if not args.no_tw:
        tw_sutra_dir = _resolve(root, args.sutra_tw)
        if not tw_sutra_dir.is_dir():
            print(
                f"错误：找不到繁体语料目录 {tw_sutra_dir} —— 构建须导入简繁两式"
                f"（sutra_md_zh 与 sutra_md_tw）；仅调试可加 --no-tw 仅构建简体。",
                file=sys.stderr,
            )
            return 1

    # 生僻字对照表（与桌面端同表，故字形图一致）
    bc.load_gaiji(gaiji_path)

    # 正文以简繁两式分置：`sutra/zh` 与 `sutra/tw`
    sutra_root = out_dir / "sutra"
    zh_dir = sutra_root / "zh"
    if out_dir.exists():
        shutil.rmtree(out_dir)
    zh_dir.mkdir(parents=True, exist_ok=True)

    md_files = sorted(p for p in sutra_dir.rglob("*.md") if p.is_file())
    print(f"扫描简体语料：{len(md_files):,} 档")

    sutra_index = bc.load_sutra_index(sutra_dir)
    # 与桌面端同法：array('H') 紧凑存倒排索引（见桌面端 build-corpus.py 之注）
    inverted: dict[str, "array.array"] = {}
    entries: list[dict] = []
    copied = 0
    used_assets: set[str] = set()
    started = time.time()

    # 繁体语料（CBETA 底本原貌）—— 与简体并置同包；
    # 检索索引与 manifest 不依之而建（简繁两版篇目集略有出入）
    tw_dir = sutra_root / "tw"
    tw_files: list[Path] = []
    tw_index: dict = {}
    if not args.no_tw:
        tw_files = sorted(p for p in tw_sutra_dir.rglob("*.md") if p.is_file())
        tw_index = bc.load_sutra_index(tw_sutra_dir)
        print(f"扫描繁体语料：{len(tw_files):,} 档")
    else:
        print("跳过繁体正文（--no-tw）")

    for i, path in enumerate(md_files):
        doc, plain, n_paras, n_chunks = bc.build_doc(path, sutra_index, zh_dir, used_assets, i)
        entries.append(
            {
                "id": doc["id"],
                "title": doc["title"],
                "titleTrad": doc["titleTrad"],
                "byline": doc["byline"],
                "bylineLabel": doc["bylineLabel"],
                "dynasty": doc["dynasty"],
                "division": doc["division"],
                "canon": doc["canon"],
                "canonName": doc["canonName"],
                "juanCount": doc["juanCount"],
                "textLength": doc["textLength"],
                "imageCount": doc["imageCount"],
                "summary": doc["summary"],
                "tags": doc["tags"],
                "order": doc["order"],
                "guide": doc["guide"],
                "paragraphCount": n_paras,
                "chunkCount": n_chunks,
            }
        )

        # 索引取题名 + 提要 + 正文（正文权重低但需可搜）
        hay = (
            f"{doc['title']} {doc['titleTrad']} {doc['byline']} "
            f"{doc['canon']} {doc['division']} {doc['summary']} {plain}"
        )
        for tok in set(bc.tokenize(hay)):  # 篇内去重：一词一篇仅记一次
            arr = inverted.get(tok)
            if arr is None:
                inverted[tok] = array.array("H", (i,))
            else:
                arr.append(i)

        if (i + 1) % 500 == 0:
            print(f"  … {i + 1}/{len(md_files)}")

    # ── 繁体正文（与简体并置；不入索引、不入 manifest）──────────
    for i, path in enumerate(tw_files):
        bc.build_doc(path, tw_index, tw_dir, used_assets, i)
        if (i + 1) % 500 == 0:
            print(f"  繁体 … {i + 1}/{len(tw_files)}")

    # ── 归组（zip 条目上限之故，仅移动端）──────────────────────
    print("归组分块文件（g<k>.json，每档 20 块）…")
    n_zh = regroup_chunks(zh_dir)
    n_tw = regroup_chunks(tw_dir)
    print(f"归组完成：简体 {n_zh:,} 篇 / 繁体 {n_tw:,} 篇")

    # ── 倒排索引（JSON）────────────────────────────────────────
    print("建倒排索引（二进制 YZJI）…")
    stats = write_index(out_dir / "index.bin", inverted, args.min_docs)
    print(f"索引：{stats['terms']:,} 词条 / {stats['postings']:,} 倒排项 / {stats['bytes'] / 1024 / 1024:.1f} MB")

    # 篇目元数据之简表（docs-index.json）已废 —— 检索改由 `api.search`
    # 自 `manifest.json` 之 `docs` 传入（见 `src/lib/search.ts`）。
    # 二者完全重复，故不再产出，省 1.8 MB。

    # ── 复制资源 ─────────────────────────────────────────────
    if not args.no_assets and assets_dir.is_dir():
        dest_assets = out_dir / "assets"
        used_assets |= {rel for rel in bc.GAIJI.values() if (assets_dir / rel).is_file()}
        # 复制与护栏经共享层 `copy_assets.py`（两端同一实现、同一护栏）
        # —— 此前移动端「缺档静默跳过」，致可能整体裂图而构建仍绿，
        #    此坑已踩，故今与桌面端同：缺档即构建失败。
        copied, missing_assets = copy_assets(assets_dir, dest_assets, used_assets)
        print(f"资源：{copied:,} / {len(used_assets):,} 个已复制")
        if missing_assets:
            return 1
    else:
        print("跳过资源复制（--no-assets）")

    # ── manifest ─────────────────────────────────────────────
    #
    # `sourceFingerprint`：语料源（简繁两式之 md）之内容指纹。
    # 打包时据此判新鲜度（内容未变则复用，不重跑语料构建）。
    # 算法居共享层 `corpus_fingerprint.py`（单一真源）。
    # `--from-desktop` 路径则直接沿用桌面端之 manifest（其已含指纹）。
    source_fingerprint = fingerprint_corpus(sutra_dir, tw_sutra_dir)

    manifest = {
        "version": 1,
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%S"),
        "sourceFingerprint": source_fingerprint,
        "docCount": len(entries),
        "assetCount": copied,
        "totalChars": sum(e["textLength"] for e in entries),
        "totalJuan": sum(e["juanCount"] for e in entries),
        "docs": entries,
    }
    (out_dir / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )

    size = sum(f.stat().st_size for f in out_dir.rglob("*") if f.is_file())
    print(f"完成：{len(entries):,} 篇 / {size / 1024 / 1024:.1f} MB / 用时 {time.time() - started:.1f}s")
    return 0


if __name__ == "__main__":
    sys.exit(main())
