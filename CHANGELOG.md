# 变更记录

> 维护约定：每次发布前于本档补记（版本号与
> `sutra-desktop/src-tauri/tauri.conf.json` 之 `version` 一致，两端同源）；
> 只记用户可见之变化与工程结构变化，不复述提交历史。

## v1.0.1（2026-12-06）

### 语料授权之净化 —— 类别 B 整体移除

- **删除「类别 B」四部共 102 篇**（简体；繁体 83 篇）—— 此四部**不适用**
  CBETA 之 CC BY-NC-SA 4.0 核心授权，权利各归其著作权人：
  《印順法師佛學著作集》（`Y`，42 篇）、《呂澂佛學著作集》（`LC`，7 篇）、
  《太虛大師全書》（`TX`，21 篇）、《演培法師全集》（`YP`，32 篇）。
  删除后**现存语料全库皆适用 CC BY-NC-SA 4.0，无一例外** —— 各商店之
  知识产权申报与 F-Droid 审核随之简化（无须再附各权利人之授权说明）。
  v1.0.0 及之前之版本含此四部；如需寻回，见 GitHub Releases 之历史版本。
- **新增删除工具** `main.py md drop --canon Y,LC,TX,YP`（`sutra/md/drop.py`）——
  删两版之档、同步清理 `index.json` 与专题档之死链，幂等可重复；
  抬头藏经名与档号前缀交叉校验，不符即硬报错（绝不瞎猜误删）。
  CI 快照工作流于 `md build` 后亦跑此步，防自建语料重生类别 B。
- **语料规模**：简体 4,849 → **4,747 篇**、繁体 4,816 → **4,733 篇**；
  244,860,539 → **232,743,071 字**；19,496 → **18,161 卷**；
  检索索引 219 万 → **214 万词条**；正文配图 4,574 → **4,137 幅**
  （含图 515 → 462 篇）；生僻字 10,793 种不变。源指纹 `5c9c21c8…` →
  `e28613d2…`。

### 「近代著作」一级分类之删除

- **删除一级分类「近代著作」**（`collections.ts` 之 `modern` 项与
  `nav.ts` 之 `cat:modern` 导航项）—— 该分类之篇目全属类别 B（`YP`／`TX`），
  类别 B 既除，分类自空，故一并删除。一级固定分类今为**大藏经／禅宗**二项。
- 首页、页脚、统计页、关于页之「三大固定分类」措辞改为「**两大固定分类**」
  （九语界面文案同步）；`nav.modern` 键删除（i18n 230 → **229 键**）。
- 删除 7 篇**死档导读**（`content/guide/` 中未映射任何经典者，皆近代著作
  之遗留）—— 手写导读今为 **16 篇**，与 `GUIDE_TO_CANON_ID` 之映射完全一致。
- 专辑篇目同步清理：专题档 `sutra_subject/recipe/` 删 111 行死链；
  《观音菩萨专辑》删空节「讲经与流通」并重编节次（九节 → 八节）；
  `albums.ts` 重生成（15 专辑、115 节、无空节）。

### 许可与文案

- 根 `LICENSE`、两版语料 `LICENSE`、发布站 `copyright.html`、应用内
  「关于」页之版权说明 —— 皆改为「类别 B 已整体移除，全库皆 CC BY-NC-SA
  4.0」之表述；发布管线 preflight 之「语料授权范围」检查升为**阻断项**
  （发现类别 B 残留即不予发布）。
- 商店上架文案（中英）、F-Droid metadata、发布站统计数字全部同步为新语料规模。

## 未发布（v0.2.0）

### 界面国际化（i18n）

- **新增界面国际化（`packages/sutra-shared/src/i18n/`）** —— 文案之唯一真源
  居公共层，两端同变。**九档**：简体中文（`zh-CN`，**键之基准**，230 键）、
  繁體中文（`zh-TW`，台湾用语）、English、日本語（`ja`）、한국어（`ko`）、
  ภาษาไทย（`th`）、မြန်မာစာ（`my`）、Tiếng Việt（`vi`）、བོད་སྐད（`bo`）。
  - **国际化者**：顶栏、侧栏、各面板、对话框、状态栏、阅读器工具条、
    空状态与提示语、一级目录之七项标签。
  - **不国际化者**：**正文**（经文；其简繁二式由「简体／繁體／对照」三钮切换，
    与界面语言互不相干）、篇目标题与部类专辑名（典籍之专名，译之反失其指）、
    关于页之编述长文。
