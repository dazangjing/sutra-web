# packages/sutra-shared · 公共层约定

> 模块级约定：操作本目录文件时由 DSH 按需注入（跨端契约见根 `AGENTS.md`）。
> 两端共用，改一处两端同变。

本层为**两端共用之代码与数据之唯一真源**。凡两端一致者皆置于此；
凡两端不同者（运行时、平台能力），则定**契约**于此，两端各实现一份。

## 目录

- `src/config/` —— 全局配置：一级分类与专辑、热门篇目、关于页文案、
  **隐私声明文案**（`privacy.ts`）、语料语言。
  `albums.ts` 为**脚本生成之产物，勿手改**
  （生成器 `sutra_lib_tool/scripts/build-albums.py`）；
  `privacy.ts` **亦为生成之物**（真源为 `public/privacy.md`，
  生成器 `scripts/build-privacy.py`）—— 改声明请改 Markdown，勿手改 TS；
  源头数据在 `collections.ts`。语料统计不预存 —— 运行时由语料包实算。
  **归一化**（`normalizeCollection`／`normalizedCollections` 等）亦在此 ——
  专辑之 `desc` 含 `**…**` 粗体记号，两端皆以纯文本渲染，故须剥除；
  移动端曾漏剥而显示字面 `**`（此坑已踩，故归一不可各端自为）。
- `src/types/` —— 共享类型（篇目元数据、段落、检索结果、批注、纠错等）。
  Rust 侧以 serde 序列化，字段名皆 camelCase。
- `src/i18n/` —— **界面国际化**（两端共用之唯一真源）：
  - `locales/zh-CN.ts` 为**键之基准**（341 键）；余八档
    `zh-TW`／`en`／`ja`／`ko`／`th`／`my`／`vi`／`bo` 须与之
    键集完全相同、占位符完全相同（`scripts/check-i18n.py` 校验之）；
  - `index.ts` —— `t(key, vars)` 取文案、`useT()` 钩子（**语言变更即重渲**）、
    `setLocale()` 择定并持久化（`localStorage` 之 `yuezangjing.uiLocale`）、
    `initI18n()` 于首渲前初始化并令 `<html lang>` 与之相合；
    `LOCALES` 为**语种之清单**（菜单之选项与顺序、`htmlLang` 之值），
    `DICTS` 为**已载入之文案档**、`LOADERS` 为**动态载入器**（`import()`）——
    二者与 `detect.ts` 之 `Locale` 类型、`locales/<id>.ts` 之档，
    **五处同增方成一语种**（漏一则不可选或回落）；
    ⚠ **余八档皆动态载入**（曩者静态 import，一次不用的八档译文亦在
    首包内 —— 实测 437,918 B raw／114,201 B gzip，占首包 53.3%；
    今按需载入，首包 821,667 B → 411,180 B，gzip 233,638 → 130,585 B），
    故 `initI18n()` **返回 `Promise<void>`**，两端须于其既绪而后渲染
    （`main.tsx`：`initI18n().then(() => createRoot(...).render(...))`）；
  - `detect.ts` —— 语言侦测：**用户显择 ＞ 系统/浏览器语言（`navigator.languages`）
    ＞ 设备时区（`Intl` 之 `timeZone`，据以推定中文、越南、泰、缅、日、韩、藏）
    ＞ 默认 `zh-CN`**；
  - **国际化者**：一切界面文字（顶栏、侧栏、面板、对话框、状态栏、
    阅读器工具条、空状态与提示语）。
  - **不国际化者**：**正文**（经文；其简繁二式由阅读器「简体／繁體／对照」
    三钮切换，与界面语言**互不相干**）、篇目标题与部类专辑名（典籍之专名，
    译之反失其指）、关于页之编述长文、**隐私声明之正文**
    （法律文本，自 `public/privacy.md` 生成，**一字一句皆自原文出**；
    唯页面标题与「当前服务模式」之状态提示入 i18n）。
  - **专辑／分类之介绍文字（`desc`）须入 i18n**（键 `album.<slug>.desc`）
    —— 介绍文字乃面向读者之说明，**非专名**（专辑名、宗派名、部类名、
    篇名方是专名，不译）。英文界面下留中文整段，即成「同页中英混显」。
    组件侧以「优先取 `album.<slug>.desc`，无译文则回落原 `desc`」为法
    （见 `Home.tsx` 之 `albumDesc()`）。
  - ⚠ **组件中若以 `useMemo` 依 `t()` 产出文案，依赖数组须含 `t`** ——
    `useT()` 返回之函数**随语言而换其身份**，故 `[counts, t]` 而非 `[counts]`；
    漏之则切语言而一级目录不变（此坑已踩）。
  - ⚠ **两端之 `main.tsx` 须调 `initI18n()`**（首渲之前），
    否则 `<html lang>` 与所择语言不符（读屏与浏览器页面翻译依之）。
