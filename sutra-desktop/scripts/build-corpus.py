#!/usr/bin/env python3
"""
桌面端语料构建器
=================

把语料库之 Markdown 打包成桌面端可直接装载的静态数据集：

    sutra-desktop/src-tauri/resources/corpus/
        manifest.json      索引：全部篇目的元数据（依简体所建）
        index.bin          二进制倒排索引（依简体所建）
        sutra/zh/<id>/head.json + <n>.json   正文分块（简体阅读版）
        sutra/tw/<id>/head.json + <n>.json   正文分块（繁体阅读版，CBETA 底本原貌）
        assets/…          配图（原样复制）

正文以简繁两式分置 `sutra/zh` 与 `sutra/tw` 之下；检索索引与
manifest 恒依简体所建（繁体题名已入元数据），读者所读之语言
由前端 `SUTRA_DOC_LANG` 定之（见共享层 `config/sutra.ts`）。

语料来源为共享层所定之语料库 `sutra_md_zh`（简体）/ `sutra_md_tw`（繁体），
定位逻辑见 `packages/sutra-shared/scripts/corpus_paths.py`。

设计取舍
--------
* **不复制 3,684 份 Markdown 到包内**，而是在构建期解析为结构化 JSON：
  桌面端要的是「段落数组 + 检索索引」，而非可再次渲染的 Markdown。
  省下的体积同时让 Rust 侧免于引入 Markdown 解析依赖。
* **正文段落化**：保留标题层级（h2/h3）以便生成篇目目录，段落以
  `{"t": "text", "level": 2}` 形式存储，渲染时直接拼 HTML，
  无需运行时解析。
* **资源相对路径改写**：阅读版正文中的图片指向 `../../assets/...`，
  改为 `asset://<相对路径>`，由 Rust 侧用自定义协议解析。
* **倒排索引**：单字级索引，4,745 篇 × 平均 5 万字 ≈ 2.4 亿字，
  二进制格式（magic YZJI）实测约 97 MB，换取毫秒级全文检索。
  构建期内存以 `array('H')` 紧凑存之（约 0.8GB；旧式 set 约 3GB，
  曾于内存受压之机器被信号杀死）。
  格式与实现居共享层 `packages/sutra-shared/scripts/binary_index.py`。

用法
----
    python3 sutra-desktop/scripts/build-corpus.py \
        --out sutra-desktop/src-tauri/resources/corpus
"""

from __future__ import annotations

import argparse
import array
import bisect
import json
import multiprocessing
import os
import re
import shutil
import sys
import time
from pathlib import Path

# ── 语料来源：共享层之语料库定位（两端共用）────────────────────────
#
# 桌面端之语料自 `sutra_lib_tool` 之结构化 Markdown 阅读版导入
# （早期曾自 Web 站之中间产物转手，徒增损耗，已废）。
# 工具链之产出目录由其 `config.json` 之 `md_root` 决定，桌面端沿用之。
#
# 语料库目录名之约定：`sutra_md_zh`（简体）/ `sutra_md_tw`（繁体）。
# 定位逻辑居共享层 `packages/sutra-shared/scripts/corpus_paths.py`，
# 两端共用，改一处两端同变。
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "packages" / "sutra-shared" / "scripts"))
from copy_assets import copy_assets  # noqa: E402
from corpus_fingerprint import FINGERPRINT_ALGO, fingerprint_corpus  # noqa: E402
from corpus_paths import (  # noqa: E402
    CORPUS_TW,
    CORPUS_ZH,
    resolve_assets_root,
    resolve_corpus_root,
)


# 仓库根（脚本居 `sutra-desktop/scripts/`，故在其上二级）
ROOT = Path(__file__).resolve().parents[2]

SUTRA_LIB_ROOT = resolve_corpus_root(CORPUS_ZH)
# 阅读版之 Markdown（txt → md 主转换之产出）
SUTRA_MD_ROOT = str(SUTRA_LIB_ROOT / "sutra_md")
# 资源（配图、生僻字字形图、字体）
SUTRA_ASSETS_ROOT = str(resolve_assets_root())


# ── 分块档式：归组之粒度（每档含几块）────────────────────────────
#
# **单一真源**：共享层 `packages/sutra-shared/src/lib/corpus-constants.ts`
# 之 `CHUNKS_PER_FILE`（前端与构建脚本皆自此读，勿于别处另存一份）。
#
# 为何须归组：APK／HAP 为 zip 容器，单档条目上限 65,535；按块分档
# 时简繁两版合计逾 12 万条，`gradlew assembleDebug` 遂报「Too many
# zip entries」。每 20 块一档后仅约 2.3 万条，且仍保按需取块之设计
# （桌面端为裸目录无此限制，仍按块分档）。
def read_chunks_per_file() -> int:
    """
    取每档 `g<k>.json` 所含块数 —— 自共享层之 TS 常数读之。

    为何不在此另写一份：此常数此前于构建脚本与前端各存一份，
    「改一处必改另一处」—— 故取单一真源。
    """
    src = (
        ROOT / "packages" / "sutra-shared" / "src" / "lib" / "corpus-constants.ts"
    )
    text = src.read_text(encoding="utf-8")
    m = re.search(r"CHUNKS_PER_FILE\s*=\s*(\d+)", text)
    if not m:
        raise RuntimeError(f"共享层之 CHUNKS_PER_FILE 未见于 {src}")
    return int(m.group(1))


#: 归组之粒度（默认之数；`--chunks-per-file` 可覆之）
CHUNKS_PER_FILE = read_chunks_per_file()

#: **已知之繁简缺配**（简体有而繁体无者）—— 皆 G 系，为**预期**。
#:
#: `md verify` 之「繁简配对」条明载：「现存简体 4,745 篇、繁体缺 12 篇
#: 为预期，皆 G 系」（只报告不阻断）。故此十二篇列于白名单，
#: 构建时不阻断；**白名单之外**有缺配者，方是真正之缺陷 —— 阻断之。
KNOWN_MISSING_TW = frozenset(
    {
        "G2202", "G2203", "G2241", "G2285", "G2316", "G2331",
        "G2334", "G2335", "G2337", "G2338", "G2339", "G2351",
    }
)


# ── 中日韩统一表意文字（含扩展 A 与兼容区），用于单字切分 ──────────
#
# ⚠ **此表须与共享层 `search-spec.ts` 之 `CJK_RANGES` 逐区间相同**
# （三端唯一真源：Python 写索引、Rust 桌面检索、JS 移动检索）。
# 旧版止于扩展 B（U+2A6DF），故扩展 C+ 之生僻字（如 U+2B128「𫄨」，
# 语料中 2,124 次）不入 CJK 区，反被当作「西文字符」——
# 与 JS 侧之 ASCII 限定相左，三端分词遂不一致。
CJK_RANGES = (
    (0x3400, 0x4DBF),   # 扩展 A
    (0x4E00, 0x9FFF),   # 基本区
    (0xF900, 0xFAFF),   # 兼容表意文字
    (0x20000, 0x2FA1F),  # 扩展 B–F ＋ 兼容补充
    (0x30000, 0x323AF),  # 扩展 G、H
)

# 停用字：检索命中无意义却占索引空间
STOP_CHARS = set("的了是在和与及或而之其此则为以于乎者也矣焉哉邪耶耳而已又亦且夫盖凡若诸彼其中之者一二三四五六七八九十百千万亿零〇")

# Markdown 图片语法 → HTML
IMG_RE = re.compile(r'!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)')
# 已转成 HTML 的 <img> 标签（语料导入器的输出形式）
#   <img src="../../assets/figures/B/B10p0398_01.gif" alt="…" loading="lazy" decoding="async" />
HTML_IMG_RE = re.compile(r'<img\b[^>]*?\bsrc="([^"]+)"[^>]*?(?:/>|>)', re.I)
# Markdown 链接语法 → HTML（去掉链接，保留文字）
LINK_RE = re.compile(r'\[([^\]]*)\]\(([^)]*)\)')
# 标题
H_RE = re.compile(r'^(#{1,6})\s+(.*)$')
# 强调
BOLD_RE = re.compile(r'\*\*(.+?)\*\*')
ITALIC_RE = re.compile(r'(?<!\*)\*([^*\n]+)\*(?!\*)')
# 行内标记残留
CODE_RE = re.compile(r'`([^`]+)`')
# 硬换行（两空格结尾）
TRAILING_NL_RE = re.compile(r'\s*  \n')

FRONT_MATTER_RE = re.compile(r'^---\n(.*?)\n---\n', re.S)

# 生僻字对照表：字符 → CBETA 字形图（构建期载入，供 inline() 替换）
GAIJI: dict[str, str] = {}
# 由对照表编出之「生僻字」正则，载入后重建
GAIJI_RE: re.Pattern = re.compile(r"(?!x)x")
# 生僻字 → 私有区码位之映射（`str.translate` 用；载入后重建）
GAIJI_TRANS: dict[int, int] = {}
# 私有区码位 → 生僻字（还原时查之）
GAIJI_REV: dict[int, str] = {}
# 私有区码位之正则（还原时匹配之；命中极少，故极快）
GAIJI_PRIV_RE: re.Pattern = re.compile(r"(?!x)x")

# ── 导读：手写之导读文章（共享层 `content/guide/`）────────────────
#
# 承 Web 站旧法：按**档号**显式映射，并入对应经典正文末尾（「义理提要」
# 标题下）；同篇多篇导读者，后篇之各级标题冠以分节题。导读档案为
# 手工维护之内容（非生成物），自 Web 站迁入共享层后由本脚本读取。
GUIDE_DIR = ROOT / "packages" / "sutra-shared" / "content" / "guide"

GUIDE_TO_CANON_ID: dict[str, str] = {
    "xin-jing.md": "T0251",              # 般若波罗蜜多心经
    "jin-gang-jing.md": "T0235",         # 金刚般若波罗蜜经
    "a-mi-tuo-jing.md": "T0366",         # 佛说阿弥陀经
    "fa-hua-pu-men-pin.md": "T0262",     # 妙法莲华经（普门品）
    "di-zang-jing.md": "T0412",          # 地藏菩萨本愿经
    "wei-mo-jing.md": "T0475",           # 维摩诘所说经
    "da-zhi-du-lun.md": "T1509",         # 大智度论
    "cheng-wei-shi-lun.md": "T1585",     # 成唯识论
    "qi-xin-lun.md": "T1666",            # 大乘起信论
    "tan-jing-xing-you.md": "T2008",     # 六祖大师法宝坛经·行由品
    "tan-jing-ji-yuan.md": "T2008",      # 六祖大师法宝坛经·机缘品
    "lin-ji-lu.md": "T1985",             # 镇州临济慧照禅师语录
    "chuan-xin-fa-yao.md": "T2012A",     # 黄檗山断际禅师传心法要
    "wu-men-guan.md": "T2005",           # 无门关
    "chuan-deng-lu.md": "T2076",         # 景德传灯录
    "wu-deng-hui-yuan.md": "X1565",      # 五灯会元
}


