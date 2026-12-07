# packages/sutra-shared · 公共层约定

> 模块级约定：操作本目录文件时由 DSH 按需注入（跨端契约见根 `AGENTS.md`）。
> 两端共用，改一处两端同变。

本层为**两端共用之代码与数据之唯一真源**。凡两端一致者皆置于此；
凡两端不同者（运行时、平台能力），则定**契约**于此，两端各实现一份。

## 目录

- `src/config/` —— 全局配置：一级分类与专辑、热门篇目、关于页文案、
  语料语言。`albums.ts` 为**脚本生成之产物，勿手改**
  （生成器 `sutra_lib_tool/scripts/build-albums.py`）；
  源头数据在 `collections.ts`。语料统计不预存 —— 运行时由语料包实算。
  **归一化**（`normalizeCollection`／`normalizedCollections` 等）亦在此 ——
  专辑之 `desc` 含 `**…**` 粗体记号，两端皆以纯文本渲染，故须剥除；
  移动端曾漏剥而显示字面 `**`（此坑已踩，故归一不可各端自为）。
- `src/types/` —— 共享类型（篇目元数据、段落、检索结果、批注、纠错等）。
  Rust 侧以 serde 序列化，字段名皆 camelCase。
- `src/i18n/` —— **界面国际化**（两端共用之唯一真源）：
  - `locales/zh-CN.ts` 为**键之基准**（229 键）；余八档
    `zh-TW`／`en`／`ja`／`ko`／`th`／`my`／`vi`／`bo` 须与之
    键集完全相同、占位符完全相同（`scripts/check-i18n.py` 校验之）；
  - `index.ts` —— `t(key, vars)` 取文案、`useT()` 钩子（**语言变更即重渲**）、
    `setLocale()` 择定并持久化（`localStorage` 之 `yuezangjing.uiLocale`）、
    `initI18n()` 于首渲前初始化并令 `<html lang>` 与之相合；
    `LOCALES` 为**语种之清单**（菜单之选项与顺序、`htmlLang` 之值），
    `DICTS` 为**文案档之登记** —— 二者与 `detect.ts` 之 `Locale` 类型、
    `locales/<id>.ts` 之档，**四处同增方成一语种**（漏一则不可选或回落）；
  - `detect.ts` —— 语言侦测：**用户显择 ＞ 系统/浏览器语言（`navigator.languages`）
    ＞ 设备时区（`Intl` 之 `timeZone`，据以推定中文、越南、泰、缅、日、韩、藏）
    ＞ 默认 `zh-CN`**；
  - **国际化者**：一切界面文字（顶栏、侧栏、面板、对话框、状态栏、
    阅读器工具条、空状态与提示语）。
  - **不国际化者**：**正文**（经文；其简繁二式由阅读器「简体／繁體／对照」
    三钮切换，与界面语言**互不相干**）、篇目标题与部类专辑名（典籍之专名，
    译之反失其指）、关于页之编述长文。
  - ⚠ **组件中若以 `useMemo` 依 `t()` 产出文案，依赖数组须含 `t`** ——
    `useT()` 返回之函数**随语言而换其身份**，故 `[counts, t]` 而非 `[counts]`；
    漏之则切语言而一级目录不变（此坑已踩）。
  - ⚠ **两端之 `main.tsx` 须调 `initI18n()`**（首渲之前），
    否则 `<html lang>` 与所择语言不符（读屏与浏览器页面翻译依之）。
