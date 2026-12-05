# 阅藏 · 公共层（sutra-shared）

两端（`sutra-desktop` / `sutra-app`）共用之内容。
**改此处一处，两端同变** —— 一级目录因之恒同，
设计令牌因之不差分毫。

---

## 一、内容

| 目录 | 内容 | 来源 |
|---|---|---|
| `src/config/` | 全局配置：一级分类与专辑、热门篇目、关于页文案、语料语言 | 部分为脚本生成物 |
| `src/types/` | 共享类型：篇目元数据、段落、检索结果、批注、纠错、本地状态、路由 | 手工维护 |
| `src/styles/tokens.css` | 设计令牌（墨夜 ↔ 素白双轨） | 手工维护 |
| `scripts/` | 共用之 Python 脚本 | 手工维护 |
| `content/guide/` | 手写导读（23 篇），构建期并入相应经典正文末尾 | 手工维护 |

### `src/config/` 各文件

| 文件 | 内容 | 维护方式 |
|---|---|---|
| `collections.ts` | 一级分类与专辑之定义（自 `albums.ts` 装配） | 手工 |
| `albums.ts` | 15 个专辑之档号清单、简介、分节、线索词 | **脚本生成**（`sutra_lib_tool/scripts/build-albums.py`） |
| `hot-reads.ts` | 首页热门篇目 | 手工 |
| `info.ts` | 关于页之文案（含运营与捐助说明） | 手工 |
| `sutra.ts` | 语料语言（`SUTRA_DOC_LANG`，现为 `zh`） | 手工 |

> **勿手改标「脚本生成」者** —— 重跑生成脚本即被覆盖。
> 语料统计（部类、藏经、字数）于运行时由**语料包实算**
> （`sutra-desktop/src/lib/stats.ts`），不预存于配置。

### `src/styles/tokens.css`

墨夜（`ink`）↔ 素白（`paper`）双轨之 CSS 变量，
由 `<html data-theme>` 切换。两端共用此一套：

- 素白主题为**纯白底**（`#ffffff`）+ 青蓝强调（`#0e7490`），非米黄纸色
- 正文墨色 `#16202b`，纸面 `#f7f9fb`，正文/纸面对比 15.6:1（WCAG AAA）
- 新增颜色须同时给出双主题值，并核验对比度（正文 ≥ 4.5:1，大字 ≥ 3:1）
- 平台特有之变量（桌面端 `--yzj-surface` / `--yzj-titlebar`）由各端自行增补

---

## 二、脚本

| 脚本 | 作用 |
|---|---|
| `corpus_paths.py` | 语料库之定位（两端共用） |
| `binary_index.py` | 二进制倒排索引之写入与读取（桌面端与移动端共用） |
| `corpus_fingerprint.py` | 语料库之内容指纹（MD5）—— 语料包新鲜度之判据 |
| `crop-icons.py` | 自母本裁剪生成两端各平台之全尺寸图标 |

### `corpus_paths.py`

按「环境变数 → 仓库根 → 仓库内共享内容 → 工具链配置 → 平级资料库」之序
定位语料库（语料、专题、资源三者分处三根）：

```
sutra_md_zh/     简体中文阅读版
sutra_md_tw/     繁體中文阅读版
sutra_subject/   专题与附录（recipe/ 专题档、other/ 脉络图等）
sutra_assets/    配图、生僻字字形图、字体
```

环境变数 `SUTRA_MD_ROOT` / `SUTRA_MD_ROOT_TW` / `SUTRA_SUBJECT_ROOT` /
`SUTRA_ASSETS_ROOT` 可覆写之。

### `corpus_fingerprint.py`

对语料根下 `sutra_md/` 之全部 `*.md` 取 **MD5**（相对路径＋内容），
得一内容指纹。打包时据此判语料包之新鲜度：

- 内容不变 → 指纹不变 → **复用**语料包（省两端各约 16–20 分钟）；
- 内容变 → 指纹变 → 重建。

**为何不用 mtime**：mtime 非内容之真相 —— 重新 checkout、复制、解压、
备份还原皆可改之而内容不变，遂误判为「已变更」，白白重跑。
（实测算 1.5 GB 之指纹约 5 秒。）

两端 `build-corpus.py` 将指纹写入 `manifest.json` 之 `sourceFingerprint`，
打包工具 `build-dist.mjs` 校验之 —— **此脚本为唯一实现**，勿于别处另写。

```bash
python3 packages/sutra-shared/scripts/corpus_fingerprint.py \
    sutra_md_zh/sutra_md sutra_md_tw/sutra_md
```

### `binary_index.py`

倒排索引之二进制格式（magic `YZJI` + delta varint）：

```
magic    : 4B  "YZJI"
version  : 4B  u32 = 1
n_terms  : 4B  u32
dict_len : 4B  u32
── 词典区 ──
每词：term_len u8 | term_bytes | n_docs u32 | doc_ids(delta varint)
```

**与桌面端 Rust 侧之 `corpus.rs` 完全一致** —— 两端产出之 `index.bin`
字节完全一致，可互换、可互校。

220 万词条若用 JSON 需 337 MB，二进制仅 97 MB。
文档 id 以 delta varint 编码（升序排列，相邻差值多为 1）。

**词的取舍**：中文二元组绝大多数只命中一篇，检索价值极微，
却占 98% 的词条与体积，故滤去（`min_docs`，默认 2）。
但**标识类**词（藏经编号如 `T0235`）天生只命中一篇，
一经滤去，「检 T0235」便查不到，故一律保留。

### `crop-icons.py`（图标生成之正途）

自**母本** `packages/sutra-shared/public/icon.png`（公共层，美术所定之形制）
自动裁剪 + 缩放，产出两端各平台之全尺寸图标：

- 桌面端 Tauri 全套 —— `32x32.png` / `128x128.png` / `128x128@2x.png` /
  `icon.png` / `icon.icns`（内嵌 16–1024 七档）/ `icon.ico`（内嵌 16–256 七档）；
- 移动端母本副本、Android 五档密度（launcher / round / foreground）、
  iOS 图标集（`Icon-1024.png` 去 alpha，以合 App Store 之校验）、
  鸿蒙图标（216）。

```bash
python3 packages/sutra-shared/scripts/crop-icons.py   # 亦作 pnpm icons
```

母本**唯存于公共层**；两端之 `icon.png`（`sutra-app/public/icon.png`、
`sutra-desktop/src-tauri/icons/icon.png`）皆为母本之**逐字节副本**（同一 sha256），
故改母本即两端同变。脚本**可重入**：重跑之，产物逐字节不变。

### `make-icons.py`（以代码绘制图标）

以「圆相 + 阅字」为形制 —— 一笔周而复始，唯留交叠处为接。
以代码**绘制**（非裁剪），产出同 `crop-icons.py` 之全套。
形制若已定（已有源图），则用 `crop-icons.py` 即可；此脚本乃
「无源图时自绘一份」之备。

```bash
python3 packages/sutra-shared/scripts/make-icons.py
```

---

## 三、用法

```ts
// 全局配置
import { collections, albums, HOT_READS } from 'sutra-shared/config';

// 共享类型
import type { DocMeta, Paragraph, SearchHit } from 'sutra-shared/types';

// 设计令牌
import 'sutra-shared/styles/tokens.css';
```

> 各端以 pnpm workspace 依赖引用之（`"sutra-shared": "workspace:*"`），
> 故源码直引，无需构建步骤。

---

## 四、许可

- 本项目代码：MIT
- 语料：CBETA 中華電子佛典協會 整理本，繁体底本，逐字未改
- 生僻字字形图：CBETA `gaiji-CB`