- `src/components/` —— **两端共用之 React 组件**（18 只）：标题栏、侧栏、
  篇目列表、检索／书架／批注／纠错／导读／已读诸面板、关于页、
  **隐私声明页**（`PrivacyStatement.tsx`）、状态栏、
  含图标识、`Home`（**首页**）、`ReaderCore`（阅读器之共享主体）。
  两端之同名组件曾**逐字节相同**（1,599 行），今皆在此，改一处两端同变。
  ⚠ **`Home.tsx` 亦两端同存**（曩者桌面与移动各一份，实测 529 行中
  528 行相同，仅差一句注释）—— 今本体上提共享层，两端各留一薄壳
  （`export { default } from 'sutra-shared/components/Home'`）；
  平台之差异经 prop 注入（`onExpandAlbums`）。
  - **章节目录（依古制章节法）** —— 阅读器下拉目录有二：
    - **`toc`（卷／品两级）** —— 自阅读版之标题（h2/h3）派生，
      即 `md build` 所生成之「## 目录」一节；
    - **`chapters`（古制章节；`DocHead.chapters`）** —— 自 **CBETA XML**
      直抽（工具链 `md chapters`），故含古制之章节名类：
      **序文／品／分（流通分、序分……）／章／节／卷／跋**，
      且**逐项锚定正文段落**（`para`），点击目录即滚至其处。
    - **何以须另抽** —— `md build` 之「卷品切块」把 CBETA 之
      `cb:div` 层级（分／章／节／序文／跋）**降为正文段落**，
      故自 md 之标题只可得卷／品两级 —— 读者于下拉目录中
      看不到「流通分」「序分」「品」「章」「跋」等古制之章节名
      （此坑已踩 2026-12-11，勿复）。
    - **抽取之规则** —— 依 CBETA 自身之标记体系，**不另立一套**：
      `cb:div type`（`xu`序／`fen`分／`pin`品／`jing`经／`zhang`章／
      `jie`节／`commentary`科判／`orig`原典）定其属，
      `cb:mulu type`（卷／品／序／跋／附文／科判）定其名类，
      `cb:mulu level`（相对卷之级）定其层级，
      `cb:juan`／`cb:jhead` 定其卷题。
      工具见 `sutra_lib_tool/sutra/md/chapters.py`
      （`python3 main.py md chapters --simplified`）。
    - **章节目录之锚定** —— 于语料构建期（`build-corpus.py` 之
      `anchor_chapters`）以题文于正文段落之**首现**处为锚；
      合并式之题（如「本地分中菩萨地第十五初持瑜伽处种姓品第一」）
      之细分目（分／地／品）不独见，则取其首段含者为锚。
      **锚定不着者 `para` 为 -1，界上禁点**（点了不动，
      读者以为其坏）。
    - **繁体模式不另取** —— 繁体篇目无其章节目录，
      故繁体／对照模式下仍用卷品目录（勿显空面板）。
  - `TitleBar` 之**窄屏契约**（`compact` 模式）：
    桌面端不传 `compact`／`nav`，故其形貌为「左栏 + 平陈之工具组」；
    移动端恒传 `compact`，则**一级目录平陈于顶栏**（`.titlebar-nav`，
    自左至右：首页、大藏经、入门、禅宗、专辑、关于），
    **宽度不足者折入右侧「更多」下拉**（折叠之界由 `ResizeObserver`
    实测各项目之实宽而定，量测用隐藏容器 `.titlebar-nav-measure`）；
    ⚠ **一级目录须紧随品牌、居顶栏之左**（工具组在其右）——
    曩者工具组在前（平板上工具组平陈），一级目录遂被推至顶栏中段偏右，
    读者「找不到分类」（此坑已踩 2026-12-11，勿复）；
    检索框收为放大镜之钮（**槽宽 44px**，聚焦方展开）；
    **检索框置于下拉钮之前** ——
    宽屏在「设置」（齿轮）之前，窄屏在「更多」之前；
    **回车即检索**（`onSubmitSearch`，显式触发而不待输入之防抖）——
    移动端之软键盘「搜索」键亦由此接（`preventDefault` 且收起键盘）；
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
  - **顶栏之「不重叠」之约**（AGC 机器检测即报「页面元素和内容重叠」——
    MatePad 11.5 S／API 26.0.1／**英文界面**；英文之标签远长于中文，
    故英文下最易发之）—— 三条铁律：
    ① **工具组之钮不可压缩**（`.titlebar-tool { flex-shrink: 0 }`，
       且 `.titlebar-tools` 整组亦 `flex-shrink: 0`）：
       钮内文字为 `nowrap`，若钮被压窄于其文字之宽，则文字溢出钮外
       而与相邻之钮**重叠**。宁可整组折入「更多」，亦不令其挤作一团。
    ② **一级目录之通览：不足则折，**一项亦不容则**全折**
       （旧法强陈一项，故其宽溢出通览条而被裁切，读者见「首页」半截）。
    ③ **折叠之判据须自顶栏之构成算之**，不据实测之通览条宽
       （其宽随状态而变，推算另一状态时差一间隙即**往复折叠**——
       此坑已踩，React 报「Maximum update depth exceeded」）。
       算式：内容宽 − 固定诸项之宽 − 间隙 − 工具组之宽；
       间隙之数随项数而变（工具组折叠则少一项、少一间隙）。
       折叠与复陈之两判据须**互为反面**，方无往复。
    - **平板之工具组折入「更多」时，移置于量测容器**（`.titlebar-nav-measure`）
      以量其自然宽：俾窗口变宽时得以复陈；且**语言切换后其宽亦变**
      （英文 494px ／中文 329px），不复量则判据失准（此坑已踩）。
    - **量测容器须 `overflow: hidden` 且宽不过视口** ——
      否则其自身之宽（英文界面之六项约 430px）逾窄屏之视口（320–390px），
      文档之 `scrollWidth` 遂大于 `clientWidth`（横向溢出之误报；
      AGC 机器检测即以此判「布局异常」）。容器既裁之，其溢出不外泄；
      而诸项 `flex-shrink: 0`，故 `offsetWidth` 仍为自然之宽，量测不失。
  - **「更多」下拉之组序：目录 → 功能 → 外观与语言** ——
    「功能」组（书架／热读／已读…）置于「外观与语言」之上，
    俾「书架」在一眼可及之处（AGC 机器检测曾报「平板上『收藏』按钮
    无法正常工作」：其根因有二 —— 工具组深埋于下拉之末，
    而下拉过高（623px）致「书架」落于折叠线之下）。
    今工具组既置于组首、且平板之地足时平陈于顶栏，二患皆除。
  - **顶栏品牌区之 LOGO**（`.titlebar-logo`）—— 应用图标之形制
    （圆相闭环 + 阅字；内联 SVG，色值与环半径实测自母本 `public/icon.png`），
    **两端、宽窄屏皆显**（移动端窄屏亦不隐）。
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
  - `reader-platform.ts` —— **阅读器之平台契约**（PDF 之落盘与分享、全屏、
    **配图之字节读取**）。两端各实现一份
    （`sutra-desktop/src/lib/reader-platform.ts`、
    `sutra-app/src/lib/reader-platform.ts`），启动时经 `provideReaderPlatform()` 注入。
    - **`readAssetBytes(src)`** —— 桌面端之配图源为 Tauri 之 `asset://`
      协议，与页面**跨源**，且 `fetch` **不受自定义 scheme 支持**
      → 取不到字节；以其 src 入画布则画布被跨源污染、`toDataURL` 抛
      `SecurityError` → 导出遂失败。故桌面端经主进程读文件、取字节
      （**base64** 经 IPC —— 不用 `Vec<u8>`，其序列为 JSON 数组，体积约四倍），
      转 dataURL（同源，不污染；MIME 依魔数嗅探）。移动端之配图同源，
      `fetch` 即得，其实现回 null 即可。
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
  - `route-history.ts` 与 `use-route-stack.ts` —— **路由栈与 WebView
    历史之同步**（两端同变）：
    - **为何须此** —— 路由栈若纯以 React state 自管，则**从不写
      WebView 之历史**，WebView 历史恒只有首页一项，**系统之返回手势
      无栈可退**（鸿蒙之左缘侧滑、安卓之返回键皆然）——
      读者于「入门 → 某篇」途中侧滑，页面纹丝不动。
      鸿蒙 AGC 之机器检测即据此报「应用存在自定义手势与系统手势冲突
      问题」（**实则非冲突，而是系统返回未被接通** —— 本工程
      **零自定义触摸手势**，已 grep 全仓核实）。
    - **解法** —— 路由栈**镜像**于 WebView 之历史：入栈时 `pushState`，
      栈顶被替换时 `replaceState`（⚠ **不可用 `pushState`** ——
      则 WebView 历史多一项而路由栈未多，退栈时二者深度相左），
      出栈时 `history.back()`，`popstate` 则反译回路由栈。
      **两端之 `App.tsx` 皆以 `useRouteStack()` 取路由栈**（勿再自建
      state 路由栈）。
    - **鸿蒙原生侧** —— `Index.ets` 之 `onBackPress()` 接管系统返回手势，
      调 `controller.backward()`（Web 侧遂收 `popstate` 而退栈）。
      二者**互补非重复**：原生侧提供「手势被送达」之通路，
      Web 侧提供「有栈可退」之内容。
      于首页（栈仅一项）则返回 `false`，交系统退出应用。
    - **来源集合自栈派生**（`collectionOf(stack)`）—— **勿另置 state**：
      栈会因 `popstate` 而整体替换，若另置 state 则退栈后二者失步
      （面包屑与一级目录之高亮皆错位）。
    - **URL 不变** —— 以 `pushState` 改 URL 会令 Tauri 窗口与
      Android 任务栈语义混乱，故仅以 `state` 承载路由。
    - 夹具见 `route-stack.test.ts`（判据、派生、深度恒同三组）。
  - `use-media-query.ts` —— **视口宽度之订阅**（`useMediaQuery`／`useIsNarrow`）：
    以 `useSyncExternalStore` 订阅 `matchMedia`，无额外依赖。
    **平板形态** —— 移动端恒传 `compact`（一级目录入顶栏通览，
    故左栏不复存在），然平板横向充裕，若仍同手机般将「书架」深埋于
    「更多」下拉之末（实测该下拉内容 623px 超可视 458–520px，
    「书架」项落在折叠线之下），读者遂「找不到收藏」。
    故平板之制：**一级目录仍通览顶栏**（`compact` 之义），
    而**工具组平陈**（「书架」直达），与桌面同形。
  - **题署标签（`bylineLabel`）之界面与导出异途** —— 语料之
    `bylineLabel` 为**数据字段**（全库 4,745 篇皆作「著者·译者」），
    故**界面**取 i18n 之译文（`reader.bylineLabel`，英文档作
    "Author · Translator"；`ReaderCore` 之 `bylineLabelOf()`）——
    否则英文界面亦显汉字，即「同页中英混显」（AGC 机器检测即据此报错）；
    而**导出**仍取语料之值（导出格式为共享层与 Rust 侧**共同之规范**，
    金标准测试锁定其逐字同，而 Rust 侧不识界面语言）。
  - `export.ts` —— **导出格式之规范与实现**（Markdown／纯文本／批注／纠错／
    「导出我的」）。两端格式必同（Rust 与 JS 虽语言不同，以**金标准测试**为准绳）。
    - `stripTags()` —— **剥 HTML 记号之唯一实现**（供 `ReaderCore` 与本档共用）；
      Rust 侧 `export::strip_tags` 与之**逐字同**（改一处两端同改）。
    - **导出 PDF（html2canvas + jsPDF）** —— 屏幕外之 `print-sheet`
      （`position: fixed; left: -10000px`）为渲染源，794px 宽（A4 @96dpi），
      取全文（非分块所载），篇末附版权声明。**三则坑**（勿复）：
      ① **取样时须在视口之内** —— html2canvas 对「视口外之 fixed 元素」
         之取样，各浏览器/WebView **并不一致**（新款 Chrome 取得到，
         旧版 WebView 或取回**空白画布** → 遂导出「空 PDF」，页数正常
         而无一字）。故于 `onclone` 内将**克隆体**之渲染源改为
         `position: absolute; left: 0; top: 0`（absolute 之位置取自
         文档流之 offset，可靠）；**原页面则始终屏外**，读者不可见。
      ② **勿以不透明遮罩盖之** —— 遮罩（`position: fixed` 之全屏层）
         会被 html2canvas 一并合成于 fixed 层，**且盖于渲染源之上**，
         取样反得**全白**之画布（此坑已踩）。
      ③ **画布空白即报错** —— 取样失败则先验画布确有其墨（抽样检之），
         无则报错（新增 i18n 键 `reader.pdfBlankCanvas`，九档齐备），
         **勿产出空 PDF 而读者只知其空、不知其故**。
      - **卷首之「来源」行** —— 标题下、题署下，示其**出自何种藏经、
        藏之第几册、其编号与部类**（如「出自：大正藏 · T0235 · 般若部 ·
        第 8 册 · 1 卷」），俾读者据以覆核原典。
        数据自语料之 `canonName`／`canon`／`division`／`book` 来；
        **繁体模式亦然**（繁体语料之藏经信息曩者全空，见构建器条）。
      - **meta 之标签须与其值相符** —— 阅读页之 `.reader-meta` 行，
        依次为 **藏经**（藏名，大正藏）· **编号**（T0235）· **册次**
        （第 8 册）· **部类**（般若部）· 卷数 · 字数（**CBETA 之语序**）。
        ⚠ 曩者「藏经」之标签配的是**编号**、「藏名」配的是**藏名**，
        标签与值两相错位（读者遂不知 T0235 为藏经编号抑或藏名）；
        今正之：i18n 键 `reader.meta.canon`（藏经）配 `canonName`，
        `reader.meta.canonNo`（编号）配 `canon`。
    - `renderErrata()` —— 纠错之导出格式；**两端皆有出口**
      （契约之 `exportErrata()`、Rust 之 `export_errata` 命令、
      `ErrataPanel` 之「导出纠错」钮）—— 曩者有格式而无消费者，
      读者所指出之讹误遂无从带走。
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
  - `service-mode.ts` —— **服务模式**（基本功能服务／全量功能服务）：
    依《关于阅藏与隐私的声明》之约，由使用者自择（择于「设置」下拉之
    「服务模式」组，两端同）。**基本功能服务**不收集任何个人信息，
    仅提供阅读基本功能，**不发出任何对外网络请求**（故「检查更新」
    之项于设置下拉中隐去，「建议」入口亦隐）；**全量功能服务**则另有
    「提交建议」「检查更新」等附加功能（皆由使用者主动触发）。
    缺省为**全量**（保持既有功能）；择存 `localStorage` 之
    `yzj-service-mode`（与主题、字号同法，不与「本地状态」混同）。
    组件以 `useServiceMode()` 取之 —— **两端皆自 App 注入 TitleBar**，
    勿于组件内自读存储（两端须同变）。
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
    - **触控命中区 ≥ 44×44 pt**（移动端；桌面 28×28 为度）——
      **移动端全体（手机与平板皆然）**。
    - **对比度 ≥ 4.5:1**（文字）／3:1（大字），**实测**而非目测；
    - **正文字重 400**，非 300（Light）——「avoid light font weights」；
    - **动效随系统之「减弱动态效果」而止**（`base.css` 末之
      `@media (prefers-reduced-motion: reduce)`）；
    - **吸顶栏常驻之控件** —— 阅读时长者，工具条（篇首）随文滚出视口，
      读者遂以为其「无功能」（AGC 机器检测即报「向下滚动 > 下一页 >
      检查 A- 和 A+ 部分，A-和A+按钮无功能」）。
      故**字号钮（A−／A+）置于吸顶标题栏**，长文滚动时仍随时可调。
    - **浮动之「回到顶部」钮** —— 正文页右侧浮动（`.reader-top-btn`）：
      共享层 38×38（桌面之度），移动端平台层覆写为 48×48（触控之度）；
      滚动逾 400px 则现，**距文末不足 120px 则隐**（篇末
      「上一篇／下一篇」在文末约 90px 处，浮动钮恒浮于内容之上，
      若压之则「下一篇」不可点 —— 故须让之）。
    - **图标描边不强行统一** —— 顶栏诸钮各守其固有形态（放大镜 20
      视框／14px／描边 1.6，☰ 24／15／1.7，地球 24／15／1.5，
      齿轮 24／14／1.6，太阳月亮 16／14／1.3）；
      徽记与下拉箭头亦各不同。
      ⚠ 勿再统一为「24×24 视框、15px 画布、描边 1.6」——
      此乃 `/apple-design` 评审之 ⑩ 项（Apple HIG 之 `icons.md`
      「Icons share one visual language」之建议），**已回退**：
      统一后诸钮观感雷同、失去各自之辨识度，且与顶栏「圆相」
      之手作笔触不协。改图标时**只改该钮自身**，勿牵动他钮。
    - **菜单须可键盘导航**（↑↓ 循环、Home/End、Esc 归焦触发钮）
      —— `role="menu"` 备而不用，等于未备。
  - `tokens.css` —— 设计令牌（墨夜 ↔ 素白），两端同一套；
    令牌取值与对比度规则见根 `AGENTS.md` 之「设计令牌」。
    ⚠ **末有「平台主题块」** —— `--yzj-surface`／`--yzj-titlebar` 等
    **两端同值**者置于此（曩者两端各写一份于其 `platform.css`，
    逐字相同而各改各的，迟早漂移）。
  - `base.css` —— 基底（重置、排印、通用元件、动效、圆相）。
  - `app.css` —— 版式主体（标题栏、侧栏、内容区、阅读区、首页诸板块、
    导出之屏外纸面）。
  - 平台特有之差异（桌面：原生标题栏与滚动条；移动：安全区与系统栏）
    居各端之 `src/styles/platform.css`，**于共享版式之后引入**，故可覆写。
    ⚠ **两端同值之主题变量已上提 `tokens.css`**（见上），故
    `platform.css` 只留两端**不同**者。
    移动端之安全区适配（`env(safe-area-inset-*)`）此前**缺失** ——
    其 `app.css` 为桌面之逐字拷贝（此坑已踩）。