- `src/components/` —— **两端共用之 React 组件**（14 只）：标题栏、侧栏、
  篇目列表、检索／书架／批注／纠错／导读／已读诸面板、关于页、状态栏、
  含图标识、`ReaderCore`（阅读器之共享主体）。
  两端之同名组件曾**逐字节相同**（1,599 行），今皆在此，改一处两端同变。
  - `TitleBar` 之**窄屏契约**（`compact` 模式）：
    桌面端不传 `compact`／`nav`，故其形貌为「左栏 + 平陈之工具组」；
    移动端恒传 `compact`，则**一级目录平陈于顶栏**（`.titlebar-nav`，
    自左至右：首页、大藏经、入门、禅宗、专辑、关于），
    **宽度不足者折入右侧「更多」下拉**（折叠之界由 `ResizeObserver`
    实测各项目之实宽而定，量测用隐藏容器 `.titlebar-nav-measure`）；
    检索框收为放大镜之钮（**槽宽 44px**，聚焦方展开）；
    **检索框置于下拉钮之前** ——
    宽屏在「设置」（齿轮）之前，窄屏在「更多」之前；
    工具组（热读／书架／已读／批注／
    纠错／建议）并入「更多」下拉之「功能」组；设置下拉自动增
    「关于阅藏」（依 `nav` 中 `route.kind === 'about'` 之项）。
    ⚠ **「关于阅藏」不入「更多」下拉**（唯存于设置下拉）——
    免同一页两处可入。过滤须在**折叠切片之后**
    （`foldedItems` 之 `.slice(inlineCount).filter(...)`），
    若在折叠之前过滤，则项之索引与 `inlineCount` 错位，
    平陈／折叠之界即乱。
    **「建议」入口可由 `showSuggest` 隐去**（宽屏之工具组与窄屏「功能」组
    皆随之而隐；鸿蒙端不显此入口）。
    **窄屏之「界面语言」与「切换主题」两钮移入「更多」下拉**
    （「外观与语言」组）—— 顶栏之地不足以容三枚 44pt 之触控钮；
    宽屏则仍为独立之钮（地球在齿轮之前）。
    **检索框透明**（`.titlebar-search` 之 `background: transparent`）
    —— 顶栏本无面板之分，搜索框另起底色反显其「异类」；
    聚焦亦透明，仅以边框示其形。
    故**同一组件，两端形貌自别**，而两端目录与工具同名同序。
    详见 `sutra-app/AGENTS.md` 之「窄屏之布局」。
  - **品牌「阅藏」二字强制横排** —— 共享层 `.titlebar-name` 定
    `white-space: nowrap` + `writing-mode: horizontal-tb` +
    `word-break: keep-all` + `flex-shrink: 0`：
    不折作两行、不竖排、不为压缩顶栏其余部分而被挤扁。
  - **品牌副题「遍阅大藏 · 云水禅心」**（`.titlebar-tag`）：
    共享层保留其样式（两端皆有），**移动端一律不显**
    （移动端之 `platform.css` 有 `display: none`，置于媒体查询之外，
    故平板亦不显）；桌面端则保留之。
    ⚠ **勿与底部状态栏之题识混同** —— 后者两端皆有（窄屏时唯余此）。
- `src/lib/` —— 共享之逻辑：
  - `api-contract.ts` —— **数据访问层之跨端契约**（`SutraApi`）。
    运行时两端不同（Rust invoke ↔ WebView fetch），然对外表面同形；
    故两端各实现一份，启动时经 `provideApi()` 注入，共享层经 `getApi()` 取用。
  - `reader-platform.ts` —— **阅读器之平台契约**（PDF 之落盘与分享、全屏）。
    两端各实现一份（`sutra-desktop/src/lib/reader-platform.ts`、
    `sutra-app/src/lib/reader-platform.ts`），启动时经 `provideReaderPlatform()` 注入。
  - `chunked-doc.ts` —— 正文之分块装载钩子（`useChunkedDoc`），两端共用。
  - `space-paging.ts` —— **空格键翻页之共用钩子**（`useSpacePaging`）：
    空格＝目标滚动容器向下翻一屏，Shift+空格 向上翻一屏；列表与正文
    皆为连续滚动式（动态分页／分块装载），故「翻页」即一屏滚动量，
    滚动后既有之触底续载与预取机制自然触发。**焦点在按钮／输入框／
    文本域等可交互元素上不劫持空格**（保留其浏览器默认行为），余处则
    `preventDefault` 免窗口意外滚动；携 ⌘／Ctrl／Alt 之空格不接管
    （与 ⌘K／⌘B／Escape 既有快捷键无涉）。现用于 `DocList`、
    `ReaderCore` 与两端首页（`.page-scroll`）；移动端无实体键盘，
    钩子自然不触发，无触屏之额外逻辑。
  - `export.ts` —— **导出格式之规范与实现**（Markdown／纯文本／批注／纠错／
    「导出我的」）。两端格式必同（Rust 与 JS 虽语言不同，以**金标准测试**为准绳）。
  - `search-index.ts` —— 倒排索引之格式解析（JS 侧），与 Rust 侧同法校验
    魔数、版本、词典区长度、词条数。
  - `search-spec.ts` —— **检索之规范**：停用词表与打分权重表（共享数据，
    三端皆从此读）、分词与字段加权之算法。
  - `snippet.ts` —— 检索摘录之生成（命中处 `<mark>` 高亮），两端同法。
  - `nav.ts` —— 左侧一级目录之构建。
  - `stats.ts` —— 语料统计（部类归类）。
  - `collections.ts`／`types.ts` —— 之再导出。
  - `corpus-constants.ts` —— 语料包之结构常数（`CHUNKS_PER_FILE`），
    **单一真源**（构建脚本与前端皆从此读）。
  - `version.ts` —— **版本与检查更新**（两端共用之唯一真源）：
    版本号之比较规则、GitHub tag 之取得、手动更新链接皆在此定义。
    - **版本号之比较**：`主.次.修订`（如 `1.0.0`）；GitHub tag 带 `v`
      前缀且**仅二段**（如 `v0.2`），剥前缀、缺段补 0，故
      `v0.2` ≡ `0.2.0`。**数值比较，非字典序**（`v0.10` 必新于 `v0.9`）。
      **编号体例之别**：tag `vX.Y` 对应应用版本 `X.Y.Z`
      （tag 者为**发行序列**之标签，非应用之 semver）——
      故本地 `1.0.0` 与远端 `v0.2` 相较，判「远端较旧」，
      不误报有新版（此语义已锁定于 `version.test.ts`）。
    - **版本号之显示**：本地无 `v` 而远端有之，故显示须择一补之
      —— 恒经 `formatVersion()`，**勿于组件中直写 `v{version}`**
      （否则远端显示为 `vv0.2`，前缀重复 —— 此坑已踩）。
    - **GitHub API 之速率限制**：未认证之请求限 60 次/小时/IP，
      而应用随包分发、众人共用出口 IP，额度易竭而误报失败。
      故取内置令牌（`VITE_GITHUB_TOKEN`，与「建议提交」同一枚）以增额度；
      令牌失效（401／403）则**回落未认证之请求**（公开仓库之 tags
      任何人可读），免因令牌过期（有效期一年）而恒失败。
    - 手动更新链接恒在（GitHub Releases 与百度网盘），**离线亦可下载**。
  - `suggest.ts` —— 建议提交（自动创建 GitHub issue）。
    **令牌之「读」与「写」乃两事，读通不代表写通** —— 细粒度令牌若
    漏授 Issues 之写权限，读取皆 200 而**创建 issue 恒 403**
    （`Resource not accessible by personal access token`）。
    故验令牌须**兼验读写**（见 `keys/github-issue-public-token.md`
    之「验令牌之可用」）。
    失败之提示**须译为可行动之中文**（`apiErrorMessage()`）——
    GitHub 原文（如 `Resource not accessible by personal access token`）
    读者见之也不知所措；故按状态码分类（401 令牌失效／403 权限不足／
    404 仓库不可见／422 内容不合），并附「请手动提交至 issues 页面」
    与「复制 issue 文本」之便（读者仍可自行提交）。
