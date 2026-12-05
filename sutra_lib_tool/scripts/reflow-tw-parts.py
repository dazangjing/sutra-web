#!/usr/bin/env python3
"""
回流繁体合并档之硬换行（段落化重写）。

**缘起**：`md build` 之输入，简体版已经 `lib reflow` 修复 CBETA
每行约 30 字之排版折行，故其正文为连续段落；繁体版经
`merge-tw-parts.py` 所合者仍为原始抽取之文本，排版折行犹在，
致正文呈窄行硬换行，与简体版之排版不一。本脚本以与 `lib reflow`
完全相同之逻辑（`sutra.lib.reflow`，自 JSON 区块结构分辨块内折行
与块间段落）将各合并档重写为段落化文本，两版排版遂一致。

**排版规则**（与 `md build` 之段落切分相配）：
· `<p>` 整段成行（不作语义切分——段落边界与简体版同源同界）；
· 段间空行分隔；偈颂行（`<l>`）连排成段，行首附 CBETA 半句分隔符
  `　　`（`md build` 据此认偈颂为引用块，并于输出时去之）；
  题署行（`<byline>`）与清单项（`<item>`）之原有分行同样连排；
· 档号行（`No. …`）与其后紧接之卷题同行列（其间不插空行），
  与简体版（CBETA 公版 txt）篇首排版一致。

**合并规则**（与 `merge-tw-parts.py` 一致）：
相邻二卷之间以空行分隔；各卷独立回流。

**内容校验**：回流所得文字须与 JSON 之 `text` 栏位逐字一致
（忽略空白差异），否则该卷回退维持原换行（不丢一字）。

**映射**：合并档 → 其所合之各卷，取自 `index.json` 之
`catalog_work_ids`；各卷 JSON 之路径取自统一 JSON 库之
`classification.json`。

用法：
    python3 scripts/reflow-tw-parts.py \
        --json <统一 JSON 库根> \
        --index <sutra_txt/index.json> \
        --src-index <简体版 index.json> \
        --out <输出目录（覆写合并档）>
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from sutra.lib.extract_txt import body_of  # noqa: E402
from sutra.lib.reflow import (  # noqa: E402
    FIG_MARK_RE,
    reflow_lines,
    reflow_lines_verse,
)


def reflow_doc(doc: dict) -> list[str] | None:
    """回流一卷 JSON 之正文（段落化排版）；内容校验不符者返回 None。"""
    orig = doc.get('text') or ''
    full = reflow_lines(doc, collapse=False, dedupe=False)
    # **图片标记不在 `text` 栏位中**（该栏位为压平之纯文本，无 `figure`
    # 节点），故比较前须去之 —— 否则有图之卷必判「内容不符」而回退
    # （回落则又无图，繁体版遂全无图片 —— 此坑已踩）。
    stripped = FIG_MARK_RE.sub('', ''.join(''.join(full).split()))
    if stripped != ''.join(orig.split()):
        return None
    lines, tags = reflow_lines_verse(doc, split=False)
    # 排版：偈颂（v）／题署（b）连排成段；其余异段之间空行；
    # 档号行（`No. …`）与其后卷题（h）不插空行（与简体版篇首一致）；
    # 偈颂行首附 CBETA 半句分隔符 `　　`（`md build` 之 `rstrip()` 只去行尾，
    # 行首标记可存）——其据以认偈颂为引用块，并于输出时去之。
    out: list[str] = []
    prev_tag: str | None = None
    for l, tag in zip(lines, tags):
        if not l.strip():
            continue
        if tag == 'v':
            l = '　　' + l
        joined = (tag in ('v', 'b', 'i') and tag == prev_tag) \
            or (tag == 'h' and out and out[-1].startswith('No. '))
        if out and out[-1] != '' and not joined:
            out.append('')
        out.append(l)
        prev_tag = tag
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description='繁体合并档之硬换行回流（段落化）')
    ap.add_argument('--json', required=True, help='统一 JSON 库根（含 classification.json）')
    ap.add_argument('--index', required=True, help='sutra_txt/index.json（含 catalog_work_ids）')
    ap.add_argument('--src-index', required=True,
                    help='简体版 index.json（部别归属之准，与 merge-tw-parts 同源）')
    ap.add_argument('--out', required=True, help='输出目录（覆写其中之合并档）')
    args = ap.parse_args()

    json_root = Path(args.json)
    out_root = Path(args.out)
    idx = json.loads(Path(args.index).read_text(encoding='utf-8'))
    src = json.loads(Path(args.src_index).read_text(encoding='utf-8'))
    cls = json.loads((json_root / 'classification.json').read_text(encoding='utf-8'))
    works = cls.get('works') or {}

    # 部别目录以简体版之部别轴为准（与 merge-tw-parts 同规则）
    div_dir_of: dict[str, str] = {}
    for d in src.get('directories', []):
        for w in d.get('works', []):
            div_dir_of[w['item_id']] = d['dir']

    written = 0
    n_parts = 0
    n_fallback = 0
    n_missing = 0
    placed: set[str] = set()

    for d in idx.get('directories', []):
        for w in d.get('works', []):
            item_id = w['item_id']
            if item_id in placed:
                continue
            placed.add(item_id)
            dirname = div_dir_of.get(item_id)
            if dirname is None:
                continue
            ids = w.get('catalog_work_ids') or [item_id]

            blobs: list[str] = []
            all_ok = True
            for pid in ids:
                rel = (works.get(pid) or {}).get('file')
                if not rel:
                    n_missing += 1
                    all_ok = False
                    break
                src_path = json_root / rel
                if not src_path.exists():
                    n_missing += 1
                    all_ok = False
                    break
                doc = json.loads(src_path.read_text(encoding='utf-8'))
                lines = reflow_doc(doc)
                n_parts += 1
                if lines is None:
                    # 校验不符：该卷维持原换行
                    # **仍须保留图片标记** —— 故不用 `doc['text']`
                    # （该栏位无 `figure` 节点，图尽失），而取
                    # `body_of()` 之区块重建之文（含图标记）。
                    raw = body_of(doc)
                    lines = raw.replace('\r\n', '\n').replace('\r', '\n').split('\n')
                    n_fallback += 1
                blobs.append('\n'.join(lines).rstrip('\n'))

            if not all_ok or not blobs:
                continue
            dst_dir = out_root / dirname
            dst_dir.mkdir(parents=True, exist_ok=True)
            (dst_dir / f'{item_id}.txt').write_text(
                '\n\n'.join(blobs).lstrip('\n') + '\n', encoding='utf-8'
            )
            written += 1

    print(f'已回流 {written} 档（用 {n_parts} 卷；'
          f'校验回退 {n_fallback} 卷，缺 JSON {n_missing} 卷）→ {out_root}')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
