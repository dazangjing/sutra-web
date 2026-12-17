#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""自专题档（`sutra_subject/recipe/`）生成共享层之专辑设定。

各端之专辑，本以题名关键词之规则匹配文档——然与资料库专题档所列之
实际篇目相去甚远（如「观音菩萨专辑」以「陀罗尼」为关键词，误收二百余篇；
「天台宗」之命中率仅三成）。今改以专题档为准：

    专题档 sutra_subject/recipe/<专题>.md  ──取其档号──▶  共享层 config/albums.ts

专题档所列皆为**档号**（如 `T0452`），逐一可核，故各端专辑之篇目与
专题档**一一相符**，无须再以字面猜测。

用法：
    python3 sutra_lib_tool/scripts/build-albums.py \
        --out packages/sutra-shared/src/config/albums.ts

专题档之格式：
    # <专题名>
    <简介段落>
    ## <节标题>
    - [<题名>](../../sutra_md_zh/sutra_md/<部类>/<档号>.md)（<附注>）

生成之 `albums.ts` 含每专题之：档号集合、简介、节标题、关键词。
共享层之 `config/collections.ts` 自此档读取专题清单（`kind: 'album'`），
固定之三大分类仍在其处自持。
"""

from __future__ import annotations

import argparse
import json
import pathlib
import re
import sys
from collections import OrderedDict

#: 专题档名 → 站点 slug、字形、英文名、强调色
#: （slug 与字形须与既有专题不重；强调色取既有五色之一）
ALBUMS = OrderedDict([
    ('佛学入门指南', dict(slug='beginners-guide', glyph='入', en="BEGINNER'S GUIDE", accent='jade')),
    ('净土宗', dict(slug='pure-land', glyph='净', en='PURE LAND', accent='jade')),
    ('华严宗', dict(slug='huayan', glyph='华', en='HUAYAN', accent='cinnabar')),
    ('禅宗', dict(slug='chan-masters', glyph='禅', en='CHAN TEXTS', accent='gold')),
    ('天台宗', dict(slug='tiantai', glyph='台', en='TIANTAI', accent='violet')),
    ('法华专辑', dict(slug='lotus', glyph='莲', en='LOTUS SUTRA', accent='cinnabar')),
    ('地藏菩萨专辑', dict(slug='ksitigarbha', glyph='藏', en='KSITIGARBHA', accent='slate')),
    ('观音菩萨专辑', dict(slug='avalokitesvara', glyph='观', en='AVALOKITESVARA', accent='jade')),
    ('弥勒菩萨专辑', dict(slug='maitreya', glyph='慈', en='MAITREYA', accent='jade')),
    ('律宗', dict(slug='vinaya-school', glyph='律', en='VINAYA SCHOOL', accent='gold')),
    ('唯识宗', dict(slug='yogacara', glyph='识', en='YOGĀCĀRA', accent='violet')),
    ('中观宗', dict(slug='madhyamaka', glyph='中', en='MADHYAMAKA', accent='slate')),
    ('密教宗', dict(slug='esoteric', glyph='密', en='ESOTERIC', accent='violet')),
    ('方志', dict(slug='gazetteers', glyph='志', en='GAZETTEERS', accent='slate')),
    ('图文并茂', dict(slug='illustrated', glyph='图', en='ILLUSTRATED', accent='cinnabar')),
])

#: 档内链接：`](../<前缀>/sutra_md/<部类>/<档号>.md)`
#:
#: 前缀随专题根与阅读版根之相对位置而变（如 `../../sutra_md_zh`），
#: 故此处不拘前缀之形，只取 `sutra_md/` 之后之部类与档号。
#: 注意前缀之匹配不可贪婪 —— 否则会连 `sutra_md/` 一并吞去，
#: 致部类与档号错位（禅宗附录之「楞伽师资记」即曾因此漏计）。
LINK_RE = re.compile(r'\]\((?:\.\./)*(?:[^/]+/)*?sutra_md/[^/)]+/([^/)]+)\.md\)')
H2_RE = re.compile(r'^##\s+(.+?)\s*$', re.M)


def parse_album(path: pathlib.Path) -> dict:
    """解析专题档，取其简介、节标题与档号集合。

    :param path: 专题档路径
    :return: {'title','desc','sections','codes'}
    """
    text = path.read_text(encoding='utf-8')
    lines = text.split('\n')

    title = ''
    for l in lines:
        if l.startswith('# '):
            title = l[2:].strip()
            break
    if not title:
        raise SystemExit(f'✗ {path}：缺一级标题')

    # 简介：首个非标题、非列表之段落
    desc = ''
    para: list[str] = []
    started = False
    for l in lines:
        s = l.strip()
        if s.startswith('#'):
            if started:
                break
            continue
        if not s:
            if started:
                break
            continue
        if s.startswith(('-', '*', '>', '|', '![')):
            if started:
                break
            continue
        started = True
        para.append(s)
    if para:
        desc = ''.join(para)

    # 分节：依二级标题分，各节之档号即该节所列
    sections: list[dict] = []
    cur: dict | None = None
    codes: list[str] = []
    seen: set[str] = set()
    for l in lines:
        m = re.match(r'^##\s+(.+?)\s*$', l)
        if m:
            cur = {'title': m.group(1).strip(), 'codes': []}
            sections.append(cur)
            continue
        for c in LINK_RE.findall(l):
            if cur is not None:
                cur['codes'].append(c)
            if c not in seen:
                seen.add(c)
                codes.append(c)

    return {
        'title': title,
        'desc': desc,
        'sections': sections,
        'codes': codes,
        # 关键词：取各节标题中之主题词（去「一、」等序号与冒号后之说明）
        'keywords': keywords_of(sections),
    }


#: 节标题中略去之标点与序号
_KW_STRIP = re.compile(r'^[一二三四五六七八九十]+、|^（[^）]*）|^\(|：.*$|，.*$')


def keywords_of(sections: list[dict]) -> list[str]:
    """取节标题之主题词为关键词（供专辑页标示线索之用）。

    如「一、所依根本经典（净土三部经及一切净土经典）」→「所依根本经典」。

    :param sections: 各节
    """
    out: list[str] = []
    for s in sections:
        t = s['title']
        t = re.sub(r'^[一二三四五六七八九十]+、\s*', '', t)
        t = re.sub(r'（[^）]*）', '', t)
        t = t.split('：')[0].split('，')[0].strip()
        if t and t not in out:
            out.append(t)
    return out


#: 禅宗专辑所并入之部类（**旧一级「禅宗」分类之内容** —— 语料中凡属「诸宗部」者）
CHAN_DIVISION = '诸宗部'
#: 禅宗专辑中承载「诸宗部其余诸篇」之节题
CHAN_EXTRA_SECTION = '十、诸宗部其余诸篇'


def _corpus_index() -> pathlib.Path | None:
    """简体语料之索引档（`sutra_md/index.json`）—— 定位经共享层。"""
    try:
        sys.path.insert(
            0,
            str(pathlib.Path(__file__).resolve().parents[2]
                / 'packages' / 'sutra-shared' / 'scripts'),
        )
        from corpus_paths import resolve_corpus_root
        root = resolve_corpus_root('sutra_md_zh')
    except Exception:
        return None
    p = pathlib.Path(root) / 'sutra_md' / 'index.json'
    return p if p.is_file() else None


def chan_division_codes() -> list[str]:
    """取语料中「诸宗部」之全部档号。

    ⚠ **何以并入** —— 曩者一级目录有「禅宗」（固定分类），
      其内容即「诸宗部」；今一级「禅宗」已删而并入宗门之「禅宗」，
      故此部类之全部篇目须在禅宗专辑中见之 —— 否则读者有文而不得其门。
    """
    p = _corpus_index()
    if p is None:
        print('  · 语料索引不在，禅宗专辑不并「诸宗部」', file=sys.stderr)
        return []
    try:
        d = json.loads(p.read_text(encoding='utf-8'))
    except Exception as e:  # noqa: BLE001
        print(f'  · 语料索引读不出（{e}），禅宗专辑不并「诸宗部」', file=sys.stderr)
        return []
    out: list[str] = []
    for e in d.get('directories', []):
        if CHAN_DIVISION not in str(e.get('dir', '')):
            continue
        for w in e.get('works', []):
            iid = w.get('item_id')
            if iid:
                out.append(str(iid))
    return out


def merge_chan_division(a: dict) -> dict:
    """禅宗专辑并入「诸宗部」之全部篇号

    - **专题档所列者**仍在其原节（保其编次）；
    - **诸宗部其余篇目**另成一节（`十、诸宗部其余诸篇`），
      免其散入「其他」而失其序。
    """
    extra = chan_division_codes()
    if not extra:
        return a
    have = set(a['codes'])
    rest = [c for c in extra if c not in have]
    if rest:
        a['sections'] = list(a['sections']) + [
            {'title': CHAN_EXTRA_SECTION, 'codes': rest},
        ]
        a['codes'] = list(a['codes']) + rest
    return a


def ts_string(s: str) -> str:
    """转为 TypeScript 字符串字面量。"""
    return json.dumps(s, ensure_ascii=False)


def _corpus_link_prefixes() -> dict[str, str]:
    """
    语料库（简繁两版）之相对前缀 —— 自专题档目录（`sutra_subject/recipe/`）而起。

    **以实际路径关系算出**（故两根之相对位置若变，前缀自随之变），
    与 `sutra/md/subjects.py` 之 `LINK_PREFIX` 同法。

    繁体读者自专题档入繁体版之路径，此前**无门**（专题档之链接恒指简体），
    故于此并出 tw 前缀。
    """
    import os
    subj = _default_subjects()
    out: dict[str, str] = {}
    for lang, env_key, name in (
        ('zh', 'SUTRA_MD_ROOT', 'sutra_md_zh'),
        ('tw', 'SUTRA_MD_ROOT_TW', 'sutra_md_tw'),
    ):
        root = os.environ.get(env_key)
        if not root:
            try:
                sys.path.insert(
                    0,
                    str(pathlib.Path(__file__).resolve().parents[2]
                        / 'packages' / 'sutra-shared' / 'scripts'),
                )
                from corpus_paths import resolve_corpus_root
                root = str(resolve_corpus_root(name))
            except Exception:
                root = None
        if not root:
            continue
        out[lang] = os.path.relpath(root, subj).replace(os.sep, '/')
    return out


def _default_subjects() -> pathlib.Path:
    """
    专题档目录之默认：共享层所定之 `sutra_subject/recipe/`。

    定位逻辑居共享层 `packages/sutra-shared/scripts/corpus_paths.py`，三端共用。
    """
    try:
        sys.path.insert(
            0,
            str(pathlib.Path(__file__).resolve().parents[2]
                / 'packages' / 'sutra-shared' / 'scripts'),
        )
        from corpus_paths import resolve_recipe_root
        return resolve_recipe_root()
    except ImportError:
        pass
    here = pathlib.Path(__file__).resolve()
    for base in (here.parents[2], *here.parents):
        cand = base / 'sutra_subject' / 'recipe'
        if cand.is_dir():
            return cand
    return here.parents[2] / 'sutra_subject' / 'recipe'


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(
        prog='python3 scripts/build-albums.py',
        description='自专题档生成站点之专辑设定。')
    ap.add_argument('--subjects', default=None, type=pathlib.Path,
                    help='专题档目录（默认 sutra_subject/recipe/，经共享层定位）')
    ap.add_argument('--out', required=True, type=pathlib.Path,
                    help='输出之 TypeScript 档')
    args = ap.parse_args(argv)

    subj = args.subjects or _default_subjects()
    if not subj.is_dir():
        raise SystemExit(f'✗ 未找到专题目录：{subj}')

    prefixes = _corpus_link_prefixes()
    albums = []
    for name, meta in ALBUMS.items():
        f = subj / f'{name}.md'
        if not f.exists():
            print(f'  · {name}：专题档不存在，略过', file=sys.stderr)
            continue
        a = parse_album(f)
        a.update(meta)
        if a['slug'] == 'chan-masters':
            # 禅宗专辑并入「诸宗部」之全部（旧一级「禅宗」分类之内容）
            before = len(a['codes'])
            a = merge_chan_division(a)
            if len(a['codes']) > before:
                print(f'    ↳ 并「{CHAN_DIVISION}」{len(a["codes"]) - before} 部',
                      file=sys.stderr)
        albums.append(a)
        print(f'  · {name:10s} {len(a["codes"]):4d} 部　{len(a["sections"])} 节')

    out = [
        '// 由 sutra_lib_tool/scripts/build-albums.py 自 sutra_subject/recipe/ 生成，请勿手改。',
        '//',
        '// 专辑之篇目以**档号**为准，与资料库专题档一一相符；',
        '// 各端不复以题名关键词猜测归属。',
        '//',
        '// 另载 `corpusLinkPrefix` —— 语料库（简繁两版）之相对前缀，',
        '// 供繁体读者自专题档入繁体版之路径。',
        '',
        'export type AlbumSection = {',
        '  title: string;',
        '  codes: string[];',
        '};',
        '',
        'export type Album = {',
        "  slug: string;",
        "  name: string;",
        "  en: string;",
        "  glyph: string;",
        "  accent: 'jade' | 'gold' | 'violet' | 'cinnabar' | 'slate';",
        "  desc: string;",
        '  /** 档号，依专题档中之序 */',
        '  codes: string[];',
        '  /** 分节（专题档之节目，各节含其档号） */',
        '  sections: AlbumSection[];',
        '  /** 线索词（取自各节标题） */',
        '  keywords: string[];',
        '};',
        '',
        '/**',
        ' * 语料库之相对前缀（自专题档所在目录 `sutra_subject/recipe/` 而起）',
        ' *',
        ' * 专题档内之典籍链接恒指**简体**（`sutra_md_zh`），',
        ' * 故繁体读者自专题档入繁体版之路径亦备于此 ——',
        ' * 前缀由工具链按实际路径关系算出，两根之相对位置若变则自随之变。',
        ' */',
        'export const corpusLinkPrefix = {',
        f"  zh: {ts_string(prefixes.get('zh', '../../sutra_md_zh'))},",
        f"  tw: {ts_string(prefixes.get('tw', '../../sutra_md_tw'))},",
        '} as const;',
        '',
        'export const albums: Album[] = [',
    ]
    for a in albums:
        out.append('  {')
        out.append(f"    slug: {ts_string(a['slug'])},")
        out.append(f"    name: {ts_string(a['title'])},")
        out.append(f"    en: {ts_string(a['en'])},")
        out.append(f"    glyph: {ts_string(a['glyph'])},")
        out.append(f"    accent: {ts_string(a['accent'])},")
        out.append(f"    desc: {ts_string(a['desc'])},")
        out.append(f"    codes: {json.dumps(a['codes'], ensure_ascii=False)},")
        out.append('    sections: [')
        for s in a['sections']:
            out.append(f"      {{ title: {ts_string(s['title'])}, "
                       f"codes: {json.dumps(s['codes'], ensure_ascii=False)} }},")
        out.append('    ],')
        out.append(f"    keywords: {json.dumps(a['keywords'], ensure_ascii=False)},")
        out.append('  },')
    out.append('];')
    out.append('')

    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text('\n'.join(out), encoding='utf-8')
    print(f'✓ 已写出 {args.out}（{len(albums)} 个专辑）')
    return 0


if __name__ == '__main__':
    sys.exit(main())