- **商店截图（fastlane）** —— `fastlane/metadata/android/{zh-CN,en-US}/images/phoneScreenshots/`
  各三张（**1080×2160**）。⚠ **两档内容必异** —— 曩者两档**逐字节相同**
  （英文商店页配的实为中文界面截图），今英文档已重出为**真英文界面**
  （`localStorage` 之 `yuezangjing.uiLocale='en'`，**须于首渲之前**置之，
  否则 `initI18n()` 已按默认语言初始化）。
  - **三图场景各别** —— 首页／阅读页／检索页（勿三图同景）。
  - **正文字号须设 26px** —— 桌面之默认 17px 与商店图之观感不合
    （中文参考图正文字高 25px、行距 ≈70.5px）；旧版按栏宽自适应式
    （`100cqi/40`）恰得 26.25px，故置 26 后中英两档逐行 y 坐标吻合。
  - ⚠ **以移动端取图**（顶栏平陈一级目录、无左栏、底栏仅题识）——
    桌面端必带左栏与宽屏顶栏，构图与商店图无法互替。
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
  - `corpus_fingerprint.py` —— 语料库之**内容指纹**（**SHA-256**，
    取自语料根下 `sutra_md/` 之全部 md 之相对路径＋内容，**并含
    `sutra_md/index.json`** —— 繁体题名之唯一来源即此档，漏之则索引
    一改而语料包不重建、繁体题名滞留于旧值）。
    语料包之新鲜度据此判之，勿改回 mtime（重新 checkout／复制即改
    mtime 而内容不变，遂误重建 —— 两端各约 2 分钟之浪费）。
    ⚠ **算法为 SHA-256 而非 MD5** —— 本机（Apple Silicon，有 SHA-NI
    硬件加速）实测：MD5 625 MB/s、SHA-256 **2889 MB/s**（快 4.6 倍），
    故旧注「MD5 快约 2–3 倍」不实；manifest 另记 `sourceFingerprintAlgo`。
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
  - `test_tokenize.py` —— **检索分词之金标准（Python 侧）** ——
    读 `src/lib/search-golden.json`（与 JS、Rust 同档），断言其分词
    与停用词表皆相符。**写索引者不可无断言** —— 此坑已踩（见下表）。
  - `build-privacy.py` —— **隐私声明之生成器**：读 `public/privacy.md`
    （唯一真源），生成应用内声明页之数据（`src/config/privacy.ts`）
    与发布站 `sutra-release/privacy.html`（**整页**）。
    **发布站之声明页为纯渲染** —— 无页首导航、无页脚（**不与站内他页互链**），
    亦**不附加原文所无之文字**（无导语、无版本行、无末尾说明）：
    页中一字一句皆自 Markdown 出。故该页**整页生成，勿手工添附**。
    **两端构建前必跑**（`build-dist.mjs` 之 `ensurePrivacyArtifacts`
    与 `sutra-release/build.mjs` 之 `buildPrivacyPage`）——
    免真源一改而生成物陈旧（声明走样，商店审核即驳）。
    `--check` 只校新鲜度（陈旧则退出码 1）。
