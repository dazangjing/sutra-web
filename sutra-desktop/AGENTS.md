# sutra-desktop · 桌面端约定

> 模块级约定：操作本目录文件时由 DSH 按需注入（跨端契约见根 `AGENTS.md`）。
> 技术栈：Tauri 2 + React 18 + TypeScript，主进程 Rust 1.77+。

- **版式**：顶部 / 底部 ｜ 中间两栏（侧边栏 + 内容区）。
  **顶栏之序**：品牌（阅藏＋副题）｜ 工具组（**建议**／目录）｜
  **检索框** ｜ 设置（齿轮）｜ 主题切换 ——
  检索框置于**下拉钮之前**（宽屏在「设置」之前，窄屏在「更多」之前；
  见共享层 `AGENTS.md` 之 `TitleBar`）。
  侧边栏为一级目录**七项**：首页、大藏经、我的、入门、**传灯**、
  **宗门**、关于（**曩者之「禅宗」已删**，其内容并入宗门之「禅宗」）；
  「宗门」（旧名「专辑」）与「我的」可展开为二级（前者 14 个专辑；
  后者为 最近阅读／大家热读／书架／批注／纠错／分享六目），
  「入门」即佛学入门指南专辑、自宗门组提出而列于一级。
  「传灯」为祖师之档案（生卒、师承、开悟、行迹），亦自宗门组提出而列于
  一级（居「入门」之后）—— 非语料之专辑，数据居共享层 `config/masters.ts`。
  侧栏可折叠（首行之 ◁ 钮，或 ⌘B）：
  收起时仅余 52px 窄条，**只显字形（图标）**，不显文字与计数。
  故 `.app-body` 之栅格首列须写 `auto`，不可写死宽度。
  内容区由路由决定（`lib/types.ts` 之 `Route`）：
  首页 / 集合列表页 / 正文页 / 检索 / **「我的」（`kind: 'mine'`）** /
  建议 / 关于。
  ⚠ **「我的」为一级组，其下六目为页内之 tab**（共享层 `MinePanel`）——
  第一目为**最近阅读**（读者所读之篇，由近及远）；
  「书架」之 tab 下又分**收藏**与**已读**两栏（横向分隔）。
  ⚠ **顶栏之工具组唯余「建议」** —— 大家热读／书架／已读／批注／纠错／
  分享六者之入口在**「我的」**（一级目录，其下分六 tab）；
  顶栏既陈一级目录，复陈此六之快捷钮则冗，且挤占顶栏之地。
  「我的」之六目：最近阅读／大家热读／书架／批注／纠错／分享。
  **内容区铺满**（宽度 100%、左右 margin 为 0；上接顶栏、下接状态栏、
  左接侧栏，无间隙、无圆角）；正文页纸面铺满，**正文文字块亦铺满**
  （`.reader-paper > .prose-zen` **不限宽**，两端同）——
  曩者限 `max-width: 58rem` 而左起，故于宽屏上右侧留大片空白
  （实测 1440px 视口：纸面 1410px 而正文 928px，右空 482px），
  且与满宽出血之吸顶标题反差明显（观感若「标题满、文字不满」）。
  ⚠ **行长之代价** —— 超宽屏上每行字数随之增（1440px 视口约 83 字／行，
  1920px 约 111 字／行），目力往返易串行；补救之途为读者自
  **A−／A+** 调字号（字号恒由读者所定，不设上下限）。
  「捐助」页已移除：两端之 `Donate.tsx` 组件与入口皆删（Route 本无 donate 分支）；
  运营与捐助之说明文案居共享层 `info.ts`（关于页内呈现）。
- **建议页（`Route` 之 `suggest` 分支）**：顶栏「建议」钮所启，
  非左侧目录之项。**无「返回」钮** —— 离开即关闭：
  其开启与否系于路由（`showSuggest = route.kind === 'suggest'`），
  往他处（任何导航）则路由既变，其页自闭；故须记入**历史栈**
  （`go` 之 `suggest` 分支**累叠**，俾其下之页存之），
  而往他处时**弃之**（勿使「返回」可退回此页）。
  此前其仅于正文页内可开（须先有一篇正文），自他页点之则无反应
  —— 此坑已踩，故今为独立之路由分支，两端皆同。
