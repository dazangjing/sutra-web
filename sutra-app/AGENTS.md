# sutra-app · 移动端约定

> 模块级约定：操作本目录文件时由 DSH 按需注入（跨端契约见根 `AGENTS.md`）。
> 技术栈：Capacitor 7 + React 18 + TypeScript，复用桌面端之 React 组件。

- **原生平台**：Android（Gradle）、iOS（Xcode + CocoaPods）、鸿蒙 OHOS（hvigor）。
  `android/`、`ios/` 为 Capacitor 生成，`ohos/` 为手写之 hvigor 工程
  （以 Web 组件承载全离线界面）。
- **数据访问**：`src/lib/api.ts` 为唯一入口，与桌面端之 `api` **同形**：
  - 语料 —— 构建期生成之语料包（`public/corpus/`）以 `fetch` 取之。
    **原生与 Web 同路**：语料随包置于 Web 产物之 `corpus/` 下
    （原生包内即 `assets/public/corpus/`），而 Capacitor 之 WebView
    以 `https://localhost`（Android）／`capacitor://localhost`（iOS）
    为 origin 提供之；鸿蒙以 Web 组件载虚拟 https 域
    （`https://app.yuezangjing.local`，`Index.ets` 之
    `onInterceptRequest` 拦截而自 `rawfile/web/` 供源）承载之。
    **勿改回 `resource://rawfile/` 直载** —— ArkWeb 视 resource 协议
    页面之 origin 为 `null`，Vite 之 module 脚本（`crossorigin`）
    与 `fetch()` 皆 CORS 模式，resource 协议不在支持列，
    尽为 CORS 策略所拦而**白屏**（此坑已踩，官方解法见
    ArkWeb FAQ「本地资源跨域问题」—— 即虚拟域＋拦截供源）。
    详见 `src/lib/corpus-io.ts`。
  - 检索 —— 于 WebView 内以 JS 解析二进制倒排索引
    （格式解析居共享层 `sutra-shared/lib/search-index.ts`，
    与 Rust 侧同法校验魔数、版本、词典区长度、词条数）；
    分词与打分之规范居 `sutra-shared/lib/search-spec.ts`
    （停用词表与权重表为共享数据，两端同读）；
    摘录生成居 `sutra-shared/lib/snippet.ts`（命中处 `<mark>` 高亮，
    与桌面端同法 —— 此前移动端恒返空摘录，此坑已踩）；
    ⚠ **检索之返回不得待摘录** —— 摘录须取全文而后寻命中处
    （`buildDocSnippet` → `getDoc`），代价高昂（实测：200 条命中各取全文，
    须下载 **73 MB**、耗时 **8 秒**；设备上更甚 —— 全文取自应用包内，
    动辄数 MB／篇）。曩者 `search` 以 `await` 待首屏 20 条之摘录既成
    方返回，读者遂久候「检索中」而不见结果 —— 状似「回车检索不出内容」
    （此坑已踩 2026-12-11，勿复）。
    今之制：**命中即返**，摘录由 `SearchPanel` 于卡片**滚入视口时**
    按需索取（`docSnippet`）—— 读者所见者方取之。
    ⚠ **检索失败须为读者所见** —— 昔者仅 `console.error`，
    读者只见一片空白而以为「检索不出内容」；今于面板显「检索失败」并附其因
    （`SearchPanel` 之 `error` prop）。
  - 本地状态（书架 / 进度 / 批注 / 纠错）—— 经 Capacitor Preferences 持久化，
    Web 环境落于 localStorage。
- **正文配图之 URL 须替换**：语料中图片以 `asset://<相对路径>` 占位
  （桌面端由 Rust 于取文时补全为绝对 URL —— 见 `corpus.rs`），
  移动端无 Rust，故须在 JS 侧替换为本环境可取之 URL
  （`api.ts` 之 `getDocChunk()`）。不替换则正文配图与生僻字字形图皆裂 ——
  此坑已踩，勿复。
- **正文分块装载**：与桌面端同法 —— `getDocHead()`（篇首档）
  与 `getDocChunk(id, n)`（第 n 块），
  首块先取、其余于读者下滚时续取（共享层 `sutra-shared/lib/chunked-doc.ts`）。
  **移动端诸块另归组**：每 20 块一档 `g<k>.json`（块数组），
  故 `sutra/<lang>/<id>/` 下为 `head.json`（另记 `chunksPerFile`）
  与 `g0.json`、`g1.json`…… —— 因 APK／HAP 为 zip 容器，
  单档条目上限 65,535，按块分档时简繁两版合计逾 12 万条，
  `gradlew assembleDebug` 报「Too many zip entries」而归组之
  （归组后约 2.3 万条）。桌面端为裸目录无此限，仍按块分档。
  归组数 `CHUNKS_PER_FILE` 取自**共享层单一真源**
  （`sutra-shared/src/lib/corpus-constants.ts`；构建脚本亦自此读，
  此前二者各存一份、「改一处必改另一处」）。
  `getDoc()`（全量合并）**仅供导出等需全文者**，勿用于阅读路径。
