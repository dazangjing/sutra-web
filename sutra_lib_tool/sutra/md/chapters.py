#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""自 CBETA XML 抽取**章节目录**（依古制章节法）。

    python3 main.py md chapters --canon T --out <目录>

**缘起** —— 阅读版之目录（`md build` 所生成之「## 目录」一节）只分
**卷／品**两级：CBETA 之 ``cb:div``（结构）之较细层级（**分／章／节／
序文／跋**）在 `md build` 之「卷品切块」中被降为正文段落，故读者于
下拉目录中见不到「流通分」「序分」「品」「章」「跋」等古制之章节名
（此坑已踩 2026-12-11，勿复）。

**章节法之依** —— 本工具依 CBETA 自身之标记体系定其层级与名类，
不另立一套：

- **三分科经**（经／律／论）—— CBETA 以 ``cb:div type="orig"``
  （原典）与 ``type="commentary"``（科判／注疏）别之；
- **科判** —— ``cb:div type="commentary"``，其下以 ``cb:mulu``
  载「科／判」之目；
- **十二分教**（序分／流通分／正分……）—— ``cb:div type="fen"``
  （分）所辖，兼 ``cb:div type="xu"``（序）；
- **卷／品／章／节** —— ``cb:mulu type="卷"/"品"/"章"/"節"``，
  或 ``cb:div type="zhang"/"jie"``；
- **跋** —— ``cb:mulu type="跋"``（如「超塵跋」）。

**输出** —— 每篇一 JSON：

    {"id": "T0001",
     "chapters": [{"level": 2, "kind": "卷", "title": "佛說長阿含經卷第一",
                   "children": [...]}]}

``kind`` 取值（**目录名之类目**）：
``序文``／``分``／``品``／``章``／``节``／``卷``／``跋``／``经``／
``律``／``论``／``科判``／``附文``／``会``／``序``。

``level`` 之级距（1 为最上，数字小者在上）：

    1  序文／跋（卷首卷末之附属）
    2  卷（一部之卷次）
    3  分（十二分教之序分／流通分／正分……）
    4  品（分之下之品）／章（论之下之章）／经（分之下之经）
    5  节（章之下之节）／科判／附文