def guide_sections(path: Path) -> tuple[str, str]:
    """取出导读之标题与提要正文（标题层级下沉一级；与旧导入器同法）。"""
    text = path.read_text(encoding="utf-8")
    if text.startswith("---"):
        end = text.index("\n---", 3)
        text = text[end + 4:]
    body = text.strip()
    m = re.search(r"^##\s+.*(义理提要|内容提要|提要).*$", body, re.M)
    if m:
        body = body[m.end():]
    else:
        body = re.sub(r"^#\s+.*\n+", "", body, count=1)
        body = re.sub(r"^>\s+.*\n+", "", body, count=1)
    body = re.sub(r"^(#{2,6})\s", lambda mm: "#" + mm.group(1) + " ", body, flags=re.M)
    return path.stem, body.strip()


def append_guides(body: str, canon_id: str) -> tuple[str, str]:
    """将映射于此档号之导读并入正文末尾，返回（新正文、导读题串）。"""
    files = [f for f, cid in GUIDE_TO_CANON_ID.items() if cid == canon_id]
    if not files:
        return body, ""
    parts: list[str] = []
    titles: list[str] = []
    for n, gfile in enumerate(files):
        gpath = GUIDE_DIR / gfile
        if not gpath.is_file():
            print(f"警告：导读档缺失 {gpath}", file=sys.stderr)
            continue
        gtitle, gbody = guide_sections(gpath)
        if not gbody:
            continue
        if n > 0:
            # 同篇第二篇起，标题冠以分节题（「·」后之题；无则取档名）
            label = gtitle.split("·")[-1].strip() or gfile
            gbody = re.sub(r"^(#{3,4})\s", lambda mm: f"{mm.group(1)} {label} · ",
                           gbody, flags=re.M)
        parts.append(gbody)
        titles.append(gtitle)
    if not parts:
        return body, ""
    merged = body.rstrip() + "\n\n## 义理提要（本站导读）\n\n" + "\n\n".join(parts) + "\n"
    return merged, "、".join(titles)


def load_gaiji(path: Path, quiet: bool = False) -> None:
    """载入生僻字对照表。

    `quiet` 者不打印提示 —— 子进程并行载入时用之（免十余份提示
    交错于构建日志）。
    """
    global GAIJI, GAIJI_RE, GAIJI_TRANS, GAIJI_REV, GAIJI_PRIV_RE
    if not path.is_file():
        if not quiet:
            print(f"提示：未找到生僻字对照表 {path}（生僻字将显示为豆腐块）")
        GAIJI_RE = re.compile(r"(?!x)x")
        GAIJI_TRANS, GAIJI_REV = {}, {}
        GAIJI_PRIV_RE = re.compile(r"(?!x)x")
        return
    try:
        GAIJI = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as e:
        if not quiet:
            print(f"提示：生僻字对照表解析失败（{e}），跳过")
        GAIJI = {}
        GAIJI_RE = re.compile(r"(?!x)x")
        GAIJI_TRANS, GAIJI_REV = {}, {}
        GAIJI_PRIV_RE = re.compile(r"(?!x)x")
        return
    GAIJI_RE = build_gaiji_regex()
    GAIJI_TRANS, GAIJI_REV = build_gaiji_translate()
    GAIJI_PRIV_RE = build_gaiji_priv_re()
    if not quiet:
        print(f"生僻字对照表：{len(GAIJI):,} 字")


def is_cjk(ch: str) -> bool:
    cp = ord(ch)
    for lo, hi in CJK_RANGES:
        if lo <= cp <= hi:
            return True
    return False


def parse_front_matter(raw: str) -> tuple[dict, str]:
    """解析 front matter。返回 (元数据, 正文)。"""
    m = FRONT_MATTER_RE.match(raw)
    if not m:
        return {}, raw
    block, body = m.group(1), raw[m.end():]

    meta: dict = {}
    # 逐行解析；列表与标量皆可，值可为双引号字符串、裸数字或 [a, b] 形式
    for line in block.split("\n"):
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        if ":" not in line:
            continue
        key, _, val = line.partition(":")
        key = key.strip()
        val = val.strip()
        if not key:
            continue
        if val.startswith('"') and val.endswith('"') and len(val) >= 2:
            meta[key] = val[1:-1]
        elif val.startswith("[") and val.endswith("]"):
            items = [x.strip().strip('"') for x in val[1:-1].split(",")]
            meta[key] = [x for x in items if x]
        else:
            meta[key] = val
    return meta, body


def to_int(v: str | None, default: int = 0) -> int:
    if not v:
        return default
    try:
        return int(str(v).split(".")[0])
    except ValueError:
        return default


# ── 新式 Markdown 语料（sutra_md_zh）───────────────────────────────
#
# 该批语料不用 YAML front matter，而以标题 + 引用块记元数据：
#
#     # 佛说目连问戒律中五百轻重事
#
#     > **藏经**：大正新修大藏经（大正藏）　**册次** 第 24 册（T24）　**编号** No. 1483（T1483a）　**部类** 律部　**卷次** 1 卷　**篇幅** 19,767 字
#     > **作者（译者）**：后秦弘始年佛陀耶舍共竺佛念译
#     > **卷／品**：22 卷 · 13 品
#
#     ---
#
#     ## 目录
#
#       - [长阿含经序](#长阿含经序)
#
#     ### 长阿含经序
#
#     长安释僧肇述
#
# 解析要点：
#   * 元数据在首个 `---` 分隔线**之前**，正文在其后；
#   * `## 目录` 一节为篇内目次，链接指向正文标题，故不取为正文
#     （否则目录与正文重复，且锚点链接在桌面端无用）；
#   * 正文自首个 `###` 或 `##` 标题起。
META_LINE_RE = re.compile(r"^>\s*\*\*([^*]+)\*\*[：:]\s*(.+?)\s*$")
# 同一行内可有多组字段，以全角空格（U+3000）分隔
#   「…（大正藏）　**册次** 第 24 册（T24）　**编号** …」
META_SPLIT_RE = re.compile(r"　+|\s{2,}")
CHAP_NUM_RE = re.compile(r"No\.\s*([0-9A-Za-z\-]+)")
VOL_RE = re.compile(r"（([A-Za-z]*\d+[^）]*)）")
COUNT_RE = re.compile(r"([\d,]+)\s*字")
# 册次之形如「第 24 册（T24）」—— 取其括注外之文字（「第 24 册」）
BOOK_TEXT_RE = re.compile(r"^(.+?)\s*（[^）]*）\s*$")

# **元数据键名之繁简两式** —— 繁体语料（`sutra_md_tw`）用繁体键
# （藏經／編號／冊次／部類），简体语料用简体键；键名若不兼容，
# 则繁体语料之藏经／部类／册次**尽皆落空**（曩者繁体篇首档之
# `canon`／`canonName`／`division` 皆为空 —— 繁体模式下之阅读页
# 与导出皆无藏经信息，即由此而来）。
META_KEY_ALIASES: dict[str, tuple[str, ...]] = {
    "藏经": ("藏经", "藏經"),
    "编号": ("编号", "編號"),
    "册次": ("册次", "冊次"),
    "部类": ("部类", "部類"),
    "卷次": ("卷次",),
    "篇幅": ("篇幅",),
}


def meta_get(meta: dict, key: str) -> str:
    """取元数据之某键 —— **兼容繁简两式之键名**。"""
    for alias in META_KEY_ALIASES.get(key, (key,)):
        v = meta.get(alias)
        if v:
            return str(v)
    return ""


def parse_md_source(raw: str) -> tuple[dict, str]:
    """
    新式 Markdown 语料 → (元数据, 正文)。

    元数据取标题与首个分隔线之前的引用块；正文取分隔线之后、
    去掉「## 目录」一节者。
    """
    lines = raw.split("\n")

    title = ""
    meta: dict = {}
    head_end = 0
    in_head = True

    for i, line in enumerate(lines):
        stripped = line.strip()
        if in_head and stripped.startswith("# ") and not title:
            title = stripped[2:].strip()
            head_end = i + 1
            continue
        if in_head and stripped == "---":
            in_head = False
            head_end = i + 1
            break
        if in_head:
            mm = META_LINE_RE.match(stripped)
            if mm:
                key, val = mm.group(1).strip(), mm.group(2).strip()
                # 一行多组字段：以全角空格分隔，各自成键
                # 段内之形如「**册次** 第 24 册（T24）」（** 后为半角空格，无冒号），
                # 故冒号可有可无。
                parts = META_SPLIT_RE.split(val)
                if len(parts) > 1:
                    for part in parts:
                        part = part.strip()
                        if not part:
                            continue
                        km = re.match(r"^\*\*([^*]+)\*\*[：:]?\s*(.*)$", part)
                        if km:
                            meta[km.group(1).strip()] = km.group(2).strip()
                        elif key not in meta:
                            meta[key] = part
                else:
                    meta[key] = val

    body = "\n".join(lines[head_end:])

    # 去掉「## 目录」一节（自该标题起，至下一个同级或更高级标题止）
    body = strip_toc_section(body)

    # 元数据 → 桌面端字段
    canon_full = meta_get(meta, "藏经")
    canon_name = ""
    canon = ""
    vol = ""
    if canon_full:
        # 「大正新修大藏经（大正藏）」→ 藏名=大正藏
        parts = re.split(r"[（(]([^）)]+)[）)]", canon_full)
        canon_name = parts[1].strip() if len(parts) > 1 else canon_full.strip()
    num_line = meta_get(meta, "编号")
    if num_line:
        # 编号有二式：
        #   「No. 1483（T1483a）」—— 流水号 + 藏经编号（藏于括注）
        #   「C1666」            —— 即藏经编号本身（中华藏、国图善本等）
        vm = VOL_RE.search(num_line)
        if vm:
            canon = vm.group(1)
            vol = vm.group(1)
        else:
            cm = CHAP_NUM_RE.search(num_line)
            if cm:
                # 「No. 1483」而无括注者，取其本身
                canon = cm.group(1)
            else:
                # 「C1666」式：取首个编号样式之字串
                am = re.match(r"\s*([A-Za-z]*\d+[A-Za-z\-]*)", num_line)
                if am:
                    canon = am.group(1)
                    vol = am.group(1)
    # 册次（如「第 24 册」）—— **具体目录**之一（藏之第几册）
    book = ""
    book_raw = meta_get(meta, "册次")
    if book_raw:
        bm = BOOK_TEXT_RE.match(book_raw)
        book = (bm.group(1) if bm else book_raw).strip()

    juan = to_int(re.sub(r"[^\d]", "", meta_get(meta, "卷次")) or "0")
    cnt = COUNT_RE.search(meta_get(meta, "篇幅"))
    text_len = to_int(cnt.group(1).replace(",", "")) if cnt else 0

    byline = meta.get("作者（译者）", "") or meta.get("作者", "") or meta.get("译者", "")
    if not byline:
        byline = byline_from_body(body)
    byline_label = "著者·译者" if byline else ""

    out = {
        "title": title,
        "title_trad": "",
        "translator": byline,
        "translator_label": byline_label,
        "dynasty": "",
        "division": meta_get(meta, "部类"),
        "canon": canon,
        "canon_name": canon_name,
        "volume": vol,
        "book": book,
        "juan_count": juan,
        "text_length": text_len,
        "tags": [t for t in [meta.get("部类", ""), canon_name] if t],
        "summary": "",
        "guide": "",
    }
    return out, body


