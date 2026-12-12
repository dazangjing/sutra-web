# sutra_lib_tool · 语料处理工具链约定

> 模块级约定：操作本目录文件时由 DSH 按需注入（构建命令与 dist 命名规范见根 `AGENTS.md`）。
> 管线：CBETA xml-p5 → 统一 JSON → 结构化 Markdown。**所有佛经处理一律用此工具链**（全局规则），勿另写平行实现。

## 产出与路径

- 产出物位于**本项目根目录**：简体阅读版 `sutra_md_zh/`（4,745 篇）、
  繁体阅读版 `sutra_md_tw/`（4,733 篇）、专题 `sutra_subject/`、资源 `sutra_assets/`。
  **类别 B 四部（Y／LC／TX／YP，共 102 篇）已于 v1.0.1 删除**（不适用 CC
  条款，不收录不分发；`md drop`，见下）。
  路径由 `config.json` 之 `md_root` / `lib_root` / `subject_root` / `assets_root` 决定，
  环境变数 `SUTRA_MD_ROOT` / `SUTRA_MD_ROOT_TW` / `SUTRA_SUBJECT_ROOT` /
  `SUTRA_ASSETS_ROOT` 可覆写之。
- **两版皆不入版本库**（体量大，由工具链重新生成）。
- `scripts/build-dist.mjs` 兼为全仓打包工具（`dist/` 目录与安装包命名规范见根 `AGENTS.md`）。

## 繁简两版之关系

- 繁体为 CBETA 底本原貌（逐字未改），简体由繁体经繁简转换
  （唯一對應才轉換；歧義字保留繁体原字）而来。
  故繁体版须自底本重建，**不能由简体版反推**。
- 繁体版之生成流程见 `scripts/build-tw-corpus.sh`
  （九步：著录（`lib meta`＋`meta-jsonl`）→ 分类 → 索引 → 归位 →
  抽文本 → 合卷 → 建 index → 回流段落化（`scripts/reflow-tw-parts.py`，
  与简体版之 `<p>` 段落边界、偈颂引用块、档号＋卷题连排等排版一致）
  → 转 Markdown）。
- 两版之资源（配图、生僻字字形图）同源，故**两版之根**（`sutra_md_zh`
  与 `sutra_md_tw`）皆有 `assets` 符号链接指向 `sutra_assets/`；
  正文之图片引用（`../../assets/...`）经此解析。链接缺失即正文裂图 ——
  `md verify` 首查此项（曾于 zh 版缺失而致整版裂图）。

## 专题档之布局

- `sutra_subject/recipe/` 为十五篇专题档（专辑之篇目以此为准），
  `sutra_subject/other/` 为脉络图、`禅宗全书目录.md` 等其余资料档。
- 专题档内之典籍链接相对其所在目录而写
  （`../../sutra_md_zh/sutra_md/<部类>/<档号>.md`），
  其前缀由工具链按实际路径关系算出（`sutra/md/subjects.py` 之 `LINK_PREFIX`），
  故专题根与阅读版根之相对位置若变，链接自随之变。

## 章节目录（依古制章节法）

阅读器下拉目录有二：卷／品两级（自 md 之标题派生）与**古制章节**
（自 CBETA XML 直抽）。后者之工具：

```bash
python3 sutra_lib_tool/main.py md chapters --simplified --out <目录>
```

- **取数**：CBETA XML 源（`config.json` 之 `src`，或环境变数
  `SUTRA_XML_ROOT`）—— **非**阅读版之 Markdown（其已失 CBETA 之
  `cb:div` 层级：分／章／节／序文／跋皆降为正文段落）。
- **规则**：依 CBETA 自身之标记体系，**不另立一套** ——
  `cb:div type` 定其属（`xu`序／`fen`分／`pin`品／`jing`经／
  `zhang`章／`jie`节／`commentary`科判／`orig`原典），
  `cb:mulu type` 定其名类（卷／品／序／跋／附文／科判），
  `cb:mulu level`（**相对卷**之级）定其层级，
  `cb:juan`／`cb:jhead` 定其卷题。
  - 类目取值：**序文／品／分／章／节／卷／跋／经／论／律／会／
    科判／附文／地／处**。
  - 层级：1 序文／跋；2 卷；3 分；4 品／章／经；5 节／科判／附文。
