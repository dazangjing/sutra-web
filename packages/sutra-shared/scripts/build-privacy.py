#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""自《隐私声明》之 Markdown 真源，生成应用内声明页之数据与发布站之声明页。

    packages/sutra-shared/public/privacy.md   ← 真源（人可读、可手改）
              │
              ├──▶ packages/sutra-shared/src/config/privacy.ts  （应用内声明页）
              └──▶ ../yuezang-site/privacy.html                  （发布站声明页，独立仓库）

**何以如此**：声明者为一式之法律文本，须在应用内、发布站、上架文案三处
口径全同；若各写一份，迟早走样。故以 Markdown 为**唯一真源**，此脚本
生成其余两处 —— 改文案只改 Markdown 一处，三处随之同变。

**发布站之声明页为整页生成** —— 页面骨架亦由本脚本写出，故：
  - **不与站内他页互链**（无页首导航、无页脚之他页链接）；
  - **不附加任何原文所无之文字**（无导语、无版本行、无末尾说明）——
    页中所见一字一句，皆自 Markdown 出（front matter 之抬头、
    正文之四节，及 Markdown 自带之链接）。

用法：
    python3 packages/sutra-shared/scripts/build-privacy.py            # 生成
    python3 packages/sutra-shared/scripts/build-privacy.py --check    # 校新鲜度（陈旧则退出码 1）