- `content/guide/` —— 手写导读（16 篇）：按档号并入相应经典之正文末尾
  （映射与并入逻辑在 `sutra-desktop/scripts/build-corpus.py` 之
  `GUIDE_TO_CANON_ID` / `append_guides`）；**手工维护，勿作生成物覆盖**。
- `public/` —— **公共资源文件**：图标母本 `icon.png`（412×412，
  美术所定之形制）与**隐私声明之真源 `privacy.md`**。
  - `icon.png`：两端共用之唯一真源，居公共层；两端之 `icon.png` 皆为其
    **逐字节副本**（由 `scripts/crop-icons.py` 生成），故改母本即两端同变。
  - `privacy.md`：《关于阅藏与隐私的声明》之**唯一真源**（front matter 载
    抬头元数据，正文为四节）—— 应用内声明页、发布站声明页、上架文案
    三处口径皆由此生成（`scripts/build-privacy.py`）；**改声明只改此文件**。

## 语料库定位

定位逻辑居 `scripts/corpus_paths.py`，按「环境变数 → 仓库根 → 仓库内共享内容
→ 工具链配置 → 平级资料库」之序查找。
语料（`sutra_md_zh`／`sutra_md_tw`）、专题（`sutra_subject`）与资源
（`sutra_assets`）**三者分处三根**，勿混为一处。

