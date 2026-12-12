#!/usr/bin/env python3
"""
语料库之**内容指纹**（简繁两式共用之单一真源）。

打包时须校语料包之新鲜度。旧法以 **mtime**（最新 md 之时间戳
与 manifest 之时间戳相较）判之，然 mtime 非内容之真相：

* 重新 checkout、复制、解压、备份还原，皆可改 mtime 而内容不变
  —— 遂误判为「已变更」，白白重跑语料构建（两端各约 16–20 分钟）；
* 反之，工具链改写文件而保留 mtime 者，亦会误判为「未变更」
  （罕见，然不可不防）。

故改以**内容指纹**：对语料库之全部 `*.md` 取 SHA-256，
以其**相对路径 + 文件内容**一并纳入摘要，得一十六进制串。
内容不变则指纹必不变（纵 mtime 已变）；内容变则指纹必变。

指纹之构成
----------

    fingerprint = SHA256(
        对每个 `*.md`（按相对路径排序）：
            相对路径（UTF-8） + b"\\0" + 文件内容（SHA-256 之原像）
        + 对 `index.json`（若存）：
            b"index.json\\0" + 文件内容
    )

* **相对路径**入摘要 —— 文件改名亦视为内容之变；
* **路径排序**（而非目录遍历序）—— 遍历序随文件系统而异，
  排序则指纹跨机器、跨文件系统恒同（可与 CI 互校）；
* **排除** `.DS_Store` 等噪声（macOS 会在语料目录内散落之）；
* **纳入 `index.json`** —— 繁体题名之唯一来源即此档
  （`sutra_md/index.json`；`build-corpus.py` 之 `load_sutra_index` 读之），
  旧法只哈希 `*.md`，故索引一改而语料包不重建 ——
  繁体题名遂滞留于旧值。今纳入之，索引变则指纹变。

**指纹之粒度**：整库一指纹（而非逐篇）—— 打包时只需一「是/否」之判，
逐篇指纹徒增体积（4,745 篇之路径与摘要之清单约数百 KB），
而重建语料本就是全量动作，无须逐篇复用。

用法
----

    from corpus_fingerprint import fingerprint_corpus

    fp = fingerprint_corpus(zh_root)        # 单式
    fp = fingerprint_corpus(zh_root, tw_root)  # 简繁两式（合算）

亦可作命令行，取其指纹值：

    python3 corpus_fingerprint.py <简体根> [繁体根]

**为何用 SHA-256 而非 MD5**：此处只须**侦测内容是否变更**，
不涉安全（指纹不用于防篡改之完整性校验，且不被信任边界跨越）；
然**速度之实测结论已倒置** —— 本机（Apple Silicon，有 SHA-NI 硬件加速）
实测吞吐：MD5 625 MB/s、SHA-256 **2889 MB/s**（快 4.6 倍），
故旧注释「MD5 快约 2–3 倍」不实（彼乃无 SHA-NI 之机之况）。
语料达 1.5 GB，秒级之差可观；今取 SHA-256。
⚠ **算法一改，旧 manifest 所记之指纹即失效** —— 故须重建一次语料包
（manifest 之 `sourceFingerprintAlgo` 记其所据之算法，以便辨识）。
"""

from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path

#: 语料目录内当排除之噪声文件（macOS 之 Finder 与编辑器所留）
EXCLUDE_NAMES = frozenset({".DS_Store", "Thumbs.db", "desktop.ini"})

#: 读取文件之块大小（1 MB）—— 逐块读，内存恒定
CHUNK = 1 << 20

#: 索引档之相对路径 —— 纳入摘要（繁体题名之唯一来源，见文件头之注）
INDEX_NAME = "index.json"

#: 指纹算法之名（记于 manifest 之 `sourceFingerprintAlgo`）
FINGERPRINT_ALGO = "sha256"


def _iter_md_files(root: Path) -> list[Path]:
    """列出 `root` 下之全部 `*.md`（相对路径排序，排除噪声文件）。"""
    out: list[Path] = []
    for p in root.rglob("*.md"):
        if p.name in EXCLUDE_NAMES:
            continue
        if not p.is_file():
            continue
        out.append(p)
    # 按相对路径排序 —— 遍历序随文件系统而异，排序则指纹跨机器恒同
    out.sort(key=lambda p: str(p.relative_to(root)))
    return out


def _hash_file(digest: "hashlib._Hash", path: Path) -> None:
    """将一文件之内容纳入 `digest`。"""
    with path.open("rb") as f:
        while True:
            block = f.read(CHUNK)
            if not block:
                break
            digest.update(block)


def _hash_dir(root: Path, digest: "hashlib._Hash") -> int:
    """将 `root` 下之全部 md 纳入 `digest`，返回文件数。"""
    if not root.is_dir():
        return 0
    count = 0
    for p in _iter_md_files(root):
        rel = str(p.relative_to(root)).encode("utf-8")
        digest.update(rel)
        digest.update(b"\0")
        _hash_file(digest, p)
        count += 1
    # `index.json` 亦入摘要 —— 繁体题名之源（见文件头之注）
    idx = root / INDEX_NAME
    if idx.is_file():
        digest.update(INDEX_NAME.encode("utf-8"))
        digest.update(b"\0")
        _hash_file(digest, idx)
    return count


def fingerprint_corpus(*roots: Path | str | None) -> str:
    """
    计算语料库之内容指纹。

    参数：
        roots: 一个或多个语料根（简体、繁体）。多个者依**给定之序**
            合算 —— 故调用方须恒以同一序传入（如先简后繁）。
            `None` 者跳过（如 `--no-tw` 调试之情形）。

    返回：
        十六进制之 SHA-256 摘要（**64** 字符；旧版之 MD5 为 32）。
    """
    digest = hashlib.sha256()
    for r in roots:
        if r is None:
            continue
        root = Path(r)
        # 根目录之路径亦入摘要 —— 两库同名而内容不同者，指纹须异
        digest.update(str(root.name).encode("utf-8"))
        digest.update(b"\0")
        _hash_dir(root, digest)
    return digest.hexdigest()


def fingerprint_from_manifest(manifest_path: Path | str) -> str | None:
    """
    自 manifest.json 取其所记之源指纹。

    旧版 manifest（未记指纹者）返回 `None` —— 调用方当据此重建语料
    （无从判定其内容对应哪一版语料源），重建一次后即有指纹。
    """
    p = Path(manifest_path)
    try:
        data = json.loads(p.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    if not isinstance(data, dict):
        return None
    fp = data.get("sourceFingerprint")
    return fp if isinstance(fp, str) and fp else None


if __name__ == "__main__":
    args = sys.argv[1:]
    if not args:
        print("用法：python3 corpus_fingerprint.py <简体根> [繁体根]", file=sys.stderr)
        sys.exit(2)
    print(fingerprint_corpus(*args))