- **繁简两版**：繁体为 CBETA 底本原貌（不加 `--simplified`），
  简体则加之 —— **目录须与正文同语**，否则读者见「繁体目录 +
  简体正文」，且目录与正文之锚点匹配失效（此坑已踩 2026-12-11）。
- **产出**：`<out>/<藏经号>.json`，每篇一档：
  `{"id": "T0001", "chapters": [{"level": 2, "kind": "卷",
  "title": "…", "children": [...]}]}`。
- **消费**：语料构建期并入篇首档（`head.json` 之 `chapters`），
  并逐项**锚定正文段落**（`build-corpus.py` 之 `anchor_chapters`）。
  打包工具（`build-dist.mjs` 之 `ensureChapters`）于语料构建前
  自动生成两份目录并传之（`--chapters`／`--chapters-tw`）。
- **产出不入版本库**（与语料同，居 `<md_root>/chapters/`）。
- ⚠ **工具书之伪卷** —— 《一切经音义》等**逐字解释之书**，CBETA 以
  `cb:div type="other"` 载其词条卷（题如「第二卷」），非经之卷次；
  故「other」之题不可径判为卷 —— 须题文明言「卷」或位于
  `cb:juan` 之外方为卷题（此坑已踩 2026-12-11，勿复）。

## 交付前校验（`md verify`）

阅读版交付（或任何语料改动）之后，跑 `python3 main.py md verify`：

- **资源链接**：两版根之 `assets` 符号链接指向资源根；
  正文每一处 `![…](…)` 图片引用皆可解析到实际文件；
- **正文非空**：每篇剥离抬头与目录后内容字数须 ≥ 15
  （梵文陀罗尼以内容字数计，非 CJK 字数 —— 曾误判 T0944B）；
  目录区以**分隔线或标题**为界（无标题结构之平铺正文，目录后无
  `#` 行，以分隔线为界，否则正文尽被吞而误判近空）；
- **繁简配对**：简体每篇于繁体须有对应档（只报告不阻断 ——
  现存简体 4,745 篇、繁体缺 12 篇为预期，皆 G 系）；
- **繁体图片比值**：繁体之图片引用数 ÷ 简体者 ≥ 90%
  （**阻断**）—— 此前繁体图片全缺（0 处 vs 4,574 处）而校验「通过」，
  此坑已踩；今繁体版已补齐（繁体 4,058 处 vs 简体 4,179 处，
  比值 97.1%），校验通过。
  ⚠ **今之真值**（2026-12-12 实测，简体语料全量扫描）：
  简体 **4,179 处引用／4,135 幅**不同图片（繁体 4,058 处／4,006 幅）；
  下文缺陷记录中之「4,574 处」乃**旧语料源**之数（记当时之实况，勿改）。
  **注**：两版之档号粒度不同（简体 `B000` 对繁体 `B0002` —— 两条输入
  路径不同源，见缺陷 #12），故比值只计总量、不逐档对照。
- **繁简结构配对**：同档号之 `##`／`###` 数与抬头「卷／品」值之比对
  （只报告）—— 实测 1,230 / 4,745 对（25.9%）不一致。

任一阻断项未过即退出码 1。

## 删除藏经（`md drop`）

`python3 main.py md drop --canon <代码,…> [--dry-run]` —— 删除指定藏经之
**全部档案**并同步清理（简繁两版）。用于移除**不适用 CBETA CC 条款**之
「类别 B」著作（权利各归其著作权人，故本项目不收录、不分发）：

```bash
python3 main.py md drop --canon Y,LC,TX,YP          # 类别 B 四部
python3 main.py md drop --canon Y,LC,TX,YP --dry-run  # 仅预览
```

- **Y**＝印顺法师佛学著作集（42）、**LC**＝吕澂佛学著作集（7）、
  **TX**＝太虚大师全书（21）、**YP**＝演培法师全集（32）—— 共 102 篇（简）。