## 二进制倒排索引

`index.bin` 为自定义二进制（magic `YZJI` + delta varint），
非 JSON —— 214 万词条若用 JSON 需 337 MB 余，二进制仅 97 MB。
解析须循此格式，勿改用 JSON。
格式与实现居本层 `scripts/binary_index.py`，桌面端与移动端共用
（两端产出之索引**字节完全一致**，可互换、可互校）。
JS 侧之解析见 `src/lib/search-index.ts`（与 Rust 侧同法校验）。

## 金标准测试（跨语言之同一规范）

分词、打分、导出格式之算法有三份实现（Python／Rust／JS），语言不同，
难以共用一份代码 —— 故以**金标准测试**为准绳：同一输入必得同一输出。

| 规范 | 夹具（**单一真源**） | 三端之断言 |
| --- | --- | --- |
| 导出格式 | `src/lib/export.test.ts` | `sutra-desktop/src-tauri/tests/export_test.rs` |
| **分词与打分** | **`src/lib/search-golden.json`**（JSON 档） | JS `src/lib/search.test.ts`（**以 `fs` 读之**）／Rust `tests/export_test.rs`（`include_str!`）／**Python `scripts/test_tokenize.py`** |
| 版本比较 | `src/lib/version.test.ts` | （两端共用一份实现，无跨语言之别） |
| 界面文案 | `src/i18n/i18n.test.ts` | （各档键集与占位符，另由 `scripts/check-i18n.py` 校验） |