- **顶栏新增「界面语言」钮（地球）** —— 置于「设置」之前；三个图标钮
  （语言／设置／主题）**紧相接**（右端簇 gap 归 0，按钮宽 30→28px），
  顶部图标排列紧凑。语种既多，语言菜单**限高而可滚**
  （`max-height: min(60vh, 420px)`），勿令其溢出屏外。
- **语言之侦测与择定** —— 优先级：**用户显择**（持久化于 `localStorage`
  之 `yuezangjing.uiLocale`）＞ 系统/浏览器语言（`navigator.languages`）
  ＞ 设备时区（`Intl` 之 `timeZone`，据以推定中文、越南、泰、缅、日、韩、藏）
  ＞ 默认 `zh-CN`；`<html lang>` 随之而变（读屏与浏览器页面翻译依之）。
- **校验与测试** —— 新增 `packages/sutra-shared/scripts/check-i18n.py`
  （各档键集／占位符／重复之校验）与 `src/i18n/i18n.test.ts`
  （金标准测试：语言标签与时区之判定、各档一致性、占位符代入）。
  ⚠ 占位符之识别取「花括号内除花括号与逗号外之任意字符」，
  **勿用 `\{(\w+)\}`** —— `\w` 只认 ASCII，而不识泰文／缅甸文／藏文。

### 语料快照（`sutra-md.zip`）之制作与发布

- **快照已制成** —— `dist/corpus-snapshot/sutra-md.zip`（**769 MB**，
  移动端语料包 `sutra-app/public/corpus/`，4,849 篇 / 244,860,539 字，
  源指纹 `5c9c21c8…`），SHA-256
  `4445aba11c3e46aca079b54560aba30166ae94d9938dfbd93cf9bb3f5ee111c7`。
  另备两端版 `sutra-md-both.zip`（1.6 GB）备用。
- **发布脚本** `sutra-release/fdroid/publish-snapshot.sh` ——
  建 release（`corpus-v<版本>`，**版本号与应用之 release 版本相同**）
  → 上传 zip 与 `sha256` 档 → 复核。含权限预检（令牌无
  **Contents: Read and write** 则给出可行动之提示）。
  ⚠ **release 须公开且非 draft** —— F-Droid 构建机无令牌，draft 取不到。
- **CI 自动发布** `.github/workflows/publish-corpus-snapshot.yml` ——
  **以 push tag `corpus-v*` 触发**（现有细粒度 PAT 有 push 权限而无
  Actions dispatch 权限，故不能用 `workflow_dispatch`；push tag 则可，
  且不干扰 `pages.yml`）。CI 自 CBETA xml-p5 重建语料并发布。
- **F-Droid 取得链改为单 zip** —— `sutra-release/fdroid/build.sh` 改为
  下载**单个** `sutra-md.zip`（不再分卷），校验三重：
  GitHub 资产之 `digest`、整包 SHA-256（固定于 metadata，故可复现）、
  release 之 `sha256` 档。护栏改为「移动端语料包」为硬性、
  桌面端为可选（F-Droid 只构建 Android）。
- **新查 shell 脚本之变量隐患** `sutra_lib_tool/scripts/check-shell-var.py`
  —— bash 在 UTF-8 locale 下会把 `$var` 紧接之非 ASCII 字符并入变量名
  （致「unbound variable」）。此坑**已踩四处**（`fdroid/build.sh`、
  `fdroid/publish-snapshot.sh`、`scripts/release-desktop.sh`、
  `keys/desktop/导入证书.sh`），皆已改；该检查已入发布管线
  （第 14 项「Shell 脚本变量引用」）。

### F-Droid 收录支持

