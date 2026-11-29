/**
 * 语料内容之约定
 *
 * 本层 `content/` 之下为**手工维护**之内容（非生成物）：
 *
 *   · `content/guide/`  —— 手写导读（23 篇），按档号并入相应经典之
 *     正文末尾（「义理提要（本站导读）」标题下）；映射表在
 *     `sutra-desktop/scripts/build-corpus.py` 之 `GUIDE_TO_CANON_ID`。
 *     移动端复用桌面端之构建脚本，故两端同一来源。
 *
 * 佛经**语料库**（简体 `sutra_md_zh`／繁体 `sutra_md_tw`、专题
 * `sutra_subject`、资源 `sutra_assets`）由 `sutra_lib_tool` 自
 * CBETA xml-p5 生成，落于**仓库根目录**（不入库，见根 `.gitignore`）；
 * 定位之序：`SUTRA_MD_ROOT` / `SUTRA_MD_ROOT_TW` / `SUTRA_SUBJECT_ROOT` /
 * `SUTRA_ASSETS_ROOT` 环境变数 → 工具链 `config.json` → 仓库根同级目录
 * （逻辑居 `scripts/corpus_paths.py`）。
 *
 * 语料库之结构：
 *
 *   sutra_md_zh/（或 sutra_md_tw/）
 *     sutra_md/          阅读版产出（部类目录 + index.json）
 *     cbeta-text/        CBETA 原始分卷正文
 *     sutra_txt/         合并后之源正文
 *     sutra_meta.jsonl   逐档著录
 *     assets → ../sutra_assets   资源链接（两版皆有，勿失）
 */