- `src/styles/` —— 设计令牌与版式：
  - **无障碍之底（Apple HIG 之要求，两端同守）**：
    - **字号 ≥ 11px**（iOS 下限 11 pt、macOS 10 pt，取其严者）；
    - **触控命中区 ≥ 44×44 pt**（移动端；桌面 28×28 为度）；
    - **对比度 ≥ 4.5:1**（文字）／3:1（大字），**实测**而非目测；
    - **正文字重 400**，非 300（Light）——「avoid light font weights」；
    - **动效随系统之「减弱动态效果」而止**（`base.css` 末之
      `@media (prefers-reduced-motion: reduce)`）；
    - **图标描边一律 1.6、24×24 视框、15px 画布**（徽记与下拉箭头除外）；
    - **菜单须可键盘导航**（↑↓ 循环、Home/End、Esc 归焦触发钮）
      —— `role="menu"` 备而不用，等于未备。
  - `tokens.css` —— 设计令牌（墨夜 ↔ 素白），两端同一套；
    令牌取值与对比度规则见根 `AGENTS.md` 之「设计令牌」。
  - `base.css` —— 基底（重置、排印、通用元件、动效、圆相）。
  - `app.css` —— 版式主体（标题栏、侧栏、内容区、阅读区、首页诸板块、
    导出之屏外纸面）。
  - 平台特有之差异（桌面：原生标题栏与滚动条；移动：安全区与系统栏）
    居各端之 `src/styles/platform.css`，**于共享版式之后引入**，故可覆写。
    移动端之安全区适配（`env(safe-area-inset-*)`）此前**缺失** ——
    其 `app.css` 为桌面之逐字拷贝（此坑已踩）。
- **首页图片资源**（两端各一份 `public/images/`，**须逐字节相同**）：
  「藏经来源脉络图」为 `sutra-lineage.webp`（2560×1277，117 KB）。
  **原图 5782×2884 / 1.15 MB 之 PNG 已废** —— 显示宽至多 1260px CSS
  （移动端 min-width 1180px），过采样 2.3–4.6 倍；转 WebP q90 后
  **省 90%** 体积而肉眼无差别（放大 2 倍对照验过小字与连线皆清晰）。
  故新增图片资源**一律用 WebP**（含透明通道者亦可，WebP 支持 alpha），
  且须按**实际显示尺寸 × DPR** 裁缩，勿留数倍过采样之巨图。