- **移除 GMS 插件** —— `sutra-app/android/build.gradle`（classpath）与
  `app/build.gradle`（条件 apply 块）中之 `com.google.gms:google-services`
  **已删**。F-Droid 收录政策明文排斥 GMS：「Firebase and GMS are some notable
  examples of non-FOSS libs that are not accepted」；且阅藏**不用推送**
  （建议与纠错皆经 GitHub Issue 提交）。余下依赖经核皆为 FLOSS
  （AndroidX／AGP／Kotlin／Cordova／Capacitor／JUnit）。
- **F-Droid 构建脚本** `sutra-release/fdroid/build.sh` —— 自取 Node.js 20 LTS
  → corepack 取 pnpm → 装依赖 → **下载并校验语料快照** → 构建前端与 APK。
  针对构建机之环境缺失（**无 Node／pnpm／gh／令牌**）逐项设计。
- **语料快照之取得与校验** —— 语料逾 1.5 GB 且**不入源码仓库**
  （F-Droid 扫描源码树遇二进制即报错），故构建时自公开 Release 取分卷：
  各卷 SHA-256 取自 **GitHub 资产之 `digest` 字段**，归并后再校验
  **整包 SHA-256**（固定于 metadata → 构建可复现）。
  **实测**：以真实之公开资产（562 MB）验之，下载后 SHA-256 与 `digest` 字段
  逐字节相符。
- **F-Droid 元数据** `sutra-release/fdroid/metadata/com.yuezangjing.app.yml`
  —— 含 `MaintainerNotes`（语料授权、体积、无追踪、内容分级之预先答复）、
  `timeout: 14400`（默认 7200 秒不足）、`scanignore`（排除语料与二进制）。
  ⚠ **已校正两处**：`Builds` **无 `env` 字段**（fdroidserver 之
  `metadata.Build` 白名单确无），故环境变量**内联于 `build:` 命令**
  （该命令以 `bash -e -u` 执行）；分卷后缀为**字母**（aa/ab/…，
  与既有之 `release-desktop.sh` 一致），非数字。
- **上游 metadata** `fastlane/metadata/android/{en-US,zh-CN}/` ——
  标题、短描述、长描述、图标（512×512）、三张手机截图（1080×2160）、
  变更日志。英文 `short_description` 已改至 **≤ 80 字符且无尾点**
  （Fastlane 之规范）。
- **文档** —— `docs/f-droid.md`（正式说明）、`sutra-release/fdroid/README.md`
  （提交者须知）。
- **管线新增「F-Droid 收录材料」校验**（第 13 项）—— 元数据、构建脚本、
  上游 metadata、图标与截图俱在，且英文短描述合于规范；
  快照哈希与 commit 若仍为占位则提醒。

### 发布方主体信息与渠道资格

- **新增发布方主体档案 `docs/publisher.json`** —— 法定名称、主体类型、
  法定地址、联系电话、电子邮箱、开发者名称之**单一真源**；
  各商店之开发者申报所需之姓名、地址、电话、邮箱由此供给。
- **发布主体为「个人／非企业」**（传魁居士 / Jinkui）—— 依官方文档逐项核实：
  - ✅ **Google Play**（个人账号，无须邓白氏编码；中国大陆为
    「支持 Play 开发者注册」之地区）；
  - ✅ **App Store 海外区**（Individual 账号，无须邓白氏编码）；
  - ⚠ **F-Droid** —— 非商店，F-Droid 自源码构建并审核；
    其收录政策明文接受「released under a GPL or Apache license」
    （Apache-2.0 在列），故许可可行，惟须自备 CBETA 类别 B 之授权证明；
  - ❌ **App Store 中国区／华为 AppGallery／国内安卓商店** ——
    《互联网宗教信息服务管理办法》第六条明定申请主体须为境内依法设立之
    法人／非法人组织，**个人不得申请** → 非「资质未齐」而是
    **「主体不能申请」**。
- **管线新增「发布方档案」校验**（缺法定名称／地址／电话／邮箱即阻断；
  主体为企业而无邓白氏编码亦阻断）；`UPLOAD.md` 与 `listing.*.md`
  增「发布方（开发者）信息」段。