- **检索索引格式同桌面端**（magic `YZJI` + delta varint），
  两端产出之 `index.bin` 字节完全一致。
- **导出**：移动端无桌面端之「另存为」对话框，故导出后经
  Capacitor Share 唤起系统分享面板，由用户存入文件或发送。
- **导出 PDF**：阅读页「导出」钮。**不引打印** —
  三端 WebView 同一流程（渲染管线居共享层 `ReaderCore.tsx`，
  落盘与分享经 `sutra-app/src/lib/reader-platform.ts` 注入）：取全文（分块合并，语言随当前模式）渲染屏外
  `print-sheet`（共享层 `app.css` 之屏外定位真实布局，A4 宽 794px @96dpi，
  篇末附共享层 `exportCopyright` 版权声明，默认附），配图先经
  fetch → blob → dataURL 改写并待加载毕（超时 3 秒放行），
  `html2canvas` 整幅取样（2 倍）后按 A4 纵向切片（页高 1123px、
  上下边距约 60px）满版写入 `jsPDF`。PDF 字节转 base64 经
  `api.writePdf` 落应用缓存目录（Capacitor Filesystem `writeFile`
  不传 `encoding` 即按 base64 解码写二进制；鸿蒙端经
  `yzjOhos.writeFileBase64` 桥，ETS 侧经 `util.Base64Helper` 之
  `decodeSync` 解码落盘），再经既有 `shareText` 唤起系统分享
  （同书架／批注导出之模式；PDF 之 UTD 取 `OCTET_STREAM`）。
  旧打印路径（`window.print` 与 UA 回落 Markdown 分享）已删，勿复。
- **图标**与桌面端同一形制（圆相闭环），由共享层脚本
  `packages/sutra-shared/scripts/crop-icons.py` 自公共层之**母本**
  `packages/sutra-shared/public/icon.png` 裁剪生成（一改两端同变）；
  移动端 `public/icon.png` 仅为母本之逐字节副本（同一 sha256）。
  - **AGC 之「分层图标」**（上架素材与**包内资源**皆须分层）—— 华为规范要求
    应用图标**分为前景图与背景图两层**，每层 **1024×1024**，
    **不得自行裁切圆角、不得在资源内添加内间距**（遮罩与布局由系统施加）：
    <https://developer.huawei.com/consumer/cn/doc/doccenter-ux-design/ux-guidelines-general-0000001760708152>
    故 AGC 后台**须分别上传前景与背景两张**，不可传扁平合成图。
    生成与**视觉风格自检**皆在共享层脚本
    `packages/sutra-shared/scripts/make-layered-icons.py`
    （自母本析出两层，附自检报告 `icon-selfcheck.md`），
    发布管线于 `bundle` 阶段为「华为」平台自动产出之
    （`dist/publish/huawei/assets/`）。
    ⚠ **前景须保持母本之原构图**（标识占画布 ~77%，圆相直径乃美术所定）——
    缩小图形以留安全区与放大填满皆改其形制；系统遮罩方裁其形。
    ⚠ 前景含「阅」字，小尺寸辨识度有限，AGC「视觉风格自检」或提示。
  - **包内之图标资源亦须分层**（鸿蒙 7 之桌面，Mate 60 Pro／Mate X6 等
    机型自前景、背景二层合成渲染，可随深浅主题适配）—— 依 DevEco
    之工程模板，`AppScope/resources/base/media/` 与
    `entry/src/main/resources/base/media/` **各置三件**：
    `foreground.png`（1024×1024 透明底）、`background.png`
    （1024×1024 方形满幅纯色）、`layered_image.json`
    （`{"layered-image": {"background": "$media:background",
    "foreground": "$media:foreground"}}`）；
    而 `AppScope/app.json5` 之 `icon` 与 `entry` 之 ability `icon`
    皆指 **`$media:layered_image`**（`startWindowIcon` 仍用旧 216px 之
    `app_icon.png` —— 启动窗口用小图即可）。
    生成：共享层脚本之 `--ohos-media <目录>`（可重复指定），
    与商店素材**同源同字节**（皆自同一母本析出）。
    ⚠ **改图标后须重出 `.app`**（包内资源变更不自动生效），
    且 release 上传之 `.app` 资产亦须随之更新。
