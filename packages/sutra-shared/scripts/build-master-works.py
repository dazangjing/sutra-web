#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成「传灯」之**著作 → 大藏经篇目**之映射。

「传灯」所载各祖师之著作，其中四十余种见于本藏（大藏经）——
读者点其名即欲读其书。故于此建立映射：**著作名 → 大藏经之档号**，
应用内据此为著作名加链接，点之径入该篇。

## 匹配之法

语料索引（`sutra_md_zh/sutra_md/index.json`）之题名为**繁体**，
而 `config/masters.ts` 之著作名为**简体**，故须先转简再比对
（转换之表取自 OpenCC 之逐字对照，随 `sutra_lib_tool/sutra/simplify.py` 供给）：

1. **全等者** —— 转换后题名全等，即为所求（此为绝大多数）；
2. **别名者** —— 大藏经之题名与通行之别名有异（如《六祖壇經》之
   正题作《六祖大師法寶壇經》），此类**逐条人工核定**，
   列于下方之 `ALIASES`，**勿凭模糊匹配自动决定** ——
   错链一篇，读者读到的便不是那一部书。

## 产物

`packages/sutra-shared/src/config/master-works.ts`（**生成物，勿手改**）：

```ts
export const MASTER_WORK_DOCS: Record<string, MasterWorkDoc> = { … };
```

键为**著作名之规范式**（去书名号；同书多名者以第一个为准），
值为大藏经之档号与题名。

⚠ **凡本藏确无者，则不列** —— 如《大衍历》《四种三昧》之属，
读者点之无所应，故宁缺勿滥（与「事迹无可稽者不录」同理）。

## 用法

    python3 packages/sutra-shared/scripts/build-master-works.py

依赖：语料源在位（`sutra_md_zh/`）。缺之则报错退出（不产出空表）。
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[3]
MASTERS_TS = REPO_ROOT / "packages/sutra-shared/src/config/masters.ts"
OUT_TS = REPO_ROOT / "packages/sutra-shared/src/config/master-works.ts"
INDEX_JSON = REPO_ROOT / "sutra_md_zh/sutra_md/index.json"

sys.path.insert(0, str(REPO_ROOT / "sutra_lib_tool"))
from sutra.simplify import build_table, convert_text, load_map  # noqa: E402

#: **别名表** —— 大藏经之题名与通行之别名有异者，逐条人工核定。
#: 键为著作名之规范式，值为大藏经之档号。
#:
#: ⚠ **此表经人工核对** —— 每一档号皆已验其在语料索引中存在，
#:   且题名与所链之书相符。**勿凭模糊匹配自动增补** ——
#:   错链一篇，读者读到的便不是那一部书（此为原则，非技术限制）。
ALIASES: dict[str, str] = {
    # 达摩四部（皆以「達磨大師」冠其题）
    "悟性论": "x1219",     # 達磨大師悟性論
    "破相论": "x1220",     # 達磨大師破相論
    "血脉论": "x1218",     # 達磨大師血脈論
    # 惠能
    "六祖坛经": "g2203",   # 六祖大師法寶壇經（曹溪原本）—— 本项目所据
    # 僧璨
    "四种三昧": "",        # 本藏确无（不列）
    # 弘忍（即神秀之《修心訣》）
    "显宗记": "t2020",     # 高麗國普照禪師修心訣（即《修心訣》）
    # 法藏
    "法界图": "t1887a",    # 華嚴一乘法界圖
    "金师子章": "t1880",   # 金師子章雲間類解（法源撰《金师子章》）
    # 道宣
    "戒坛图经": "t1892",   # 關中創立戒壇圖經
    "沙门不敬王者论": "t2108",  # 集沙門不應拜俗等事
    "四分律删补随机羯磨疏": "t1808",  # 四分律刪補隨機羯磨
    # 智顗
    "法华玄义": "t1716",   # 妙法蓮華經玄義
    # 一行
    "七曜攘凶决": "t1308", # 七曜攘災決
    # 玄奘
    "辨中边论": "t1600",   # 辯中邊論
    # 马祖道一
    "马祖道一传心法要": "x1321",  # 馬祖道一禪師廣錄（四家語錄卷一）
    # 雪峰义存（其「残稿」即今传之语录）
    "雪峰残稿": "x1333",   # 雪峰義存禪師語錄（真覺禪師語錄）
}

#: 匹配之正文 —— 著作名中取「书名号」内之第一个为规范式
def norm_of(title: str) -> str:
    m = re.search(r"《([^》]+)》", title)
    return m.group(1) if m else ""