- **元数据修正** —— `sutra-desktop/package.json` 版本 0.2.0 → 1.0.0
  （并纳入管线之版本校验，现为六处）；各级 `package.json` 之 `license`
  字段改为 `MIT OR Apache-2.0`（与实际双许可相符）。
- **发布方信息见于** —— 发布站三页之页脚、应用内「关于阅藏」之
  「发布方与联系方式」一节（三语）。

### 界面之无障碍与平台规约（Apple HIG）

依 Apple《Human Interface Guidelines》复查并修正界面（两端同变）：

- **触控区（移动端）**：命中区由 20×24／28×26／15×25 皆放大至
  **44×44 pt**（顶栏诸钮、一级目录项、阅读器工具条诸钮）；
  「界面语言」与「切换主题」两钮在窄屏移入「更多」下拉（「外观与语言」组），
  顶栏因而不挤。实测 390px 下 `scrollWidth === clientWidth === 390`（不溢出）。
- **简繁三钮**：可见标签取短（简／繁／对照；英文 Simp./Trad./Parallel），
  段内文字不折行；完整之义存于 `title` 与 `aria-label`。
  （此前「简体中文」四字致段内折为两行 —— 此坑已踩。）
- **字号下限 11px**：共享层 28 处 9／9.5／10／10.5px 一并提起
  （iOS 下限 11 pt、macOS 10 pt，取其严者）。
- **对比度**：素白三级墨色 `#7b8b9c` → `#647484`（白底 3.49:1 → 4.80:1）；
  墨夜朱色 `#e0644f` → `#f0785f`（3.91:1 → 4.84:1）。两主题皆 ≥ 4.5:1。
- **正文字重 300（Light）→ 400（Regular）** —— Apple HIG 明言宜避 Light；
  个性由宋体标题、圆相与配色承载。
- **动效降级**：`@media (prefers-reduced-motion: reduce)` 全站生效。
- **主题随系统**：初值取 `prefers-color-scheme`，用户手动切换后以
  localStorage 覆写。
- **菜单键盘导航**：↑↓ 循环、Home／End、开启时焦点落于首项、
  Escape 关闭后焦点归触发钮。
- **图标描边统一**：顶栏五钮一律 24×24 视框、15px 画布、`strokeWidth 1.6`。
- **正文段距**：1.15em → 0.7em（段首已有二字符缩进可辨）。

### 许可更正

- **语料许可表述更正**：先前各处（含 README、发布站页脚、PDF 导出之篇末
  声明）称语料为「佛经 MIT/ApacheV2」，**与 CBETA 实际授权不符** ——
  CBETA 数据库之核心授权为 **CC BY-NC-SA 4.0**（类别 A），
  而《印順法師佛學著作集》（42 篇）、《呂澂佛學著作集》（7 篇）、
  《太虛大師全書》（21 篇）、《演培法師全集》（32 篇）四部
  **不适用** CC 条款，权利各归其著作权人（全库 4,849 篇中共 102 篇）。
  今各处声明改为如实表述，并补「许可与授权」页（载 CBETA 版权声明要点、
  类别 B 清单、版本信息与再传播之说明）；「关于」页与导出页脚同改。
  ⚠ 商店审核（Apple 指南 5.2「知识产权」）须以此声明举证，
  故此项为上架之前提。
- **许可档齐备化**：新增 `sutra_md_tw/LICENSE`；`sutra_md_zh/LICENSE`
  与根 `LICENSE` 改写 —— 根档于 MIT 声明前明示「经文正文、正文配图与
  生僻字字形图不在本许可之内」并指向语料许可；两版语料档则载
  CBETA 声明要点、类别 B 四部及篇数、阅藏经编排成果之 MIT、
  再传播之说明与版本信息（CBETA 要求「须於成品附上本说明及版本信息」）。