- **窄屏之布局：左栏入顶栏「通览」**（手机宽度 360–430px）：
  手机之宽不足以陈「品牌 + 检索 + 工具 + 二钮」，实测 390px 视口下
  共享层顶栏之 scrollWidth 达 565px，工具组被挤至零宽，其钮溢出视口
  右缘而为「设置／切换」二钮所掩，遂「建议」等钮虽在 DOM 中却
  **不可点**（此坑已踩）。
  故今之制（`TitleBar` 之 `compact` 模式，**移动端恒真**）：
  - **顶栏「通览」**：一级目录**七项**（首页、大藏经、我的、入门、
    **传灯**、**宗门**、关于 —— **曩者之「禅宗」已删**，其内容并入
    宗门之「禅宗」）**自左至右平陈于顶栏**
    （`.titlebar-nav`）。
    ⚠ **一级目录须紧随品牌、居顶栏之左**（工具组在其右）——
    曩者工具组在前（平板上工具组平陈，故一级目录被推至顶栏中段偏右，
    读者「找不到分类」；此坑已踩 2026-12-11，勿复）。
    **宽度不足则折叠下拉** —— 余者折入右侧「更多」下拉之「目录」组。
    折叠之界**须实测**（各目录项之宽随文之长短而异）：故以
    `ResizeObserver` 量顶栏可用之宽，累加各项目之实宽，逾其限即折；
    量测用**隐藏容器**（`.titlebar-nav-measure`，与实陈者同样式，
    否则量得之宽不符）。⚠ **一项亦不容则全折**（旧法强陈一项，
    其宽溢出通览条而被裁切，读者见「首页」半截 —— 此亦「布局异常」）。
    「宗门」（旧名「专辑」）与「我的」皆为组：平陈时点之展其下拉
    （列 14 专辑／六目）；
    ⚠ **「传灯」为一级之一项**（祖师之档案，非语料之专辑），
    居「入门」之后，与「宗门」组无涉。
    折叠时于「更多」下拉中可展。
  - **「关于阅藏」移入设置（齿轮）下拉**（`TitleBar` 依 `nav` 中
    `route.kind === 'about'` 之项自动增之）——
    以其与「关于软件」（版本信息）相区分：前者述缘起与内容来源。
  - **品牌之副题「遍阅大藏 · 云水禅心」移动端一律不显**
    （`.titlebar-tag { display: none }`，置于媒体查询**之外**——
    故平板（>560px）亦不显；桌面端则保留其副题，
    见 `sutra-desktop/src/styles/platform.css` —— 桌面端无此条）。
    顶栏须容一级目录之通览（七项），副题徒占其位。
    ⚠ **勿与底部通栏混同** —— 底部状态栏之题识「遍阅大藏 · 云水禅心」
    **仍存**（`StatusBar` 之 `compact`），二者不同处。
  - **LOGO 右侧之「阅藏」强制横排** —— 共享层 `.titlebar-name` 已定
    `white-space: nowrap` + `writing-mode: horizontal-tb` +
    `word-break: keep-all` + `flex-shrink: 0`（不折作两行、不竖排、
    不为压缩顶栏其余部分而被挤扁）。
    **LOGO 于窄屏亦显**（`.titlebar-logo`，应用图标之形制）——
    实测：390px 下平陈四项（首页、大藏经、我的、入门）不变，
    360px 下由四项减为三项，余者折入「更多」；顶栏仍不溢出。
  - **检索框默认收为放大镜之钮**（聚焦方展开为 140px；
    `.titlebar-search.is-compact`；窄屏下快捷键提示与清空钮亦隐）。
    **其槽宽 44px**（非 15px）—— 命中区之底。
    **位置在「更多」（其内含「功能」组）下拉之前**（宽屏则在「设置」之前）——
    故窄屏顶栏之序为「LOGO 阅藏｜通览（一级目录）｜🔍｜≡更多｜⚙设置」
    （☀主题与🌐语言移入「更多」，见下）；
    实测 390px 下 `scrollWidth === clientWidth === 390`，
    聚焦展开（140px）时一级目录自动折入「更多」，仍不溢出。
  - ⚠ **顶栏之工具组唯余「建议」** —— 大家热读／书架／已读／批注／
    纠错／分享六者之入口在**「我的」**（一级目录，其下分六 tab）；
    顶栏既陈一级目录之通览，复陈此六之快捷钮则冗，且挤占顶栏之地。
    故窄屏「更多」下拉之「功能」组亦唯余「建议」
    （**组为空者不陈** —— 鸿蒙端无「建议」则此组全空，
    空组之标题孤悬反成瑕疵）。
  - **「更多」与「设置」二钮靠拢** —— 二者各占 44pt 命中槽（图标 28px
    居其中），图标间距本为 16px，稍嫌疏散；故移动端 `platform.css` 之
    `.titlebar-more` 加 `margin-right: -8px`，收至 8px。
    **命中区尺寸不减**（仍各 44×44，满足 HIG），惟相邻两槽交叠 8px。
  - **「关于阅藏」不在「更多」下拉**（唯在设置下拉）—— 免同一页两处
    可入。折叠切片**之后**过滤（详见共享层 `AGENTS.md` 之 `TitleBar`）；
    顶栏通览（平陈区）之「关于」若宽度足够则仍显。
  - **「界面语言」与「切换主题」两钮在窄屏移入「更多」下拉**
    （「外观与语言」组）—— 顶栏之地不足以容三枚 44pt 之触控钮，
    且溢出之项宜入「更多」（Apple HIG：More menu）。
    宽屏则仍为独立之钮（地球在齿轮之前）。
  - **触控区：命中区 ≥ 44×44 pt**（Apple HIG）—— 移动端顶栏诸钮
    （🔍／≡更多／⚙设置）、一级目录项、阅读器工具条诸钮皆放大至 44×44
    （共享层为 28×26／26×24，桌面之鼠标环境足矣）。
    检索钮亦占 44px 之槽（其放大镜之图仍为 18px，居于槽心）——
    15px 之钮虽小，**命中区不可小**（此坑已踩）。
    阅读器工具条因七钮并排超一屏之宽，故令其**横向可滚**
    （`overflow-x: auto`；子项 `flex-shrink: 0`，否则分段控件会被挤扁）。
    正文页右侧浮动之「回到顶部」钮亦放大至 48×48（共享层 38×38，
    见 `sutra-app/src/styles/platform.css`）。
  - ⚠ **工具条可滚，故其内之浮层必被裁切** ——
    `overflow-x: auto` 之容器会裁去溢出之内容；且 `overflow-y: visible`
    依 CSS 规范亦 computes 为 `auto`，故**不可**「只令其纵不裁」。
    曩者 `.doc-search`（正文内搜索面板）与 `.toc-panel`（卷品目录）
    皆为 `position: absolute` 而居工具条之内，遂被裁去下半 ——
    搜索之计数与「上一处／下一处」俱不可见（读者遂以为
    「检索不出内容」），卷品目录亦只见其首行（此坑已踩 2026-12-11）。
    故于移动端改作**底部浮层**（`position: fixed`，见 `platform.css`）——
    脱离工具条之裁切，且于手机上更便于拇指操作。
    ⚠ 底部浮层须配 `android:windowSoftInputMode="adjustResize"`
    （已加于清单）—— 否则软键盘弹出时视口不平，浮层遂为键盘所蔽。
  - **左栏不复存在**（`App.tsx` 不渲染 `Sidebar`），`.app-body` 于移动端
    改为单栏（`platform.css` 之 `.app-body { display: block }`；
    桌面端之 `platform.css` 无此条，故仍为两栏网格）。
  - 目录项复用共享层之 `buildNav()`（与桌面同源，两端目录恒同）。
  - 首页「全部宗门」之钮改开「更多」下拉（`openMoreSignal`）。
  - 顶栏不横向溢出：实测（LOGO 亦显）320／360／390／430px 下
    `scrollWidth === clientWidth`，聚焦展开（140px）时亦然。
  - **底部通栏（状态栏）亦取窄屏式**（`StatusBar` 之 `compact`）：
    删除全部统计信息（篇目／卷数／万字／当前／段／读至／离线可用），
    **唯余题识**「遍阅大藏 · 云水禅心」（宋体、居中）。
    桌面端不传 `compact`，故仍陈旧之全部统计。
  **改顶栏后须于窄屏复验** —— 桌面之宽屏走查不能替代手机之实况。
  共享层之 `TitleBar` 桌面端不传 `compact`／`nav`，故两端形貌自别
  （桌面：左栏 + 平陈之工具组；移动：顶栏「通览」+ 折叠下拉）。
