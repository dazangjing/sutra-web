#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""**从祖师之传记、语录中查找其一生所经之地**（互校行迹）。

## 为何须此

「传灯」之行迹图，标祖师一生所经之地；其据有二：
① 传记（生平之述）；② **其本人之语录与著述**（所记者自道其游、
往来之问）。今据此二者**互校** —— 凡传记行状中明言其「往某地」
而今行迹未收者，列出候选，以补行迹之阙。

## 查法

1. **取史传** —— 自语料包（`sutra-app/public/corpus/`、`sutra-desktop/…/`）
   读《景德传灯录》《五灯会元》《祖堂集》《宋高僧传》《雪峰志》、
   《续高僧传》之正文（简体）。
2. **按祖分节** —— 史传皆按祖分节（标题如「第三十一祖道信大师…」）；
   截其节文。
3. **取行句** —— 于其节文中取「**往／至／到／游／行／谒／参／归／登／
   过／历／驻／居** ＋ 地名」之句；地名者，本项目已核定之 115 站
   （各祖师行迹中者）＋ 一份常见古州府之表。
4. **互校** —— 报出「史传明言其往而今行迹未收」之地，**供人工甄别**。

⚠ **勿凭机器结果径改数据** —— 史传中「往某地」者，或为祖师亲至，
或为「某甲来谒」「寄书某处」之转述（如「某往某处，道某来问」）；
须逐一核其主语方可入行迹。

## 输出

`/tmp/master-places-report.md`（过程文件），供人工甄别。

## 用法

    python3 packages/sutra-shared/scripts/scan-master-places.py
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
CORPUS = REPO / "sutra-app/public/corpus/sutra"          # ⚠ 不含语言段（函数内拼之）
CORPUS_DESKTOP = REPO / "sutra-desktop/src-tauri/resources/corpus/sutra"
MASTERS_JS = Path("/tmp/mjs/masters.js")
WORKS_TS = REPO / "packages/sutra-shared/src/config/master-works.ts"

#: 史传 · 语录（**多位祖师之行状皆在其中**，故人人可查）
HISTORY_DOCS = [
    "景德传灯录", "五灯会元", "祖堂集", "宋高僧传", "续高僧传",
    "雪峰志", "六祖坛经", "八祖道脉图", "人天眼目", "传法正宗",
]

#: 移动之辞（行状中「往某地」之谓）
MOVE_VERBS = ["往", "至", "到", "游", "行", "谒", "参", "归", "登", "历",
              "驻", "居", "止", "过", "入", "诣", "卜", "迁"]

#: 常见古州府郡县（**皆本项目语料中确见者**）—— 供识别行状中之地名
EXTRA_PLACES = [
    "长安", "洛阳", "京兆", "雍州", "同州", "华州", "商州", "虢州",
    "陕州", "汴州", "开封", "宋州", "许州", "郑州", "荥阳", "滑州",
    "陈州", "蔡州", "汝州", "伊州", "邓州", "襄州", "南阳", "兖州",
    "郓州", "齐州", "曹州", "青州", "莱州", "登州", "密州", "濮州",
    "泗州", "宿州", "亳州", "颍州", "寿州", "濠州", "楚州", "滁州",
    "和州", "舒州", "庐州", "宣州", "池州", "歙州", "饶州", "洪州",
    "南昌", "虔州", "吉州", "抚州", "临川", "袁州", "信州", "杭州",
    "临安", "钱塘", "睦州", "严州", "润州", "常州", "苏州", "扬州",
    "江都", "泰州", "婺州", "明州", "越州", "会稽", "庆州", "衢州",
    "处州", "温州", "永嘉", "福州", "建州", "泉州", "南安", "晋安",
    "潮州", "韶州", "广州", "端州", "梧州", "桂州", "潭州", "长沙",
    "岳州", "荆州", "江陵", "襄阳", "随州", "安州", "黄州", "蕲州",
    "江州", "南康", "鄂州", "蒲州", "并州", "太原", "晋阳", "云州",
    "幽州", "蓟州", "范阳", "涿州", "易州", "定州", "恒州", "真定",
    "冀州", "赵州", "深州", "德州", "徐州", "郯州", "沂州",
    "益州", "成都", "蜀州", "绵州", "梓州", "邛州", "嘉州", "眉州",
    "泸州", "南州", "黔州", "播州", "夷州", "桂林", "象州",
    "陇州", "秦州", "渭州", "兰州", "金城", "凉州", "姑臧", "武威",
    "甘州", "张掖", "肃州", "酒泉", "敦煌", "沙州", "伊州", "北庭",
    "安西", "龟兹", "于阗", "碎叶", "天竺", "那烂陀", "西天",
    "豫章", "浔阳", "武昌", "汉阳", "宝庆", "衡州", "郴州", "零陵",
    "永州", "道州", "全州", "浔州", "少林", "嵩山", "少室", "太室",
    "五乳", "香山", "五台山", "天台山", "国清", "华顶", "赤城",
    "天姥", "括苍", "四祖山", "双峰", "三祖", "双桂", "天柱", "九华",
    "归宗", "秀峰", "曹山", "洞山", "药山", "黄檗", "云门", "雪峰",
    "鼓山", "涌泉", "大安", "德山", "沩山", "夹山", "九疑", "齐云",
    "白鹤", "黄梅", "长芦", "径山", "天衣", "灵隐", "净慈", "永明",
    "慈明", "芙蓉", "鹿原", "玄沙", "罗汉", "招庆", "洞岩", "鹅湖",
    "宝华", "仰山", "黄檗山", "罗浮", "曹溪", "南华", "国恩", "福兴",
]