**只读不改** —— 本工具**不碰**阅读版之任何文件，产出为独立之
目录档（``<out>/<藏经号>.json``），由 `md build` 择机并入
阅读版之「## 目录」一节。
"""
from __future__ import annotations

import json
import os
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Iterable

from .paths import MD_ROOT

#: CBETA XML 源根 —— 由 ``config.json`` 之 ``src`` 解析（与 `md build` 同源）
XML_ROOT = os.environ.get("SUTRA_XML_ROOT") or "/Users/jk/workspace/codebase/xml-p5"

#: CBETA 之命名空间（TEI 与 cb）
_TEI = "{http://www.tei-c.org/ns/1.0}"
_CB = "{http://www.cbeta.org/ns/1.0}"

#: ``cb:div type`` → 目录名之类目
#
#: 依 CBETA 自身之标记（其 ``cb:div type`` 之取值为 CBETA 编辑体例所定）：
#: ``xu`` 序、``fen`` 分（十二分教）、``pin`` 品、``zhang`` 章、
#: ``jie`` 节、``commentary`` 科判（兼注疏）、``jing`` 经、
#: ``orig`` 原典（三分科经之经／律／论正文）、``w`` 佛经论著、
#: ``hui`` 会、``di`` 地、``she`` 舍、``chu`` 出、``tt`` 头陀。
DIV_KIND = {
    "xu": "序文",
    "fen": "分",
    "pin": "品",
    "zhang": "章",
    "jie": "节",
    "commentary": "科判",
    "jing": "经",
    "orig": "经",
    "w": "论",
    "hui": "会",
    "xiang": "章",
    "di": "地",
    "she": "舍",
    "chu": "出",
    "tt": "头陀",
    # ⚠ ``mu``（目次）**不入目录** —— 那是 CBETA 之「目录节」，
    # 非章节之属（入之则读者见一「目录」项，无义）。
}

#: ``cb:mulu type`` → 目录名之类目
MULU_KIND = {
    "卷": "卷",
    "品": "品",
    "分": "分",
    "章": "章",
    "序": "序文",
    "跋": "跋",
    "附文": "附文",
    "科判": "科判",
    "經": "经",
    "論": "论",
    "律": "律",
    "會": "会",
    "處": "处",
    "地": "地",
}

#: 类目 → 层级（数字小者在上）
#
#: 卷为一部之骨干，故为 2；其下之分／品／章／节递降；
#: 序文与跋为卷首卷末之附属，故与卷同层而先（1）。
KIND_LEVEL = {
    "序文": 1, "序": 1, "跋": 1,
    "卷": 2,
    "分": 3,
    "品": 4, "章": 4, "经": 4, "论": 4, "律": 4, "会": 4, "地": 4,
    "节": 5, "科判": 5, "附文": 5, "处": 5, "舍": 5, "出": 5, "头陀": 5,
}

#: ``cb:div type="other"`` 之属
#:
#: CBETA 以 ``other`` 载「无专属标记之结构段」，而其**卷次题**
#: （如「金剛略疏」「佛說大乘莊嚴寶王經卷第三」）正以此载之。
#: 故此类 div 之题，若**题文明言「卷」**，即视为卷题；
#: 否则（多为品题，如「1 辯法相」）由 `kind_of_title` 依题文判之。
OTHER_DIV_KIND = ""

#: 题文 → 类目（供 CBETA 标「其他」而无专属 div/mulu 者判类）
#
#: CBETA 有一千三百余种 ``cb:div type``，然**章节之属**则有限：
#: 序文、品、分、章、节、卷、跋而已。故凡题文显其属者，
#: 即依之定类（如「1 辯法相」之 div type="other"，
#: 实则其属为「品」，故以题文补之）。
TITLE_KIND = (
    ("跋", "跋"),
    ("序", "序文"),
    ("序分", "序文"),
    ("流通分", "分"),
    ("分", "分"),
    ("品", "品"),
    ("章", "章"),
    ("節", "节"),
    ("节", "节"),
    ("科判", "科判"),
    ("附文", "附文"),
    ("會", "会"),
    ("会", "会"),
)

#: 「跋」之严判 —— **须为独立之跋文题**
#:
#: 题文含「跋」者未必是跋 —— 如「跋摩师」「跋闍罗弗多罗」
#: 乃**人名**（译经师之号），「跋」字居其中，非章节之属。
#: 故凡题文**以「跋」结尾**者方为跋（如「超塵跋」「畫像跋」）；
#: 「跋」居中者不取。
_BA_TAIL_RE = re.compile(r"跋$")

#: 序数（第一、第二……）—— 兼作「品／分」之标志
#:
#: 古制之品题恒带序数（如「辯法相第一」「分別界品第一」），
#: 故「带序数而未言其属」者可归**品**。
_ORDINAL_TAIL_RE = re.compile(r"第[一二三四五六七八九十百千零〇]+$")
_ORDINAL_HEAD_RE = re.compile(r"^[一二三四五六七八九十百千零〇]+$")


def kind_of_title(title: str) -> str:
    """依题文判类目（CBETA 标「其他」者补之）。"""
    if not title:
        return ""
    # 去掉序号前缀（「1 」「一、」「壹、」等）后再判
    t = re.sub(r"^[（(]?[0-9０-９一二三四五六七八九十百千壹贰叁肆伍陆柒捌玖拾]+[）)、.．]?\s*", "", title)
    t = t.strip()
    # 「跋」须以「跋」结尾 —— 「跋摩师」乃人名，非跋文（见 `_BA_TAIL_RE`）
    if _BA_TAIL_RE.search(t):
        return "跋"
    for key, kind in TITLE_KIND:
        if key == "跋":
            continue
        if key in t:
            return kind
    # 末为序数者，归品（如「辯法相第一」「釋覺意三昧名第二」）
    if _ORDINAL_TAIL_RE.search(t):
        return "品"
    # 全为序数者（如「1」）无从判，归品
    if _ORDINAL_HEAD_RE.match(t):
        return "品"
    return ""


def _classify(node: dict, div_kind: str) -> str:
    """定一节点之类目。

    次第：CBETA 之专属标记 → 题文所示之属 → ``other`` 之卷题例。
    """
    kind = node.get("kind") or ""
    if kind:
        return kind
    title = node.get("title") or ""
    by_title = kind_of_title(title)
    if by_title:
        return by_title
    if div_kind == "other" and ("卷" in title or not node.get("inJuan")):
        # CBETA 以 ``other`` 载卷次题：或在 ``cb:juan`` 之外（卷次之始），
        # 或题文明言「卷」者
        return OTHER_DIV_KIND or "卷"
    return ""

#: XML 文件名 → 藏经号
#:
#: ``T/T01/T01n0001.xml`` → ``T0001``（``T01`` 之 ``01`` 为**册次**，
#: 非号之一部分，故弃之）；``CC/CC001/CC001n0001.xml`` → ``CC0001``；
#: ``ZW/ZW12/ZW12na070.xml`` → ``ZW0070``（``a`` 者为附编之变体）。
_CANON_RE = re.compile(r"^([A-Za-z]+)\d*n([a-z]?)(\d+)([A-Za-z]?)$")


def canon_of(path: Path) -> str:
    """自 XML 档名求藏经号（``T0001`` 之类）。"""
    m = _CANON_RE.match(path.stem)
    if not m:
        return ""
    prefix, letter, num, suffix = m.groups()
    return f"{prefix.upper()}{num}{suffix}{letter.upper()}"


def _iter_xml_files(root: Path, canon: str = "") -> Iterable[Path]:
    """遍历 XML 档（按藏经号过滤时，匹配前缀）。"""
    for p in sorted(root.glob("*/*/*.xml")):
        if canon and not canon_of(p).startswith(canon):
            continue
        yield p


def _int_or_none(v: str | None) -> int | None:
    """取整数（无效者返 None）。"""
    if v is None or not v.strip():
        return None
    try:
        return int(v.strip())
    except ValueError:
        return None


def _text(el: ET.Element | None) -> str:
    """元素之纯文本（去标记、收空白）。"""
    if el is None:
        return ""
    return re.sub(r"\s+", " ", "".join(el.itertext())).strip()


def _mulu_title(el: ET.Element) -> str:
    """``cb:mulu`` 之题。

    CBETA 有二式：其一为全题（如「1 序品」），其二为**序号**
    （如「1」）而全题在其后之 ``<head>`` 中 —— 故二者并取，
    以全题者优先。
    """
    own = _text(el)
    if own and not re.fullmatch(r"[0-9０-９一二三四五六七八九十百千]+", own):
        return own
    # 序号式：取其后第一个 head 之题
    parent = None
    for cand in el.iter():
        if cand is el:
            continue
    # ElementTree 无父指针，故由调用处传入；此处仅返回序号
    return own


def _head_title_after(el: ET.Element) -> str:
    """``cb:mulu`` 之后（同父之内）首个 ``<head>`` 之题。"""
    return ""


def parse_chapters(xml_path: Path) -> list[dict]:
    """自一 CBETA XML 抽取章节目录（树形）。

    返回之每项::

        {"level": 3, "kind": "分", "title": "1 分", "children": [...]}

    **递归而非平扫** —— ElementTree 之 ``iter()`` 不报闭标签事件，
    故平扫则 div 之闭无从得知、嵌套必乱；此处直递归子元素，
    天然保其层级。
    """
    tree = ET.parse(xml_path)
    root = tree.getroot()
    body = root.find(f"{_TEI}body")
    if body is None:
        # CBETA 之正文居 ``<text><body>``（``<teiHeader>`` 之外）
        body = root.find(f"{_TEI}text/{_TEI}body")
    if body is None:
        return []

    nodes = _walk(body)
    return _prune(nodes)


def _walk(el: ET.Element) -> list[dict]:
    """递归一元素，取其下之章节节点。"""
    out: list[dict] = []
    for child in el:
        if child.tag == f"{_CB}div":
            dt = child.get("type") or ""
            node: dict = {"kind": DIV_KIND.get(dt, ""), "title": "",
                          "divKind": dt, "children": []}
            _absorb(node, child)
            out.append(node)
        elif child.tag == f"{_CB}juan":
            # ``cb:juan`` 以 ``fun="open"/"close"`` 包裹整卷 —— 其
            # ``cb:jhead`` 即卷题（开时与闭时各见一次，取其一）。
            node = _juan_node(child)
            if node is not None:
                out.append(node)
        elif child.tag == f"{_CB}mulu":
            ty = child.get("type") or ""
            kind = MULU_KIND.get(ty, "")
            title = _text(child)
            if not title or kind == "卷":
                # 卷题另见 ``cb:jhead``（``cb:mulu type="卷"`` 多为空）
                continue
            out.append({"kind": kind, "title": title,
                        "cbLevel": _int_or_none(child.get("level")), "children": []})
        elif child.tag == f"{_CB}jhead":
            title = _text(child)
            if title:
                out.append({"kind": "卷", "title": title, "children": []})
        elif child.tag == f"{_TEI}p":
            # 段落之中亦可有 ``cb:mulu``（CBETA 有以题入段者）
            out.extend(_walk(child))
    return out


def _juan_node(juan: ET.Element) -> dict | None:
    """取一 ``cb:juan`` 之节点（卷题＋其下之章节）。

    ``cb:juan`` 以 ``fun="open"``／``fun="close"`` 各出一回，
    其 ``cb:jhead``（卷题）两回皆有 —— 故取其一即可，
    免目录中卷题重复。

    ⚠ **卷内之 div 归此卷** —— CBETA 排印上，卷内之品／分（``cb:div``）
    皆在 ``cb:juan`` 与 ``</cb:juan>`` 之间；卷外另有 ``cb:div type="other"``
    者，其题即**次卷之卷题**（如「金剛略疏」）—— 故二者不可混。
    """
    if juan.get("fun") != "open":
        return None
    title = ""
    for child in juan:
        if child.tag == f"{_CB}jhead":
            title = _text(child)
            break
    node: dict = {"kind": "卷", "title": title, "children": []}
    kids: list[dict] = []
    for child in juan:
        if child.tag in (f"{_CB}mulu", f"{_CB}jhead"):
            continue
        if child.tag == f"{_CB}div":
            dt = child.get("type") or ""
            sub: dict = {"kind": DIV_KIND.get(dt, ""), "title": "",
                         "divKind": dt, "children": []}
            _absorb(sub, child, in_juan=True)
            kids.append(sub)
        else:
            kids.extend(_walk_of(child))
    node["children"] = kids
    return node


def _absorb(node: dict, div: ET.Element, in_juan: bool = False) -> None:
    """取一 div 之题（其首个子 ``cb:mulu``／``cb:jhead``）与其下之节点。

    ⚠ **题不得复见** —— CBETA 之 div 首子之 mulu 即其题，
    故取为题后即不再列为子（否则父子同名，目录见其重）。

    **题之全称取 ``<head>``** —— CBETA 排印有二：``cb:mulu`` 载其**简称**
    （如「1 辯法相」），``<head>`` 载其**全称**（如「辯法相第一」）。
    目录宜用全称，故 ``head`` 优先。
    """
    title_taken = False
    # 先取 ``<head>``（全称），再取 ``cb:mulu``（简称）——
    # 二者常并存于 div 内（CBETA 以 mulu 载简称、head 载全称）。
    for child in div:
        if child.tag == f"{_TEI}head" and not node["title"]:
            title = _text(child)
            if title:
                node["title"] = title
                title_taken = True
    for child in div:
        if child.tag == f"{_CB}mulu" and not node["title"]:
            ty = child.get("type") or ""
            kind = MULU_KIND.get(ty, "")
            title = _text(child)
            if title and kind != "卷":
                node["title"] = title
                node["kind"] = node["kind"] or kind
                node["cbLevel"] = _int_or_none(child.get("level"))
                node["marked"] = True   # CBETA 自身明标其类
                title_taken = True
        elif child.tag == f"{_CB}jhead" and not node["title"]:
            title = _text(child)
            if title:
                node["title"] = title
                node["kind"] = node["kind"] or "卷"
                title_taken = True
    node["inJuan"] = in_juan
    kids: list[dict] = []
    for child in div:
        if title_taken and child.tag in (f"{_CB}mulu", f"{_CB}jhead", f"{_TEI}head"):
            continue
        if child.tag == f"{_CB}div":
            # 子 div 各自成节点
            dt = child.get("type") or ""
            sub: dict = {"kind": DIV_KIND.get(dt, ""), "title": "",
                         "divKind": dt, "children": []}
            _absorb(sub, child, in_juan)
            kids.append(sub)
        else:
            kids.extend(_walk_of(child))
    node["children"] = kids


def _walk_of(el: ET.Element) -> list[dict]:
    """取一元素自身之章节节点（不含其子 div）。"""
    out: list[dict] = []
    if el.tag == f"{_CB}mulu":
        ty = el.get("type") or ""
        kind = MULU_KIND.get(ty, "")
        title = _text(el)
        if title and kind != "卷":
            out.append({"kind": kind, "title": title,
                        "cbLevel": _int_or_none(el.get("level")), "children": []})
    elif el.tag == f"{_TEI}head":
        title = _text(el)
        if title:
            out.append({"kind": "", "title": title, "children": []})
    elif el.tag == f"{_CB}jhead":
        title = _text(el)
        if title:
            out.append({"kind": "卷", "title": title, "children": []})
    elif el.tag == f"{_TEI}p":
        out.extend(_walk(el))
    return out


def _dedup(nodes: list[dict]) -> list[dict]:
    """去重：父子同名者去其子；同层同名者留其一。

    CBETA 排印常使 div 之题与其内 mulu 同文（父子同名），
    故此处逐层剪之。
    """
    out: list[dict] = []
    seen: set[tuple[str, str]] = set()
    for nd in nodes:
        title = nd.get("title") or ""
        kind = nd.get("kind") or ""
        if title and (kind, title) in seen:
            continue
        if title:
            seen.add((kind, title))
        kids = _dedup(nd.get("children") or [])
        # 父子同名者，弃其子（题已在其父）
        if title:
            kids = [k for k in kids if not (
                (k.get("title") or "") == title
                and (k.get("kind") or "") == kind
            )]
        nd["children"] = kids
        out.append(nd)
    return out


def _prune(nodes: list[dict]) -> list[dict]:
    """去空壳（无题之容器，其子升入本层）并去同题之重复。"""
    out: list[dict] = []
    for nd in nodes:
        kids = _prune(nd.get("children") or [])
        nd["children"] = kids
        if nd.get("title"):
            out.append(nd)
        else:
            out.extend(kids)
    return _dedup(out)


def assign_levels(tree: list[dict]) -> list[dict]:
    """定层级：卷为 2；其下依类目递减；无类目者随其父。"""
    for node in tree:
        _assign(node, None)
    return tree


#: ``cb:mulu`` 之 ``level`` → 层级（CBETA 自身之层级标记）
#
#: CBETA 之 ``level`` 为**相对卷**之级（卷不计入），
#: 故 ``level="1"`` 即卷之下之第一层。
#: 故 ``目录层级 = level + 1``（卷占第 2 层）。
MULU_LEVEL_OFFSET = 1


def _assign(node: dict, parent_level: int | None) -> None:
    """定层级。

    **优先取 CBETA 之 ``cb:mulu level``** —— 其为 CBETA 自身所定之
    层级（相对卷），最合古制；其次依类目之常例（``KIND_LEVEL``）；
    皆无则随其父。
    """
    kind = node.get("kind") or ""
    if not kind:
        # CBETA 标「其他」而无专属 div/mulu 者，以题文／other 例补其类
        kind = _classify(node, node.get("divKind") or "")
        node["kind"] = kind
    lvl = KIND_LEVEL.get(kind)
    cb_level = node.get("cbLevel")
    if cb_level:
        # CBETA 之 level 相对卷（卷不计入），故加一以与「卷＝2」齐
        lvl = cb_level + MULU_LEVEL_OFFSET
    elif lvl is None:
        lvl = (parent_level + 1) if parent_level else 1
    node["level"] = lvl
    for ch in node.get("children") or []:
        _assign(ch, lvl)


def extract(xml_path: Path, t2s_tbl: dict | None = None) -> dict:
    """抽取一篇之章节目录。

    ``t2s_tbl`` 非空者，题文转为简体（阅读版之语）——
    语料包之目录须与正文同语，否则读者见「繁体目录 + 简体正文」，
    且**目录与正文之锚点匹配失效**（此坑已踩 2026-12-11）。
    """
    tree = assign_levels(parse_chapters(xml_path))
    if t2s_tbl:
        _simplify(tree, t2s_tbl)
    return {"id": canon_of(xml_path), "chapters": tree}


def _simplify(nodes: list[dict], tbl: dict) -> None:
    """就地转简体（题文）。"""
    from .t2s import to_simplified

    for nd in nodes:
        if nd.get("title"):
            nd["title"] = to_simplified(nd["title"], tbl)
        _simplify(nd.get("children") or [], tbl)


def main(argv: list[str] | None = None) -> int:
    import argparse

    ap = argparse.ArgumentParser(
        prog="main.py md chapters",
        description="自 CBETA XML 抽取章节目录（依古制章节法）。",
    )
    ap.add_argument("--canon", default="", help="藏经码过滤（如 T、X；空为全部）")
    ap.add_argument("--src", default=XML_ROOT, help="CBETA XML 源根")
    ap.add_argument("--out", default="", help="产出目录（默认 <md_root>/chapters）")
    ap.add_argument("--limit", type=int, default=0, help="仅取前 N 篇（调试）")
    ap.add_argument("--simplified", action="store_true",
                    help="题文转简体（与阅读版同语；目录锚点匹配亦赖之）")
    ap.add_argument("--merge", action="store_true",
                    help="并入阅读版之「## 目录」一节（改 md，故须慎）")
    args = ap.parse_args(argv)

    src = Path(args.src).expanduser()
    if not src.is_dir():
        print(f"!! CBETA XML 源不存在：{src}", file=sys.stderr)
        return 1
    out = Path(args.out) if args.out else Path(MD_ROOT) / "chapters"
    out.mkdir(parents=True, exist_ok=True)

    files = list(_iter_xml_files(src, args.canon))
    if args.limit:
        files = files[: args.limit]
    print(f"扫 XML {len(files)} 篇 → {out}")

    tbl = None
    if args.simplified:
        from .t2s import load_map
        tbl, _, _ = load_map()
        print("题文转简体")

    total = 0
    kinds: dict[str, int] = {}
    for p in files:
        try:
            data = extract(p, t2s_tbl=tbl)
        except Exception as exc:  # noqa: BLE001 —— 单档之误不碍全库
            print(f"!! {p.name}：{exc}", file=sys.stderr)
            continue
        if not data["chapters"]:
            continue
        cid = data["id"]
        (out / f"{cid}.json").write_text(
            json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8"
        )
        total += 1
        for nd in data["chapters"]:
            kinds[nd.get("kind") or "?"] = kinds.get(nd.get("kind") or "?", 0) + 1

    print(f"成 {total} 篇。顶层类目分布：")
    for k, n in sorted(kinds.items(), key=lambda x: -x[1]):
        print(f"  {k}: {n}")
    return 0


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(main())