- **路由之「同页」判据**（共享层 `types/index.ts` 之 `sameRoute`）：
  历史栈「同页则不重复入栈」之判据**须含其标识**（集合之 `slug`、
  正文之 `id`），**不可仅判 `kind`** —— 否则自一集合往另一集合
  （大藏经 → 入门）皆被判为「同类」而遭弃，点击遂无应
  （此坑已踩 —— 顶栏「通览」平陈诸目录项，读者连点两个集合而
  后者不现，即由此而来）。两端共用此一份（`sutra-shared/lib/types`）。
- **系统返回手势（鸿蒙左缘侧滑／安卓返回键）** ——
  路由栈**须与 WebView 之历史绑定**（共享层 `useRouteStack`，
  见 `packages/sutra-shared/AGENTS.md` 之「路由栈与 WebView 历史之同步」）。
  **鸿蒙原生侧**（`ohos/entry/src/main/ets/pages/Index.ets` 之
  `onBackPress()`）：接管手势，调 `controller.backward()`；
  于首页（栈仅一项）则返回 `false`，交系统退出应用。
  ⚠ **AGC 之机器检测**曾报「应用存在自定义手势与系统手势冲突问题」
  （2026-12 提审，HarmonyOS 7.0.0.111／nova 14／API 26）——
  **实则非冲突**：本工程**零自定义触摸手势**（已 grep 全仓核实），
  实为**系统返回手势未被接通**（路由栈纯以 state 自管，
  从不写 WebView 历史，故侧滑无栈可退）。今已修复。
  ⚠ **勿以「原生侧调 `backward()`」一途了事** —— `backward()` 所退者为
  **WebView 之历史**，若 Web 侧不写历史，则退只回首页，不逐级而退
  （即 AGC 所报之现象）。二者**互补**：原生侧通「手势送达」之途，
  Web 侧备「有栈可退」之实。
  **安卓原生侧**（`android/.../read/MainActivity.java` 之
  `onBackPressed()`）：**Capacitor 7 之 `BridgeActivity` 不覆写此方法**，
  故系统返回键直落 Activity 默认行为（`finish()`）——
  **纵应用内尚有几何页可退，亦直接退出应用**
  （读者于「入门 → 某篇」途中按返回遂出应用；此坑已踩 2026-12-11）。
  故于 `MainActivity` 覆写之：**WebView 可退则 `goBack()`**
  （Web 侧遂收 `popstate` 而退栈），**否则** `super.onBackPressed()`
  （交系统退出应用 —— 「已在顶层，退即退出」乃系统预期）。
  ⚠ 需 `android:windowSoftInputMode="adjustResize"`（已加于清单）——
  否则软键盘弹出时视口不平，底部浮层（正文内搜索／卷品目录）
  遂为键盘所蔽。