- 删除范围：两版之 `.md` 档、`index.json` 之 `works[]` 条目（并重算
  `work_count`／`file_count`／`total_works`／`total_files`）、专题档
  `sutra_subject/recipe/` 中指向已删档之链接行。
- **幂等**：可重复运行 —— 档已删者跳过，但仍清理 `index.json` 之遗留
  条目与专题档之死链（故历史死链亦一并清除）。
- 抬头藏经名与档号前缀**交叉校验**不符者硬报错（绝不瞎猜而误删）。
- 删除后须：重跑 `scripts/build-albums.py`（专辑篇目以档号为准，死档须除）、
  重建两端语料包（`build-dist.mjs corpus`）、复跑 `md verify` 与发布管线
  preflight（「语料授权范围」检查类别 B 残留，**阻断项**）。
- CI 快照工作流（`.github/workflows/publish-corpus-snapshot.yml`）于
  `md build` 后亦须跑此步 —— 否则自建语料会**重生类别 B**。

## 发布管线（`sutra/release/`）

一键发布之编排 —— 校验 → 构建 → 发行包 → 上架文案 → 分发。
**独立脚本** `scripts/publish.py`（不经 `main.py`）。

```bash
python3 sutra_lib_tool/scripts/publish.py [版本] [--stage all|preflight|bundle|listing|publish]
                                  [--platforms all|<逗号分隔>] [--scope cn|global]
                                  [--aab] [--copy] [--dry-run] [--no-build]
                                  [--no-github] [--no-site]
```

（`main.py release [版本]` 仍为原 `scripts/release.mjs` 之 GitHub 发布编排，
与管线各自独立。）

**版本号之唯一真源＝仓库根之 `version` 文件**（一行，如 `1.0.2`）——
`scripts/version.mjs` 司「真源 ↔ 各端版本字段」之同步（各档清单居其中，
勿于别处另写一份）；版本号参数**可省**，省则取真源；所给与真源不同者，
`release.mjs` **以所给为准并写回真源**，`preflight` 则**以真源为准**
（不符即阻断）。`versionCode` 等构建计数由发版流程 +1（`version.mjs` 不动）。
⚠ **不依赖 AGC profile 之 `version-name`** —— 该字段乃 AppProvision
（描述文件）规范本身之版本，与应用版本无关。

| 模组 | 职责 |
| --- | --- |
| `platforms.py` | **平台登记表与资质闸门之单一真源** —— 各平台之产物形态、地区、渠道（自动／人工）、**分级（`tier`：必选／可选）与阻塞之因（`blocked_by`）**、闸门（附法规依据 URL）。勿于他处另写一份 |
| `preflight.py` | 发布前校验：版本一致、产物齐备、安卓验签、鸿蒙 CodeSignBlock、**语料授权范围**、**版权声明与实际授权相符**、**许可档齐备合规**、上架说明页与免责声明俱在、管线内材料齐备 |
| `bundle.py` | 发行包：择取产物、计 SHA-256、出 `manifest.json` 与 `UPLOAD.md`；出 AAB；备商店素材（图标与截图） |
| `listing.py` | 上架文案生成（中英双语）；文案之事实内容居 `data/listing.<locale>.json`（改文案只改该档） |
| `publish.py` | 分发：自动渠道实发（GitHub Releases 复用 `scripts/release.mjs`）、人工渠道备料；出 `report.md`／`report.json` |

**要点**

- **分级** —— `tier='required'`（必选：现阶段即可上架）与 `tier='optional'`
  （可选：现阶段发不了，因资质／工程／账号）。
  CLI 之 `--tier` 默认 `required`；**显式点名之平台不受此过滤**
  （点名即有意图）。中国大陆各商店与 App Store 中国区皆属「可选」——
  宗教许可证、NPPA 许可、APP 备案之宗教主管部门同意文件，**个人主体不可得**。
- **闸门分两类** —— 「外部资质」（须向机关申请，编号登记于
  `docs/publish-gates.json`）与「管线内材料」（由管线备齐）。
  外部资质未齐之平台**本轮不予上架**，**不阻断**其他平台。
