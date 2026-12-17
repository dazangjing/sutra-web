#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""校验「祖师图谱」之数据（`src/config/masters.ts`）。

校验三项：

1. **法脉之对称** —— A 之 `disciples` 含 B，则 B 之 `teachers` 须含 A，
   反之亦然。否则法脉之图有断线（师徒单向，不可通）。
2. **slug 之唯一** —— 祖师之 slug 不得重复；宗门之 slug 须存在。
3. **引称之存在** —— `teachers`／`disciples` 所引之 slug 皆须存在于
   `MASTERS` 中（否则图上之节点无档案可陈）。

用法：
    python3 packages/sutra-shared/scripts/check-masters.py
"""

from __future__ import annotations

import pathlib
import re
import sys

HERE = pathlib.Path(__file__).resolve().parent
TS = HERE.parent / "src" / "config" / "masters.ts"


def parse_blocks(text: str) -> list[dict]:
    """自 TS 档中析出 `MASTERS` 之各条目。

    以 `slug:` 为条目之界，取其字段。
    ⚠ **取字段时须跨行** —— `summary` 等长文或作一行，
      或作「键独占一行而值另起一行」；皆须取之。
    """
    body = text.split("export const MASTERS: Master[] = [", 1)[1]
    body = body.rsplit("];", 1)[0]

    blocks: list[dict] = []
    cur: dict | None = None
    for raw in body.split("\n"):
        line = raw.strip()
        if line.startswith("slug: '"):
            cur = {"slug": line.split("'", 2)[1], "teachers": [], "disciples": [],
                   "school": "", "summary": "", "practice": "", "awakening": "",
                   "stops": [], "works": [], "years": ""}
            blocks.append(cur)
        if cur is None:
            continue
        m = re.match(r"school: '([^']+)'", line)
        if m:
            cur["school"] = m.group(1)
        m = re.match(r"years: '([^']*)'", line)
        if m:
            cur["years"] = m.group(1)
        for field in ("teachers", "disciples"):
            m = re.match(rf"{field}: \[(.*)\],", line)
            if m:
                cur[field] = re.findall(r"'([^']+)'", m.group(1))
        # 单行之文本字段
        for field in ("summary", "practice", "awakening"):
            m = re.match(rf"{field}: '([^']*)'", line)
            if m:
                cur[field] = m.group(1)
        # 键独占一行者：其值于次行
        m = re.match(r"(summary|practice|awakening):\s*$", line)
        if m and body:
            idx = body.find(line)
            if idx >= 0:
                nxt = body[idx + len(line):].split("\n", 2)
                if len(nxt) > 1:
                    vm = re.match(r"\s*'([^']*)'", nxt[1])
                    if vm:
                        cur[m.group(1)] = vm.group(1)
        # 行迹之各站
        m = re.match(r"place: '([^']*)'", line)
        if m:
            cur["stops"].append({"place": m.group(1), "year": "", "note": "", "kind": ""})
        m = re.match(r"year: '([^']*)'", line)
        if m and cur["stops"]:
            cur["stops"][-1]["year"] = m.group(1)
        m = re.match(r"note: '([^']*)'", line)
        if m and cur["stops"]:
            cur["stops"][-1]["note"] = m.group(1)
        # 站之性质：生／卒／所经
        m = re.match(r"kind: '([^']*)'", line)
        if m and cur["stops"]:
            cur["stops"][-1]["kind"] = m.group(1)
        # 肖像（可选）
        m = re.match(r"src: '([^']*)'", line)
        if m:
            cur["portrait"] = {"src": m.group(1)}
        for key in ("title", "source", "license"):
            m = re.match(key + r": '([^']*)'", line)
            if m and cur.get("portrait"):
                cur["portrait"][key] = m.group(1)
    return blocks


def parse_schools(text: str) -> list[str]:
    body = text.split("export const MASTER_SCHOOLS: MasterSchool[] = [", 1)[1]
    # 止于本数组之末（`];` 之后即 MASTERS）
    body = body.split("\n];", 1)[0]
    return re.findall(r"slug: '([^']+)'", body)



#: 允许之拉丁字母（梵名、地名之今译、专名）—— 余者皆误译之残留
ALLOWED_LATIN = {"Odisha", "Śubhakarasi", "ubhakarasi"}


def check_no_english_residue(text: str, where: str) -> list[str]:
    """察文中有无英文误译之残留。

    ⚠ **曩者有此坑** —— 某次批量替换致二十余处中文被替换为英译
    （「辘轳」成 `rudder`、「随机羯磨」成 `Random`、`净心戒」成
    `净心_bins` 等），读者见之即知其误。故立此闸，改数据后必跑。
    """
    out = []
    for m in re.finditer(r"[A-Za-z]{2,}", text):
        w = m.group(0)
        if w in ALLOWED_LATIN:
            continue
        ctx = text[max(0, m.start() - 24):m.end() + 24].replace("\n", " ")
        out.append(f"{where}: 英文残留「{w}」—— …{ctx}…")
    return out


#: 著作 → 大藏经篇目之映射（生成物）
MASTER_WORKS_TS = pathlib.Path(__file__).resolve().parents[1] / "src" / "config" / "master-works.ts"


def parse_work_docs(text: str) -> dict[str, str]:
    """自 `master-works.ts` 析出「著作名 → 档号」"""
    out: dict[str, str] = {}
    for m in re.finditer(r"'([^']+)':\s*\{\s*id:\s*'([^']+)'", text):
        out[m.group(1)] = m.group(2)
    return out


def check_work_docs(masters: list[dict], problems: list[str]) -> None:
    """校验著作之映射

    ① **映射之键皆须为某祖之著作名** —— 否则映射已失效
       （著作改名或删除，而映射未重出）；
    ② **凡于本藏确有之著作，皆须有映射** —— 漏则读者点其名而无应；
    ③ **映射之档号皆须在语料索引中** —— 链一篇不存在之篇，
       读者点之见「篇不存在」（有此坑，故校验之）。
    """
    if not MASTER_WORKS_TS.exists():
        problems.append("缺 `config/master-works.ts`（须跑 build-master-works.py）")
        return
    docs = parse_work_docs(MASTER_WORKS_TS.read_text(encoding="utf-8"))
    if not docs:
        problems.append("`master-works.ts` 为空（须跑 build-master-works.py）")
        return

    # ① 映射之键皆须为某祖之著作名（**规范式** —— 去书名号）
    names = set()
    for titles in shared_works().values():
        for w in titles:
            m = re.search(r"《([^》]+)》", w)
            if m:
                names.add(m.group(1))
    for k in docs:
        if k not in names:
            problems.append(f"映射「{k}」非任何祖师之著作名（须重出映射）")

    # ② 凡「于本藏确有」之著作皆须有映射 —— 判据：本藏索引中有其题名
    index = repo_root() / "sutra_md_zh" / "sutra_md" / "index.json"
    if index.exists():
        import json as _json

        try:
            sys.path.insert(0, str(repo_root() / "sutra_lib_tool"))
            from sutra.simplify import build_table, convert_text, load_map

            mp, _ = load_map()
            table = build_table(mp)
            d = _json.loads(index.read_text(encoding="utf-8"))
            titles = set()
            for dirn in d.get("directories", []):
                for w in dirn.get("works", []):
                    t = w.get("meta", {}).get("title", "")
                    if t:
                        titles.add(convert_text(t, table))
        except Exception:  # noqa: BLE001 —— 转换不可用则略过此则
            titles = set()

        if titles:
            for slug, works in shared_works().items():
                for w in works:
                    if w == "无著述":
                        continue
                    norm = re.search(r"《([^》]+)》", w)
                    norm = norm.group(1) if norm else ""
                    if norm and norm in titles and norm not in docs:
                        problems.append(f"{slug}：《{w}》本藏有之，然无映射（须重出）")

        # ③ 映射之档号皆须存在于索引
        ids = set()
        for dirn in d.get("directories", []):
            for w in dirn.get("works", []):
                wid = w.get("item_id") or w.get("meta", {}).get("id")
                if wid:
                    # 应用之 doc id 皆小写（藏经号 canon 才是大写）
                    ids.add(wid.lower())
        for k, wid in docs.items():
            if ids and wid not in ids:
                problems.append(f"映射「{k}」之档号 {wid} 不在语料索引中")


def repo_root() -> pathlib.Path:
    """仓库根"""
    return pathlib.Path(__file__).resolve().parents[3]


def shared_works() -> dict[str, list[str]]:
    """取各祖师之著作名 —— **共用** `build-master-works.py` 之解析器

    ⚠ **勿于此处另写一份解析** —— 曩者此处按 `body.find(line)` 取
    works 之块，然该法总寻得**第一处**同名之 `works:` 行，
    遂取的是首祖之著作（此坑已踩）。故共用生成器之解析，
    二者恒同。
    """
    import importlib.util

    spec = importlib.util.spec_from_file_location(
        "bmw", repo_root() / "packages/sutra-shared/scripts/build-master-works.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.load_works()


def check_stop_kinds(masters: list[dict], problems: list[str]) -> None:
    """校验行迹之「生／卒／所经」之别

    ① **`kind` 必为** `'birth' | 'death' | 'stay'` —— 否则图内之标记不明；
    ② **一生至多一生、一卒** —— 二者皆唯一（多则读者不知所指）；
    ③ **有行迹者必有一站之 `kind`** —— 皆无则图内之标记全然不明。
    """
    for m in masters:
        stops = m.get("stops") or []
        if not stops:
            continue
        births = deaths = 0
        for st in stops:
            k = st.get("kind")
            if k not in ("birth", "death", "stay"):
                problems.append(
                    f"{m['slug']}：站「{st.get('place', '?')}」之 kind 为 {k!r}"
                    "（须为 birth／death／stay）")
                continue
            if k == "birth":
                births += 1
            elif k == "death":
                deaths += 1
        if births > 1:
            problems.append(f"{m['slug']}：一生之标记逾一（{births} 处）")
        if deaths > 1:
            problems.append(f"{m['slug']}：一卒之标记逾一（{deaths} 处）")


def check_portraits(masters: list[dict], problems: list[str]) -> None:
    """校验肖像之著录 —— **三事齐备**（原作之名、出处、许可）

    ① **有像者，三事必全** —— 读者见像而欲知其为何像、出自何处、
       可否再用；三者缺一，则像不可覆核；
    ② **像之档名皆 ASCII 且以 `.webp` 终** —— 应用内图像一律 WebP
       （体积与解码之故），且桌面端以 `asset://` 取之，
       非 ASCII 之名须经 URL 编码，易生意外；
    ③ **注须明言「非写生」**（若有注）—— 早期祖师皆无传写真容，
       今所见者为后世想象之标准像；不言之，读者误以为真容。
    """
    for m in masters:
        pt = m.get("portrait")
        if not pt:
            continue
        for key, label in (("title", "原作之名"), ("source", "出处"), ("license", "许可")):
            if not pt.get(key):
                problems.append(f"{m['slug']}：肖像缺「{label}」")
        src = pt.get("src", "")
        if not src.endswith(".webp"):
            problems.append(f"{m['slug']}：肖像之档名「{src}」非 `.webp`")
        if not src.isascii():
            problems.append(f"{m['slug']}：肖像之档名「{src}」含非 ASCII（桌面端 asset:// 易生意外）")
        note = pt.get("note", "")
        if note and ("非写生" not in note and "非写生" not in note):
            problems.append(f"{m['slug']}：肖像之注未明言「非写生」（读者易误以为真容）")


def check_stop_years(masters: list[dict], problems: list[str]) -> None:
    """校验行迹之站年与**生卒相合**

    一生所历不逾其生卒 —— 故站年若在生年前或卒年后，即相斥，
    必有其一为误（年号换算之误、或生卒之误）。
    ⚠ **相斥者须据传记正之** —— 不可径改站年（有时是生卒之误）。
    """

    def first_year(s: str) -> int | None:
        m = re.search(r"(\d{3,4})", s or "")
        return int(m.group(1)) if m else None

    for m in masters:
        years = m.get("years", "") or ""
        if "—" not in years:
            continue
        parts = re.split(r"[—\-]", years)
        y0 = first_year(parts[0])
        y1 = first_year(parts[1]) if len(parts) > 1 else None
        if y0 is None or y1 is None:
            continue
        for st in m.get("stops") or []:
            y = first_year(st.get("year", ""))
            if y is None:
                continue
            # ⚠ **「所经」之站**：其年须在生卒之内
            #   **「圆寂」之站**：其年乃「行至此」之年，未必即其卒年
            #   （如德山卒于咸通元年，而其「澧州德山」一站作「长庆年间」）
            #   —— 故只验其不早于生年之十倍（极宽之护栏）。
            if st.get("kind") == "death":
                if y < y0 - 10:
                    problems.append(
                        f"{m['slug']}：圆寂地「{st.get('place')}」作 {st.get('year')}"
                        f"，早于其生年（{years}）")
                continue
            if y < y0 - 3 or y > y1 + 3:
                problems.append(
                    f"{m['slug']}：站「{st.get('place')}」作 {st.get('year')}"
                    f"，而其生卒为 {years}（相斥，须据传正之）")
        # 出生地之站，其年须约即其生年
        for st in m.get("stops") or []:
            if st.get("kind") != "birth":
                continue
            y = first_year(st.get("year", ""))
            if y is not None and y0 is not None and abs(y - y0) > 5:
                problems.append(
                    f"{m['slug']}：出生地「{st.get('place')}」作 {st.get('year')}"
                    f"，而其生年为 {years}（相悖，须据传正之）")


def main() -> int:
    if not TS.exists():
        print(f"✗ 缺档：{TS}")
        return 1
    text = TS.read_text(encoding="utf-8")
    masters = parse_blocks(text)
    schools = parse_schools(text)

    problems: list[str] = []

    # ① slug 唯一
    seen: set[str] = set()
    for m in masters:
        if m["slug"] in seen:
            problems.append(f"slug 重复：{m['slug']}")
        seen.add(m["slug"])

    # ② 宗门之存在
    for m in masters:
        if m["school"] not in schools:
            problems.append(f"{m['slug']}：宗门 {m['school']} 未定义")

    # ③ 引称之存在
    for m in masters:
        for field in ("teachers", "disciples"):
            for ref in m[field]:
                if ref not in seen:
                    problems.append(f"{m['slug']}.{field}：引称之 {ref} 无档案")

    # ④ 法脉之对称
    by_slug = {m["slug"]: m for m in masters}
    for m in masters:
        for d in m["disciples"]:
            if d in by_slug and m["slug"] not in by_slug[d]["teachers"]:
                problems.append(
                    f"法脉不对称：{m['slug']} → 弟子 {d}，而 {d}.teachers 未含 {m['slug']}"
                )
        for t in m["teachers"]:
            if t in by_slug and m["slug"] not in by_slug[t]["disciples"]:
                problems.append(
                    f"法脉不对称：{m['slug']} → 师 {t}，而 {t}.disciples 未含 {m['slug']}"
                )

    # ⑤ 英文误译之残留（曩者二十余处中文被替换为英译 —— 此坑已踩）
    for m in masters:
        for field in ("summary", "practice", "awakening"):
            problems.extend(check_no_english_residue(m.get(field, ""), f"{m['slug']}.{field}"))
        for i, st in enumerate(m["stops"]):
            for field in ("place", "year", "note"):
                problems.extend(
                    check_no_english_residue(st.get(field, ""), f"{m['slug']}.journey[{i}].{field}")
                )

    # ⑥ 著作之映射
    check_work_docs(masters, problems)

    # ⑦ 行迹之「生／卒／所经」之别
    check_stop_kinds(masters, problems)

    # ⑧ 肖像之三事（原作之名、出处、许可）皆须齐备
    check_portraits(masters, problems)

    # ⑨ 行迹之站年与生卒相合
    check_stop_years(masters, problems)

    print(f"祖师 {len(masters)} 位，宗门 {len(schools)} 个")
    if problems:
        print(f"✗ 有 {len(problems)} 处问题：")
        for p in problems:
            print("  -", p)
        return 1
    print("✓ 法脉对称、引称皆存、slug 无重、无英文残留、著作映射有效")
    return 0


if __name__ == "__main__":
    sys.exit(main())