- **代码与 Markdown 格式采双许可** —— 「阅藏经」之代码（桌面端／移动端／
  公共层／工具链）、**阅藏经之 Markdown 格式**（抬头字段与顺序、目录与
  正文之界、卷品层级、偈颂引用块、段序 `data-para`、图片与字形图引用写法、
  繁简对照左右栏之约定，及由此产出之段落化 JSON 与倒排索引 `YZJI` 之格式）
  与编委会之编排成果，一律以 **MIT License 或 Apache License 2.0**
  （**双许可，择一即可**）释出；新增 `LICENSE-APACHE`（Apache-2.0 全文），
  根 `LICENSE` 改为双许可声明。
  ⚠ 各版权文件皆明标：**格式采 MIT／Apache-2.0，不等于经文正文亦然** ——
  正文仍受 CBETA 之条款约束（非营利、署名、相同方式共享；类别 B 另有
  各权利人之授权条件）。此分别对 Apple 指南 5.2「知识产权」审核为要。
- **新增「阅藏经之版权说明」** —— 发布站「许可与授权」页与应用内「关于」页
  各增一节，说明阅藏经（软件）自身之著作权：著作权人（阅藏编委会）、
  许可（MIT）、著作权所覆盖者（代码、23 篇导读、专辑与分类编排、
  繁简转换规则与检索规范、界面与图标、索引与分块格式）与
  **不覆盖**者（经文正文、配图、字形图）、演绎与共享、名称与商标、
  与 CBETA 之关系（下游使用者，非成员或代理人）、更正与留痕。
- 校验入管线：`main.py publish --stage preflight` 增「许可档齐备合规」
  一项（阻断级）—— 逐一核根 `LICENSE`、两版语料 `LICENSE`、
  发布站许可页、应用内「阅藏经之版权说明」及其关键语，缺一即阻断。

### 发布管线

- **新增一键发布管线（`sutra.release` 模块）**：
  `python3 sutra_lib_tool/main.py publish <版本>`（等价 `main.py release pipeline <版本>`），
  五阶段：校验 → 构建 → 发行包 → 上架文案 → 分发。
  - **校验** —— 版本一致、产物齐备、安卓验签、鸿蒙 CodeSignBlock、
    语料授权范围、版权声明与实际授权相符、许可档齐备合规、
    上架说明页与免责声明俱在、管线内材料齐备；阻断项不过即不予发布。
  - **发行包** —— 逐平台出 `manifest.json`（含 SHA-256）与 `UPLOAD.md`
    （上传指引 + 缺失资质）；安卓可出 AAB（Google Play 只收 AAB）。
  - **上架文案** —— 出中英文之标题、描述、关键词、分类、内容分级问卷答案、
    数据安全说明、审核备注（App Review Notes）、免责声明与许可声明。
  - **分发** —— 自动渠道（GitHub Releases、发布站）实发；人工渠道备料不出传；
    外部资质未齐之平台本轮不予上架（逐平台判定，不阻断其他平台）。
  - **平台分级** —— `--tier required|optional|all`（默认 `required`）：
    **必选**＝现阶段即可上架（GitHub Releases／发布站／第三方 APK 站／
    F-Droid／Google Play 海外区／App Store 海外区）；
    **可选**＝现阶段发不了（App Store 中国区／华为 AppGallery／
    国内安卓商店 —— 资质所限；Mac App Store／Microsoft Store —— 工程所限）。
    阻塞之因记于平台登记表之 `blocked_by`，报告与上架指引皆述之。
  - 平台登记表与资质闸门见 `sutra_lib_tool/sutra/release/platforms.py`，
    资质登记于 `docs/publish-gates.json`。
  - 规划与合规分析见 `docs/发布规划.md`。

### 修复与体验

- **启动默认打开首页**：桌面端与移动端皆不再自动续读上次所读之篇，
  启动即见首页；续读经侧栏「已读」入口（进度与 `lastRead` 仍照常记录）。
- **正文文字可选中并复制**：正文样式恒置 `user-select: text`
  （移动端长按即现选区），选中浮层新增「复制」钮（划线／纠错／批注之前，
  四钮竖排）—— 以剪贴板 API 写入所选文字（非安全源回落
  `execCommand('copy')`），既成暂显「已复制」。两端并行生效。