def strip_toc_section(body: str) -> str:
    """去掉「## 目录」一节（及其后的目录条目），至下一个同级标题止。"""
    lines = body.split("\n")
    out: list[str] = []
    i = 0
    n = len(lines)
    while i < n:
        stripped = lines[i].strip()
        if stripped.startswith("## ") and stripped[3:].strip() in ("目录", "目次"):
            # 跳过目录标题、其后的空行与目录条目，至下一个标题止
            i += 1
            while i < n:
                s = lines[i].strip()
                if s.startswith("#"):
                    break
                # 目录条目皆以「- 」或「  - 」开头
                if s.startswith("- ") or s.startswith("-") or s == "":
                    i += 1
                    continue
                break
            # 跳过目录后可能存在的分隔线
            while i < n and lines[i].strip() in ("", "---"):
                i += 1
            continue
        out.append(lines[i])
        i += 1
    return "\n".join(out)


# 著者／译者之署名（多在正文开头）
#   「后汉安息国三藏安世高译」「失译人名今附东晋录」「长安释僧肇述」
BYLINE_RE = re.compile(
    r"^(?:"
    r"(?:[一-鿿]{0,6}(?:国|朝|代|时|年|年间|沙门|法师|尊者|禅师|上师|大师|比丘|比丘尼|优婆塞|居士|居士)?\s*)?"
    r"(?:三藏|二藏|译经|传教|弘法)?\s*"
    r"(?P<name>[一-鿿·]{2,12}?)(?:等)?"
    r"\s*(?P<verb>译|撰|述|编|集|注|疏|记|译述|笔受|口授|共译|重译|补注|校订|整理|校勘|编纂|编修)?"
    r"\s*$"
    r"|失译(?:人名)?[^\n]{0,20}$"
    r"|[^\n]{0,20}撰$"
    r")"
)
# 正文开篇之常语（非署名）
NOT_BYLINE = (
    "如是我闻", "闻如是", "如是我聞", "一時佛", "一时佛", "稽首", "如是我聞",
)
# 非署名之常题（「目录」「编辑说明」「……卷上」「……序」等）
NOT_BYLINE_TAIL = ("目录", "目次", "编辑说明", "凡例", "序", "跋", "后序", "序例")


def byline_from_body(body: str) -> str:
    """
    自正文开头取著者／译者之署名。

    新式语料多不设「作者（译者）」字段，署名常在正文首数行，
    如「后汉安息国三藏安世高译」「长安释僧肇述」「失译人名今附东晋录」。
    取正文前若干行中首个形似署名者；宁缺勿滥 —— 不像则不取。
    """
    seen = 0
    for raw in body.split("\n"):
        line = raw.strip()
        if not line:
            continue
        if line.startswith("#"):
            continue
        if line.startswith("-"):
            continue
        if line.startswith(">"):
            continue
        if re.match(r"^\*\*[^*]+\*\*", line):
            continue
        # 「No. 13 [No. 1(10)]」之类编号行
        if re.match(r"^(No\.|\[)", line):
            continue
        seen += 1
        if seen > 8:
            break
        if any(line.startswith(p) for p in NOT_BYLINE):
            continue
        # 过长者必非署名
        if len(line) > 30:
            continue
        # 题名之属（「…目录」「…编辑说明」「…卷上」「…序」）非署名
        if any(line.endswith(t) for t in NOT_BYLINE_TAIL):
            continue
        # 「失译人名…」自当取之
        if line.startswith("失译"):
            return line
        # 须含「译／撰／述」等动作字
        if not re.search(r"[译撰述编集注疏记編著编補校订录]", line):
            continue
        # 「××经」「××论」之类纯题名而无动作字者，已由上条排除；
        # 然「…集」「…记」等字亦见于题名，故再排除以动作字结尾者
        if re.search(r"[经论集记疏注篇品卷上卷下卷音义目录]\s*[(（]?(?:并序)?[)）]?\s*$", line) and "译" not in line:
            continue
        return line
    return ""


def load_sutra_index(sutra_dir: Path) -> dict[str, dict]:
    """
    载入 sutra_md/index.json（若存）。

    该索引载各档之繁体题名与原始资料等，本为 Web 站导入器所用。
    桌面端亦取之，以补繁体题名（`title_trad`）—— 新式语料之 markdown
    标题已转简体，繁体题名唯索引中有之。

    返回：档号（大写）→ {title_trad, source, publisher, ...}
    """
    idx = sutra_dir / "index.json"
    if not idx.is_file():
        return {}
    try:
        data = json.loads(idx.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}
    out: dict[str, dict] = {}
    for d in data.get("directories", []):
        for w in d.get("works", []):
            meta = w.get("meta") or {}
            item = str(w.get("item_id") or meta.get("id") or "").upper()
            if item:
                out[item] = meta
    return out


#: 档号（藏经编号）之形：字母 1–3 位 ＋ 数字 2–5 位 ＋ 可选尾字母
#:
#: 真档号非一律「字母＋三四位数字」—— 实测若拘于 `^[A-Z]\d{3,4}$`，
#: 则误弃 670 篇真档（如 `JB282` 藏码两字母、`ZWa073`、`Ba001`、
#: `GA0002`、`T2012A` 之尾字母）。故取此宽式。
#: 而「README」「CHANGELOG」无数字，仍自动排除
#: （实测全库 4,745 篇简体中唯此二者不合此式）。
CANON_ID_RE = re.compile(r"^[A-Za-z]{1,3}\d{2,5}[A-Za-z]?$")

#: 非佛经之文档名（大小写不敏感）—— 语料目录中之说明档，非经文
NON_SUTRA_NAMES = frozenset({"readme", "changelog"})


#: 已知之缺配（简体有而繁体无者）—— **预期之缺**，列白名单不阻断
#:
#: 见上之 `KNOWN_MISSING_TW`（十二篇 G 系；`md verify` 明载为预期）。
#: 其余缺配（真缺档）即**构建失败** —— 缺一式之包不能繁简切换，勿放出。
EXPECTED_MISSING_TW = KNOWN_MISSING_TW


def iter_corpus_md(root: Path) -> list[Path]:
    """列出语料目录中之**佛经档**（按相对路径排序）。

    排除三者：文件名 `readme`／`changelog`（大小写不敏感）、
    以 `_` 开头者、不合档号之形者 ——
    语料目录中混有工具链之说明档（`README.md`／`CHANGELOG.md`），
    旧法以 `rglob("*.md")` 扫之，遂将其并入篇目集
    （产物 manifest 中可见 `readme`、`changelog` 两篇）。

    ⚠ 此过滤亦为**繁简配对护栏**之前提 —— 说明档本无繁体，
    若并入篇目集则恒被指为「缺繁体」，护栏遂误报。
    """
    out: list[Path] = []
    for p in root.rglob("*.md"):
        if not p.is_file():
            continue
        name = p.stem
        if name.lower() in NON_SUTRA_NAMES or name.startswith("_"):
            continue
        if not CANON_ID_RE.match(name):
            continue
        out.append(p)
    # 按相对路径排序 —— 遍历序随文件系统而异，排序则产物之序恒同
    out.sort(key=lambda p: str(p.relative_to(root)))
    return out


# ── 章节目录（依古制章节法）────────────────────────────────────────────────
#
# 阅读版之目录（md 之「## 目录」一节）只分卷／品两级 —— CBETA 之
# `cb:div` 所载之较细层级（分／章／节／序文／跋）在 `md build` 之
# 「卷品切块」中被降为正文段落，故读者于下拉目录中见不到
# 「流通分」「序分」「品」「章」「跋」等古制之章节名。
#
# 故另自 CBETA XML 直抽一份章节目录（工具链之 `md chapters`），
# 于构建期并入篇首档（`head.json` 之 `chapters`），
# 供阅读器之下拉目录呈现，并逐项**锚定正文段落**（点击即跳）。
#
# 锚定之法：以目录题文于正文段落中**首次出现**处为锚 —— 目录题
# 多为合并式（如「本地分中菩萨地第十五初持瑜伽处种姓品第一」），
# 故取其**首现**之段落，读者点击即达其所属之文。

CHAP_DIR_NAME = "chapters"