- `scripts/` —— 共用之 Python 脚本：
  - `corpus_paths.py` —— **语料库定位之单一真源**（环境变数 → 仓库根 →
    仓库内共享内容 → 工具链配置 → 平级资料库）。
    工具链之 `sutra/common.py` 与打包工具之 `build-dist.mjs`
    皆复用之（此前三处各有一套查找序，相左时遂生歧义）。
  - `binary_index.py` —— 二进制倒排索引（格式与写入端）。
  - `copy_assets.py` —— 资源复制之**共享实现与护栏**（缺档即构建失败）。
    两端语料构建器皆用之（移动端曾「缺档静默跳过」，致可能整体裂图
    而构建仍绿 —— 此坑已踩）。
  - `corpus_fingerprint.py` —— 语料库之**内容指纹**（MD5，取自语料根下
    `sutra_md/` 之全部 md 之相对路径＋内容）。语料包之新鲜度据此判之，
    勿改回 mtime（重新 checkout／复制即改 mtime 而内容不变，
    遂误重建 —— 两端各约 16–20 分钟之浪费）。
    **单一真源**：两端 `build-corpus.py`（写指纹入 `manifest.json` 之
    `sourceFingerprint`）与打包工具 `build-dist.mjs`（校验指纹）皆取之，
    勿于 JS 另写一份（两处实现易相左 —— 此坑已踩）。
    指纹之对象须为语料根下之 `sutra_md/` 子目录（非语料根本身），
    与 `build-corpus.py` 之 `--sutra` 默认值一致。
  - `crop-icons.py` —— 自**母本** `packages/sutra-shared/public/icon.png`
    （公共层，两端共用之唯一真源）裁剪缩放，
    生成两端各平台之全尺寸图标（Tauri 全套／Android 密度档／iOS 图标集／鸿蒙）。
    两端之 `icon.png` 皆为母本之**逐字节副本**（同一 sha256），故改母本即两端同变；
    母本唯存于公共层，脚本绝不覆写之（覆写则每次运行皆以「已裁剪者」为源而再裁，
    留边逐次累积，图标愈裁愈小 —— 故脚本**可重入**，重跑产物逐字节不变）。
  - `make-icons.py` —— 以代码绘制图标（圆相闭环），无母本时之备。
  - `check-i18n.py` —— 校验各档文案之**键集、占位符、重复**一致
    （基准 `zh-CN`）；改文案后必跑。
- `content/guide/` —— 手写导读（16 篇）：按档号并入相应经典之正文末尾
  （映射与并入逻辑在 `sutra-desktop/scripts/build-corpus.py` 之
  `GUIDE_TO_CANON_ID` / `append_guides`）；**手工维护，勿作生成物覆盖**。
- `public/` —— **图标母本** `icon.png`（412×412，美术所定之形制）：
  两端共用之唯一真源，居公共层；两端之 `icon.png` 皆为其**逐字节副本**
  （由 `scripts/crop-icons.py` 生成），故改母本即两端同变。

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
JS 侧之解析见 `src/lib/search-index.ts`（与 Rust 侧同法校验）。

## 金标准测试（跨语言之同一规范）

分词、打分、导出格式之算法有三份实现（Python／Rust／JS），语言不同，
难以共用一份代码 —— 故以**金标准测试**为准绳：同一输入必得同一输出。

| 规范 | 夹具 | 断言 |
| --- | --- | --- |
| 导出格式 | `src/lib/export.test.ts` | `sutra-desktop/src-tauri/tests/export_test.rs` |
| 分词与打分 | `src/lib/search.test.ts` | `sutra-desktop/src-tauri/tests/export_test.rs` |
| 版本比较 | `src/lib/version.test.ts` | （两端共用一份实现，无跨语言之别） |
| 界面文案 | `src/i18n/i18n.test.ts` | （各档键集与占位符，另由 `scripts/check-i18n.py` 校验） |

改格式或算法则**改夹具**，且两端测试须俱过。

**已由金标准测试查出之缺陷**（勿复）：

1. Rust 之 `is_stop_bigram` 用 `str::contains`（**子串**匹配），
   故「的了」「在在」「者之」等 74 个二元组被误判为停用词而遭弃 ——
   与 Python／JS 之全等语义相左，两端之索引遂有别。
   今改为逐一比对（`bg.chars().count() == 1 && …`）。
2. Rust 之 `strip_tags` 与 JS 之 `stripTags` 对 `</p>` 与 `<br>` 之
   处理不同（前者皆化为换行，后者仅 `</p>` 化之），且 Rust 之标题下划线
   之数按**字节**计（中文三字节），今皆已对齐。
3. 移动端之 `stripTags` 曾内联于 `api.ts`，与 Rust 侧各写一份 —— 今上提。