- **修复正文配图裂图（桌面端）**：「增加桌面端和移动端」提交误删
  `tauri` 之 `protocol-asset` feature，`asset://` 协议遂未注册，
  全库正文配图与生僻字字形图皆不可显（如 D8945 之 6 幅）。
  今恢复该 feature（`tauri.conf.json` 之 `security.assetProtocol.enable`
  定之），并于 `.setup()` 放行语料配图目录之 scope。
  `cargo test` 13 项俱过。
- **含图标识（ImageMark）恢复**：新式语料元数据无 `image_count` 字段，
  `build-corpus.py` 致全库 `imageCount` 恒 0，篇目标题之含图标识
  遂永不出现。今自正文回算 figures 幅数（实测 515 篇含图），
  两端语料包已重建。

### 重大变化 —— 仓库改为两端一体

- **删除旧 Astro 阅读站**；仓库现以桌面端（Tauri 2）与移动端（Capacitor 7）
  为主，皆完全离线。另以 `sutra-release/` 保留轻量发布下载页，
  GitHub Pages 从最新已发布 Release 动态生成安装包清单。
- **23 篇手写导读**迁入公共层 `packages/sutra-shared/content/guide/`，
  于构建期按档号并入相应经典正文末尾（「义理提要（本站导读）」）——
  桌面端首页「精选导读」原先因语料无 `guide` 字段而**恒空**，自此修复。
- **专辑生成器** `build-albums.py` 迁至 `sutra_lib_tool/scripts/`
  （产出公共层 `albums.ts`，两端共用）。
- 删除无人引用之公共层配置六档（`site` / `funding` / `corpus-stats` /
  `corpus-canon` / `canon-lineage` / `tripitaka`）；语料统计改由语料包
  运行时实算，不预存。
- 自制之「藏经来源脉络图」留存于 `docs/sutra-lineage.png`。

### 语料缺陷修复

- **T0848 正文为空之根因**：旧 Web 站导入器以单档体量上限
  （`--max-bytes` 150 KB）静默略过逾千大档（T0848 即 229 KB 之一），
  读者所见正文为空。随站点删除根因不复存在；两端另设护栏 ——
  `build-corpus.py` 遇零正文篇目即构建失败。
- **正文图片链接**：恢复 `sutra_md_zh/assets → sutra_assets/` 符号链接
  （zh 库为独立 git 库，克隆／迁移中遗失，曾致简体版图片整体裂图）；
  重写生僻字对照表生成器 `build-gaiji.py`（旧版扫已废弃之语料布局、
  验字形于已删之 Web 资源目录、缺档字形只警告不收）—— 重生对照表
  10,793 字，字形图缺档之 7 种剔除，两端各 3 处裂图自此消除。
- **工具链新增交付前校验** `python3 sutra_lib_tool/main.py md verify`：
  查简繁两版之资源链接、正文非空（梵文陀罗尼以内容字数计）、繁简配对
  （现存简体 4,847 篇、繁体缺 31 篇，皆 G／YP 系，为预期）。
- **语料新鲜度判定**：`build-dist.mjs` 之 `ensureCorpus` 输入漏列
  桌面端构建脚本、生僻字表与手写导读（移动端脚本 import 桌面端模块），
  曾致桌面端脚本一改、移动端语料静默失新 —— 已补。

### 阅读体验

- **繁简改为默认简体**，工具条改「简体／繁體／对照」三钮直选
  （原「繁／简」切换钮与「对照」钮）；对照再点退出回默认简体。
  桌面端与移动端同时生效。
- **阅读页新增「导出」按钮（PDF）**：取全文渲染打印版（篇末附
  版权声明 —— 语料来源 CBETA xml-p5、生僻字字形图出处；
  其许可表述已于 v1.0.0 更正，详见「许可更正」一条），
  唤起系统打印面板保存为 PDF；不引 PDF 库，
  繁简字／配图／版式由系统打印保真。移动端 iOS 同法；安卓／鸿蒙
  WebView 无打印接口，回落 Markdown 分享。

### 文档

- 重构根 `README.md`：功能清单、跨端架构、语料管线、构建；
  语料数字改实测（4,849 篇 / 244,860,539 字 / 19,496 卷 /
  515 含图篇 / 4,574 配图）。
