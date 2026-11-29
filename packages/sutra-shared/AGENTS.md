# packages/sutra-shared · 公共层约定

> 模块级约定：操作本目录文件时由 DSH 按需注入（跨端契约见根 `AGENTS.md`）。
> 两端共用，改一处两端同变。

- `src/config/` —— 全局配置：一级分类与专辑、热门篇目、关于页文案、
  语料语言。`albums.ts` 为**脚本生成之产物，勿手改**
  （生成器 `sutra_lib_tool/scripts/build-albums.py`）；
  源头数据在 `collections.ts`。语料统计不预存 —— 运行时由语料包实算。
- `src/types/` —— 共享类型（篇目元数据、段落、检索结果、批注、纠错等）。
- `src/styles/tokens.css` —— 设计令牌（墨夜 ↔ 素白），两端同一套；
  令牌取值与对比度规则见根 `AGENTS.md` 之「设计令牌」。
- `scripts/` —— 共用之 Python 脚本：`corpus_paths.py`（语料库定位）、
  `binary_index.py`（二进制倒排索引）、`make-icons.py`（两端同一图标）。
- `content/guide/` —— 手写导读（23 篇）：按档号并入相应经典之正文末尾
  （映射与并入逻辑在 `sutra-desktop/scripts/build-corpus.py` 之
  `GUIDE_TO_CANON_ID` / `append_guides`）；**手工维护，勿作生成物覆盖**。

## 语料库定位

定位逻辑居 `scripts/corpus_paths.py`，按「环境变数 → 仓库根 → 仓库内共享内容
→ 工具链配置 → 平级资料库」之序查找。
语料（`sutra_md_zh`／`sutra_md_tw`）、专题（`sutra_subject`）与资源
（`sutra_assets`）**三者分处三根**，勿混为一处。

## 二进制倒排索引

`index.bin` 为自定义二进制（magic `YZJI` + delta varint），
非 JSON —— 220 万词条若用 JSON 需 337 MB 余，二进制仅 97 MB。
解析须循此格式，勿改用 JSON。
格式与实现居本层 `scripts/binary_index.py`，桌面端与移动端共用
（两端产出之索引**字节完全一致**，可互换、可互校）。