- **色阶**：墨夜主题底色为**中深灰**（`--yzj-bg` #2b2f35，`--yzj-bg-soft` #24282d
  为侧栏／顶栏），**内容栏目底色较整体略浅**（`--yzj-surface` #333940）。
  素白主题同此理（整体 #ffffff，栏目 #ffffff）。
- **正文字号由读者直控**：正文（`.reader-paper > .prose-zen` 与对照之
  `.reader-col > .prose-zen`）字号恒取 `--reader-size`（默认 17px），
  A−／A+ 每次 ±1px，**不设最大最小之限**（两端 `App.tsx` 各设此变量，
  并存 `localStorage` 之 `yzj-reader-size`）。
  ⚠ **勿复「随栏宽自动伸缩 + `clamp(14px, 栏宽÷40 × 倍率, 30px)`」之旧法**
  —— 窄屏（正文栏约 370px）算得基准仅 9.25px，为 14px 下限锁死而
  A−／A+ 皆无应；宽屏（栏宽约 1200px）算得 30px 已顶上限，A+ 亦无应
  —— 即「放大和缩小字号不可用」之根因（此坑已踩，勿复）。
  **亦勿用 JS 测宽** —— resize 时序不可靠，缩放后字号不更新（已踩）。
- **阅读进度**：吸顶标题右侧**仅数字百分比**（无进度条）。
  **分母须为全篇之段数**（`paragraphCount`，载于篇首档 `head.json`），
  不可取已载之段数（正文分块装载，已载之数随下滚而变 ——
  取之则百分比忽跳，且文末永远不到 100%）。
  **滚至文末即 100%** —— 判准为容器之滚动已至底（余量 ≤ 2px），
  此时取末段（否则末数段仍在视口之下，循「视口顶部所在之段」
  则止于其前，文末永远不到 100% —— 此坑已踩）。
- **正文吸顶**：滚动时**仅标题名保持不动**（`.reader-sticky` 吸顶），
  题署、meta、工具条随正文滚动。
  吸顶标题之**最右侧**为阅读进度（**仅数字百分比**）与**加入书架**之钮，
  二者紧凑并排、常驻（`.reader-sticky-right`）；进度依当前所读段落与总段数计。
  **篇首标题不截断** —— 长者自适应缩小字号（默认 25px、最小 13px，
  `ReaderCore` 之 fit effect 以 `ResizeObserver` 量测缩放，两端同变），
  宋体层级不变。
- **正文以 Markdown 渲染**：语料自 `sutra_lib_tool` 导入，其正文为
  结构化 Markdown；构建期转段落数组，**标题保留层级**（h2–h5，
  以生篇目目录）、**列表项**（`li`）、**引用块**（`quote`）、
  **水平线略去**（仅为分节之界）。渲染时列表项作 `<li>`、
  引用块作 `<blockquote>`，不可裹于 `<p>`。
- **正文划线**：选中正文文字，浮层内点「划线」，即加金色横线，
  并记入批注（`Annotation.underline = true`）。
  正文以 `dangerouslySetInnerHTML` 注入，React 不便插节点，
  故渲染后自行遍历文本节点、以引文定位而裹以 `<u data-underline>`
  （`Reader.tsx` 之 `wrapOccurrence`）；先复原旧有之 `<u>` 再重施，
  免得每次渲染多裹一层。**同一引文于一段之中或有多处，取首次出现为定**
  —— 批注仅存段落号与引文，无从细分。
  导出 Markdown 时划线者作 `> <u>引文</u>`。
- **正文纠错**：与划线、批注同列于选中浮层（四钮竖排：复制／划线／纠错／批注，
  以分割线隔开）。「复制」以 `navigator.clipboard` 写入剪贴板（非安全源如
  鸿蒙 `resource://` 回落 `execCommand('copy')`），既成暂显「已复制」。
  正文样式 `.prose-zen` 恒置 `user-select: text`（唯标题栏禁选），
  移动端长按即现选区与系统选单。
  点「纠错」折叠开输入框，提交即存为 `Errata`（`LocalState.errata`）。
  **每条纠错带唯一随机标识**（如 `e-b663ec20`，前端以 `crypto.getRandomValues` 生成），
  顶部通览「纠错」之门（列于批注之后）平铺列出全站之纠错，
  标识、篇名、引文、纠错之言、段落与日期俱全；
  点篇名即开启该篇并**定位至所纠之段**（`App.tsx` 之 `pendingAnchor` → `Reader` 滚至该段）。