- 根 `README.md` 增「整体介绍」与「关键信息」两节（slogan、
  一句话简介、应用名／版本／平台／语种／语料规模／索引／分类／
  导读／许可／隐私／体积／联络等一览表），并修正若干过时表述 ——
  部类数（24 → 二十六部＋近代撰述）、Windows 产物（msi → 仅 exe）、
  鸿蒙产物（hap → .app）、安装包命名示例（v0.1.0 → v1.0.0）、
  PDF 导出之实现（客户端即时生成，非系统打印面板）、
  公共层之构成（增列共用组件与 `ReaderCore`）、许可表述（随双许可同步）。
- 根 `README.md` 之「整体介绍」改以「免费 · 永久免费」为定位，
  补「阅藏在手，学修不愁」之语与主要功能八条；首屏导语、
  「关键信息」之定位与新增之「价格」行同此。
- **上架文案档与发布站同步新定位**（公共 meta 信息之落地）——
  `sutra_lib_tool/sutra/release/data/listing.zh-CN.json` 与
  `listing.en.json` 之副标题、简短说明、完整描述、关键词改用
  「免费的中文简体佛学阅读软件 · 简体阅读 · 全程离线 · 永久免费」之
  定位与「阅藏在手，学修不愁」之语，完整描述按「全量语料／简体优先繁简可对／
  离线全文检索／阅读工具／生僻字与配图／23 篇导读／双主题／免费与隐私／声明」
  九节重排；英文档之 `app_name` 由「Yuezangjing」（项目名）改为
  「Yuezang」（产品名，与 i18n 一致），并更正「24 divisions」为
  二十六部＋近代撰述。副标题与简短说明皆经 `check_limits()` 校验在
  Play／App Store 上限内（副标题 ≤ 30、简短说明 ≤ 80、描述 ≤ 4000）。
  发布站 `sutra-release/index.html` 之 meta description、首屏导语、
  大藏经概要与页脚题识同此更新。
- 新建本档；各模块 `AGENTS.md` 与 `README.md` 同步修订。

---

## v0.1（2026-11-24）

首次发布（标签 `v0.1`）：Web 站部署上线，桌面端首打包（macOS / Windows
安装包，命名规范 `sutra-{平台}-{架构}-jk-v0.1.{后缀}`）。

- 语料全量：4,849 篇（简体）/ 4,816 篇（繁体），24 部类；
  三大固定分类（大藏经／禅宗／近代著作）与 15 个专辑同为一级。
- 桌面端（Tauri 2 + React 18）：内置全量语料与二进制倒排索引
  （约 220 万词条，97 MB），离线全文检索；书架、阅读进度与续读、
  批注摘录、正文划线、正文纠错、繁简切换与对照、全文导出；
  生僻字 CBETA 字形图、正文配图（`asset://` 协议）、墨夜／素白双主题。
- Web 站（Astro 7）：静态站点（3,709 页），GitHub Pages 部署，
  本地列表索引与内容索引。
- CI：macOS / Windows 发布工作流（自仓库 secrets 取签名材料）。

---

## 早期版本（Web 站时代，2026-11）

仓库初版为三分类静态站（「阅藏经 v1.0」，`package.json` 版本号
1.0.0 即此遗存；安装包之版本号自桌面端发布始另起 0.1 序列）。
其间之主要变化（择要）：

- 素白主题改版：纯白底 + 青蓝强调；正文字体苹方 Light。
- 新增「捐助」页（年成本、捐助明细、捐助进展）—— 两端之捐助页
  其后皆移除，说明文案并入关于页。
- 正文图片加高反差衬底（透明 GIF 于墨夜主题不可辨之弊）。
- 篇目标题处加含图标识（`ImageMark`）。
- 首页藏经谱系图、藏经来源脉络图（自制 SVG，现存 `docs/sutra-lineage.png`）。
- 新增项目约定 `AGENTS.md`（跨端契约）。
- 专辑专题档与「佛学入门指南」专辑（专辑之篇目改以专题档档号为准）。