- **勿加 `ohos.permission.INTERNET`** —— 鸿蒙端**全无对外网络请求**：
  语料由 `onInterceptRequest` 自 `rawfile/web/` 供源（虚拟 https 域
  `https://app.yuezangjing.local`，本地供给，不出网）；
  「版本与更新」已改**离线**（不查远端版本，只列手动链接）；
  「建议提交」入口于鸿蒙端**恒隐**（`showSuggest={false}`）。
  故**不声明 INTERNET 权限** —— 既合「完全离线」之定位，
  亦合隐私声明「基本功能服务不发出任何对外网络请求」之约。
  ⚠ **勿因「检查更新」之报错而加此权限** —— 该功能已改为离线
  （AGC 机器检测曾报「检查更新功能异常」，因之而后改为不联网，
  非加权限可解）。
  「版本与更新」弹窗内之下载链接经 `openUrl` 唤起系统浏览器
  （`action.browsable` 隐式 Want）—— 联网者为**浏览器**，
  仍不需本应用之 INTERNET 权限。
- **平板形态（>560px）** —— 移动端恒传 `compact`（一级目录入顶栏通览，
  故左栏不复存在），然**平板横向充裕**，若仍同手机般将「书架」等工具
  深埋于「更多」下拉之末（实测该下拉内容 623px 超可视 458–520px，
  「书架」项落在折叠线之下），读者遂「找不到收藏」（AGC 机器检测即报
  「平板上『收藏』按钮无法正常工作」—— MatePad 11.5 S／API 26.0.1）。
  故今之制（`TitleBar` 内 `isTablet = compact && !useIsNarrow()`）：
  **一级目录仍通览顶栏**（`compact` 之义），而**工具组平陈**
  （「书架」直达），与桌面同形；「更多」下拉则不再重复陈「功能」组。
  ⚠ **触控命中区之 44pt 规则不可锁于 `@media (max-width:560px)` 之内**
  —— 平板亦为**触控**设备，其要求与手机同；今置于 `platform.css` 之
  **无条件**段。实测（真实 CSS，390／800／1280px）：顶栏诸钮、检索钮、
  一级目录项、书签钮**皆 44×44**。
  - **平板之顶栏改为「随宽应变」，非固定形态** ——
    AGC 机器检测报「**页面元素和内容重叠**」（MatePad 11.5 S／
    API 26.0.1／**英文界面**）：英文之标签远长于中文
    （工具组 494px vs 329px，目录七项约 470px），
    顶栏之地（800px 之视口，固定部分已占 326px）遂不足，
    而工具组之钮**可压缩**（`min-width: 30px` 而文字 `nowrap`），
    压缩则文字溢出钮外，与相邻之钮**重叠** —— 即其所报。
    今之制（细则见共享层 `AGENTS.md` 之「顶栏之『不重叠』之约」）：
    ① 工具组之钮与组**皆不可压缩**；
    ② 一级目录不足则折，**一项亦不容则全折**（旧法强陈一项而被裁切）；
    ③ 折叠之判据自顶栏之构成**算之**（不据实测宽，否则往复折叠）；
    ④ 工具组折入「更多」时移置量测容器，以量其宽（语言切换后其宽亦变）。
    实测（无头 Chrome，320–1440px，中英双档）：
    **无重叠、无裁切、无横向溢出**（`scrollWidth === clientWidth`）；
    英文 800px：七项中六项平陈（工具组折入「更多」，其「功能」组居首，
    「Bookshelf」在一眼可及处）；英文 1280px：工具组与目录**同陈**。