- **繁简三钮与对照**：工具条一组三钮（A± 之后，`tool-seg` 分组）——
   「简体」「繁體」「对照」直选，**默认简体**；「对照」为繁简对照
   （正文区**等分为两列**：简体左、繁体右，随页面同滚，各列独立懒载），
   再点则退出，回到默认简体。模式为 `Reader.tsx` 页内状态
   （`mode: 'zh' | 'tw' | 'side'`，**不持久化**），换篇于**渲染期**复位为
   简体（用 `prevDocId` 比较而即时重渲，勿用 effect，免旧繁新简同现一帧）。
   繁简之实现居共享层 `sutra-shared/components/ReaderCore.tsx`
   （两端共用），桌面端之 `src/components/Reader.tsx` 仅为一薄壳。
   繁体文由 `useChunkedDoc(id, 'tw')` 另起装载器，仅于繁体／对照模式取之
   （简体模式传空 id 即停）；其 `more` 身份随已载块数而变，滚动预取 effect
   之依赖**须含 `tw.more`**（免闭包过期而重取旧块）。
   **对照模式之繁体栏只读**：不附 `data-para`（列于 `data-side-tw` 之栏），
   则定位、进度、批注、划线诸 DOM 查询恒命中简体主栏，选中浮层亦不出；
   纯繁体模式则繁体栏为主栏，诸功能施于繁体（引文为繁体字，切回简体后
   划线不命中，属预期）。
   **简繁两式段落序列不逐一对齐**（块数、篇首格式皆有出入，如《大智度论》
   zh 204 块 / tw 229 块）—— 故阅读进度与批注之段落号仅**同式内**严格
   成立；跨式切换后之续读位置与批注高亮皆为近似，属已知取舍。
   对照模式下两式段落俱驻内存，最长者（《大智度论》）约占单式之二倍。
- **列表页多列**：篇目列表以 CSS `columns` 分栏（`.doc-columns`），
  列数依栏宽而定，而列宽又依标题之长短 —— 故标题长者列少而列宽，
  标题短者列多而列窄，无须 JS 测宽，随窗口开合自适。
  多列时标题可折行（单列时过长则截断），卡片不跨列断开。
- **列表页动态分页**（`DocList.tsx`，居共享层，两端共用）：
  首屏与每次续载 **20 条**（`PAGE`），滚动至距底 400px 之内自动续载
  （`NEAR_BOTTOM`，闸门 ref 防滚动事件高频重复累加）；「载入更多」钮
  为手动之补。分组陈列每组先出 20 条（`GROUP_PAGE`），其余经
  「展开」钮。旧首屏 120 条，全库分类页（4,800 余篇）首帧渲染重
  而觉加载慢 —— 减之而愈。
- **空格键翻页**（桌面为主场景；实现居共享层 `space-paging.ts` 之
  `useSpacePaging`，两端同效）：列表页（首页 `.page-scroll`、
  `DocList` 之 `.panel-scroll`）与正文页（`ReaderCore` 之
  `.reader-body-wrap`）中，**空格＝向下翻一页（一屏滚动量），
  Shift+空格＝向上翻一页**。列表与正文皆为连续滚动式
  （动态分页／分块装载），翻页即一屏滚动，触底之续载与预取自然触发。
  焦点在按钮／输入框／文本域等可交互元素上时**不劫持空格**
  （保留激活按钮、输入空格之默认行为），余处 `preventDefault`
  免窗口意外滚动；与既有 ⌘K（检索）／⌘B（侧栏）／Escape 无冲突。
- **首页**：HERO（徽章 / 标题 / 禅语 / 导语 / **续读钮** / 四项统计；
  ⚠ **「开始阅读」「藏经统计」二钮已删**（2026-12-23）—— 二者皆为重复之途：
  入全藏可由一级目录之「大藏经」或首页分类卡，统计段紧接 HERO 之下）
  → 大藏经统计（部类表 + 归类环图）→ 藏经来源脉络
  （`public/images/sutra-lineage.webp`，CBETA 原图以 CSS filter 随主题调色）→ 一级分类 → 宗门 →
  精选导读 → 禅意引文。统计数字由语料包实算（`sutra-desktop/src/lib/stats.ts`）；
  「精选导读」需语料之 `guide` 字段（共享层 `content/guide/` 之手写导读
  于 `build-corpus.py` 构建期并入正文并落此字段），故导读一改须重建语料。