- **版权声明校验为阻断项** —— 语料授权实为 CBETA **CC BY-NC-SA 4.0**；
  类别 B 四部（印顺 `Y`、吕澂 `LC`、太虚 `TX`、演培 `YP`，共 102 篇）
  不适用 CC 条款、权利各归其著作权人，**已于 v1.0.1 整体删除**
  （`md drop`）—— 故现存语料**全库皆 CC BY-NC-SA 4.0，无例外**
  （preflight「语料授权范围」扫描两版抬头，发现类别 B 残留即 BLOCK）。
  任何处若再宣称「佛经 MIT/ApacheV2」即阻断发布。
  **许可档须齐备**：根 `LICENSE`、两版语料之 `LICENSE`、
  发布站「许可与授权」页、应用内「阅藏经之版权说明」——
  缺一或关键语不全即阻断。
- **产物默认不复制** —— APK 逾 800 MB、鸿蒙 `.app` 近 2 GB，
  清单只记源路径；`--copy` 方实际归集。
- 产出目录 `dist/publish/<平台>/`：`manifest.json`、`UPLOAD.md`、
  `listing.{zh-CN,en}.md`、`assets/`。
- 规划与合规分析见 `docs/发布规划.md`。

## 工具链之缺陷修复记录

改工具链时勿复：

1. `lib migrate` / `lib extract-txt` 遇未定分类之档（`division` 为 None）
   皆崩溃 —— 改为跳过并置于「未定分类」目录（253 档）；
2. `lib index` 建硬链接时取 `e['file']`（归位后之目标路径），
   源与目标同址，链接无从建起 —— 改取 `catalog.json` 所记之**源路径**；
3. `lib migrate` 同上，亦须取 `catalog.json` 之源路径；
4. `md build` 之卷题／品题，底本或作「经名卷第N经名卷第N」、
   「序号 品名 经名 品名 序数」（前后重复），繁体版尤为显
   （简体版转换后两者相同，故不显）—— 已加 `dedup_pin_title()` 去之；
5. 旧 Web 站导入器以单档体量上限（`--max-bytes` 150 KB）**静默略过**
   逾千大档（如 T0848，229 KB），读者所见正文为空 —— 站点已删，
   改以 `md verify` 之「正文非空」与 `build-corpus.py` 之零正文护栏
   于两端拦截；
6. `sutra_md_zh/assets` 符号链接曾缺失（zh 库为独立 git 库，克隆／
   迁移中遗失），致简体版正文图片整体裂图 —— 已补
   `ln -s ../sutra_assets sutra_md_zh/assets`；
7. 生僻字对照表之生成器曾以**旧语料布局**（`corpus/docs/*.json`）扫用字、
   以 Web 站资源目录验字形、且字形缺档**只警告不收**（曾留三例死映射
   CB20119／CB30159／CB33370 入表，两端各裂三图）—— 已改写：
   用字扫语料源 Markdown、字形于 `sutra_assets/` 验、缺档者剔除。
8. `build-tw-corpus.sh` 曾把 `meta-jsonl` 之 JSONL 误传给
   `lib classify --meta`（其需 `lib meta` 之单 JSON）—— 已改为两命令俱跑；
   `lib meta` 漏扫分类目录之 `files/` 子目录，对**已归位**（`lib migrate` 后）
   之库只得未定分类者 253 档，致 `classify`／`index` 以残卷**覆写全库索引**
   （曾致 classification.json 自 4990 档缩为 253 档，各分类 index.json 清空）
   —— 已改为两布局同扫；`lib migrate` 重跑时「删源」在源即目标之情形下
   将删唯一副本 —— 已改为已归位者跳过（幂等）。
9. `reflow.py` 之排版：`<p>` 整段成行（`split=False`，与 `md build` 同源同界）；
   偈颂（`<l>`）／清单项（`<item>`）／题署（`<byline>`）同组连排；
   档号行（`No. …`）与其后卷题不插空行；目録条目与品题（`<mulu>` 与
   `<head>`）同文相连者去重（CBETA 排印只出一行）。偈颂行首附 `　　`
   半句分隔符以触发 `md build` 之引用块（其于输出时去之）。