- **鸿蒙原生桥**（`window.yzjOhos`，`ohos/entry/src/main/ets/pages/Index.ets`
  之 `javaScriptProxy`）：鸿蒙壳非 Capacitor 应用，无 Preferences／Share 插件 ——
  本地状态（书架 / 进度 / 批注 / 纠错）落于 localStorage（`api.ts` 之
  `stateStorage()`：原生端 Preferences，余者 localStorage）；
  导出之落盘与系统分享经 `yzjOhos.writeFile`（写应用缓存目录）、
  `yzjOhos.writeFileBase64`（base64 二进制落盘，PDF 导出；
ETS 侧经 `util.Base64Helper` 之 `decodeSync` 解码 —— ArkTS 之 Buffer 无
Node 风格 `toArrayBuffer`，`util.createBase64Helper` 工厂亦不存在
（本 SDK 为 API 9+ 形态，`new util.Base64Helper()`））与
  `yzjOhos.share`（ShareKit 之 `ShareController.show`，API 26 新形；
  无 `showSharePanel`）。桥缺失则回落 Capacitor／Web 路径。
  - ⚠ **分享 URI 须为官方之 App file URI** —— ShareKit 之
    `SharedData.uri` 明文只接受「App file URI and user file URI」，
    沙箱路径**须经 `fileUri.getUriFromPath()` 转换**
    （`@kit.CoreFileKit` 之 `fileUri`）。此前手拼 `file://` + 绝对路径
    既非 App file URI，文件名含中文亦未作 URI 编码，
    `ShareController.show()` 遂抛错而错误被吞，读者只见「没反应」
    （AGC 机器检测即报「导出我的无法正常工作」）。**勿改回手拼。**
  - ⚠ **`methodList` 须与桥类之方法一一对应** —— ArkWeb 只暴露
    `methodList` 内之方法（官方文档明载），未列者在 JS 侧为
    `undefined`，故回落至 Capacitor 路径（鸿蒙无此运行时）而静默失败。
    现列：`writeFile`／`writeFileBase64`／`share`／`shareResult`／`openUrl`。
  - ⚠ **失败须可回传** —— `show()` 为异步（Promise），同步失败无法
    即知，故另设 `shareResult()` 供 Web 侧稍候查询；
    Web 侧据此以可行动之中文提示读者，**勿再静默吞没**。
  **鸿蒙端不显示「建议提交」入口** —— 以其原生桥 `window.yzjOhos`
  之存在为征（`api.ts` 之 `isOhosShell()`，判于模块载入时，
  故顶栏初现即无此项，无「先有后无」之闪烁）；标题栏之 `showSuggest={false}`
  令宽屏工具组与窄屏「更多」下拉之「功能」组皆不陈「建议」，
  「关于软件」之「须联网」说明亦随之删去「建议提交」一语。

## 移动端打包之实测要点

以下皆为实机构建所获，改动时勿忘：

- **Android**：须 JDK 17 或 21（Gradle 8.11 不支持 JDK 24+）。
  - ⚠ **改包名（`namespace`／`applicationId`）后须核三处** ——
    ① **Java 源码之包路径与 `package` 声明**（`MainActivity.java` 须在
    `app/src/main/java/<包路径>/` 且 `package` 与 `namespace` 相符）；
    ② **`AndroidManifest.xml` 之 `android:name=".MainActivity"`** ——
    此为**相对名**，以 manifest 之 `package`（即 AGP 的 `namespace`）为
    基准解析，故类之全名必为 `<namespace>.MainActivity`；
    ③ `strings.xml` 之 `custom_url_scheme`。
    **漏①则启动即闪退** —— 运行时抛 `ClassNotFoundException`
    （AGC/用户皆只见「点图标就退」；此坑已踩 2026-12-10：
    包名统一之提交 `eb09f000d` 改了 `build.gradle` 却未迁源码）。
    核验之法：`aapt2 dump badging <apk> | grep launchable-activity`
    之 `name` 须与源码之 `package`＋类名相符；
    且 dex 内该类之描述符（`L<包路径>/MainActivity;`）计数须 ≥ 1。
  若本机屏蔽 Maven Central（403），依赖多来自 `node_modules` 内之 Capacitor
  各库（其 `build.gradle` 自带 `repositories`，本工程改它不了），
  故须经 `android/maven-init.gradle` **替换**（非前插 —— Gradle 遇 403 即失败，
  不复试其后之镜像）：
  `./gradlew assembleRelease -I maven-init.gradle -PmavenMirror=https://maven.aliyun.com/repository/public`
  gradle 发行版自**腾讯云**镜像取
  （`gradle-wrapper.properties` 之 `distributionUrl`，改版本时同步改 URL）。