- **图标为圆相闭环**：启动页徽、应用图标皆以闭合圆环为形
  （`packages/sutra-shared/scripts/crop-icons.py`，自公共层之**母本**
  `packages/sutra-shared/public/icon.png` 裁剪生成，两端同一图标）——
  一笔周而复始，唯留交叠处为接。改图标后须重跑 `pnpm icons`。
  **标题栏之 LOGO**（共享层 `TitleBar` 之 `.titlebar-logo`）则径取应用图标之
  形制（圆相闭环 + 阅字，内联 SVG，色值与环半径实测自母本）。
  桌面端 `src-tauri/icons/icon.png` 与移动端 `public/icon.png` 皆为
  母本之**逐字节副本**（同一 sha256），故改母本即两端同变。
- **分类层级**：固定分类与专辑同为一级。两端皆自共享层
  `config/collections.ts` 引入，故一级目录恒同。
- **章节目录（依古制章节法）** —— 篇首档（`head.json`）另含 `chapters`：
  自 **CBETA XML** 直抽（工具链 `md chapters`），故含古制之章节名类
  （序文／品／分／章／节／卷／跋），并**逐项锚定正文段落**（`para`）。
  构建时须以 `--chapters <目录>` 传之（打包工具 `build-dist.mjs` 之
  `ensureChapters` 自动生成并传）。Rust 侧 `DocHead.chapters`
  （`Vec<ChapterItem>`，`para` 缺省为 -1）。
  ⚠ **锚定不着者 `para` 为 -1，界上禁点** —— 点了不动，
  读者以为其坏。
- **语料管线**：`sutra-desktop/scripts/build-corpus.py` 是唯一入口，
  自语料库之阅读版（`sutra_md_zh/sutra_md/*.md`）生成桌面端语料包
  （段落化 JSON + 二进制倒排索引）。
  路径皆相对仓库根解析，故脚本可自任意工作目录调用。
  新式语料**无 YAML front matter**，元数据在标题后之引用块
  （一行多组，以全角空格分隔）；繁体题名取自工具之 `sutra_md/index.json`。
  ⚠ **繁体语料之元数据键名为繁体** —— `sutra_md_tw` 之引用块用
  **藏經／編號／冊次／部類**（简体语料则用藏经／编号／册次／部类）；
  构建器若只认简体键，则繁体语料之 `canon`／`canonName`／`division`
  **尽皆落空**（曩者即如此 —— 繁体模式下之阅读页与导出皆无藏经信息）。
  故以 `meta_get()` 兼容两式之键名，**勿退回只认简体**。
  **「册次」（`book`）之字段** —— 自引用块之「册次」取其括注外之文字
  （「第 8 册（T08）」→「第 8 册」），为导出之「来源」行所需
  （全库 4,662/4,745 篇有之；余者如 CBETA 选集本无册次）。