10. `lib extract-txt` 之 `body_of()` 曾**只取 `text` 栏位**（预先压平之纯文本）
    —— CBETA 之 `figure` 节点已于压平时丢失，故**繁体阅读版全无图片**
    （0 处引用，而简体版有 4,574 处），且 `md assets` 无从改指
    （源文本已无标记）。今改为**优先自 `body`／`back` 区块重建**，
    并于 `figure` 节点补出 CBETA 原标记 `【图：<文件名>】`，
    交 `md assets` 改指为 Markdown 图片链接；
    `md assets` 亦增 `--root` 参数（繁体版须另指其根），
    且 `build-tw-corpus.sh` 补跑该步（此前未跑）。
11. `md verify` 之图片校验曾形同虚设 —— `check_images` 只遍历 `![…](…)`
    语法，而繁体正文既无图标记，故「0 处 vs 4,574 处」亦报「通过」。
    今增「繁体图片比值下限」（`MIN_TW_IMAGE_RATIO`，缺档即阻断）。
12. `md verify` 另增「繁简结构配对」检查（只报告）——
    此前繁简两版之标题结构**无任何校验**，而实测 1,270 / 4,816 对
    （26.4%）标题数不一致（T0001 之 h2：简体 23、繁体 1 —— 繁体卷级
    结构整体缺失），致繁简对照模式无法逐段对齐。
    根因：简体版出自独立 git 库（`sutra_md_zh`，源自 CBETA 公版 txt），
    繁体版出自 `lib extract-txt` 自 JSON 抽取，**两条输入路径不同源**。
    彻底之解须令 `build-tw-corpus.sh` 以 zh 之 `index.json` + 同源 CBETA txt
    为输入，使两版结构天然对齐。
13. 语料库定位曾有三套（`sutra/common.py` 之 `resolve_root`、
    共享层之 `corpus_paths.py`、`build-dist.mjs` 之 `findMdRoots`），
    查找序与 fallback 相左时遂生歧义。今**皆归共享层**
    （`packages/sutra-shared/scripts/corpus_paths.py`）之单一真源。
14. **`sutra/lib/reflow.py` 之 `emit()` 不识 `figure` 节点** ——
    故回流（`reflow-tw-parts.py`，繁体正文段落化）时**尽弃图片**：
    `extract-txt` 已补出之 `【图：…】` 标记，至此又复失之。
    实测：抽取后 10,158 处标记 → 合并后 5,079 处 → **回流后 0 处**。
    今 `emit()` 增 `figure` 分支，补出 `【图：<文件名>】`
    （与 `extract_txt.py` 之 `figure_marker()` 同式）。
    **且其内容校验须去标记后比较** —— 校验之基准 `doc['text']`
    为压平之纯文本，**本无 `figure` 节点**（图不在其中），
    故不先去之则「有图之卷」必判「内容不符」而回退（回落则又无图）。
    今以 `FIG_MARK_RE` 去标记后再比。
    连带修 `reflow-tw-parts.py` 之**回退分支**：其原以 `doc['text']`
    兜底（亦无图），今改以 `body_of()` 取含标记之区块重建之文。
15. `lib extract-txt` 之**输出目录**曾与资料库根绑定（`<根>/txt`），
    故自只读之 JSON 库抽取者无处可写（今增 `--out` 参数以分离二者；
    源仍由 `--root`／`SUTRA_LIB_ROOT` 指）。
16. **繁体版图片已于 2026-11-30 补齐** —— 繁体阅读版先前全无图片
    （0 处引用，而简体版有 4,574 处），`md verify` 之「繁体图片比值」
    阻断项因此不通过。现繁体版有 **4,381 处**图片链接
    （503 档），路径与简体版同式（`../../assets/figures/<藏经码>/<文件名>`），
    比值 201.9%（下限 90%）。
    促成之修者即上第 14 条（回流丢图）—— **缺陷 #10 之修复
    （`extract-txt` 补出标记）曾已就位，然繁体库生成于其前，
    且回流又复丢之，故须重跑全链方见效**。

另：`md build` 须显式给 `--outdir`（否则写在 `.txt` 之旁）；
`TXT` 可由环境变数 `SUTRA_TXT_ROOT` 覆写。
`md assets` 须以 `--root` 指阅读版之根（繁体版另指，否则只改指简体）。