- **Android 签名**：keystore 与密码**不入版本库**（`keys/` 已列入 `.gitignore`）。
  仓库统一签名材料目录为 `keys/`（桌面端居 `keys/desktop/`，移动端居 `keys/`），
  Android 之 keystore 为 `keys/yuezang_android.jks`（别名 `yuezang_android`，
  生成法见 `keys/keygen.md`）。`build-dist.mjs` 之 `buildAndroid` **默认**注
  `YUEZANG_KEYSTORE=keys/yuezang_android.jks` 于 gradle 环境（密码缺省取
  `keys/keygen.md` 所载，`YUEZANG_STORE_PASS` 可覆写），并**先以 keytool 预验**
  密码（误则即败，免得 gradle 半途而废）—— `app/build.gradle` 之
  `signingConfigs` 读之：
  ```
  YUEZANG_KEYSTORE     keystore 之路径（管线默认 keys/yuezang_android.jks）
  YUEZANG_STORE_PASS   keystore 之密码
  YUEZANG_KEY_PASS     私钥之密码（同上则可省）
  YUEZANG_KEY_ALIAS    私钥别名（缺省 yuezang_android）
  ```
  keystore 缺失则出**未签名**之 `app-release-unsigned.apk`（安装时系统即拒）。
  `build-dist.mjs` 于归集之前**必以 `apksigner verify` 验之**（`verifyApkSignature`），
  签名若缺即报警 —— 免得发行时方知。
  校验之 `apksigner` 取 `build-tools` 中之最新者
  （如 `$ANDROID_HOME/build-tools/36.1.0/apksigner`）。
  **CI 亦然** —— `release-mobile.yml` 之 Android job 自仓库之 secrets 取
  `YUEZANG_KEYSTORE`（keystore 之 base64 密文）、`YUEZANG_STORE_PASS`、
  `YUEZANG_KEY_PASS`；缺之则该 job **先行失败**（免得所出之 APK 无签名
  而无人察觉）。构建之后、上传之前必以 `apksigner verify` 验之。
  **CI 之产物亦依命名规范改名**（`Rename … by convention` 之 step），
  与 `build-dist.mjs` 之 `packageName` 同律。
- **iOS**：须完整 Xcode（`xcodebuild` 需之，非仅 Command Line Tools）；
  本机 `xcode-select` 常仍指向 CommandLineTools，故须
  `export DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer`，
  且 `cap sync ios` 与 `xcodebuild` 皆须之。
  **部署目标须 ≥ iOS 15**（Xcode 27 之 SDK 仅支持 15.0–27.2）——
  各插件自带 14.0，故 `Podfile` 之 `post_install` 中有统一提升之钩子，勿删。
  CocoaPods 之 CDN 偶遇 IPv6 失败，可加 `--no-repo-update` 重试。