生成之物**勿手改**（`config/privacy.ts` 与 `privacy.html` 整页）。
"""

from __future__ import annotations

import argparse
import os
import pathlib
import re
import sys

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]  # 仓库根

#: 真源（Markdown）
SRC = ROOT / "packages" / "sutra-shared" / "public" / "privacy.md"

#: 生成之一：共享层之声明数据（应用内声明页所读）
OUT_TS = ROOT / "packages" / "sutra-shared" / "src" / "config" / "privacy.ts"

#: 生成之二：发布站之声明页（**整页**生成，勿手工添附）。
#: 发布站为独立仓库 `dazangjing/yuezang-site`（默认本仓库之兄弟目录，
#: `SUTRA_SITE_DIR` 可覆写）；未检出则为 None —— 跳过生成，仅生成应用内数据。
def _site_root() -> pathlib.Path | None:
    env = os.environ.get("SUTRA_SITE_DIR")
    if env:
        return pathlib.Path(env)
    sibling = ROOT.parent / "yuezang-site"
    return sibling if sibling.is_dir() else None


SITE = _site_root()
OUT_HTML = SITE / "privacy.html" if SITE else None

#: 发布站之站点图标（页面骨架之唯一站点资源；非内容）
SITE_FAVICON = (
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 412 412'%3E"
    "%3Crect width='412' height='412' rx='74' fill='%232c3137'/%3E"
    "%3Ccircle cx='206' cy='206' r='153' fill='none' stroke='%2368d8c0' stroke-width='10'/%3E"
    "%3Ccircle cx='206' cy='206' r='121' fill='none' stroke='%233fa995' stroke-width='3.5'/%3E"
    "%3Ctext x='206' y='206' font-size='100' text-anchor='middle' dominant-baseline='central' "
    "fill='%2368d8c0' font-family='PingFang SC,Microsoft YaHei,Noto Sans CJK SC,sans-serif'%3E"
    "阅%3C/text%3E%3C/svg%3E"
)

#: 行内记号 → 纯文本（应用内以纯文本渲染，故剥之）
RE_BOLD = re.compile(r"\*\*(.+?)\*\*")
RE_CODE = re.compile(r"`(.+?)`")
#: Markdown 链接：`[文字](网址)`
RE_LINK = re.compile(r"\[([^\]]+)\]\(([^)]+)\)")

#: 中日韩文字与全角标点（续行合并时，其后不加空格）
RE_CJK = re.compile(r"[　-〿㐀-䶿一-鿿豈-﫿＀-￯]")


def parse_front_matter(lines: list[str]) -> tuple[dict[str, str], list[str]]:
    """取开头之 `---` 区块（元数据）与其余之正文行"""
    if not lines or lines[0].strip() != "---":
        return {}, lines
    meta: dict[str, str] = {}
    for i in range(1, len(lines)):
        s = lines[i].strip()
        if s == "---":
            return meta, lines[i + 1:]
        if not s or s.startswith("#"):
            continue
        if ":" in s:
            k, v = s.split(":", 1)
            meta[k.strip()] = v.strip()
    raise SystemExit(f"{SRC}: front matter 未闭合（缺第二个 `---`）")


def parse_body(lines: list[str]) -> list[dict]:
    """正文行 → 节之结构（节／子节／段落／条目）"""
    sections: list[dict] = []
    cur: dict | None = None      # 当前之节
    block: dict | None = None     # 当前之块（节或子节）
    in_para = False               # 是否正在段落之中（空行断段）

    def ensure_section() -> dict:
        nonlocal cur
        if cur is None:
            cur = {"title": "", "body": [], "items": [], "subs": []}
            sections.append(cur)
        return cur

    def ensure_block() -> dict:
        nonlocal block
        if block is None:
            block = ensure_section()
        return block

    for raw in lines:
        s = raw.rstrip()
        if not s.strip():
            in_para = False        # 空行断段
            continue
        if s.startswith("### "):
            sec = ensure_section()
            sub = {"title": s[4:].strip(), "body": [], "items": [], "subs": []}
            sec["subs"].append(sub)
            block = sub
            in_para = False
            continue
        if s.startswith("## "):
            cur = {"title": s[3:].strip(), "body": [], "items": [], "subs": []}
            sections.append(cur)
            block = cur
            in_para = False
            continue
        if s.startswith("# "):
            # 文档题（一级标题）已在 front matter 中，此处略之
            in_para = False
            continue
        if s.lstrip().startswith("- "):
            ensure_block()["items"].append(s.lstrip()[2:].strip())
            in_para = False
            continue
        # 段落：连续之非空行合为一段（中文者合而不加空格）
        b = ensure_block()
        if in_para and b["body"]:
            prev = b["body"][-1]
            sep = "" if RE_CJK.search(prev[-1:]) else " "
            b["body"][-1] = prev + sep + s.strip()
        else:
            b["body"].append(s.strip())
        in_para = True
    return sections


def to_plain(s: str) -> str:
    """去行内记号（应用内以纯文本渲染）"""
    s = RE_BOLD.sub(r"\1", s)
    s = RE_CODE.sub(r"\1", s)
    # 链接：文字＋网址（网址即文字者，如 mailto，则只留文字）
    def link(m: re.Match) -> str:
        text, url = m.group(1), m.group(2)
        if url == text or url == f"mailto:{text}":
            return text
        return f"{text}（{url}）"
    s = RE_LINK.sub(link, s)
    return s


def to_html(s: str) -> str:
    """行内记号 → HTML（发布站）"""
    s = RE_CODE.sub(r"<code>\1</code>", s)
    s = RE_BOLD.sub(r"<strong>\1</strong>", s)
    s = RE_LINK.sub(r'<a href="\2" rel="noopener">\1</a>', s)
    return s


def ts_str(s: str) -> str:
    """TS 单引号字符串之转义"""
    return s.replace("\\", "\\\\").replace("'", "\\'")


def render_ts(meta: dict[str, str], sections: list[dict]) -> str:
    """生成 `config/privacy.ts`"""
    out: list[str] = []
    a = out.append
    a("/**")
    a(" * 隐私声明之数据（应用内「隐私声明」页所读）")
    a(" *")
    a(" * ⚠ **本文件为生成之物，勿手改** —— 真源为")
    a(" * `packages/sutra-shared/public/privacy.md`，由")
    a(" * `packages/sutra-shared/scripts/build-privacy.py` 生成。")
    a(" * 改文案请改 Markdown，然后重跑该脚本（勿手改此文件 —— 会被覆盖）。")
    a(" *")
    a(" * 声明之正文为**中文之法律文本**，不随界面语言而变")
    a(" * （与「关于」页之编述长文同例）。")
    a(" */")
    a("")
    a("/** 声明之一节（可含子节） */")
    a("export interface PrivacySection {")
    a("  /** 节题（如「一、我们如何收集和使用您的个人信息」） */")
    a("  title: string;")
    a("  /** 段落 */")
    a("  body?: string[];")
    a("  /** 条目（无序列表） */")
    a("  items?: string[];")
    a("  /** 子节 */")
    a("  subs?: PrivacySection[];")
    a("}")
    a("")
    a("/** 声明之抬头信息 */")
    a("export const privacyMeta = {")
    for k in ("title", "provider", "updated", "effective", "email"):
        a(f"  {k}: '{ts_str(meta.get(k, ''))}',")
    a("} as const;")
    a("")

    def emit(sec: dict, indent: str) -> None:
        a(f"{indent}{{")
        a(f"{indent}  title: '{ts_str(sec['title'])}',")
        if sec["body"]:
            a(f"{indent}  body: [")
            for p in sec["body"]:
                a(f"{indent}    '{ts_str(to_plain(p))}',")
            a(f"{indent}  ],")
        if sec["items"]:
            a(f"{indent}  items: [")
            for it in sec["items"]:
                a(f"{indent}    '{ts_str(to_plain(it))}',")
            a(f"{indent}  ],")
        if sec["subs"]:
            a(f"{indent}  subs: [")
            for sub in sec["subs"]:
                emit(sub, indent + "    ")
            a(f"{indent}  ],")
        a(f"{indent}}},")

    a("/** 声明之正文（四节，与发布站之声明页同源同例） */")
    a("export const privacySections: PrivacySection[] = [")
    for sec in sections:
        emit(sec, "  ")
    a("];")
    a("")
    return "\n".join(out)


def render_html_page(meta: dict[str, str], sections: list[dict]) -> str:
    """生成发布站之声明页（**整页**）

    页面所见，**一字一句皆自 Markdown 出**：
      - 抬头 —— front matter 之 `title`／`updated`／`effective`；
      - 正文 —— Markdown 之四节；
      - 链接 —— Markdown 自带之链接（如邮箱之 `mailto:`）。

    **不加**导语、版本行、末尾说明，**不与站内他页互链**
    （无页首导航、无页脚）—— 故此页为一份**自足之声明**。
    """
    out: list[str] = []
    a = out.append
    a("<!DOCTYPE html>")
    a('<html lang="zh-CN" data-theme="paper">')
    a("<head>")
    a('<meta charset="UTF-8">')
    a('<meta name="viewport" content="width=device-width, initial-scale=1.0">')
    a(f'<title>{to_html(meta.get("title", ""))}</title>')
    desc = meta.get("description", "")
    if desc:
        a(f'<meta name="description" content="{to_html(desc)}">')
    a('<link rel="stylesheet" href="css/style.css">')
    a(f'<link rel="icon" href="{SITE_FAVICON}">')
    a("</head>")
    a("<body>")
    a("")
    a('<main class="container">')
    a('  <article class="doc">')
    a(f'    <h1>{to_html(meta.get("title", ""))}</h1>')
    meta_line = []
    if meta.get("updated"):
        meta_line.append(f'更新日期：{to_html(meta["updated"])}')
    if meta.get("effective"):
        meta_line.append(f'生效日期：{to_html(meta["effective"])}')
    if meta_line:
        a(f'    <p class="doc-meta">{"　·　".join(meta_line)}</p>')
    a("")

    def emit(sec: dict, level: int) -> None:
        tag = "h2" if level == 2 else "h3"
        a(f'    <{tag}>{to_html(sec["title"])}</{tag}>')
        for p in sec["body"]:
            a(f"    <p>{to_html(p)}</p>")
        if sec["items"]:
            a("    <ul>")
            for it in sec["items"]:
                a(f"      <li>{to_html(it)}</li>")
            a("    </ul>")
        a("")
        for sub in sec["subs"]:
            emit(sub, level + 1)

    for sec in sections:
        emit(sec, 2)
    a("  </article>")
    a("</main>")
    a("")
    a("</body>")
    a("</html>")
    return "\n".join(out) + "\n"


def main() -> int:
    ap = argparse.ArgumentParser(description="自 Markdown 真源生成隐私声明之数据与页面")
    ap.add_argument("--check", action="store_true", help="只校新鲜度（陈旧则退出码 1）")
    args = ap.parse_args()

    if not SRC.is_file():
        raise SystemExit(f"找不到真源：{SRC}")
    lines = SRC.read_text(encoding="utf-8").split("\n")
    meta, body_lines = parse_front_matter(lines)
    if not meta.get("title"):
        raise SystemExit(f"{SRC}: front matter 缺 title")
    sections = parse_body(body_lines)
    if not sections:
        raise SystemExit(f"{SRC}: 未解析到任何章节")

    ts = render_ts(meta, sections)
    html = render_html_page(meta, sections)

    if args.check:
        stale = []
        if not OUT_TS.is_file() or OUT_TS.read_text(encoding="utf-8") != ts:
            stale.append(str(OUT_TS))
        if OUT_HTML is not None and (
            not OUT_HTML.is_file() or OUT_HTML.read_text(encoding="utf-8") != html
        ):
            stale.append(str(OUT_HTML))
        if stale:
            print("隐私声明之生成物已陈旧：")
            for s in stale:
                print(f"  · {s}")
            print("（请跑：python3 packages/sutra-shared/scripts/build-privacy.py）")
            return 1
        print("✓ 隐私声明之生成物皆为最新")
        return 0

    OUT_TS.write_text(ts, encoding="utf-8")
    print(f"✓ 已生成 {OUT_TS.relative_to(ROOT)}")
    if OUT_HTML is None:
        print("⚠ 发布站未检出（../yuezang-site），跳过声明页之生成")
    else:
        OUT_HTML.write_text(html, encoding="utf-8")
        try:
            shown = OUT_HTML.relative_to(ROOT)
        except ValueError:
            shown = OUT_HTML
        print(f"✓ 已生成 {shown}（整页）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