- **正文分块存储**（勿改回整篇一档）：
  语料正文按段落切块，各块一档，且**简繁两式分置**：
  `resources/corpus/sutra/zh/<档号>/head.json`（元数据、块数、标题目次）
  与 `resources/corpus/sutra/zh/<档号>/<n>.json`（第 n 块之段落数组）；
  繁体同式存于 `sutra/tw/<档号>/`（CBETA 底本原貌，由
  `build-corpus.py` 一并构建）。检索索引与 manifest 恒依简体所建，
  读者所读之语言由共享层 `config/sutra.ts` 之 `SUTRA_DOC_LANG` 定之
  （现为 `zh`）；`doc_head`／`doc_chunk` 等取文入口皆带语言参数。
  繁体底本动辄万字（《大智度论》二十三千余段），
  整篇一档则载入与解析皆重；分块后首屏所载恒小，
  其余于读者下滚时按需取之（`useChunkedDoc` 之 `more`，
  触底之判准见 `Reader.tsx` 之「正文分块」effect）。
  Rust 侧之取文入口有二：`doc_head`（篇首档）与 `doc_chunk`（某块）；
  `doc_full`（全量合并）**仅供导出等需全文者**，勿用于阅读路径。
  移动端同此法（`sutra-app/src/lib/api.ts` 之 `getDocHead`／`getDocChunk`）。
  **两端索引之字节仍须完全一致**（`index.bin`），勿因分块而改索引。
  - **⚠ 分块之档式有二，桌面端须两式皆可读**（此坑已踩 2026-12-10，
    **勿复**）——
    * **按块分档**（桌面端本地语料）：每块一档 `<n>.json`，内容为段落数组；
      桌面端为裸目录，无 zip 条目上限，故不归组。
    * **归组**（移动端语料）：每 `CHUNKS_PER_FILE`（20）块并作一档
      `g<k>.json`，内容为**块数组**；因 APK／HAP 为 zip 容器，
      单档条目上限 65,535，按块分档则简繁两版合计逾 12 万条，
      `gradlew` 遂报「Too many zip entries」而归组之
      （移动端 `build-corpus.py` 之 `regroup_chunks`，并于 `head.json`
      补记 `chunksPerFile`）。
    **CI 之桌面端构建复用移动端语料快照**（快照仅含移动端包），
    故 Windows 包内只有 `g<k>.json` —— 桌面端若只读 `<n>.json`，
    则**安装后所有正文皆空**（列表与检索皆好，唯正文空；此即 v1.0.2 之状）。
    故 `corpus.rs` 之 `doc_chunk` **依包自述而辨**：读 `head.json` 之
    `chunksPerFile` —— **有其字段即归组式**（块 `index` 在第
    `index / per_file` 档之第 `index % per_file` 位），缺则按块分档式。
    单元测试 `test_doc_chunk_reads_grouped_layout`、
    `test_both_layouts_yield_same_paragraphs` 锁定之；
    集成测试 `tests/corpus_read_test.rs` 以真语料包为输入
    （CI 打包前必跑，见根 `AGENTS.md`「CI 语料源」）。
  **分块装载之三则**（两端共用之 `ReaderCore.tsx`，皆已踩过，勿复）：
  1. **视口未满则续取其块** —— 否则长篇之首块若短于视口，
     则内容不溢出、读者无以滚动，遂无 `scroll` 事件，
     而后续之块永不相取，读者所见仅首块那一两行。
     实测：《大智度论》之首块仅一行题记（"No. 1509 [cf. No. 223]"），
     故此前打开此篇只见此一行，正文不可得（此坑已踩）。
  2. **预取之闭包须常新** —— 滚动预取 effect 之依赖**须含 `onLoadMore`**
     （其身份随已载块数而变）。曩者不在依赖之内，闭包遂过期，
     读者每滚动一次即重取同一块而**追加**，正文遂重复
     （实测 820 段中 630 段为重复 —— 此坑已踩）。
  3. **进度查找用二分** —— 段落之 Y 坐标随其序单调增，故其界可二分；
     线性扫描之代价为 O(段序)，读者每滚动停稳一次皆须量尽全部段落
     （实测 24,443 段时约 13.5ms；再长则数十倍于此）。
     二分则恒为 O(log n)，约十八次，**实测与线性之结果完全一致**
     （九处滚动位置逐一比对）。
- **资源 URL 须绝对**：Tauri 2 的 `asset://` 协议取请求之 `uri.path()`
  与 scope（绝对路径 glob）比对，故语料中只存**相对占位**
  （`asset://figures/B/x.gif`），绝对 URL 由 Rust 侧于取文时补全
  （`corpus.rs` 之 `asset_url_prefix`）。
  若语料直接写相对路径，无论 `asset://figures/…` 抑或 `asset://localhost/figures/…`，
  协议皆取不到 host 之后那一段，遂 403 而裂图 —— 此坑已踩，勿复。
  单元测试 `test_asset_url_prefix_is_absolute`、`test_doc_assets_point_to_real_files` 锁定之。
  协议本身须 `tauri` 之 `protocol-asset` feature（`tauri.conf.json` 之
  `security.assetProtocol.enable` 定之，CLI 据此同步 Cargo.toml），
  且 scope 须于 `.setup()` 放行语料配图目录（`corpus_root/assets`，
  `lib.rs`）—— 二者缺一，正文配图与生僻字字形图皆裂
  （曾于「增加桌面端和移动端」提交误删 feature 而致全库裂图，已复）。
- **索引格式**：`index.bin` 为自定义二进制，解析须循其格式，勿改用 JSON；
  **格式与实现居共享层**（`packages/sutra-shared/AGENTS.md` 之「二进制倒排索引」，
  实现于 `packages/sutra-shared/scripts/binary_index.py`），桌面与移动共用。