改格式或算法则**改夹具**，且各端测试须俱过。

⚠ **分词夹具何以独立成 JSON 档** —— 曩者 JS 与 Rust 各存一份字面量、
**Python 又存第三份**（停用词表 `STOP_CHARS`），三者无从互校；
改其一而忘其余者，索引与检索遂相左 —— 即「三份分词相左」之根。
且**Python 侧（写索引者）曩者无任何断言**：漂移若发生在写索引侧，
读者所见即「检索不出某些词」，而另两端之测试皆绿（假绿）。
今三端共读一档（分词用例与停用词表皆在其中），改一处则三端同时报警
（**已实测**：故意改坏一例，三端同时失败）。
⚠ 停用词表亦在此档 —— 三端读同一串，杜绝「改一处漏两处」。
⚠ **JS 侧以 `fs` 读之，不以 `import ... with { type: 'json' }`** ——
后者须 Node 之 JSON modules 支持（各版情形不一，CI 固定 Node 22 者
尤须留意），而夹具须在**任何** Node 下皆可直跑。
⚠ **`search-golden.json` 须随包发往** —— Rust 侧以 `include_str!`
编译期读之，故该档须在 `packages/sutra-shared/src/lib/` 之内
（不可置于 `scripts/` 或仓外）。

**已由金标准测试查出之缺陷**（勿复）：

1. Rust 之 `is_stop_bigram` 用 `str::contains`（**子串**匹配），
   故「的了」「在在」「者之」等 74 个二元组被误判为停用词而遭弃 ——
   与 Python／JS 之全等语义相左，两端之索引遂有别。
   今改为逐一比对（`bg.chars().count() == 1 && …`）。
2. Rust 之 `strip_tags` 与 JS 之 `stripTags` 对 `</p>` 与 `<br>` 之
   处理不同（前者皆化为换行，后者仅 `</p>` 化之），且 Rust 之标题下划线
   之数按**字节**计（中文三字节），今皆已对齐。
3. 移动端之 `stripTags` 曾内联于 `api.ts`，与 Rust 侧各写一份 —— 今上提。