def load_works() -> dict[str, list[str]]:
    """自 `masters.ts` 取各祖师之著作名（slug → 著作名列表）

    ⚠ **works 之块或跨数行** —— 故须自 `works:` 起逐行读，
      至其块之末（缩进之 `],`）为止；**不可**按固定字数截取
      （则跨入下一祖师之块，取其著作 —— 曩者故误，勿复）。
    """
    text = MASTERS_TS.read_text(encoding="utf-8")
    body = text.split("export const MASTERS: Master[] = [", 1)[1]
    body = body.rsplit("];", 1)[0]
    lines = body.split("\n")

    out: dict[str, list[str]] = {}
    slug = ""
    i = 0
    while i < len(lines):
        line = lines[i].strip()
        m = re.match(r"slug: '([^']+)'", line)
        if m:
            slug = m.group(1)
            out.setdefault(slug, [])
            i += 1
            continue
        if slug and line.startswith("works:"):
            seg = [line]
            if line.rstrip().endswith("],"):
                i += 1
            else:
                i += 1
                depth = 1
                while i < len(lines) and depth > 0:
                    seg.append(lines[i])
                    depth += lines[i].count("[") - lines[i].count("]")
                    i += 1
            out[slug].extend(re.findall(r"title:\s*'([^']*)'", "\n".join(seg)))
            continue
        i += 1
    return out


def load_index() -> dict[str, tuple[str, str]]:
    """自语料索引取「简题名 → (档号, 原题名)」"""
    if not INDEX_JSON.exists():
        raise SystemExit(
            f"✗ 缺语料索引：{INDEX_JSON}\n"
            "  须先备置语料源（sutra_md_zh/），否则无从匹配。"
        )
    mp, _ = load_map()
    table = build_table(mp)
    d = json.loads(INDEX_JSON.read_text(encoding="utf-8"))
    out: dict[str, tuple[str, str]] = {}
    for dirn in d.get("directories", []):
        for w in dirn.get("works", []):
            meta = w.get("meta", {})
            wid = w.get("item_id") or meta.get("id")
            title = meta.get("title", "")
            if not wid or not title:
                continue
            # ⚠ **应用之 doc id 皆小写**（藏经号 `canon` 才是大写，
            #   如「X1333」／「T2010」）—— 故此处取小写，
            #   否则链接指一篇不存在之文（此坑已踩）。
            out.setdefault(convert_text(title, table), (wid.lower(), title))
    return out


def main() -> int:
    works = load_works()
    index = load_index()
    print(f"祖师 {len(works)} 位，著作名 {sum(len(v) for v in works.values())} 条；"
          f"语料索引 {len(index)} 篇")

    # 著作名（规范式）→ 档号
    mapping: dict[str, str] = {}
    by_id = {v[0]: v for v in index.values()}
    unresolved: list[str] = []

    for slug, titles in works.items():
        for t in titles:
            if t == "无著述":
                continue
            norm = norm_of(t)
            if not norm:
                unresolved.append(f"{slug}：{t}（无书名号）")
                continue
            if norm in mapping:
                continue
            if norm in index:
                mapping[norm] = index[norm][0]
            elif norm in ALIASES and ALIASES[norm]:
                wid = ALIASES[norm]
                if wid not in by_id:
                    unresolved.append(f"{slug}：{t} → 别名档号 {wid} 不在索引中")
                    continue
                mapping[norm] = wid
            elif norm in ALIASES and not ALIASES[norm]:
                unresolved.append(f"{slug}：{t}（本藏确无，不列）")
            else:
                unresolved.append(f"{slug}：{t}（未匹配 —— 须人工核之）")

    # 校验：映射中之档号皆在索引中
    for norm, wid in list(mapping.items()):
        if wid not in by_id:
            print(f"✗ 映射「{norm}」之档号 {wid} 不在语料索引中")
            return 1

    print(f"可链者 {len(mapping)} 种；未链 {len(unresolved)} 条：")
    for u in unresolved:
        print(f"  · {u}")

    # 出档
    lines = [
        "/**",
        " * 祖师著作 → 大藏经篇目之映射（**生成物，勿手改**）",
        " *",
        " * 由 `packages/sutra-shared/scripts/build-master-works.py` 生成：",
        " * 取 `config/masters.ts` 之著作名，自语料索引（`sutra_md_zh/sutra_md/`）",
        " * 匹配篇目；繁简转换后全等者取之，题名有异者依人工核定之别名表。",
        " *",
        " * ⚠ **凡本藏确无者不列** —— 宁缺勿滥（错链一篇，读者读到的便不是那一部书）。",
        " *",
        " * 键为著作名之规范式（去书名号），值为大藏经之档号与题名。",
        " */",
        "",
        "/** 大藏经之一篇 */",
        "export interface MasterWorkDoc {",
        "  /** 大藏经之档号（如 `T2010`） */",
        "  id: string;",
        "  /** 大藏经之题名 */",
        "  title: string;",
        "}",
        "",
        "/** 著作名（规范式） → 大藏经之一篇 */",
        "export const MASTER_WORK_DOCS: Record<string, MasterWorkDoc> = {",
    ]
    for norm in sorted(mapping):
        wid, title = by_id[mapping[norm]]
        lines.append(f"  '{norm}': {{ id: '{wid}', title: '{title}' }},")
    lines.append("};")
    lines.append("")

    OUT_TS.write_text("\n".join(lines), encoding="utf-8")
    print(f"✓ 已写出 {OUT_TS.relative_to(REPO_ROOT)}（{len(mapping)} 条）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