- **检索三则**（Rust 与 Python 分词须严格一致）：
  停用词表与打分权重表为**共享数据**（`sutra-shared/src/lib/search-spec.ts`，
  三端皆从此读）；算法以**金标准测试**为准绳
  （`sutra-shared/src/lib/search.test.ts` 与
  `sutra-desktop/src-tauri/tests/export_test.rs`）—— 改一处须两端同改。
  **注意**：二元组之停用判定须为**全等**比对，不可为子串匹配
  （Rust 曾用 `str::contains`，致 74 个二元组被误弃 —— 此坑已踩，勿复）。
  1. 二元组**整体**判定停用词，不可逐字判 —— 否则「般若」因含「若」被弃；
  2. 标识类词（字母+数字，如 `T0235`）天生只命中一篇，索引构建时须网开一面；
  3. 长词主导、字段加权（题名 > 繁体题名 > 编号 > 提要 > 正文）、
     题名长度归一（短题优先）。
- **生僻字字形**：语料中常见之扩展区生僻字（对照表现收 10,793 字），
  系统字体多无字形而显豆腐块，故以 CBETA `gaiji-CB` 字形图代之
  （`<img class="gaiji">`）。对照表由 `sutra-desktop/scripts/build-gaiji.py`
  扫 XML 档头与语料源实际用字取交集生成；**字形图缺档者不收**
  （宁显原码位，勿出裂图）。语料源用字一变即须重跑之。
- **导出 PDF**：阅读页工具条「导出」钮（全屏钮之后）。**不引打印** ——
  客户端即时生成 PDF 文件：取全文（`api.getDoc`，导出路径专用）渲染
  屏外 `print-sheet`（`app.css` 之屏外定位真实布局，A4 宽 794px @96dpi，
  版式即屏上基础样式，篇末附共享层 `config/info.ts` 之
  `exportCopyright` 版权声明，默认附），配图先经 fetch → blob → dataURL
  改写（`asset://` 跨源会污染画布）并待加载毕（超时 3 秒放行），
  `html2canvas` 整幅取样（2 倍）后按 A4 纵向切片（页高 1123px、
  上下边距约 60px）满版写入 `jsPDF`。经
  `@tauri-apps/plugin-dialog` 之 `save()` 另存（默认名
  `阅藏-<题名>.pdf`，用户取消静默返回），字节交主进程
  `write_pdf` 命令（`fs::write`）落盘；完成 `alert` 页数/字节/路径。
  语言随当前模式（繁体模式取繁体，余取简体）。
  旧打印路径（`window.print` 与 `print_webview` 命令）已删，勿复。
  **卷首之「来源」行**：标题下、题署下，示「出自：<藏名> · <藏经编号> ·
  <部类> · <册次> · <N>卷」（如「出自：大正藏 · T0235 · 般若部 · 第 8 册 ·
  1 卷」）—— 俾读者据以覆核原典。数据自语料来（`canonName`／`canon`／
  `division`／`book`；`book` 者构建器新采之「册次」，如「第 8 册」，
  全库 4,662/4,745 篇有之）。
  **版式（最佳阅读范式）**：渲染源 `print-sheet` 宽 794px，
  **左右各留 76px**（正文贴边则阅读吃力，且打印机会裁切），
  文字区得 642px（约 40 字／行）；正文 14px、行高 1.95、
  **两端对齐**、**首行缩进二格**、段距 0.62em；
  卷题（h2）**居中**、品题（h3）左起，标题不与下段分离页。
  **断页按行**：切页时退至最近之「段间空隙」（`collectCutPoints`），
  勿使一行文字被切成两半 —— 此坑已踩，故今按行断页。
  PDF 之渲染管线居共享层 `ReaderCore.tsx`；**落盘与分享**两端不同
  （桌面经「另存为」对话框，移动经系统分享面板），
  故经 `sutra-desktop/src/lib/reader-platform.ts` 注入。
- **续读**：应用启动**默认打开首页**（不自动续读）；
  阅读进度记于 `library.json`，并另记 `lastRead`，
  续读经「我的 · 书架」之「已读」栏（`MineShelf` 列全部有进度之篇）
  进入正文并回到所读段落。
  **段落元素勿用 ref 数组**（`paraRefs.current[i] = el`）——
  React 于 commit 时赋值，而 effect 于其后清空之，数组遂空，
  定位与进度记录俱失（曾现「读至 1」而非所存段号）。
  径以 `data-para` 属性查询（`container.querySelectorAll('[data-para]')`），
  与 DOM 恒同步，无时序之虞。