def load_chapters(chapters_dir: Path) -> dict[str, dict]:
    """载入章节目录（档号大写 → 章节树）。"""
    if not chapters_dir.is_dir():
        return {}
    out: dict[str, dict] = {}
    for p in chapters_dir.glob("*.json"):
        try:
            data = json.loads(p.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        cid = str(data.get("id") or p.stem).upper()
        if cid and data.get("chapters"):
            out[cid] = data
    return out


def flatten_chapters(nodes: list[dict], out: list[dict] | None = None) -> list[dict]:
    """章节树 → 扁平表（``level`` 即层级，读者据此缩进）。"""
    if out is None:
        out = []
    for nd in nodes or []:
        out.append({
            "level": int(nd.get("level") or 1),
            "kind": nd.get("kind") or "",
            "text": nd.get("title") or "",
        })
        flatten_chapters(nd.get("children") or [], out)
    return out


def _norm_anchor(s: str) -> str:
    """锚定用之题文归一（去空白、括号、序号前缀）。"""
    s = re.sub(r"[\s　]", "", s)
    s = re.sub(r"[〈〉《》()（）\[\]【】]", "", s)
    s = re.sub(r"^[（(]?[0-9０-９一二三四五六七八九十百千]+[）)、.．]?", "", s)
    return s


#: 汉字数字 → 阿拉伯数字（供「第 N 分」之匹配）
_CN_NUM = {
    "一": "1", "二": "2", "三": "3", "四": "4", "五": "5",
    "六": "6", "七": "7", "八": "8", "九": "9", "十": "10",
    "〇": "0", "零": "0",
}


def _cn_to_num(s: str) -> str:
    """汉字数字串 → 阿拉伯数字串（十／二十／二十一皆可）。"""
    if not s:
        return ""
    if all(c in _CN_NUM for c in s):
        # 逐位直译（「二十一」→「21」）；「十」单独者译「10」
        return "".join(_CN_NUM[c] for c in s)
    # 复合式（如「二十」「三十一」）
    m = re.fullmatch(r"([一二三四五六七八九])?十([一二三四五六七八九])?", s)
    if m:
        tens = _CN_NUM[m.group(1)] if m.group(1) else "1"
        ones = _CN_NUM[m.group(2)] if m.group(2) else "0"
        return tens + ones
    return ""


def _anchor_variants(text: str) -> list[str]:
    """一题文之锚定候选（归一）。

    CBETA 之简称（如「1 分」「2 分」）在正文中作全称
    （「第一分初大本经第一」）—— 故于简称之外，
    另生「第 N 分」之候选，以求锚定。
    """
    base = _norm_anchor(text)
    out = [base] if len(base) >= 3 else []
    m = re.fullmatch(r"([0-9]+)(.+)",
                     re.sub(r"[\s　]", "", text))
    if m:
        num, rest = m.groups()
        cn = {"1": "一", "2": "二", "3": "三", "4": "四", "5": "五",
              "6": "六", "7": "七", "8": "八", "9": "九", "10": "十"}
        if num in cn:
            cand = f"第{cn[num]}{rest}"
            if len(cand) >= 3:
                out.append(cand)
    return out


#: 归一题文拼接之分隔符 —— 正文与标题皆无此字符（`\0` 为控制符），
#: 故 `str.find()` 所得之命中绝不跨段
ANCHOR_SEP = "\0"

#: 「第 N 分」式之候选（CBETA 之简称「1 分」「2 分」在正文中作全称
#: 「第一分初大本经第一」）—— 供简称之目录项锚定
CN_NUM_FOR_ANCHOR: dict[str, str] = {
    "1": "一", "2": "二", "3": "三", "4": "四", "5": "五",
    "6": "六", "7": "七", "8": "八", "9": "九", "10": "十",
    "11": "十一", "12": "十二",
}


class _AnchorIndex:
    """锚定索引：归一题文 → 段号（并可自偏移反查段号）。

    * `exact` —— 段落题文之归一全形 → 首个同形段落之段号
      （归一不足三字者不入 —— 太短则多泛同，旧法亦然）；
    * `joined` —— 全篇段落题文以 `\\0` 相接之大串（**C 层查找**之载体）；
    * `offsets` —— 各段于 `joined` 中之起始偏移（偏移反查段号用）；
    * `pre` —— 「第 N 分」式候选 → 首个含者之段号。

    ⚠ **为何用大串而非逐段扫描**：旧法于每章条遍历全篇之段落键
    （`for pkey, pidx in index.items(): if cand in pkey`），
    复杂度 O(章条数 × 段数) —— 实测单篇 T2128（4,960 章条 × 38,009 段）
    锚定耗时 54 秒（其中模糊回退 738 次），全库 327.7 秒
    （占端到端 510 秒之 74.2%）。今改为一次拼接 ＋ `str.find()`
    （C 层）＋ 偏移反查，章条之查找自 O(段数) 降为 O(命中长度)。
    """

    __slots__ = ("exact", "joined", "offsets", "paras", "pre")

    def __init__(self, paragraphs: list[dict]) -> None:
        exact: dict[str, int] = {}
        offsets: list[int] = []
        paras: list[int] = []
        parts: list[str] = []
        pos = 0
        for i, p in enumerate(paragraphs):
            key = _norm_anchor(re.sub(r"<[^>]+>", "", p["t"]))
            if len(key) < 3:
                # 归一不足三字者不入索引（旧法亦然 —— 太短则多泛同）
                continue
            exact.setdefault(key, i)
            offsets.append(pos)
            paras.append(i)
            parts.append(key)
            pos += len(key) + len(ANCHOR_SEP)
        self.exact = exact
        self.joined = ANCHOR_SEP.join(parts)
        self.offsets = offsets
        self.paras = paras
        # 「第 N 分」式之候选 → 首个含者（旧法逐段求之，今一次查找即得：
        # 首个出现处即首个含者）
        pre: dict[str, int] = {}
        for num, cn in CN_NUM_FOR_ANCHOR.items():
            cand = f"第{cn}分"
            if cand in exact:
                # 已有同形之段题（其首现者即旧法所得）—— 不另置
                continue
            hit = self.find_containing(cand)
            if hit >= 0:
                pre[cand] = hit
        self.pre = pre

    def find_containing(self, cand: str) -> int:
        """首个其归一题文含 `cand` 者之段号（无则 -1）。"""
        if not cand:
            return -1
        pos = self.joined.find(cand)
        if pos < 0:
            return -1
        k = bisect.bisect_right(self.offsets, pos) - 1
        return self.paras[k]

    def pre_containing(self, cand: str) -> int:
        """「第 N 分」式候选键中含 `cand` 者之段号（无则 -1）。"""
        for key, hit in self.pre.items():
            if cand in key:
                return hit
        return -1

    def merged(self) -> dict[str, int]:
        """段落题文键 ＋「第 N 分」候选键（与旧法之 `index` 同构）。

        插入序亦与旧法同：段落题文键在前（段序），候选键在后
        （段号、候选名之序）—— 旧法之退化路径（`_fuzzy_anchor`）
        依此序取「最长之共有片段」，序不同则或异。
        """
        idx = dict(self.exact)
        for cand, hit in sorted(self.pre.items(), key=lambda kv: (kv[1], kv[0])):
            idx.setdefault(cand, hit)
        return idx


def anchor_chapters(
    chapters: list[dict],
    paragraphs: list[dict],
) -> list[dict]:
    """为章节目录逐项锚定正文段落。

    返回之每项：``{level, kind, text, para}`` —— ``para`` 为段落序号
    （读者点击即滚至该段）；**锚定不着者 ``para`` 为 -1**
    （仍可显示，但点击不移 —— 勿使其跳至篇首，误以为其有效）。

    ⚠ **锚不着即 -1，绝不承其前项** —— 旧法于皆不中者承其前项
    （父子相承：细分目当在其所属之卷／品处），实测全库 199,365 章条中
    28,857 条（14.5%）如此「承前项」—— 读者点了跳至他处，
    误以为其有效。今一律 -1（界上禁点，见 README／AGENTS 之约）。
    锚定之统计记于篇首档之 `anchorStats`（总数／锚着者／未锚者），
    便于复核。
    """
    idx = _AnchorIndex(paragraphs)
    index = idx.merged()

    out: list[dict] = []
    for nd in chapters:
        text = nd.get("text") or ""
        level = int(nd.get("level") or 1)
        para = -1
        for cand in _anchor_variants(text):
            hit = index.get(cand)
            if hit is not None:
                para = hit
                break
            # 合并式之题（如「本地分中菩萨地第十五初持瑜伽处种姓品第一」）
            # 之细分目（分／地／品）不独见，则取其**首段含者**为锚
            para = idx.find_containing(cand)
            if para >= 0:
                break
            # 段落题文皆不含者 —— 试「第 N 分」式之候选键
            para = idx.pre_containing(cand)
            if para >= 0:
                break
        if para < 0:
            # **逐字渐进** —— 细分目（如「五識身相應地」「十七地總說」）
            # 在合并式标题中只存其**片段**（如「本地分中五識身相應地第一」），
            # 故取其**最长之共有片段**为锚。
            para = _fuzzy_anchor(text, index)
        out.append({
            "level": level,
            "kind": nd.get("kind") or "",
            "text": text,
            "para": para,
        })
    return out


def _fuzzy_anchor(text: str, index: dict[str, int]) -> int:
    """逐字渐进之锚定 —— 取题文与正文标题之**最长共有片段**。

    细分目（如「五識身相應地」）在合并式标题（「本地分中五識身相應地第一」）
    中只存片段，故以共有片段为锚。

    ⚠ **提速之要**：旧法逐键逐位地试最长共有片段（每键 O(题文长²) 次
    查找），单篇 T2128 之模糊回退 738 次即占去锚定耗时之半。今加一
    **三字共有片段之预筛** —— 欲胜出者其共有片段须长于当前最佳，
    即须含三字；无三字之共有片段者必不能胜出，可径略过。
    （预筛仅在当前最佳已 ≥ 二字时启用 —— 彼时欲胜出者之共有片段
    必长于三字，筛之不伤语义。）
    """
    key = _norm_anchor(text)
    if len(key) < 3:
        return -1
    best = -1
    best_len = 0
    trigrams = [key[i:i + 3] for i in range(len(key) - 2)]
    for pkey, pidx in index.items():
        # 共有片段若长于当前最佳，则至少三字 —— 故无三字之共有片段者
        # 必不能胜出，可径略过（省去逐位试共有片段之耗时）
        if best_len >= 2 and not any(g in pkey for g in trigrams):
            continue
        # 共有片段之长
        n = 0
        for i in range(len(key)):
            for j in range(len(key) - i, best_len, -1):
                if key[i:i + j] and key[i:i + j] in pkey:
                    n = j
                    break
            if n > best_len:
                best_len = n
                best = pidx
            if n:
                break
        # 已有题文之全长之共有片段 —— 无人能胜，可止
        if best_len >= len(key):
            break
    # 共有片段须够长（至少三字），否则多为泛同之字（如「之」「第」）
    return best if best_len >= 3 else -1


def to_asset_url(rel: str) -> str:
    """
    相对路径 → 资源占位符。

    语料只存 `asset://<相对路径>`（如 `asset://figures/B/x.gif`）——
    安装位置各异，绝对 URL 须由 Rust 侧于运行时以实际资源目录拼出
    （Tauri 之 asset 协议以绝对路径匹配 scope）。
    """
    rel = rel.lstrip("/")
    if rel.startswith("localhost/"):
        rel = rel[len("localhost/"):]
    return "asset://" + rel


def rewrite_asset_url(url: str) -> str:
    """
    资源路径 → 桌面端协议。

    语料中的图片有两种形式：
      * 站点绝对路径 `/assets/figures/B/x.gif`
      * 相对路径     `../../assets/figures/B/x.gif`（导入器输出）
    两者皆归一为 `asset://figures/B/x.gif`，
    绝对 URL 由 Rust 侧于运行时补全。
    """
    url = url.strip()
    if url.startswith("asset://"):
        return to_asset_url(url[len("asset://"):])
    for prefix in ("../../assets/", "../assets/", "/assets/", "assets/"):
        if url.startswith(prefix):
            return to_asset_url(url[len(prefix):])
    return url


def chunk_paragraphs(paragraphs: list[dict], max_paras: int = 200) -> list[list[dict]]:
    """
    段落数组 → 块（每块至多 `max_paras` 段）。

    正文长者动辄数万段（《大智度论》二十三千余段），一次性载入
    则内存与解析皆重。故分块存之，读者下滚时按需取用
    （见 `src/lib/api.ts` 之 `getDocChunk`）。

    **以标题为界**：标题（level 2/3）另起一块，故块首常为标题，
    读者取块之时不必自其末接续。
    """
    chunks: list[list[dict]] = []
    buf: list[dict] = []

    def flush() -> None:
        if buf:
            chunks.append(buf[:])
            buf.clear()

    for p in paragraphs:
        # 标题另起一块
        if p.get("level") in (2, 3) and buf:
            flush()
        buf.append(p)
        if len(buf) >= max_paras:
            flush()
    flush()
    return chunks


def parse_doc(
    md: Path,
    sutra_index: dict,
    i: int,
    lang: str = "zh",
    chapters: list[dict] | None = None,
) -> dict:
    """
    解析单篇 Markdown —— **不写盘**（写盘见 `write_doc`）。

    拆分之由：构建期按篇并行（`multiprocessing`），子进程当只司
    「解析 → 段落化 → 锚定 → 分词」，写盘与索引构建留主进程 ——
    故解析与写盘须分作两段。

    返回之字典含：
      * `doc`   —— 篇目元数据（入 manifest 之 `docs`）；
      * `plain` —— 供检索之纯文本；
      * `assets`—— 本篇所引资源之相对路径；
      * `chunks`—— 段落分块（各块为一段落数组）；
      * `toc`   —— 篇目目次（h2／h3）；
      * `chapters` —— 章节目录（已锚定，`para` 为段号）；
      * `anchorStats` —— 锚定之统计（总数／锚着者／未锚者）。
    """
    raw = md.read_text(encoding="utf-8")
    # 两种语料格式：无 YAML front matter 者（新式 Markdown），
    # 以标题 + 引用块记元数据；有其者（旧式）仍依 front matter。
    if FRONT_MATTER_RE.match(raw):
        meta, body = parse_front_matter(raw)
    else:
        meta, body = parse_md_source(raw)

    doc_id = md.stem.lower()

    # 导读并入正文末尾（按档号映射；仅简体版 —— 繁体为底本原貌不掺导读）
    guide_titles = ""
    if lang == "zh":
        body, guide_titles = append_guides(body, md.stem.upper())

    paragraphs = markdown_to_paragraphs(body)
    # 供检索的纯文本
    plain = " ".join(p["t"] for p in paragraphs)
    # 去掉标签后的可搜文本
    plain = re.sub(r"<[^>]+>", "", plain)

    # 本篇所引资源（简繁两版共用一套资源，故主进程取其并集）
    doc_assets = collect_assets(body)
    # 正文配图（figures）之幅数：旧式语料之元数据或载 `image_count`，
    # 新式（标题后引用块）无此字段，故自本篇正文回算之 ——
    # 含图标识（ImageMark）依此数而显；生僻字字形图于渲染期注入，
    # 非正文配图，不计入。
    figure_count = sum(1 for a in doc_assets if a.startswith("figures/"))

    # 繁体题名（自 index.json；简体题名已自 markdown 标题得之）
    idx_meta = sutra_index.get(md.stem.upper(), {})
    title_trad = str(idx_meta.get("title") or "")

    doc = {
        "id": doc_id,
        "title": meta.get("title", doc_id),
        "titleTrad": title_trad,
        "byline": meta.get("translator") or meta.get("author") or "",
        "bylineLabel": meta.get("translator_label") or meta.get("author_label") or "著者·译者",
        "dynasty": meta.get("dynasty", ""),
        "division": meta.get("division", ""),
        "canon": meta.get("canon", ""),
        "canonName": meta.get("canon_name", ""),
        "volume": meta.get("volume", ""),
        "book": meta.get("book", ""),
        "juanCount": to_int(meta.get("juan_count")),
        "textLength": to_int(meta.get("text_length")),
        "imageCount": to_int(meta.get("image_count")) or figure_count,
        "summary": meta.get("summary", ""),
        "tags": meta.get("tags", []) if isinstance(meta.get("tags"), list) else [],
        "order": to_int(meta.get("order"), i),
        # 导读：并入正文者之题名（首页「精选导读」以此为标记）
        "guide": guide_titles or meta.get("guide", ""),
    }

    # 正文分块：各块一档，读者按需取之（首块之元数据随篇首档）
    chunks = chunk_paragraphs(paragraphs)
    # 篇首档：元数据 + 块数 + 各块段数 + 标题目次
    toc = [
        {"level": p["level"], "text": re.sub(r"<[^>]+>", "", p["t"])}
        for p in paragraphs
        if p.get("level") in (2, 3)
    ]
    out: dict = {
        "doc": doc,
        "plain": plain,
        "assets": sorted(doc_assets),
        "chunks": chunks,
        "toc": toc,
        "paragraphCount": len(paragraphs),
        "chunkCount": len(chunks),
    }
    # 章节目录（依古制章节法；自 CBETA XML 直抽）——
    # 逐项锚定正文段落，读者点击目录即滚至其处。
    # 入参 `chapters` 为**已扁平化**之表（`text` 字段）。
    if chapters:
        anchored = anchor_chapters(chapters, paragraphs)
        out["chapters"] = anchored
        # 锚定之统计 —— 便于复核（锚不着者一律 -1，见 `anchor_chapters`）
        n_anchored = sum(1 for c in anchored if c["para"] >= 0)
        out["anchorStats"] = {
            "total": len(anchored),
            "anchored": n_anchored,
            "unanchored": len(anchored) - n_anchored,
        }
    return out


def chunk_payloads(parsed: dict, chunks_per_file: int = 0) -> list[tuple[str, str]]:
    """
    分块档之（档名、内容）清单。

    档式有二（见 `CHUNKS_PER_FILE` 之注）：
      * **按块分档**（`chunks_per_file` 为 0）—— 每块一档 `<n>.json`，
        内容为段落数组；桌面端为裸目录，无 zip 条目上限，用之；
      * **归组**（`chunks_per_file` 为 N）—— 每 N 块并作一档 `g<k>.json`，
        内容为**块数组**；移动端为 APK／HAP（zip 容器，单档条目上限
        65,535），用之。

    ⚠ **归组亦于此处直接写出**（不另设「复制 → 反序列化 → 再序列化」
    之后处理）—— 旧法于移动端逐块 `json.loads` 再 `json.dumps`
    （实测 24.9 秒），今解析与写出同在一处，一遍而成。
    """
    chunks = parsed["chunks"]
    out: list[tuple[str, str]] = []
    if chunks_per_file > 0:
        for k, start in enumerate(range(0, len(chunks), chunks_per_file)):
            group = chunks[start:start + chunks_per_file]
            out.append((
                f"g{k}.json",
                json.dumps(group, ensure_ascii=False, separators=(",", ":")),
            ))
    else:
        for ci, chunk in enumerate(chunks):
            out.append((
                f"{ci}.json",
                json.dumps(chunk, ensure_ascii=False, separators=(",", ":")),
            ))
    return out


def head_dict(parsed: dict, chunks_per_file: int = 0) -> dict:
    """篇首档（`head.json`）之内容。"""
    # `paragraphCount` —— 全篇之段数（非已载之段）。
    # 必载之：正文分块装载，读者所见之 `doc.paragraphs.length` 仅为**已载**之段，
    # 故进度百分之分母不可取之（会随装载而变），须取全篇之段数。
    head = {
        **parsed["doc"],
        "chunks": parsed["chunkCount"],
        "paragraphCount": parsed["paragraphCount"],
        "toc": parsed["toc"],
    }
    if parsed.get("chapters"):
        head["chapters"] = parsed["chapters"]
        head["anchorStats"] = parsed["anchorStats"]
    if chunks_per_file > 0:
        # 归组式之自述 —— 桌面端 `corpus.rs` 依此而辨档式
        # （有其字段即归组式，缺则按块分档式；此坑已踩 2026-12-10）
        head["chunksPerFile"] = chunks_per_file
    return head


def write_doc(lang_dir: Path, parsed: dict, chunks_per_file: int = 0) -> None:
    """写出单篇之分块档与篇首档（`head.json` ＋ 各块）。"""
    doc_dir = lang_dir / parsed["doc"]["id"]
    doc_dir.mkdir(parents=True, exist_ok=True)
    for name, text in chunk_payloads(parsed, chunks_per_file):
        (doc_dir / name).write_text(text, encoding="utf-8")
    (doc_dir / "head.json").write_text(
        json.dumps(head_dict(parsed, chunks_per_file), ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )


def markdown_to_paragraphs(body: str) -> list[dict]:
    """
    Markdown → 段落数组。

    每段为 {"t": html, "level": n}；level 0 为正文段落，
    2/3 对应 h2/h3（用于篇目目录）。行内标记转 HTML。

    新式语料之正文以 Markdown 为主，故此处兼理：
      * 水平线（`---` / `***`）—— 仅为分节之界，不入正文；
      * 无序列表（`- ` / `* `）—— 各成一段，前缀 `<ul><li>` 之记，
        以免列表项与上下段黏连；
      * 引用块（`> `）—— 各成一段，前缀 `<blockquote>`。
    """
    paragraphs: list[dict] = []
    buf: list[str] = []

    def flush() -> None:
        if not buf:
            return
        text = "".join(buf).strip()
        buf.clear()
        if not text:
            return
        paragraphs.append({"t": inline(text), "level": 0})

    for raw_line in body.split("\n"):
        line = raw_line.rstrip()
        stripped = line.strip()
        if not stripped:
            flush()
            continue
        # 水平线：分节之界，不入正文
        if re.fullmatch(r"(-{3,}|\*{3,}|_{3,})", stripped):
            flush()
            continue
        hm = H_RE.match(line)
        if hm:
            flush()
            level = len(hm.group(1))
            if level >= 6:
                level = 5
            paragraphs.append({"t": inline(hm.group(2).strip()), "level": level})
            continue
        # 图片独占一行 → 单独成段（渲染时居中）
        if stripped.startswith("!["):
            flush()
            paragraphs.append({"t": inline(stripped), "level": 0, "img": True})
            continue
        # 无序列表项：以「‣ 」前缀标之，渲染时转为 <li>
        lm = re.match(r"^\s*[-*+]\s+(.*)$", line)
        if lm:
            flush()
            paragraphs.append({"t": inline(lm.group(1).strip()), "level": 0, "li": True})
            continue
        # 引用块：以「❝ 」前缀标之，渲染时转为 <blockquote>
        if stripped.startswith(">"):
            flush()
            paragraphs.append({"t": inline(stripped.lstrip('> ').strip()), "level": 0, "quote": True})
            continue
        buf.append(line)
    flush()
    return paragraphs


def inline(text: str) -> str:
    """
    行内 Markdown → HTML。

    顺序要紧：先保护正文里的裸 `<`/`>`（转义），再插入标记，
    否则生成的 `<img>`/`<strong>` 自身会被转义成 `&lt;img`。
    故以占位符暂存生成的标签，最后还原。
    """
    text = TRAILING_NL_RE.sub("\n", text)

    # 1. 取出语料中既有的 <img> 标签（语料导入器的输出形式）
    html_imgs: list[str] = []

    def _stash_html_img(m: re.Match) -> str:
        html_imgs.append(m.group(0))
        return f"\x01HI{len(html_imgs) - 1}\x01"

    text = HTML_IMG_RE.sub(_stash_html_img, text)

    # 2. Markdown 图片语法 → 同样暂存
    md_imgs: list[str] = []

    def _stash_md_img(m: re.Match) -> str:
        md_imgs.append(
            f'<img src="{rewrite_asset_url(m.group(2))}" alt="{escape_html(m.group(1))}" loading="lazy" decoding="async" />'
        )
        return f"\x01MI{len(md_imgs) - 1}\x01"

    text = IMG_RE.sub(_stash_md_img, text)

    # 3. 其余标记：转义前先生成，同样暂存
    marks: list[str] = []

    def _stash_link(m: re.Match) -> str:
        marks.append(f"<span>{m.group(1)}</span>")
        return f"\x01MK{len(marks) - 1}\x01"

    text = LINK_RE.sub(_stash_link, text)
    text = BOLD_RE.sub(lambda m: (marks.append(f"<strong>{m.group(1)}</strong>"), f"\x01MK{len(marks) - 1}\x01")[1], text)
    text = ITALIC_RE.sub(lambda m: (marks.append(f"<em>{m.group(1)}</em>"), f"\x01MK{len(marks) - 1}\x01")[1], text)
    text = CODE_RE.sub(lambda m: (marks.append(f"<code>{m.group(1)}</code>"), f"\x01MK{len(marks) - 1}\x01")[1], text)

    # 4. 生僻字 → CBETA 字形图（系统字体多无字形，故以图代字）
    #    与其余标签同理，生成的 <img> 须先暂存，否则会被转义成 &lt;img
    #
    #    性能：先以 `str.translate`（C 层查表）将生僻字映射至私有区码位，
    #    再以小正则（命中极少）还原 —— 旧法以 10,793 路 alternation
    #    逐行匹配，实测占段落化耗时之 92%（见 build_gaiji_translate 之注）。
    if GAIJI:
        gaiji_imgs: list[str] = []

        def _stash_gaiji(m: re.Match) -> str:
            gaiji_imgs.append(gaiji_img(GAIJI_REV[ord(m.group(0))]))
            return f"\x01GJ{len(gaiji_imgs) - 1}\x01"

        text = GAIJI_PRIV_RE.sub(_stash_gaiji, text.translate(GAIJI_TRANS))

    # 5. 正文裸文本转义（此时不含任何生成的标签）
    text = escape_html(text)

    # 6. 还原标签
    #    两类图片（语料既有之 <img> 与 Markdown 图片语法）须用**不同**占位前缀，
    #    否则索引相串而越界 —— 新式语料二者常在同一段中并存。
    def _restore(s: str) -> str:
        s = re.sub(r"\x01MK(\d+)\x01", lambda m: marks[int(m.group(1))], s)
        s = re.sub(r"\x01HI(\d+)\x01", lambda m: html_imgs[int(m.group(1))], s)
        s = re.sub(r"\x01MI(\d+)\x01", lambda m: md_imgs[int(m.group(1))], s)
        if GAIJI:
            s = re.sub(r"\x01GJ(\d+)\x01", lambda m: gaiji_imgs[int(m.group(1))], s)
        return s

    text = _restore(text)

    # 7. 既有 <img> 标签的 src 归一为 asset:// 协议
    #    生僻字图（class="gaiji"）已有 asset:// src 且带 class/alt/title，
    #    故跳过之，免得属性被抹掉。
    def _normalize_html_img(m: re.Match) -> str:
        tag = m.group(0)
        if 'class="gaiji"' in tag:
            return tag
        return f'<img src="{rewrite_asset_url(m.group(1))}" alt="" loading="lazy" decoding="async" />'

    text = HTML_IMG_RE.sub(_normalize_html_img, text)
    return text


def build_gaiji_regex() -> re.Pattern:
    """
    以对照表之键编出「生僻字」正则。

    键逐字转义后以 | 相接；因各键皆为单字，无需考虑多字组合。
    """
    if not GAIJI:
        return re.compile(r"(?!x)x")  # 永不匹配
    chars = sorted(GAIJI.keys(), key=len, reverse=True)
    return re.compile("|".join(re.escape(c) for c in chars))


# ── 生僻字之替换：私有区映射（性能）─────────────────────────────
#
# 旧法以 `GAIJI_RE`（10,793 路 alternation，模式长 21,585 字符）
# 逐行匹配 —— Python 之 `re` 无从优化如此巨之 alternation，
# 退化为逐位置逐分支尝试，实测占段落化耗时之 92%
# （90.86ms/篇 → 全库约 855s，占语料构建 39 分钟之大半）。
#
# 新法：生僻字先经 `str.translate`（C 层，查表）映射至**私有区码位**，
# 再以一小正则还原为字形图之 <img> 标记 ——
# 复杂度由 O(行数 × 词表) 降为 O(总字符数)，实测 75× 提速，
# 且输出（位置与内容）与之逐字相同。
#
# 私有区容量：Unicode 私有区共 137,468 码位，容 10,793 字绰绰有余。
# 正文为 CJK 文本，不含私有区字符，故映射无冲突；
# 惟仍校验之（若语料来源有变，可及时发现）。
PRIV_SEGMENTS: tuple[tuple[int, int], ...] = (
    (0xE000, 0xF8FF),      # 平面 0 之私有区（6,400）
    (0xF0000, 0xFFFFD),    # 平面 15 之私有区（65,534）
    (0x100000, 0x10FFFD),  # 平面 16 之私有区（65,534）
)


def build_gaiji_translate() -> tuple[dict[int, int], dict[int, str]]:
    """
    编出生僻字 → 私有区码位之映射（`str.translate` 用）。

    返回 (码位映射, 反查表)：
      * 码位映射：{原字之 codepoint: 私有区 codepoint}
      * 反查表：  {私有区 codepoint: 原字}
    """
    trans: dict[int, int] = {}
    rev: dict[int, str] = {}
    if not GAIJI:
        return trans, rev

    seg_i = 0
    next_cp = PRIV_SEGMENTS[0][0]
    # 按码位升序分配（确定性，同一对照表恒得同一映射）
    for ch in sorted(GAIJI.keys()):
        while seg_i < len(PRIV_SEGMENTS) and next_cp > PRIV_SEGMENTS[seg_i][1]:
            seg_i += 1
            next_cp = PRIV_SEGMENTS[seg_i][0] if seg_i < len(PRIV_SEGMENTS) else 0
        if seg_i >= len(PRIV_SEGMENTS):
            raise RuntimeError("私有区码位不足 —— 生僻字对照表过大")
        trans[ord(ch)] = next_cp
        rev[next_cp] = ch
        next_cp += 1
    return trans, rev


def build_gaiji_priv_re() -> re.Pattern:
    """
    编出私有区码位之正则（还原时匹配之）。

    私有区码位成段连续，故以字符类（区间）表示之，
    而非逐码位列举 —— 匹配极快（命中处仅生僻字之数）。
    """
    if not GAIJI_TRANS:
        return re.compile(r"(?!x)x")  # 永不匹配
    cps = sorted(GAIJI_TRANS.values())
    parts: list[str] = []
    for lo, hi in PRIV_SEGMENTS:
        seg = [c for c in cps if lo <= c <= hi]
        if not seg:
            continue
        # 段内码位连续（分配时逐一递增），故取首尾为区间
        parts.append(f"{re.escape(chr(min(seg)))}-{re.escape(chr(max(seg)))}")
    return re.compile("[" + "".join(parts) + "]")


def gaiji_img(ch: str) -> str:
    """生僻字 → CBETA 字形图之 <img> 标记。"""
    rel = GAIJI[ch]
    return (
        f'<img class="gaiji" src="{to_asset_url(rel)}" alt="{ch}" '
        f'title="{ch}" />'
    )


def escape_html(text: str) -> str:
    """转义 HTML 特殊字符。"""
    return (
        text.replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
    )


def tokenize(text: str) -> list[str]:
    """
    切分为检索词。

    中文按单字 + 二元组（bigram）；西文按单词。
    二元组让「般若」这类二字词命中率远高于单字，
    而单字保证召回完整。
    """
    tokens: list[str] = []
    buf_cjk: list[str] = []
    buf_latin: list[str] = []

    def flush_latin() -> None:
        if buf_latin:
            word = "".join(buf_latin).lower()
            if len(word) >= 2:
                tokens.append(word)
            buf_latin.clear()

    def flush_cjk() -> None:
        if not buf_cjk:
            return
        run = "".join(buf_cjk)
        for i, ch in enumerate(run):
            if ch not in STOP_CHARS:
                tokens.append(ch)
            if i + 1 < len(run):
                bg = run[i : i + 2]
                if bg not in STOP_CHARS:
                    tokens.append(bg)
        buf_cjk.clear()

    for ch in text:
        if is_cjk(ch):
            flush_latin()
            buf_cjk.append(ch)
        elif ch.isalnum():
            flush_cjk()
            buf_latin.append(ch)
        else:
            flush_cjk()
            flush_latin()
    flush_cjk()
    flush_latin()
    return tokens


def write_index(path: Path, inverted: dict[str, set[int]], min_docs: int) -> dict:
    """
    倒排索引落盘 —— **紧凑二进制格式**（magic YZJI + delta varint），非 JSON。

    格式与小体量之说明见共享层 `packages/sutra-shared/scripts/binary_index.py`
    —— 桌面端与移动端**共用该实现**，故两端之索引字节完全一致，
    可互换、可互校，一端所产出者为另一端所可读。
    """
    from binary_index import write_binary_index

    stats = write_binary_index(path, inverted, min_docs)
    stats["dropped"] = len(inverted) - stats["terms"]
    return stats



def encode_varint(value: int) -> bytes:
    """LEB128 变长整数。"""
    out = bytearray()
    while True:
        byte = value & 0x7F
        value >>= 7
        if value:
            out.append(byte | 0x80)
        else:
            out.append(byte)
            return bytes(out)


def collect_assets(text: str) -> set[str]:
    """从正文抽取所用到的资源相对路径。"""
    out: set[str] = set()
    urls: list[str] = []
    urls += [m.group(2) for m in IMG_RE.finditer(text)]
    urls += [m.group(1) for m in HTML_IMG_RE.finditer(text)]
    for url in urls:
        url = url.strip()
        for prefix in ("../../assets/", "../assets/", "/assets/", "assets/"):
            if url.startswith(prefix):
                out.add(url[len(prefix):])
                break
    return out


def _resolve(root: Path, path: str) -> Path:
    """相对路径相对仓库根解析，绝对路径原样返回。"""
    p = Path(path)
    return p if p.is_absolute() else (root / p)


# ── 按篇并行 ──────────────────────────────────────────────────────
#
# 「解析 md → 段落化 → 分词」为构建之重头（实测全库：分词 74.1 秒、
# 段落化 33.2 秒，而锚定旧法 327.7 秒 —— 今改 C 层查找）。
# 故此段按篇并行（`multiprocessing` 之 `imap`），**索引构建与写盘
# 留主进程**（产物之序与索引之序皆可控）。
#
# ⚠ **macOS 之 spawn**：子进程不继承父进程之全局态 ——
# 生僻字表（10,793 字之对照表 → `str.translate` 映射表与私有区正则）
# 须于子进程内重建（`_worker_init` 注入），否则生僻字将显示为豆腐块。
# ⚠ **产物之序须稳定**：`imap` 依输入序返回，故篇目之序与索引之
# 倒排项（篇号升序）皆不随并行度而变。

#: 子进程之状态（由 `_worker_init` 注入）
_WORKER_STATE: dict = {}

#: 并行之下限（篇数少于此则串行 —— 小批量无须付出 spawn 之代价）
_PARALLEL_MIN_DOCS = 4


def _worker_init(state: dict) -> None:
    """子进程之初始化：注入状态并载入生僻字表。

    ⚠ 生僻字表须于子进程内重建（macOS 之 spawn 不继承父进程之全局态）。
    """
    _WORKER_STATE.update(state)
    load_gaiji(Path(state["gaiji_path"]), quiet=True)


def _process_doc(task: tuple) -> dict:
    """子进程：解析一篇 → 段落化 → 锚定 → 分词 → 分块（**不写盘**）。

    入参：`(档路径, 语言, 章节目录, 篇序)`。
    返回：篇目元数据、块档之（名、内容）、篇首档之内容、检索用之词、
    资源清单、锚定统计 —— 皆为主进程写盘与建索引所需。
    """
    md_str, lang, chapters, order = task
    md = Path(md_str)
    per_file = int(_WORKER_STATE.get("chunks_per_file") or 0)
    parsed = parse_doc(md, _WORKER_STATE.get("sutra_index") or {}, order, lang, chapters)
    doc = parsed["doc"]
    out: dict = {
        "doc": doc,
        "chunk_files": chunk_payloads(parsed, per_file),
        "head": json.dumps(
            head_dict(parsed, per_file), ensure_ascii=False, separators=(",", ":")
        ),
        "assets": parsed["assets"],
        "paragraph_count": parsed["paragraphCount"],
        "chunk_count": parsed["chunkCount"],
    }
    if parsed.get("anchorStats"):
        out["anchor_stats"] = parsed["anchorStats"]
    if _WORKER_STATE.get("need_tokens"):
        # 索引取题名 + 提要 + 正文（正文权重低但需可搜）
        hay = (
            f"{doc['title']} {doc['titleTrad']} {doc['byline']} "
            f"{doc['canon']} {doc['division']} {doc['summary']} {parsed['plain']}"
        )
        out["tokens"] = sorted(set(tokenize(hay)))  # 篇内去重：一词一篇仅记一次
    return out


def process_docs(tasks: list[tuple], state: dict, jobs: int = 0):
    """按篇并行地解析（**结果依输入序返回**）。

    `jobs` ≤ 0 者取核数；篇数过少者则于本进程内串行 ——
    小批量（如单元验证）无须付出 spawn 之代价。
    """
    if jobs <= 0:
        jobs = os.cpu_count() or 1
    if jobs > 1 and len(tasks) >= _PARALLEL_MIN_DOCS:
        # ⚠ 显取 spawn —— macOS 之默认启动方式，行为与 CI（Linux）同，
        # 免「本机顺、CI 逆」之 surprises（Linux 之 fork 亦可，然
        # spawn 之行为两端一致，且不继承父进程之半开状态）
        ctx = multiprocessing.get_context("spawn")
        with ctx.Pool(
            processes=jobs, initializer=_worker_init, initargs=(state,)
        ) as pool:
            # `imap` 依输入序返回 —— 产物之序恒同
            yield from pool.imap(_process_doc, tasks, chunksize=1)
    else:
        _worker_init(state)
        for task in tasks:
            yield _process_doc(task)


def main() -> int:
    ap = argparse.ArgumentParser(description="构建桌面端语料包")
    ap.add_argument(
        "--sutra",
        default=SUTRA_MD_ROOT,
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
        default=SUTRA_ASSETS_ROOT,
        help="资源目录（默认共享层所定之 sutra_assets/）",
    )
    ap.add_argument(
        "--out",
        default="sutra-desktop/src-tauri/resources/corpus",
        help="输出目录（相对仓库根）",
    )
    ap.add_argument("--no-assets", action="store_true", help="不复制资源（调试用）")
    ap.add_argument("--no-index", action="store_true", help="不建倒排索引（调试用）")
    ap.add_argument(
        "--chapters",
        default="",
        help="章节目录目录（工具链 `md chapters` 之产出；缺则篇首档不含目录）",
    )
    ap.add_argument(
        "--chapters-tw",
        default="",
        help="繁体章节目录目录（缺则繁体篇首档不含目录）",
    )
    ap.add_argument(
        "--min-docs",
        type=int,
        default=2,
        help="词条最少命中篇数；单篇词无检索价值却占绝大多数体积（默认 2）",
    )
    ap.add_argument(
        "--gaiji",
        default="sutra-desktop/src/data/gaiji.json",
        help="生僻字对照表（字符 → 字形图相对路径）",
    )
    ap.add_argument(
        "--jobs",
        type=int,
        default=0,
        help="并行解析之进程数（0 = 取核数；1 = 串行）",
    )
    ap.add_argument(
        "--chunks-per-file",
        type=int,
        default=0,
        help=(
            "分块档式：0 = 按块分档（每块一档 <n>.json，桌面端本地语料用之）；"
            f"N > 0 = 归组（每 N 块并作一档 g<k>.json，移动端语料用之；"
            f"粒度取自共享层 corpus-constants.ts，现为 {CHUNKS_PER_FILE}）"
        ),
    )
    args = ap.parse_args()

    # 路径皆相对于仓库根解析，故脚本可自任意工作目录调用
    root = ROOT
    sutra_dir = _resolve(root, args.sutra)
    assets_dir = _resolve(root, args.assets)
    out_dir = _resolve(root, args.out)
    gaiji_path = _resolve(root, args.gaiji)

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

    # 正文以简繁两式分置：`sutra/zh` 与 `sutra/tw`
    sutra_root = out_dir / "sutra"
    zh_dir = sutra_root / "zh"
    if out_dir.exists():
        shutil.rmtree(out_dir)
    zh_dir.mkdir(parents=True, exist_ok=True)

    t0 = time.time()
    # 语料或平铺于一目录，或分置于部类子目录（如 sutra_md_zh/1_阿含部/…）。
    # 递归取之，以文件名（篇目编号）为标识，部类别已载于元数据。
    # ⚠ **只取佛经档**（排除 readme／changelog 与非档号之文件）——
    # 语料目录中混有工具链之说明档，旧法以 `rglob("*.md")` 扫之，
    # 遂将其并入篇目集（产物 manifest 中可见 readme、changelog 两篇）。
    md_files = iter_corpus_md(sutra_dir)
    print(f"扫描简体语料：{len(md_files)} 篇")

    load_gaiji(gaiji_path)
    # 章节目录（依古制章节法）—— 自 CBETA XML 直抽，工具链 `md chapters` 之产出
    chapters_all: dict[str, list[dict]] = {}
    if args.chapters:
        ch_dir = _resolve(root, args.chapters)
        if ch_dir.is_dir():
            raw_ch = load_chapters(ch_dir)
            for cid, data in raw_ch.items():
                chapters_all[cid] = flatten_chapters(data.get("chapters") or [])
            print(f"章节目录：{len(chapters_all):,} 档（依古制章节法）")
        else:
            print(f"（章节目录目录不存在：{ch_dir} —— 篇首档将不含目录）")
    # sutra_md/index.json（若存）—— 取繁体题名等
    sutra_index = load_sutra_index(sutra_dir)
    if sutra_index:
        print(f"档号索引：{len(sutra_index):,} 档（含繁体题名）")

    # 繁体章节目录（繁体底本原貌，故另出一份）
    chapters_tw_all: dict[str, list[dict]] = {}
    if args.chapters_tw:
        ch_tw_dir = _resolve(root, args.chapters_tw)
        if ch_tw_dir.is_dir():
            for cid, data in load_chapters(ch_tw_dir).items():
                chapters_tw_all[cid] = flatten_chapters(data.get("chapters") or [])
            print(f"繁体章节目录：{len(chapters_tw_all):,} 档")

    # 繁体语料（CBETA 底本原貌）—— 与简体并置同包；
    # 检索索引与 manifest 不依之而建（简繁两版篇目集略有出入）
    tw_dir = sutra_root / "tw"
    tw_files: list[Path] = []
    tw_index: dict = {}
    if not args.no_tw:
        tw_files = iter_corpus_md(tw_sutra_dir)
        tw_index = load_sutra_index(tw_sutra_dir)
        print(f"扫描繁体语料：{len(tw_files)} 篇")
    else:
        print("跳过繁体正文（--no-tw）")

    entries: list[dict] = []
    # 倒排索引：词 → 篇目下标数组（升序、篇内无重复）
    # 实测全库 2.2M 词 × 68M (词,篇) 对：旧式 set[int] 约 3GB，
    # array('H') 每对仅 2 字节、全索引约 0.8GB —— 内存受压之机器
    # （jetsam）下旧式构建曾被信号杀死（exit null，止于约 2000/4849）。
    # 篇目按下标升序处理，数组天然有序且无重复，索引字节与 set 式完全一致。
    # 'H' 之上限 65535，篇数（4,745）远在其下。
    inverted: dict[str, "array.array"] = {}
    used_assets: set[str] = set()

    # ── 解析（按篇并行）────────────────────────────────────────
    #
    # 「解析 md → 段落化 → 分词」为构建之重头（实测全库：分词 74.1 秒、
    # 段落化 33.2 秒；锚定旧法 327.7 秒 —— 今改 C 层查找）。
    # 故此段按篇并行（`multiprocessing` 之 `imap`），**索引构建与写盘
    # 留主进程**（产物之序与索引之序皆可控）。
    #
    # ⚠ **macOS 之 spawn**：子进程不继承父进程之全局态 ——
    # 生僻字表须于子进程内重建（`_worker_init` 注入）；
    # ⚠ **产物之序须稳定**：`imap` 依输入序返回，故篇目之序、
    # 索引之倒排项（篇号升序）皆不随并行度而变。
    state = {
        "gaiji_path": str(gaiji_path),
        "sutra_index": sutra_index,
        "chunks_per_file": args.chunks_per_file,
        "need_tokens": not args.no_index,
    }
    zh_tasks = [
        (str(md), "zh", chapters_all.get(md.stem.upper()), i)
        for i, md in enumerate(md_files)
    ]
    for i, res in enumerate(process_docs(zh_tasks, state, args.jobs)):
        doc = res["doc"]
        # 写盘（主进程）：分块档 ＋ 篇首档
        doc_dir = zh_dir / doc["id"]
        doc_dir.mkdir(parents=True, exist_ok=True)
        for name, text in res["chunk_files"]:
            (doc_dir / name).write_text(text, encoding="utf-8")
        (doc_dir / "head.json").write_text(res["head"], encoding="utf-8")
        used_assets.update(res["assets"])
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
                "book": doc["book"],
                "juanCount": doc["juanCount"],
                "textLength": doc["textLength"],
                "imageCount": doc["imageCount"],
                "summary": doc["summary"],
                "tags": doc["tags"],
                "order": doc["order"],
                "guide": doc["guide"],
                "paragraphCount": res["paragraph_count"],
                "chunkCount": res["chunk_count"],
            }
        )

        if not args.no_index:
            for tok in res["tokens"]:  # 篇内去重：一词一篇仅记一次
                arr = inverted.get(tok)
                if arr is None:
                    inverted[tok] = array.array("H", (i,))
                else:
                    arr.append(i)

        if (i + 1) % 500 == 0:
            print(f"  … {i + 1}/{len(md_files)}")

    # ── 零正文护栏（简体）────────────────────────────────────
    # 读者开篇一屏皆空者即坏档 —— 此类问题曾于 Web 站以体量上限
    # 静默略过逾千篇大档（如 T0848），故于构建端设闸：
    # 任一简体篇目无正文段落，即构建失败而列明篇目。
    empty_zh = [e["id"] for e in entries if e["paragraphCount"] == 0]
    if empty_zh:
        print(
            f"错误：{len(empty_zh)} 篇简体正文为空：{', '.join(empty_zh[:20])}"
            + ("…" if len(empty_zh) > 20 else ""),
            file=sys.stderr,
        )
        return 1

    # ── 繁体正文（与简体并置；不入索引、不入 manifest）──────────
    empty_tw: list[str] = []
    tw_tasks = [
        (str(md), "tw", chapters_tw_all.get(md.stem.upper()), i)
        for i, md in enumerate(tw_files)
    ]
    for i, res in enumerate(
        process_docs(tw_tasks, dict(state, need_tokens=False, sutra_index=tw_index), args.jobs)
    ):
        doc = res["doc"]
        doc_dir = tw_dir / doc["id"]
        doc_dir.mkdir(parents=True, exist_ok=True)
        for name, text in res["chunk_files"]:
            (doc_dir / name).write_text(text, encoding="utf-8")
        (doc_dir / "head.json").write_text(res["head"], encoding="utf-8")
        used_assets.update(res["assets"])
        if res["paragraph_count"] == 0:
            empty_tw.append(doc["id"])
        if (i + 1) % 500 == 0:
            print(f"  繁体 … {i + 1}/{len(tw_files)}")
    if empty_tw:
        print(
            f"错误：{len(empty_tw)} 篇繁体正文为空：{', '.join(empty_tw[:20])}"
            + ("…" if len(empty_tw) > 20 else ""),
            file=sys.stderr,
        )
        return 1

    # ── 繁简配对护栏 ──────────────────────────────────────────
    #
    # 简体有而繁体无者，即读者于繁体／对照模式将见此篇**无繁体正文**
    # —— 旧法只查「已存在之繁体档正文是否为空」，不查「缺档」，
    # 故缺档者悄然漏过。
    #
    # 今于构建末尾比较两式之档号集：
    #   * **预期之缺**（`md verify` 明载之十二篇 G 系）—— 记于 manifest
    #     之 `missingTw`，**不阻断**；
    #   * **其余缺配**（真缺档）—— **报错退出**（非警告：缺一式之包
    #     不能繁简切换，勿放出），亦记于 manifest。
    #
    # ⚠ 说明档（readme／changelog）本无繁体，然其已排除出篇目集
    # （见 `iter_corpus_md`），故不在此差集之内。
    zh_ids = {md.stem.upper() for md in md_files}
    tw_ids = {md.stem.upper() for md in tw_files}
    missing_tw = sorted(zh_ids - tw_ids)
    missing_tw_unexpected = [x for x in missing_tw if x not in EXPECTED_MISSING_TW]
    missing_zh = sorted(tw_ids - zh_ids)

    # ── 倒排索引落盘 ──────────────────────────────────────────
    if not args.no_index:
        # 仅保留命中 >= min_docs 篇的词；单篇词无检索价值却占绝大多数体积
        stats = write_index(out_dir / "index.bin", inverted, args.min_docs)
        print(
            f"倒排索引：{stats['terms']:,} 词（滤除 {stats['dropped']:,}）/ "
            f"{stats['postings']:,} 倒排项 / {stats['bytes'] / 1024 / 1024:.1f} MB"
        )
        del inverted
    else:
        print("跳过倒排索引（--no-index）")

    # ── 复制资源 ─────────────────────────────────────────────
    copied = 0
    if not args.no_assets and assets_dir.is_dir():
        dest_assets = out_dir / "assets"
        # 正文插图 + 生僻字字形图
        wanted = set(used_assets)
        wanted |= {rel for rel in GAIJI.values() if (assets_dir / rel).is_file()}
        # 复制与护栏经共享层 `copy_assets.py`（两端同一实现、同一护栏）
        copied, missing_assets = copy_assets(assets_dir, dest_assets, wanted)
        print(f"资源：{copied:,} / {len(wanted):,} 个已复制")
        # 缺档即裂图 —— 语料源之引用经 `md verify` 校验方可达此，
        # 仍缺者（资源根与 md 根不一致等）于构建端设闸。
        if missing_assets:
            return 1
    else:
        print("跳过资源复制（--no-assets）")

    # ── 站点图片（关于页之微信二维码）─────────────────────────
    # 非正文资源，故不在 assets_dir / wanted 之内，另行复制。
    # ⚠ **两端之文件名皆用 ASCII** —— 桌面端以 `asset://` 协议取之，
    #   非 ASCII 之名须经 URL 编码，易生意外（故不用中文名）。
    for site_name in ("wechat.png", "wechat-group.webp"):
        site_img = root / "sutra-desktop" / "public" / "images" / site_name
        if site_img.is_file():
            dst = out_dir / "assets" / "site" / site_name
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(site_img, dst)
            print(f"站点图片：已复制 assets/site/{site_name}")

    # ── manifest ─────────────────────────────────────────────
    #
    # `sourceFingerprint`：语料源（简繁两式之 md）之**内容指纹**。
    # 打包时据此判语料包之新鲜度 —— 内容未变则复用，不必重跑
    # （两端各约 16–20 分钟）。旧法以 mtime 判之，然 mtime 非内容之
    # 真相：重新 checkout／复制即改之而内容不变，遂误重建。
    # 指纹之算法居共享层 `corpus_fingerprint.py`（单一真源，
    # `build-dist.mjs` 亦取之）。
    #
    # ⚠ `sourceFingerprintAlgo`：算法之名（现为 sha256；旧为 md5）。
    # 算法一改则旧 manifest 之指纹失效 —— 故须重建一次语料包；
    # 记此字段以便辨识（免误将「算法不同」当作「内容已变」）。
    source_fingerprint = fingerprint_corpus(sutra_dir, tw_sutra_dir)

    manifest = {
        "version": 1,
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%S"),
        "sourceFingerprint": source_fingerprint,
        "sourceFingerprintAlgo": FINGERPRINT_ALGO,
        "docCount": len(entries),
        "assetCount": copied,
        "totalChars": sum(e["textLength"] for e in entries),
        "totalJuan": sum(e["juanCount"] for e in entries),
        # 简体有而繁体无者（预期之缺与真缺档皆记之，便于复核）
        "missingTw": missing_tw,
        "missingTwUnexpected": missing_tw_unexpected,
        # 繁体有而简体无者（只记录，不阻断）
        "missingZh": missing_zh,
        "docs": entries,
    }
    if args.chunks_per_file > 0:
        # 归组式之自述（每档含几块）—— 桌面端 `corpus.rs` 亦依篇首档
        # 之 `chunksPerFile` 而辨档式
        manifest["chunksPerFile"] = args.chunks_per_file
    (out_dir / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )

    # ── 繁简缺配之闸（构建之末）──────────────────────────────
    #
    # 差集已记于 manifest 之 `missingTw`；然构建仍须**失败** ——
    # 缺繁体者，读者于繁体／对照模式将见空白；缺一式之包不能读，
    # 勿放出（发布契约：简繁缺一即构建失败）。
    if missing_tw and not args.no_tw:
        # ⚠ **已知之缺配为预期** —— `md verify` 之「繁简配对」条明载：
        # 「简体每篇于繁体须有对应档（只报告不阻断 —— 现存简体 4,745 篇、
        # 繁体缺 12 篇为预期，皆 G 系）」。故此十二篇列于白名单，
        # 不阻断；**白名单之外**有缺配者，方是真正之缺陷，阻断之。
        unexpected = missing_tw_unexpected
        if unexpected:
            print(
                f"错误：{len(unexpected)} 篇简体无繁体对应：{', '.join(unexpected)}"
                "（差集已记于 manifest 之 missingTw）—— "
                "构建失败：缺一式之包不能繁简切换。",
                file=sys.stderr,
            )
            return 1
        print(
            f"繁简配对：已知之缺配 {len(missing_tw)} 篇（皆 G 系，预期）"
            f"—— {', '.join(missing_tw)}",
            file=sys.stderr,
        )
    if missing_tw:
        # `--no-tw` 者本就无繁体（调试用），故不设闸 —— 但记之，
        # 免调试者忘之而以为「配对无缺」。
        print(
            f"⚠ --no-tw：无繁体可校（{len(missing_tw)} 篇简体无繁体对应，"
            "已记于 manifest 之 missingTw）",
            file=sys.stderr,
        )

    size = sum(f.stat().st_size for f in out_dir.rglob("*") if f.is_file())
    print(
        f"\n完成：{len(entries):,} 篇 / {size / 1024 / 1024:.1f} MB / 用时 {time.time() - t0:.1f}s"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
