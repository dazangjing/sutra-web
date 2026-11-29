#!/usr/bin/env python3
"""
建立「生僻字 → CBETA 字形图」对照表。

问题
----
CBETA 语料中的生僻字（扩展 B/C 区、兼容表意区等）系统字体多无字形，
于是一律显示为豆腐块（⊞）。

解法
----
CBETA 备有生僻字字形图（`assets/gaiji-CB/<xx>/CBxxxxx.gif`），
而 XML 档头声明了每个字形的 Unicode 码位与 PUA 码位：
    <char xml:id="CB00006">
      <charProp><localName>composition</localName><value>[(王*巨)/木]</value></charProp>
      <mapping type="unicode">U+249B2</mapping>
      <mapping type="PUA">U+F0006</mapping>
    </char>
故扫 XML 取得「unicode 码位 → CBxxxxx」，再与语料实际用字取交集，
即得可用的对照表。

**字形图须实存方收**：映射指向之字形图于资源根（`sutra_assets/`）
不存在者不收入对照表 —— 否则正文渲染为指向缺档之图片链接
（曾有三例：CB20119 / CB30159 / CB33370，字形集缺号而映射仍收，
致两端语料包各有三处裂图）。缺号者仍显原码位（无字形则豆腐块），
胜于裂图。

用字之扫描取语料源（`sutra_md_zh/sutra_md/`），不取已构建之语料包 ——
故本脚本先于 build-corpus.py 运行亦无碍。

产出：sutra-desktop/src/data/gaiji.json   { "<字符>": "gaiji-CB/xx/CBxxxxx.gif" }
"""

from __future__ import annotations

import json
import re
import sys
import time
from pathlib import Path

CHAR_RE = re.compile(r'<char xml:id="(CB\d+)">(.*?)</char>', re.S)
UNICODE_RE = re.compile(r'<mapping type="unicode">U\+([0-9A-Fa-f]+)</mapping>')
PUA_RE = re.compile(r'<mapping[^>]*type="PUA"[^>]*>U\+([0-9A-Fa-f]+)</mapping>')

# ── 语料来源：共享层之语料库定位（三端共用）────────────────────────
ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "packages" / "sutra-shared" / "scripts"))
from corpus_paths import (  # noqa: E402
    resolve_assets_root,
    resolve_corpus_root,
    CORPUS_ZH,
)


def scan_xml(xml_root: Path) -> dict[int, str]:
    """扫 XML 档头，得 Unicode 码位 → CBETA 字形编号。"""
    mapping: dict[int, str] = {}
    files = 0
    for p in sorted(xml_root.rglob("*.xml")):
        try:
            s = p.read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
        if "<char xml:id=" not in s:
            continue
        files += 1
        for m in CHAR_RE.finditer(s):
            ref, body = m.group(1), m.group(2)
            um = UNICODE_RE.search(body)
            if not um:
                continue
            cp = int(um.group(1), 16)
            # 首个声明为准（同一字形在各档中应一致）
            mapping.setdefault(cp, ref)
    print(f"扫描 XML {files:,} 份，取得字形声明 {len(mapping):,} 条")
    return mapping


def collect_used_chars(md_root: Path) -> set[int]:
    """扫语料源之 Markdown，取正文实际出现之字符码位。"""
    used: set[int] = set()
    for f in md_root.rglob("*.md"):
        try:
            text = f.read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
        for ch in text:
            cp = ord(ch)
            # 只关心非常用区：扩展 A 及以后、兼容区、PUA
            if (
                0x3400 <= cp <= 0x4DBF
                or 0xF900 <= cp <= 0xFAFF
                or 0x20000 <= cp <= 0x2FA1F
                or 0xE000 <= cp <= 0xF8FF
                or 0xF0000 <= cp <= 0xFFFFD
                or 0x100000 <= cp <= 0x10FFFD
            ):
                used.add(cp)
    return used


def main() -> int:
    xml_root = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT.parent / "xml-p5"
    assets = Path(resolve_assets_root())
    md_root = Path(resolve_corpus_root(CORPUS_ZH)) / "sutra_md"
    out = ROOT / "sutra-desktop" / "src" / "data" / "gaiji.json"
    if not xml_root.is_dir():
        print(f"错误：找不到 XML 语料目录 {xml_root}", file=sys.stderr)
        return 1
    if not md_root.is_dir():
        print(f"错误：找不到简体语料目录 {md_root}", file=sys.stderr)
        return 1

    t0 = time.time()
    mapping = scan_xml(xml_root)
    used = collect_used_chars(md_root)
    print(f"语料中的生僻字码位：{len(used):,} 种")

    table: dict[str, str] = {}
    missing_glyph = 0
    undeclared = 0
    for cp in used:
        ref = mapping.get(cp)
        if ref is None:
            undeclared += 1
            continue
        # 字形图路径：CB03745 → gaiji-CB/03/CB03745.gif
        num = ref[2:]
        prefix = num[:-3] if len(num) > 3 else "00"
        rel = f"gaiji-CB/{prefix}/{ref}.gif"
        if not (assets / rel).is_file():
            # 字形集缺号：不收 —— 宁显原码位，勿出裂图
            missing_glyph += 1
            continue
        table[chr(cp)] = rel

    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(table, ensure_ascii=False, indent=0), encoding="utf-8")

    print(f"对照表：{len(table):,} 字 → {out}")
    if missing_glyph:
        print(f"  字形图缺档未收：{missing_glyph} 种（显原码位，勿出裂图）")
    print(f"  XML 中无声明者：{undeclared:,} 种")
    print(f"用时 {time.time() - t0:.1f}s")
    return 0


if __name__ == "__main__":
    sys.exit(main())
