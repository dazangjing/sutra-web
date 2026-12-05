# sutra_lib_tool · 语料处理工具链约定

> 模块级约定：操作本目录文件时由 DSH 按需注入（构建命令与 dist 命名规范见根 `AGENTS.md`）。
> 管线：CBETA xml-p5 → 统一 JSON → 结构化 Markdown。**所有佛经处理一律用此工具链**（全局规则），勿另写平行实现。

## 产出与路径

- 产出物位于**本项目根目录**：简体阅读版 `sutra_md_zh/`（4,849 篇）、
  繁体阅读版 `sutra_md_tw/`（4,816 篇）、专题 `sutra_subject/`、资源 `sutra_assets/`。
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

## 交付前校验（`md verify`）

阅读版交付（或任何语料改动）之后，跑 `python3 main.py md verify`：

- **资源链接**：两版根之 `assets` 符号链接指向资源根；
  正文每一处 `![…](…)` 图片引用皆可解析到实际文件；
- **正文非空**：每篇剥离抬头与目录后内容字数须 ≥ 15
  （梵文陀罗尼以内容字数计，非 CJK 字数 —— 曾误判 T0944B）；
  目录区以**分隔线或标题**为界（无标题结构之平铺正文，目录后无
  `#` 行，以分隔线为界，否则正文尽被吞而误判近空）；
- **繁简配对**：简体每篇于繁体须有对应档（只报告不阻断 ——
  现存简体 4,847 篇、繁体缺 31 篇为预期，皆 G／YP 系）；
- **繁体图片比值**：繁体之图片引用数 ÷ 简体者 ≥ 90%
  （**阻断**）—— 此前繁体图片全缺（0 处 vs 4,572 处）而校验「通过」，
  此坑已踩；今繁体版已补齐（4,381 处 vs 简体 2,171 处，
  比值 201.9%），校验通过。
  **注**：两版之档号粒度不同（简体 `B000` 对繁体 `B0002` —— 两条输入
  路径不同源，见缺陷 #12），故比值只计总量、不逐档对照。
- **繁简结构配对**：同档号之 `##`／`###` 数与抬头「卷／品」值之比对
  （只报告）—— 实测 1,270 / 4,816 对（26.4%）不一致。

任一阻断项未过即退出码 1。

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
    语法，而繁体正文既无图标记，故「0 处 vs 4,572 处」亦报「通过」。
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