- **测试**：`sutra-desktop/src-tauri/tests/search_test.rs` 10 项集成测试，
  以真语料包为输入；语料未构建时自动跳过。
  `corpus.rs` 另有 2 项单元测试（资源 URL 与索引格式）。
  `cargo run --release --example cli_search` 出检索对照表，便于人工核验排序。
- **浏览器走查**：`npm run preview` 后浏览器可独立走查 UI
  （`scripts/make-preview.py` 生成桩数据与 IPC 垫片，仅开发模式加载）。
  但 `asset://` 图须在真应用中方能显示 —— 浏览器走查不能替代实机验证。
- **打包**（实测所获）：
  - macOS 安装包工作流先打 `.app`，再以 `hdiutil create -srcfolder` 直接制
    UDZO 镜像并加 `/Applications` 链接；勿经 Tauri DMG Finder 美化流程，
    该流程在 CI 上曾因磁盘映像卸载超时报错；
  - **打包须经 `pnpm exec tauri build --bundles dmg`** —— 不可用
    `npm run app:build -- --bundles dmg`：npm/pnpm 之参数传递层会吃掉分隔符，
    致 `tauri build -- --bundles dmg` 而 tauri 不识其后的 `--`；
  - **`cargo` 未必在 PATH 中** —— 打包脚本须自行补入 `~/.cargo/bin`
    （`build-dist.mjs` 之 `cargoEnv()` 已为）；
  - **`HOME` 被改向时 rustup 会失联** —— 「无默认工具链」之误，
    故 `cargoEnv()` 另补 `RUSTUP_HOME`；
  - **应用须自 `/Applications` 运行** —— 自 `/tmp` 或 dmg 只读卷运行时，
    macOS 沙盒阻 `canonicalize()`，报「无法定位资源目录：unknown path」。
    自标准位置运行则一切如常（语料载入、检索、正文渲染皆正常）。
  - **`bundle.resources` 不可缺失**（`"resources/corpus": "corpus"`）——
    缺之则语料不入包，应用启动即报「读取 manifest 失败」；
    dmg 体积仅数 MB 即为速判标志（正常含全量语料者约数百 MB）。
    前端则经 `generate_context!` **嵌入 Rust 二进制**（压缩存储，
    非置于 `Contents/Resources`），`frontendDist` 须指
    `../../dist/sutra-desktop`（与 vite outDir 及 dist 规范一致）；
    曾误指测试目录 `../webtest` 而打出陈旧前端之包 —— 此坑已踩，勿复。
  - **Windows 7 上装不上、亦跑不起（两因独立，勿复此坑）** ——
    ① **安装期**：NSIS 安装器装 Microsoft Edge WebView2 运行时，而微软已于
    2023-01-10 终止对 Win7／8／8.1 之支持：Evergreen 引导程序下发之
    `MicrosoftEdgeUpdate.exe` 依赖 Windows 8 才导出之 kernel32 入口
    `PackageIdFromFullName`，于 Win7 上报「**无法找到入口 PackageIdFromFullName
    于动态链接库 KERNEL32.dll 上**」（截图所记者即此）。
    ② **运行期**：Tauri 自 2.12 起放弃 Win7 支持（官方 2.12 公告；
    RFC tauri#12550）—— 其 `tauri-runtime-wry` 依赖 `webview2-com 0.39`
    与 `windows 0.62`（后者起改绑 Win7 无之 `combase.dll`），
    故**二进制在 Win7 上根本起不来**，纵令装上 WebView2 亦然。
    ⚠ 本仓库现锁 tauri 2.12.7 / webview2-com 0.39.1 / windows 0.62.2。
    现状之策（详见根 `AGENTS.md`「Windows 7 之 WebView2 与 Tauri」）：
    标准包以 `nsis.installerHooks`（`installer-hooks.nsh`）于安装前探测
    系统主版本号，**6 者（Vista/7/8/8.1）即以中文说明并中止**；
    「7 兼容包」之 machinery 备妥（`webviewInstallMode = fixedRuntime`，
    内置固定版运行时 109，构建目标 `build-dist.mjs windows-win7`），
    然**须先把 tauri 钉回 2.11.6 + Rust 1.77.2** 方为可用，
    故该目标**先查 `Cargo.lock`、版本过新即拒绝出包**。