- **鸿蒙**：须 DevEco Studio 之 hvigor 工具链；
  `scripts/build-ohos.mjs --build` 会先寻 `ohos/hvigorw`，
  无则寻 DevEco Studio 之自带工具链；皆无则仅同步 Web 产物至
  `rawfile/web` 并归集入 `dist/sutra-ohos/web`（不阻其余步骤）。
  ⚠ `build-dist` 之 auto-clean 会**删** `rawfile/web`（及 `dist/sutra-app`
  非安装件）—— clean 后仓内 ohos 工程直接以 DevEco Run 必白屏
  （`index.html` 缺失）；须先重跑同步（`build-ohos.mjs` 之 sync 或
  全量构建）再 Run。若在构建进行中 Run，亦会装得同步竞态之残包（此坑已踩）。
  **模拟器实测二约束（2026-12-04，Mate 90 Pro 模拟器 /data 5.7G）**：
  1. **rawfile 条目须 STORED 存储** —— resmgr 之
     `getRawFileContentSync` 读不出 zip-deflate 压缩之 rawfile 条目
     （同内容对照实验：stored 可读、deflate 即「Not Found」404）。
     hvigor 产物本就全 stored；**任何以 zip 工具重打包 hap 者，
     勿为缩体而压缩语料条目**（全量 1.88G 之 sutra JSON 为文本，
     deflate 可压至 766M，然装上即全 404——此坑已踩）。
  2. **装机磁盘校验为 free ≥ 5×hap**（含 `/data/local/tmp` 之推送
     暂存；实测 766M 过、961M 于 4.0G 余量拒，报
     `code:9568288 insufficient disk`）—— 全量 hap 1.88G 需
     ~9.4G 余量方能安装，5.7G 盘之模拟器装不下。
     模拟器验证须用**精选包**：裁最大篇目（重写 manifest.json
     与 docs-index.json 以藏之），保留 index.bin、所引配图与
     gaiji，重签 debug 后安装（837M 精选包含 4755 篇，
     主流程／检索／配图皆可验）。
  **产 `.app`（AppGallery 之应用包格式）** —— hvigor 之 `assembleApp`
  为**根级**任务，**不可加 `--mode module`**（加之则报
  「Task [ 'assembleApp' ] was not found in the project」—— 此坑已踩）；
  `.hap` 则用模块级 `assembleHap`（`--hap` 可切换，仅供侧载调试）。
  SDK 路径家于 `Contents/sdk`（all-in-one 布局；指 `sdk/default` 则报
  00303312「Cannot find the corresponding SDK version」）。
  **签名之择**：上架须用 **release 型** profile（`build-profile.json5`
  之 `release` 签名配置，材料自 AGC 下载而置 `keys/ohos/`）；
  debug 型者（`default` 配置）仅可侧载，**AppGallery 拒收
  （报错 993「Profile文件非法」）**。`build-ohos.mjs` 于 release
  材料齐备时用之，否则回落 debug 并**警告**（所得包不可上架）。
  **勿忘 `.cer` 与 `.p12`（证书＋私钥）** —— 仅置 `.p7b`（profile）
  **不足以**签名（profile 仅授权「可签发何物」）；缺二者则**签不出**，
  而 hvigor 之 `*-signed.app` **照样生成**（内之 `.hap` 与
  `*-unsigned.app` 者**逐字节相同**，皆无签名块）——
  上架遂报 993，而 profile 本身**并无问题**（此坑已踩，勿复）。
  **勿凭档名判断「已签名」** —— 验其含 CodeSignBlock
  （魔数 `cdfc8953c6c846e0`，附于 zip 中央目录之后，**非** zip 条目）；
  今 `build-ohos.mjs` 归集前**必验**此，无则拒绝归集并报缺失材料。
  另：hvigor 会校验 `signingConfigs` 内**全部**配置之材料，
  故构建时须临时生成**有效之** `build-profile.json5`
  （只留所需之配置），构建后还原 —— 否则即便用 debug 构建，
  亦会因 `release` 配置之 `.p12` 缺失而报
  「Invalid storeFile value」（此坑已踩）。
  ⚠ **构建中断（kill／超时）则该文件滞留于「过滤版」** —— 而脚本下次
  构建以其为「原件」（`.bak` 存在方以 `.bak` 为准），遂**固化**为
  改写态（内嵌 DevEco 本地 debug 材料），且静默无异常。
  故构建中断后须 `git checkout -- sutra-app/ohos/build-profile.json5`
  复原（若留有 `build-profile.json5.bak`，则以 `.bak` 为准）——
  此坑已踩（2026-12-07 实见）。
  `DEVECO_SDK_HOME` 须指 `Contents/sdk`（all-in-one 布局之实测取值；
  指 `Contents/sdk/default` 则报 00303312「Cannot find the
  corresponding SDK version」）。`@kit.ShareKit` 之 `systemShare`
  居 **hms** 侧（`@hms.collaboration.systemShare`），API 26 之形为
  `SharedData`（记录对象）＋`ShareController(data).show(ctx, {})`
  —— 无 `ShareData`／`showSharePanel`（旧形已废）。
- **鸿蒙之 API 版本须取 release 线，勿取 beta** ——
  AppGallery 之审核曰「应用使用了 HarmonyOS beta 版本的 API」而拒收。
  **本工程自有代码并无 beta API**（所用者皆 `@since 9/10/11`：
  `util.Base64Helper` @9、`utd.UniformDataType` @10、
  `systemShare.SharedData`／`ShareController.show` @11、
  `webview.WebviewController` @9）；
  拒收之因在**所装 SDK** —— 产物 `module.json` 之 `apiReleaseType`
  与 `compileSdkVersion` 由 SDK 决定，SDK 为 Beta 则产物亦标 Beta。
  故 `ohos/build-profile.json5` 之 `compatibleSdkVersion`／
  `targetSdkVersion`／**`compileSdkVersion`**
  **须指定 release 之 API**（现为 **`'6.1.1(24)'`**，
  即 HarmonyOS 6.1.1，release 线之末）。
  ⚠ **`compileSdkVersion` 须显式置之** —— 仅改 compatible/target
  不足以消 Beta1 戳：hvigor 默认以**已装最新 SDK** 编译，
  纵 compatible/target 已降至 24，pack.info 之
  `apiVersion.releaseType` 仍为 `Beta1`（实测：v1.0.0.app 即如此，
  AGC 仍拒 —— 此坑已踩，勿复）。
  **格式**：API 10–25 须作 `'版本号(API号)'`（如 `'5.0.0(12)'`），
  API 26 及其后则作 `'版本号'`（如 `'26.0.0'`）——
  否则 hvigor 报 **00306042「Specification Limit Violation」**。
  **然 `apiReleaseType` 仍由所装 SDK 决定** —— 欲彻底消 Beta1，
  须于 DevEco Studio 之 SDK Manager 装 **release 版 SDK**
  （现仅装 `HarmonyOS 26.0.1` 之 `Beta1` 一版）——
  此为上架之最后阻点，详见 `keys/ohos/README.md`。