#: 史传之标题式（「第 N 祖 X 大师…」「第 N 祖…」）
HEAD_PAT = re.compile(r"^第[一二三四五六七八九十百零〇\d]+[祖世]")


def load_masters() -> list[dict]:
    """自编译后之 `masters.js` 取祖师数据"""
    if not MASTERS_JS.is_file():
        raise SystemExit(
            f"✗ 缺 {MASTERS_JS}\n"
            "  先编译：\n"
            "    sutra-app/node_modules/.bin/tsc packages/sutra-shared/src/config/masters.ts \\\n"
            "      --outDir /tmp/mjs --module esnext --target es2022 --moduleResolution bundler --skipLibCheck"
        )
    import subprocess

    js = "import { MASTERS } from '/tmp/mjs/masters.js'; console.log(JSON.stringify(MASTERS));"
    out = subprocess.run(["node", "--input-type=module", "-e", js],
                         capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


def load_work_docs() -> dict[str, str]:
    """著作名 → 大藏经篇目 id"""
    if not WORKS_TS.is_file():
        return {}
    text = WORKS_TS.read_text(encoding="utf-8")
    return {m[0]: m[1].lower()
            for m in re.findall(r"'([^']+)':\s*\{\s*id:\s*'([^']+)'", text)}


def doc_text(doc_id: str, lang: str = "zh") -> str:
    """读一篇之正文

    ⚠ **两端语料包之块式不同** —— 桌面端为按块分档（`<n>.json`），
    移动端为归组式（`g<k>.json`，内含块数组）；故两式皆取。
    """
    for root in (CORPUS, CORPUS_DESKTOP):
        d = root / lang / doc_id
        hp = d / "head.json"
        if not hp.is_file():
            continue
        head = json.loads(hp.read_text(encoding="utf-8"))
        paras: list = []
        for n in range(head.get("chunks", 0)):
            fp = d / f"{n}.json"
            if fp.is_file():
                try:
                    paras.extend(json.loads(fp.read_text(encoding="utf-8")))
                except json.JSONDecodeError:
                    pass
        if not paras:
            for gp in sorted(d.glob("g*.json")):
                try:
                    groups = json.loads(gp.read_text(encoding="utf-8"))
                except json.JSONDecodeError:
                    continue
                for blk in groups:
                    paras.extend(blk if isinstance(blk, list) else [blk])
        out = []
        for p in paras:
            if isinstance(p, dict):
                out.append(str(p.get("t", "")))
            elif isinstance(p, str):
                out.append(p)
        if out:
            return "\n".join(out)
    return ""


def find_history_docs() -> dict[str, str]:
    """寻史传类篇目（名 → id）"""
    out: dict[str, str] = {}
    idx = CORPUS / "zh"
    if not idx.is_dir():
        return out
    for d in sorted(idx.iterdir()):
        hp = d / "head.json"
        if not hp.is_file():
            continue
        try:
            h = json.loads(hp.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            continue
        t = h.get("title", "")
        for name in HISTORY_DOCS:
            if name in t and name not in out:
                out[name] = d.name
    return out


#: 「…传」之标题（《宋高僧传》《续高僧传》每僧一传，如「唐京兆大慈恩寺…传」）
BIO_HEAD_PAT = re.compile(r"^.{2,24}传$")


def sections(text: str) -> list[str]:
    """史传分节

    **两式皆取**：
    ① 「第 N 祖 X 大师」式（《景德传灯录》《祖堂集》）；
    ② 「…传」式（《宋高僧传》《续高僧传》—— 每僧一传）。
    """
    lines = text.split("\n")
    marks = [i for i, l in enumerate(lines)
             if (HEAD_PAT.match(l.strip()) and len(l.strip()) < 40)
             or (BIO_HEAD_PAT.match(l.strip()) and len(l.strip()) <= 26)]
    if not marks:
        return [text]
    out = []
    for k, i in enumerate(marks):
        j = marks[k + 1] if k + 1 < len(marks) else len(lines)
        out.append("\n".join(lines[i:j]))
    return out


def place_keys(place: str) -> list[str]:
    """自一行迹之地名析出可检索之核心地名"""
    s = re.sub(r"[（(].*?[)）]", "", place)
    parts = re.split(r"[·、，,]", s)
    out = []
    for p in parts:
        p = p.strip()
        if not p:
            continue
        out.append(p)
        for m in re.finditer(r"([\u4e00-\u9fff]{2,3}?)([山寺庙观塔岭关州郡县城镇村坊院楼阁渡桥溪谷洞])(?![方位])", p):
            if m.group(0) not in out:
                out.append(m.group(0))
        for m in re.finditer(r"([\u4e00-\u9fff]{2,4}?)([\u4e00-\u9fff]{1,3}?[寺庙塔观])", p):
            if m.group(0) not in out:
                out.append(m.group(0))
    out = [x for x in dict.fromkeys(out) if len(x) >= 2]
    # 去残片 —— 如「州皖公山」「州宝刹寺」（以行政区字开头者乃前词之尾）
    return [x for x in out if not re.match(r"^[州县郡府国]", x)]


def main() -> int:
    masters = load_masters()
    work_docs = load_work_docs()
    hist = find_history_docs()
    print(f"祖师 {len(masters)} 位；史传 {len(hist)} 种：{list(hist)}")

    # 读各史传全文，预先分节
    hist_secs: list[tuple[str, str]] = []   # (史传名, 节文)
    for name, did in hist.items():
        t = doc_text(did)
        if not t:
            print(f"  ✗ {name}（{did}）正文取不到")
            continue
        secs = sections(t)
        # ⚠ **不可分节者（如《五灯会元》《宋高僧传》）全篇为「一节」** ——
        #   若以其标题（含某祖之名）而取之，则全篇皆归彼祖，
        #   遂采他人所往之地（此坑已踩，勿复）。
        #   故唯「可分节」之史传方可用于按祖分节。
        splittable = len(secs) > 1
        if splittable:
            hist_secs.extend((name, s) for s in secs)
        print(f"  ✓ {name}（{did}）{len(t)} 字，{len(secs)} 节"
              f"{'' if splittable else '（不分节，不用于分节归属）'}")

    # 词表：本项目已核定之 115 站 ＋ 常见古地名
    vocab: dict[str, set[str]] = {}
    for m in masters:
        for s in m.get("journey", []):
            for k in place_keys(s["place"]):
                vocab.setdefault(k, set()).add(m["slug"])
    places = sorted(set(list(vocab.keys()) + EXTRA_PLACES), key=len, reverse=True)

    report = ["# 传记行状中所见之行迹外之地（待甄别）", ""]
    hits_total = 0
    for m in masters:
        slug, name = m["slug"], m["name"]
        have = set()
        for s in m.get("journey", []):
            for k in place_keys(s["place"]):
                have.add(k)
        # 其节文 —— 史传中**以其名标题之节**（其本传）
        # ⚠ 不可取「提及其名」之节 —— 他人之传中提及某祖（如后学谒某祖）
        #   则彼中之地乃他人所往，非其所往（此坑已踩，勿复）。
        secs = []
        for _, sec in hist_secs:
            head = sec.split("\n", 1)[0]
            if name not in head:
                continue
            # 优先「正传」—— 标题含「旁出」「法嗣」者乃其门人传，非其本人行状
            if "旁出" in head or "法嗣" in head:
                continue
            secs.append(sec)
        # 其本人之著作（语录、著述）—— 必为其自道，故无归属之疑
        own = []
        for w in m.get("works", []):
            mm = re.search(r"《([^》]+)》", w.get("title", ""))
            if not mm:
                continue
            did = work_docs.get(mm.group(1))
            if did:
                t2 = doc_text(did)
                if t2:
                    own.append(t2)
        secs.extend(own)
        if not secs:
            continue
        found: dict[str, list[str]] = {}
        for sec in secs:
            for sent in re.split(r"[。；\n]", sec):
                if not any(v in sent for v in MOVE_VERBS):
                    continue
                for p in places:
                    if p in have or p not in sent:
                        continue
                    # 须「移动之辞」近于地名（十字之内）
                    for mm in re.finditer(re.escape(p), sent):
                        lo, hi = max(0, mm.start() - 12), mm.end()
                        if any(v in sent[lo:hi] for v in MOVE_VERBS):
                            found.setdefault(p, [])
                            t2 = sent.strip()[:110]
                            if t2 not in found[p]:
                                found[p].append(t2)
                            break
        if found:
            hits_total += len(found)
            report.append(f"## {slug}（{name}）")
            report.append("")
            for p in sorted(found, key=lambda k: -len(found[k])):
                report.append(f"- **{p}**")
                for s2 in found[p][:3]:
                    report.append(f"  - 「{s2}」")
            report.append("")

    (Path("/tmp") / "master-places-report.md").write_text("\n".join(report), encoding="utf-8")
    print(f"\n=== 行迹外之候选地 共 {hits_total} 处，报告：/tmp/master-places-report.md ===")
    # 打印摘要
    cur = None
    for line in report:
        if line.startswith("## "):
            cur = line
            print("\n" + cur)
        elif line.startswith("- **"):
            print("   ", line[4:])
    return 0


if __name__ == "__main__":
    sys.exit(main())
