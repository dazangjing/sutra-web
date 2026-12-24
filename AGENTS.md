# 阅藏 · 项目约定

> 本文件为项目级指令（AGENTS.md），随仓库提交，供 DSH 及其他读取该文件的工具使用。
> 全局约定见 `~/.dsh/AGENTS.md`（语言偏好、佛经处理工具之默认规则等）；
> 本文件只记本项目特有之**跨端契约**，模块专属者分居各子项目 AGENTS.md
> （见文末「模块约定」），由 DSH 于操作相应目录时按需注入。
> 修改本文件时, 按照上述约定重构, 避免过于臃肿

## 项目性质

阅藏是一个完全公开的中文简体佛学阅读软件：收录全部大藏经，正文为 Markdown 格式。

- 语料源：CBETA 中華電子佛典協會 整理本（繁体底本不变）
- 形态：桌面端（macOS / Windows）+ 移动端（Android / iOS / 鸿蒙）两端一体，完全离线
- 构建：Tauri 2（桌面）、Capacitor（移动）

## 工程结构

本仓库为 monorepo（pnpm workspace）：

```
sutra-desktop/      桌面端 —— Tauri 2 + React 18 + TypeScript + Rust
sutra-app/          移动端 —— Capacitor 7 + React 18 + TypeScript
packages/sutra-shared/  公共层 —— 两端共用之组件、业务逻辑、配置、类型、
                    设计令牌、导读、共享脚本
sutra_lib_tool/     语料处理工具链（CBETA xml-p5 → 统一 JSON → 结构化 Markdown）
                    其 scripts/ 兼含打包工具（build-dist.mjs：dist 规范之归集）、
                    专辑设定生成器（build-albums.py）与发布工具
                    （release.mjs：`main.py release <版本>` —— 本地出 dmg/鸿蒙，云端出 Windows）
dist/               打包产物，按平台分目录
```

公共层 `packages/sutra-shared/` 为**两端共用之代码与数据之唯一真源**：
共用之 React 组件（含阅读器主体 `ReaderCore`）、业务逻辑（分块装载、
导出格式、检索规范与索引解析、摘录生成）、配置、类型、设计令牌与版式、
手写导读、Python 脚本（语料库定位、倒排索引、资源复制）。
两端运行时不同者（Rust invoke ↔ WebView fetch、另存为 ↔ 系统分享、
原生全屏 ↔ Web Fullscreen）则定**契约**于共享层，两端各实现一份，
启动时注入 —— 故改一处两端同变；细节见 `packages/sutra-shared/AGENTS.md`。

### 打包产物之规范

全仓产物汇于根 `dist/` 下，**按最终输出之安装包分类**：

| 目录 | 平台 | 产物 |
| --- | --- | --- |
| `dist/sutra-desktop` | 桌面 | 前端产物（Tauri `frontendDist`，非安装包） |
| `dist/sutra-app` | 移动 | 前端产物（非安装包） |
| `dist/sutra-macos` | macOS | 安装包（dmg） |
| `dist/sutra-windows` | Windows | 安装包（NSIS exe；MSI 不可出 —— 语料约 11.7 万文件，逾 WiX 单 CAB 之 65535 上限，LGHT0306 必败） |
| `dist/sutra-android` | Android | 安装包（apk） |
| `dist/sutra-ios` | iOS | 安装包（ipa） |
| `dist/sutra-ohos` | 鸿蒙 | 安装包（**app** —— AppGallery 之应用包格式） |

**安装包命名**：`sutra-{平台}-{架构缩写}-jk-v{版本}.{后缀}`。

- 「jk」者，「阅藏」之简（取其声母 j/j/j）；
- 架构缩写：`x64`（Intel）、`arm64`（Apple Silicon／ARM）、`universal`（不限架构）；
- 版本取自**仓库根之 `version` 文件**（版本号之**唯一真源**，见下「版本号」）；
- **变体标识**（可省）置于架构之后、`jk` 之前 —— 现仅一：
  `win7`（Windows「7 兼容包」，见下「Windows 7 之 WebView2」）。

**Windows 7 之 WebView2 与 Tauri（Windows 打包之要务，勿复此坑）** ——
**阅藏桌面版现不支持 Windows 7 / 8 / 8.1**（须 Windows 10 1803 及以上），
其因有二，二者独立：

1. **WebView2 侧（安装期报错即此）** —— 阅藏之界面由 Microsoft Edge
   **WebView2 运行时**承载（NSIS 安装器装之），而微软已于 **2023-01-10**
   终止对 Win7／8／8.1 之支持（Edge 与 WebView2 运行时**均止于 109**；
   官方公告：
   <https://blogs.windows.com/msedgedev/2022/12/09/microsoft-edge-and-webview2-ending-support-for-windows-7-and-windows-8-8-1/>）。
   Evergreen 引导程序所下发之更新器（`MicrosoftEdgeUpdate.exe`）依赖
   Windows 8 才导出之 kernel32 入口 **`PackageIdFromFullName`**，
   于 Win7 上遂报「**无法找到入口 PackageIdFromFullName 于动态链接库
   KERNEL32.dll 上**」—— 读者只见天书般的系统报错框。
2. **Tauri 侧（运行期）** —— Tauri 自 **2.12** 起**正式放弃 Win7 支持**
   （官方 2.12 公告 <https://tauri.app/blog/tauri-2.12/>；RFC
   <https://github.com/tauri-apps/tauri/issues/12550>）：
   其 `tauri-runtime-wry` 依赖 **`webview2-com 0.39`**（对应 WebView2 SDK
   ≥110，微软已不支持 Win7）与 **`windows 0.62`**
   （`windows-rs` 自 0.61 起改绑 `combase.dll`，Win7 无此库 →
   <https://github.com/microsoft/windows-rs/issues/3808>）——
   故**二进制本身在 Win7／8／8.1 上即起不来**，纵令装上 WebView2 亦然。
   ⚠ 本仓库现锁 **tauri 2.12.7 / webview2-com 0.39.1 / windows 0.62.2**
   （`sutra-desktop/src-tauri/Cargo.lock`），即属此列。

故 Windows 侧现状之配置（`sutra-desktop/src-tauri/tauri.conf.json`）：

- **标准包**：`bundle.windows.webviewInstallMode = { "type": "embedBootstrapper" }`
  （内嵌 1.8MB 引导程序，免安装时联网下载；Tauri 自家 schema 注曰
  `downloadBootstrapper`「is not recommended on Windows 7」、`embedBootstrapper`
  「offers better support on Windows 7」）；
  另以 `bundle.windows.nsis.installerHooks`（`installer-hooks.nsh`）于安装前
  探测系统主版本号：**6 者（Vista/7/8/8.1）即以中文说明原委并中止**
  （免得读者被系统报错框唬住，亦免得装成后双击应用起不来）。
  ⚠ 故此包于旧系统上**不装**，但说得清楚、给得出路（升级系统／用移动版）。
- **「7 兼容包」（machinery 备妥，然现不可用）**：
  `webviewInstallMode = { "type": "fixedRuntime", "path": "webview2-fixed" }`
  —— 内置**固定版运行时**（**109 线**：109.0.1518.78／.95／.140 皆可，
  末版 **109.0.1518.140**），启动时以 `WEBVIEW2_BROWSER_EXECUTABLE_FOLDER`
  指向之（见 `tauri-2.12.7/src/app.rs`：取 `exe_dir.join(path)`），
  即无须联网、无须管理员权限。覆盖配置居 `tauri.win7.conf.json`
  （经 `tauri build --config` 合并）。
  ⚠ **然固定版只修 WebView2 一侧，不修 Tauri 一侧** —— 故
  `build-dist.mjs windows-win7` **先查 `Cargo.lock`**：
  锁于 tauri 2.12 及以后者**拒绝出包**（免得出了装得上、跑不起来的包）。
  真要出可用之 Win7 包，须**先降依赖**：
  ① tauri 钉 **2.11.6**（最后支持 Win7 之线；同线须
  `webview2-com 0.38`、`windows 0.61`、`wry 0.57`／`tao 0.37`）；
  ② Rust 钉 **1.77.2**（末代内建 Win7 支持之 Rust）；
  ③ 备置固定版运行时 109；④ 另出包并**于 Win7 实机验证**
  （更新时须保留 `fixedRuntime`，否则失效 —— 上游 issue 有此坑）。
  ⚠ x86（32 位）另有 tao 之断言崩溃之坑（<https://github.com/tauri-apps/tao/issues/990>），
  故 Win7 包**只宜出 x64**。

⚠ **取固定版之途**：官方下载页之「Fixed Version」**只供最新两大版本**，
109 已不在其中（官方 Q&A：
<https://learn.microsoft.com/en-us/answers/questions/1202203/how-can-i-download-webview2-runtime-109-0-1518-78>
——「固定版为 .cab 包；下载页只供最新两版，更旧者 archived elsewhere」）。
故取自归档（`Microsoft.WebView2.FixedVersionRuntime.109.0.1518.78.x64.cab`，
签名经微软工程师于 <https://github.com/webview/webview/issues/933> 核验）：
<https://github.com/westinyang/WebView2RuntimeArchive/releases/tag/109.0.1518.78>。
⚠ **解压之式须如官方所定**（`expand <包> -F:* <目录>`），
**勿以资源管理器解压**（目录结构或有误）。

⚠ **固定版运行时不入版本库**（约 180MB，可随时重取）——
先备置（`sutra-desktop/scripts/prepare-webview2-fixed.sh <.cab/.exe>`），
再出包（`build-dist.mjs windows-win7`）。故 **CI 之标准构建不产兼容包**
（`all` 亦不含之），须于备置就绪之 Windows 机器上另出。

**架构之判**：macOS／Windows／iOS 依本机（或打包工具所出）之架构；
**Android 与鸿蒙恒为 `universal`** —— 二者之安装包不含原生库
（纯 WebView 之壳，无插件编入），故不受 ABI 限制，标 `arm64` 则名不副实。
见 `build-dist.mjs` 之 `platformArch()`。

例：`sutra-macos-arm64-jk-v1.0.0.dmg`、
`sutra-android-universal-jk-v1.0.0.apk`、
`sutra-ios-arm64-jk-v1.0.0.ipa`、
`sutra-ohos-universal-jk-v1.0.0.app`。

**鸿蒙之 `.app` 而非 `.hap`** —— 二者之别：
`.hap`（Harmony Ability Package）为单模块包，供**侧载**（`hdc install`）
与本地调试；`.app` 为**多模块之聚合包**（内含 `pack.info`、`pac.json`
与各模块之 `.hap`），为**上架 AppGallery 之格式**（应用市场要求 `.app`）。
本工程为单模块，故 `.app` 内即一个 `entry-default.hap`。

**归集时一律改名** —— 打包工具所出之原名（`阅藏_0.1.0_aarch64.dmg`、
`app-release-unsigned.apk` 等）皆改为此名（`build-dist.mjs` 之 `packageName`
与 `collectPackages`；iOS 之 `.app` 另须组 `Payload/` 而打包为 `.ipa`，
见 `collectIpa`）。**勿令原名入 `dist/`**，否则发行时目录杂乱。

构建用 `node sutra_lib_tool/scripts/build-dist.mjs <desktop|app|corpus|macos|windows|windows-win7|android|ios|ohos|all|clean>`。

- `all`＝构建所有桌面端与移动端（本机不可行者跳过）；无参默认即 `all`。
  ⚠ **`all` 不含 `windows-win7`** —— 兼容包须先备置固定版运行时（不入库）。
- ⚠ **显式点名之目标不可静默跳过** —— 「本机不可行者」（windows 于 macOS、
  macos／ios 于非 macOS、无 gradlew 之 android）**显式点名者当报错退出
  （码 1）**，批量（`all`）方为跳过。曩者二者皆仅 `console.warn` 而后
  `continue`，故 `build-dist.mjs windows` 于 macOS 上「成功」退出
  （**退出码 0**）而未出一包 —— CI 遂以「构建成功」为绿，产物却不存在
  （静默失败，勿复）。
- `clean` 之范围（`build-dist.mjs` 之 `CLEAN_BUILD_PATHS` ＋**动态扫描**）：
  **各编译工程之全部构件目录**（`build`／`target`／`DerivedData`／`.gradle`／
  `.hvigor`／`.cxx` —— 桌面端 cargo `target`、Android gradle `build` ＋
  `.gradle` ＋ NDK `.cxx`、iOS xcodebuild `build`、鸿蒙 hvigor `build` ＋
  `.hvigor`；**新增模块亦不漏**，扫描时跳过依赖段 `node_modules`／
  `oh_modules`／`Pods`／`.git`／`gen` 与 **`.home`**（cargo 离线 registry，
  其 crate 源码目录亦名为 `build`／`target`，误删则离线构建崩坏））、
  **语料包镜像**（两端 `build-corpus.py` 产出 `resources/corpus`／
  `public/corpus`，及同步入 android／ios／ohos 原生工程之 Web 产物）、
  `dist/` 内非安装包之文件 —— 仅保留规范命名之安装包；**不触碰**仓库根
  语料源（`sutra_md_zh`／`sutra_md_tw`／`sutra_assets`）。
- 安装包目标（macos／windows／android／ios／ohos）构建成功后默认自动
  `clean`（`--no-clean` 可关）—— clean 后首个安装包构建会连带重建语料
  （两端各约 2 分钟，自动）。

## 签名材料

`keys/` 为全仓之**统一签名材料目录**（桌面端与移动端出包者俱居于此，
已列入 `.gitignore`，含私钥不入库）：

- `keys/desktop/` —— 桌面端（macOS Developer ID 之私钥／CSR 与导入脚本）；
- `keys/yuezang_android.{jks,csr}` —— Android 之 keystore（别名 `yuezang_android`）；
- `keys/material/` —— DevEco 加密材料（`fd`/`ac`/`ce`）；
  hvigor 签名口令须为**加密形**（AES-128-GCM，密钥自 p12 旁之
  `material/` 派生）—— 加密工具为
  `sutra-app/scripts/ohos-dev-cipher.mjs`。
- `keys/keygen.md` —— 各端密钥之生成法与默认密码。
- `keys/ohos/` —— **鸿蒙发布签名材料**，三件皆居此目录：
  `yuezang_harmony_release.p12`（发布密钥库）、
  `yuezang_harmony_release.cer`（发布证书链，**须为完整三张**：
  根＋中间＋叶，缺则 hvigor 报 11013004「Profile cert must a cert
  chain」—— 此坑已踩）、`yuezang_harmonyRelease.p7b`（release
  profile）。详见 `keys/ohos/README.md`。
- **鸿蒙上架之签名**：须用 **release 型** profile（debug 型者带 UDID
  白名单，AppGallery 拒收，报错 **993「Profile文件非法」**）。
  **注**：`versionCode`（安卓／鸿蒙）／`CURRENT_PROJECT_VERSION`（iOS）者
  **递增之构建计数**，与 semver 无关 —— 应用商店据其判新旧，
  故**只增不减**（`release.mjs` 每次发版自动 +1）。
  **⚠ profile 之 `version-name`／`version-code` 乃 AppProvision（描述文件）
  规范本身之版本，与应用之版本无关** —— 实测（2026-12-07 查证）：
  2026-11-29 自动签名之 **debug** profile 载 `2.0.0`/`code 2`，
  而彼时应用为 `0.1.0`/`code 1`；debug 与 release、历次下载**恒为此值**。
  故**不可据 profile 之版本判应用版本**，亦**不可据档名判**（档名作
  `harmony_1.0_Release.p7b` 者内实载 `2.0.0`）。
  旧记述「profile 之 `version-name` 须与应用之 `versionName` 一致，
  否则报 993」**乃误** —— 曾据此误改应用版本号，白绕路，勿复。
  **应用版本须与 AGC「版本管理」之版本条目相符**（上传时校验）——
  此约束在 **AGC 侧**，不在 profile 内。
  **材料校验已入构建脚本**（`sutra-app/scripts/build-ohos.mjs`：
  `--check-sign` 自查；构建时通配择取 `keys/ohos/` 下之 `.cer`／`.p12`／`.p7b`
  （**档名可自定**，并注入实际路径），取**最新**一份 release profile
  —— 缺 `.cer`／`.p12`／`material/` 则**阻断**
  —— 勿静默回落 debug 签名，所得包仅可侧载、不可上架）。
  **发布密钥库（.p12）可本地生成**（依 `keys/keygen.md`：别名 `yuezang`、
  EC P-256、口令 `yuezang_123`），其 CSR 上传 AGC 换取**发布证书**
  （Release 型，三张链）并取对应 profile —— 三件须**同源**
  （叶证书公钥须与 p12 一致，构建前可核）。
- **鸿蒙之 API 版本须取 release 线，勿取 beta** ——
  AppGallery 之审核曰「应用使用了 HarmonyOS beta 版本的 API」而拒收。
  **本工程自有代码并无 beta API**（所用者皆 `@since 9/10/11`：
  `util.Base64Helper` @9、`utd.UniformDataType` @10、
  `systemShare.SharedData`／`ShareController.show` @11、
  `webview.WebviewController` @9）；
  然**编译所用之 SDK** 若为 Beta（如 `HarmonyOS 26.0.1` 之
  `releaseType: Beta1`），产物之 `module.json` 便载
  `apiReleaseType: Beta1` 而被拒 —— 故 `build-profile.json5` 之
  `compatibleSdkVersion`／`targetSdkVersion`／**`compileSdkVersion`**
  **须指定 release 之 API**
  （现为 **`'6.1.1(24)'`**，即 HarmonyOS 6.1.1，release 线之末）。
  ⚠ **`compileSdkVersion` 须显式置之** —— 仅改 compatible/target
  不足以消 Beta1 戳：hvigor 默认以**已装最新 SDK** 编译，
  纵 compatible/target 已降至 24，pack.info 之
  `apiVersion.releaseType` 仍为 `Beta1`（实测：v1.0.0.app 即如此，
  AGC 仍拒 —— 此坑已踩，勿复）。
  **格式**：API 10–25 须作 `'版本号(API号)'`（如 `'5.0.0(12)'`），
  API 26 及其后则作 `'版本号'`（如 `'26.0.0'`）——
  否则 hvigor 报 **00306042「Specification Limit Violation」**。
  然 `apiReleaseType` 由**所装 SDK** 决定（compileSdkVersion 亦然），
  故**欲彻底消 Beta1，须于 DevEco Studio 之 SDK 管理器装 release 版 SDK**
  （现仅装 Beta1 一版）—— 见 `keys/ohos/README.md`。

- **鸿蒙之「只置 profile 即足」乃误** —— 签名须**证书＋私钥**成对
  （`.cer` 与 `.p12`），profile 仅授权「可签发何物」；
  缺二者则**签不出**，而 hvigor 之 `*-signed.app` **照样生成**
  （内之 `.hap` 与 `*-unsigned.app` 者**逐字节相同**，皆无签名块）
  —— 故上架报 993，而 profile 本身**并无问题**（此坑已踩，勿复）。
  **勿凭档名判断「已签名」**：验其含 CodeSignBlock
  （魔数 `cdfc8953c6c846e0`，非 zip 条目）。
  今 `build-ohos.mjs` 归集前**必验**此，无则拒绝归集并报缺失材料。
  ⚠ **`.cer` 与 `.p12` 须同源** —— 叶证书之公钥须与密钥库内私钥之
  公钥全等（签名以私钥、验以证书，不同源则签名必败）。实测 2026-12-24：
  本机 `keys/ohos/` 之 `.cer`（公钥 `9c7731c3…`）与 `.p12`
  （公钥 `e7ab132a…`）**不同源**；`~/.ohos/config` 下两组材料亦然
  （三个 p12 之公钥互异，而三个 `.cer` 皆同）⇒ SignHap 报 00303242
  「Signature material verification failed, as: Unsupported state or
  unable to authenticate data」。**今 `build-ohos.mjs` 早核之并报明因**
  （`--check-sign` 亦然），勿待 hvigor 报「无法认证数据」而莫辨。
  修复之法：**以同一把私钥重走 AGC 换证**（上传与该私钥配对之 CSR
  —— `keys/ohos/yuezang_harmony.csr` 即由 `yuezang_release_v1.p12` 生成，
  其公钥 `e7ab132a…` 与私钥相符）。
  ⚠ **签名口令之密文须与材料同源** —— hvigor 自 **p12 所在目录**推导
  `material/` 并以其派生密钥解密 `keyPassword`／`storePassword`
  （AES-128-GCM）；故注入 `keys/ohos/` 之材料时，口令亦须以
  **`keys/ohos/material`** 加密（`ohos-dev-cipher.mjs encrypt`）。
  曩者沿用 `build-profile.json5` 内之旧密文（配 DevEco 的
  `~/.ohos/config/material`）⇒ 解密必败（**此坑已踩 2026-12-24**）。
  今 `build-ohos.mjs` 于注入材料路径时**一并注入配套之密文口令**
  （明文取 `OHOS_STORE_PASSWORD`，默认 `yuezang_123`）。
- `keys/amap-web.key` 与 `keys/amap-security.code` —— **高德地图**
  「Web 端（JS API）」之 Key 与安全密钥，**仅用于构建期渲染「传灯」行迹图**
  （`sutra_lib_tool/scripts/render-journey-maps.py`）。
  ⚠ **不入版本库**（`keys/` 已在 `.gitignore` 之列）；
  ⚠ **不入安装包** —— 应用内所携者为**构建期渲染成之静态图**
  （`public/images/journey-maps/<slug>.webp`，36 张合计 3.7 MB），
  **运行期不联网、不发任何对外请求**（守「完全离线」之约；
  鸿蒙端未声明 `INTERNET` 权限，联网即失败）。
  底图署名「底图 © 高德地图（AMap）AutoNavi」**不可除**（高德授权之要求）。
- `keys/github-issue-public-token.txt` —— **建议功能**之 GitHub 令牌
  （个人访问令牌，**名称 `yuezang-public`**，细粒度 PAT；仓库
  `dazangjing/sutra-web` 之 Issues 读写权限，有效期一年）；
  构建时由 `build-dist.mjs` 读之，注为 `VITE_GITHUB_TOKEN`。
  详见 `keys/github-issue-public-token.md`。**勿用全权之 classic token**。
  ⚠ **此乃随包分发之公开令牌**（嵌于安装包中，读者可提取）——
  **切不可授其 Contents 写权限**；发布语料快照另用下一枚。
  ⚠ **今仅为「提交建议」所取** —— 「检查更新」已改**离线**
  （见下条），故此令牌于版本检查无涉。
- **版本与更新（**离线**，不请求网络）**：顶栏「设置」下拉之「版本与更新」项，
  **不检查远端版本**（应用定位为完全离线之阅读器，功能上无须联网查版本），
  径列**当前版本**与**手动更新方式**（GitHub Releases 与百度网盘，
  提取码 `dywe`），由读者自行下载安装。
  ⚠ **勿改回联网检查** —— 鸿蒙端**未声明 `ohos.permission.INTERNET`**，
  网络请求恒失败，读者只见「检查失败：网络不通（Failed to fetch）」
  （AGC 机器检测即报「检查更新功能异常」—— HarmonyOS 7.0.0.111／nova 14／API 26）。
  版本号之比较规则、链接定义皆居共享层
  `packages/sutra-shared/src/lib/version.ts`（两端共用之唯一真源，细则见共享层 `AGENTS.md`）。
  （联网之 `checkForUpdate()` 已移于共享层 `lib/version.remote.ts`，
  标「**备用，禁引用**」—— 阅藏完全离线，该功能已废；
  `version.ts` 只余「比较／显示」之纯函数，为跨端金标准测试之对象。）
- `keys/github-release-token.txt` —— **发布语料快照专用**之令牌
  （细粒度 PAT；权限为**仓库权限 → Contents: Read and write** ——
  GitHub 官方文档明定「Create a release」「Upload a release asset」
  「Create a tag」诸端点**皆归 Contents 之下**，细粒度模型**无独立之
  Releases 权限项**）；**不随应用分发**，仅本机发布时经环境变量
  `SUTRA_FDROID_TOKEN` 用之（`publish-snapshot.sh` 不读文件，
  只认环境变量，令牌遂不落盘不入库）。

**安卓出包管线自带签名**：`build-dist.mjs` 之 `buildAndroid` 默认以
`keys/yuezang_android.jks` 注 gradle 环境（`YUEZANG_KEYSTORE` 等可覆写，
CI 自 secrets 供给），先以 keytool 预验密码，归集前必以 `apksigner verify` 验签。
密钥再生成法见 `keys/keygen.md`（默认密码亦载于此）。

## 版本号

**唯一真源：仓库根之 `version` 文件**（纯文本一行，如 `1.0.2`）。

- **一处定，全仓随之** —— 各端工程内之版本字段
  （`tauri.conf.json`／桌面与移动之 `package.json`／安卓 `build.gradle`／
  鸿蒙 `app.json5`／iOS `project.pbxproj`／根与共享层之 `package.json`）
  皆为「**同步之处**」，**勿手改**（手改则校验即告警）。
- **工具**：`sutra_lib_tool/scripts/version.mjs`（**单一真源之实现**，
  各档清单与改写式皆居其中，勿于别处另写一份）：
  ```
  node sutra_lib_tool/scripts/version.mjs              # 显示现状
  node sutra_lib_tool/scripts/version.mjs --check      # 校验（有漂移则退出码 1）
  node sutra_lib_tool/scripts/version.mjs --set 1.0.2  # 定版本并同步各档
  ```
- **消费方皆取真源**：打包命名（`build-dist.mjs` —— **打包前校验各档与真源
  相符，不符即报错**）、发版（`release.mjs` —— 版本号参数可省，省则取真源；
  所给与真源不同则**以所给为准并写回真源**）、发布管线
  （`publish.py` —— 版本号可省，省则取真源；`preflight` 之「版本一致」
  **以真源为准**，与所给版本号不符即阻断）。
- **`versionCode`（安卓／鸿蒙）／`CURRENT_PROJECT_VERSION`（iOS）者
  「递增之构建计数」**，与 semver 无关 —— 商店据其判新旧，故**只增不减**；
  其递增由 `release.mjs` 于发版时为之（`version.mjs` **不动**）。
- ⚠ **不依赖 AGC profile 之 `version-name`** —— 该字段乃 **AppProvision
  （描述文件）规范本身之版本**（见「签名材料」条），与应用版本无关。
- **发布站首页** —— **2026-12-23 起独立为仓库 `dazangjing/yuezang-site`**
  （默认检出为本仓库之兄弟目录 `../yuezang-site`，`SUTRA_SITE_DIR` 可覆写），
  线上托管于 `www.yuezangjing.com`（腾讯云 COS）—— **墨夜风格**
  （`data-theme="ink"`；发布站 `css/style.css` 备墨夜／素白两套令牌，
  取值同公共层 `tokens.css`，对比度实测值记于其注释内）；首屏载
  **当前版本**（页眉徽标与首屏大字同出 `data-current-version`）与
  **百度网盘分享**（文件名 `yuezang_dist`、提取码 `dywe`）；GitHub
  下载地址为 `releases/tag/v<版本>`。**隐私政策用相对地址**
  `privacy.html`（站内互链皆相对，域名易迁而链接不失效）。
  **版本同步**：发版时 `release.mjs` 第 7 步自动调用该仓库之
  `sync-release.mjs`（自 GitHub Releases 生成 `release.json`／`release.js`、
  更新首页版本号与下载地址，提交并推送）。
  ⚠ 首页「全部安装包」之清单取自 GitHub Releases，故其版本随**已发布**
  之 Release 而变，**未必等于**首页所标之当前版本。
  ⚠ **同步失败不阻断发布**（release 已发布，站点可事后补跑）。
- **禅修发布页** —— `yuezang-site` 之 `chanxiu.html`（2026-12-24 增），
  载禅修 App（仓库 `dazangjing/cyber_chanxiu`）之各端安装包
  （Web PWA／桌面／安卓／iOS；安卓为调试签名、iOS 为模拟器包），
  清单取自该仓库之 GitHub Release（`chanxiu-release.json`）。
  首页菜单栏「禅修 App」与之互链；两产品之清单皆由 `sync-release.mjs`
  一并同步（禅修无对应 Release 时**跳过**，不阻断阅藏之同步）。
- ⚠ **线上更新须上传腾讯云 COS** —— `www.yuezangjing.com` 之 DNS 指向
  COS（实测响应头含 `x-cos-*`），故 **GitHub Pages 之部署不显现于该域名**；
  发布后须跑 `yuezang-site/deploy-cos.sh --clean`（依赖腾讯云官方
  **coscli**，凭据以环境变量 `COS_SECRET_ID`／`COS_SECRET_KEY`／
  `COS_REGION`／`COS_BUCKET` 供给）。
  ⚠ **建议带 `--clean`** —— 站点文件有改名／删除时（如资源移入 `public/`），
  不清空则线上残留旧文件。

## 应用标识（**三端已统一**，勿混）

| 平台 | 标识 | 备注 |
| --- | --- | --- |
| Android / iOS / 鸿蒙 | **`com.yuezangjing.read`** | 安卓 `applicationId` 与 `namespace`、iOS `PRODUCT_BUNDLE_IDENTIFIER`、鸿蒙 `bundleName` 皆此（2026-12-08 统一；鸿蒙者 **AGC 已以此注册**，发布证书与 profile 皆绑定之 —— 不可改） |
| 桌面 | `com.yuezangjing.desktop` | Tauri `identifier` |

⚠ **改包名须核三处**（安卓）—— Java 源码之包路径与 `package` 声明、
manifest 之 `android:name=".MainActivity"`（**相对名**，以 `namespace` 为
基准解析）、`strings.xml` 之 `custom_url_scheme`：
**漏第一处则启动即闪退**（`ClassNotFoundException` —— 此坑已踩
2026-12-10：统一包名之提交 `eb09f000d` 改了 `build.gradle` 却未迁源码）。
核验：`aapt2 dump badging <apk> | grep launchable-activity` 之 `name`
须与源码 `package`＋类名相符，且 dex 内 `L<包路径>/MainActivity;` 计数 ≥ 1。

⚠ **第三方 APK 站（APKPure／Uptodown／Aptoide）之控制台条目须以
`com.yuezangjing.read` 建立** —— 须与包内 `applicationId` 恒同，
否则上传必报「包名或签名不匹配」（此坑已踩 2026-12-07）。
⚠ **包名不可于已建条目中更改** —— 故若此前已以旧名（`com.yuezangjing.app`）
建过条目并上传过旧包，须**另建 `com.yuezangjing.read` 之条目**
（旧条目留作历史，勿混）。**此须人工于各站后台操作**，发布管线无从代办。
⚠ **发布密钥（私钥）一旦用于上架即不可更换** —— 换钥则须在商店另建条目
（Play 尤其严：applicationId ＋ 签名证书指纹双绑定）。
安卓签名方案 **v1／v2／v3 俱启**（`build.gradle` 之 `signingConfigs.release`）
—— 第三方站与部分国内商店逐方案核对证书，缺 v3 常被判「签名不匹配」。

## 语言

- 一切**面向读者的文案**用中文：页面标题、导语、说明、注释、README、commit message。
- 保留原文者：经文正文（繁体底本，逐字勿改）、藏经编号（如 `T0235`）、
  梵文咒音、CBETA 专名。

## 数据与脚本

- ⚠ **仓库体积**：`.git` 现为 **260 MiB**（53,415 对象，2 个 pack）。
  - **曾为 2.0 GiB** —— 因提交 `10357b665`（增加桌面端和移动端）
    将 **30,637 个语料包文件**（含 96.9 MB 之 `index.bin` 与数千个
    分块 JSON）入库所致。**语料包系生成物**，今 `.gitignore` 已列
    其三处路径（桌面 `resources/corpus/`、移动 `public/corpus/`、
    鸿蒙 `rawfile/web/corpus/`），**勿再入库**。
  - **已用 cherry-pick 重建历史**（2026-12-12）—— 于
    `10357b665^` 另起，以 `commit-tree` 造「同提交而除语料包」之
    净化提交，再将其后 68 个提交逐一 cherry-pick 之（**零冲突**）；
    旁支（`Yuezang001/jk` 之 55 个、`yuezang001-release-workflow`
    之 1 个）亦同样重建。**新旧 HEAD 之内容逐字节一致**
    （`git diff` 零差异），仅历史 hash 变。
  - **工具 checkpoint 亦须清** —— Copilot／Orca 之
    `refs/copilot/*`／`refs/orca/*`（会话快照）亦锚住旧历史，
    故一并删除方能回收空间。**此类引用非用户分支，删之无碍**。
  - ⚠ **若日后再须重写历史** —— 须注意：① 工具 checkpoint 亦须清理
    （否则空间回收不了）；② `refs/remotes/origin/*` 不可随手删
    （`origin/HEAD` 是指向 `origin/main` 之符号链接，删 `origin/main`
    即令 `fsck` 报「invalid sha1 pointer」）；③ 旁支须单独重建
    （其独有提交不在主线之映射内）。
- **语料处理工具为子工程 `sutra_lib_tool/`**（已迁入本仓库）：
  CBETA xml-p5 → 统一 JSON → 结构化 Markdown。
  ⚠ **其 `_analysis/`（分析脚本与中间 JSON）与 `outputs/`（目次档）
  皆为中间产物，不入库**（`.gitignore` 已列）—— 可由 CBETA 源重新生成，
  体积数 MB，入库无益。
  产出物位于**本项目根目录**：简体阅读版 `sutra_md_zh/`、
  繁体阅读版 `sutra_md_tw/`、专题 `sutra_subject/`、资源 `sutra_assets/`。
  **所有佛经处理一律用此工具链**（全局规则），勿另写平行实现。
  路径与环境变数、繁简两版之关系、专题档布局、缺陷修复记录
  见 `sutra_lib_tool/AGENTS.md`。
- **两端皆自语料库导入**，不另设语料副本：
  - 桌面端：`sutra-desktop/scripts/build-corpus.py`，产出段落化 JSON 与二进制倒排索引；
  - 移动端：`sutra-app/scripts/build-corpus.py`（import 桌面端模块），同格式而索引解析在 JS 侧。
  故语料一改，两端皆须重建；改语料结构应改工具链，
  不手工编辑生成物（会被覆盖）。
  **导入资源勿清空整个目录** —— `copy_assets` 只覆盖工具链所出之同名文件，
  本项目自有之图须留存；旧法整目录 `rmtree`，遂使自有资源为工具链所吞
  —— 此坑已踩，勿复。
  **交付前校验**：`python3 sutra_lib_tool/main.py md verify` 查简繁两版之
  资源链接、正文非空与繁简配对；`build-corpus.py` 另设零正文与缺图护栏
  （任一触发即构建失败）。
- **语料包之新鲜度以「内容指纹」判之，勿改回 mtime**：
  打包前校语料包是否需重建，旧以 mtime（最新 md 之时间戳）判之，
  然 mtime 非内容之真相 —— 重新 checkout／复制／解压皆改之而内容不变，
  遂误判为「已变更」，白白重跑语料构建。
  今以**内容指纹**（**SHA-256**，取自语料根下 `sutra_md/` 之全部 md 之
  相对路径＋内容）判之：
  - ⚠ **算法为 SHA-256 而非 MD5** —— 本机（Apple Silicon，有 SHA-NI
    硬件加速）实测吞吐：MD5 625 MB/s、SHA-256 **2889 MB/s**（快 4.6 倍），
    故旧注「MD5 快约 2–3 倍」不实（彼乃无 SHA-NI 之机之况）。
    manifest 另记 `sourceFingerprintAlgo` 以示区别。
  - 指纹算法为**单一真源**：`packages/sutra-shared/scripts/corpus_fingerprint.py`
    —— `build-corpus.py`（写指纹入 `manifest.json` 之 `sourceFingerprint`）
    与 `build-dist.mjs`（校验指纹）皆取之，**勿于 JS 另写一份**（两处实现易相左）。
  - 指纹之对象须为**语料根下之 `sutra_md/` 子目录**（非语料根本身）——
    与 `build-corpus.py` 之 `--sutra` 默认值一致，否则指纹永不相符，
    遂每次皆重建。
  - **须纳入 `sutra_md/index.json`** —— 繁体题名之唯一来源即此档
    （`build-corpus.py` 之 `load_sutra_index` 读之）；旧法只哈希 `*.md`，
    故索引一改而语料包不重建 —— 繁体题名遂滞留于旧值。
  - 判之仍须并校**解析逻辑**（`build-corpus.py`、`gaiji.json`、
    手写导读 `content/guide/`）之 mtime：脚本一改，语料包虽内容相符
    亦须重建（产出方式已变）。
  - ⚠ **指纹一次进程内只算一次** —— 语料 1.5 GB，实测**全量哈希一次
    3.2 秒**（SHA-256，本机 2889 MB/s）。曩者一次重建流程凡**四次**
    全量哈希（约 13 秒）：`build-dist.mjs` 调二次（两端之新鲜度）、
    移动端脚本复算之、桌面端脚本（写 manifest 时）亦复算之。
    今 `build-dist.mjs` 内有缓存（至多一次），且以
    `--source-fingerprint` 传予移动端脚本（免其复算）；
    重建路径由四次减为二次。**实测**：`build-dist.mjs corpus`
    走复用路径 **1.4 秒**。
  - 旧 `manifest.json`（无 `sourceFingerprint` 者）无从判定 —— 重建一次后即有指纹。
- 语料、专题、资源**三者分处三根**；语料库定位之查找序
  见 `packages/sutra-shared/AGENTS.md`。
- **两端检索索引之字节须完全一致**（`index.bin`，magic `YZJI` + delta varint，
  自定义二进制，勿改用 JSON）；格式与实现居共享层
  `packages/sutra-shared/scripts/binary_index.py`。

## 分类层级

一级目录有二类，皆为顶层（见 `packages/sutra-shared/src/config/collections.ts` 之
`Collection.kind`）：

- **固定分类**（`kind: 'category'`）：**今唯「大藏经」**（曩者另有「禅宗」，
  已并入宗门之「禅宗」，见下）。
- **专辑**（`kind: 'album'`）：按宗派、门类的跨部类读本集合，15 个
  （今名「宗门」）。
  —— **与固定分类同为一级**，非其下从属。

- **「传灯」之行迹图标生／卒** —— **金方＝出生之地**、**赭圆＝圆寂之地**、
  紫圆＝一生所经之地（标注徽标：生／卒用「生」「卒」单字，余者用序号；
  图之左下出图例）。数据之别在 `MasterStop.kind`；
  **生／卒皆据传记核实**，无可稽者则不标（宁缺勿滥）。
  ⚠ **据史传与著述补其阙漏**（检索工具
  `packages/sutra-shared/scripts/scan-master-places.py`）——
  **机器所检之候选须核其主语**（误报屡见，如「年三十游黄梅忍大师坐下」
  实为法持、「后诣长安，诞敷禅法」实为灵著），不可径改数据。
  ⚠ **「返回传灯」须回列表页**（`{kind:'masters'}`）——
  曩者调 `onOpenMaster('')` 而路由至 `{kind:'master', slug:''}`，
  遂落「未得其祖」之空页；今 `onNavigate` 改为**必传**。

- **关于页之群聊二维码** —— 公众号（「阅藏经」）之下载
  「赛博阅藏-读者群」之群聊二维码（`wechat-group.webp`，555×673，61 KB）。
  ⚠ **文件名用 ASCII** —— 桌面端以 `asset://` 协议取之，
  非 ASCII 之名须经 URL 编码，易生意外。
  ⚠ **二维码 7 天有效期（至 12 月 21 日）** —— 过期须换新图
  （换名覆写即可；`build-corpus.py` 与两端之 `public/images/` 三处须同步）。

- **「传灯」之著作可入大藏经** —— 各祖师之著作，其中**四十一种见于本藏**，
  其名可点，径入该篇；链接旁附藏经号（如 `t1733`）。
  映射为**生成物**（`packages/sutra-shared/src/config/master-works.ts`），
  由 `packages/sutra-shared/scripts/build-master-works.py` 生成
  （取 `config/masters.ts` 之著作名，自语料索引匹配；繁简转换后全等者取之，
  题名有异者依**人工核定之别名表** —— **勿凭模糊匹配自动决定**）。
  ⚠ **doc id 皆小写**（藏经号 `canon` 乃大写，如「X1333」／「t2010」）。
  凡本藏确无者不列（宁缺勿滥）。

⚠ **一级目录今为七项** —— 首页、大藏经、我的、入门、**传灯**、**宗门**、关于。
其中：
- **「入门」** 自专辑组提出而列于一级（佛学入门指南专辑）；
- ⚠ **一级之「禅宗」已删**（2026-12-17）—— 曩者一级目录有「禅宗」（固定分类，
  其内容即语料之「诸宗部」680 篇）；今其内容**并入宗门之「禅宗」**
  （`chan-masters`，596 → **862 部**，生成器
  `sutra_lib_tool/scripts/build-albums.py` 之 `merge_chan_division()`
  自动并入「诸宗部」全部档号，另成一节「十、诸宗部其余诸篇」）；
  故一级目录不再别立「禅宗」；
- **「传灯」** 为**祖师之档案**（生卒、师承、开悟、行迹），
  **非语料之专辑**（专辑皆以档号为准），数据居共享层
  `config/masters.ts`；亦自专辑组提出而列于一级（居「入门」之后）；
- **「宗门」组者，旧名「专辑」** —— 专辑皆按宗派、门类所分之读本集合
  （净土宗、华严宗、天台宗……），故组名改曰「宗门」；
  首页之专辑段与集合类别之称亦随之改。

故：导航中专辑以「宗门」下拉收纳（每一专辑皆为一等条目），
首页宗门与大藏经平级陈列，页脚、统计页、专辑页皆依此措辞。

专辑之篇目以**档号**为准（专题档 `sutra_subject/recipe/`，见 `config/albums.ts`），
不依题名关键词猜测。`topics` 为 `albums` 之旧称别名，存旧以兼容既有引用。

## 设计令牌

主题双轨：墨夜（`ink`）↔ 素白（`paper`），由 `<html data-theme>` 切换，
令牌定义在 `packages/sutra-shared/src/styles/tokens.css`（两端共用）。

- 素白主题为**纯白底**（`#ffffff`）+ 青蓝强调（`#0e7490`），非米黄纸色
- 正文墨色 `#16202b`，纸面 `#f7f9fb`，正文/纸面对比 15.6:1（WCAG AAA）
- 新增颜色须同时给出双主题值，并核验对比度（正文 ≥ 4.5:1，大字 ≥ 3:1）
- **平台变量**（`--yzj-surface` / `--yzj-titlebar` 等）——
  **两端同值者**（墨夜提亮、素白栏目底色）已入共享层 `tokens.css`
  之「平台主题块」（曩者两端各写一份于其 `platform.css`，逐字相同而
  各改各的，迟早漂移）；**两端不同者**（安全区、原生滚动条、三栏栅格）
  仍留各端之 `platform.css`

## 版式约定

- 应用内之内容区**铺满**（`100%`、左右 margin 为 0；上接顶栏、下接状态栏，
  无间隙、无圆角）—— 容器与卡片皆铺满；**正文亦铺满**
  （`.reader-paper > .prose-zen` **不限宽**，两端同）——
  曩者正文限 `max-width: 58rem` 而**左起**，故于宽屏上右侧留大片
  空白（实测 1440px 视口：纸面 1410px 而正文 928px，右空 482px），
  且与满宽出血之吸顶标题反差明显（观感若「标题满、文字不满」）。
  ⚠ **行长之代价** —— 超宽屏上每行字数随之增（实测 1440px 视口约
  83 字／行，1920px 约 111 字／行），目力往返易串行；
  补救之途为读者自 **A−／A+** 调字号（字号恒由读者所定，
  **不设上下限**），字号愈大则每行字数愈少。
  唯首页导语（`54ch`）、关于／隐私页（`46rem`）仍限宽。
  发布站（`yuezang-site`）之页面容器仍为 `max-w-[1260px]`。
- 正文文字至纸面内缘 **10px**（`.reader-body-wrap` 之 `padding: 0 10px`）。
- **正文页之吸顶标题组件须满纸面宽（100%）** —— `.reader-sticky` 用
  `width: auto` + 双向负边距（`margin: 0 -10px`）出血；
  **勿用 `width: 100%`**（只向左出血，右端短 20px —— 实测），
  否则标题栏之底线与背景缺一截。标题之内边距与正文同（10px），故与正文齐平。
- 正文图片须加衬底：语料 GIF 多带透明通道且墨色纯黑，墨夜主题下
  不衬底则对比仅 1.13:1，几不可辨 —— 一律衬 `#f4f1e8`。
- 正文字体苹方（`PingFang SC`），字重 **400**（Regular）—— **非 300（Light）**：
  Apple HIG 明言宜避 Light（「avoid light font weights… difficult to see,
  especially when text is small」），而正文乃阅藏使用最久之处，可辨当先。
  个性由**宋体之标题**、圆相与配色承载，不倚正文之轻体。
  （改此须同步更新本条；回退只须改 `base.css` 之 `.prose-zen` 一行。）
- **字号之下限为 11px**（共享层 `app.css`）—— Apple 之最低字号：
  iOS 11 pt、macOS 10 pt，取其严者。计数、meta、眉标一类小字皆不得
  低于此（此前有 9／9.5／10／10.5px 者，已一并提起）。
  ⚠ **此条只约束界面小字，不约束正文** —— 正文字号由读者以 A−／A+
  直控（`--reader-size`），**不设最大最小之限**（见 `sutra-desktop/AGENTS.md`
  「正文字号由读者直控」）；勿据本条给正文加下限。
- **对比度须实测，不得目测** —— 两主题之文字/强调色对页面底与正文纸面
  皆须 ≥ 4.5:1（现最低者为素白三级墨色 4.80:1）。
  改 `tokens.css` 之颜色后**必重算**（`tokens.css` 内已记各值之实测值）。
- **触控目标之命中区 ≥ 44×44 pt**（Apple HIG）—— 移动端顶栏诸钮、
  一级目录项、阅读器工具条诸钮皆须达此；桌面端则 28×28 为度。
- **正文页右侧浮动之「回到顶部」钮**（`.reader-top-btn`，共享层
  `ReaderCore`）—— 滚动逾 400px 则现，旋回顶部则隐；
  **距文末不足 120px 则隐**（篇末「上一篇／下一篇」在文末约 90px 处，
  浮动钮恒浮于内容之上，若压之则「下一篇」不可点 —— 故须让之）。
  桌面 38×38、移动端 48×48（触控之度，见 `sutra-app/AGENTS.md`）。
- **动效须随系统之「减弱动态效果」而止** —— `base.css` 末有
  `@media (prefers-reduced-motion: reduce)` 降级（全站生效）。
- **主题之初值恒为墨夜**（`ink`）—— **不随系统外观**
  （`prefers-color-scheme`）推定；素白则由读者自择。
  用户手动切换后以 localStorage 覆写（**惟显择者方写入**）。
  两端各一份实现（`sutra-desktop/src/App.tsx`、`sutra-app/src/App.tsx`
  之 `LS_THEME`）—— 改一处须两端同改。
- **导航菜单与 meta 信息之字号皆 14px**（统一之阅读字号）。
- **含图标识**：正文含配图之篇目（`image_count > 0`，全库 460 篇、4,135 幅），
  凡标题出现处（列表卡片、阅读页大标题与上下篇、分类页各部类首篇、目录检索结果）
  皆以 `ImageMark.tsx` 标注图标。多图者图标后附幅数。

## 构建与验证

```bash
export PATH="/opt/homebrew/bin:$PATH" HOME="$PWD/.home"
node sutra_lib_tool/scripts/build-dist.mjs desktop    # → dist/sutra-desktop
node sutra_lib_tool/scripts/build-dist.mjs app        # → dist/sutra-app
node sutra_lib_tool/scripts/build-dist.mjs corpus     # 仅刷新两端语料包（导入简繁两式）
```

- **安装器目标之语料预置**：凡产安装包者（macos / windows / android / ios / ohos），
  打包前自动校语料包之新鲜度 —— 以**内容指纹**判之（简繁两式阅读版
  `sutra_md_zh/sutra_md` 与 `sutra_md_tw/sutra_md` 之全部 md 之 SHA-256；
  定位之序：`SUTRA_MD_ROOT` / `SUTRA_MD_ROOT_TW` → 工具链 `config.json`
  → 仓库根），指纹相符且构建脚本未改者复用，否则重建（两端各一次，
  **约 2 分钟** —— 见下「语料构建之提速」）。指纹算法见上
  「语料包之新鲜度以「内容指纹」判之」。
  **简繁缺一即构建失败** —— `build-corpus.py`
  于繁体目录缺失时报错退出（`--no-tw` 仅调试）；缺语料之包不能读，
  缺一式之包不能繁简切换，皆勿放出。
- **语料构建之提速**（2026-12-12 改）—— **全库 510 秒 → 130 秒**：
  - **锚定（anchor）由「逐段 `in` 判定」改为「一次拼接 ＋ `str.find()`」**
    —— 曩者对每章之标题逐段搜索，O(章数 × 段数)，占端到端 74.2% 之时间；
    今改为一次拼接全文、单次 `find()`，**53.9 秒 → 7.7 秒（7 倍）**。
  - **按篇并行**（`multiprocessing` 之 `imap`）—— 解析与写盘并行，
    然**索引构建与写盘保持串行**（顺序须稳定，产物须可复现）。
  - **锚不着者一律 `para = -1`** —— 曩者「回落前章」，故目录定位常错；
    今于篇首档记 `anchorStats`（总数／锚着者／未锚者）以便复核。
  - **繁简缺配之闸**：白名单外有缺配者即**构建失败**（缺一式之包不能读）。
    已知之十二篇 G 系缺配为**预期**（`md verify` 明载），列白名单不阻断。
- **CI 语料源**：桌面与移动端发布工作流（`release-app.yml`／`release-mobile.yml`）
  从语料快照 release 下载**单个 zip** `sutra-md.zip`（仅含移动端语料包），
  按 GitHub 资产之 `digest` 与随附 `.sha256` 双重校验（`download-corpus-snapshot.sh`）。
  **桌面工作流复用移动端语料包** —— 快照仅含移动端，
  故 `release-app.yml` 于下载快照后以移动端包充桌面端 `resources/corpus`
  （「Stage desktop corpus」步骤；曾因此缺失而致 Windows 构建
  「resource path `resources\corpus` doesn't exist」而败 —— 此坑已踩）。
  ⚠ **两端语料包之「解析与索引」全同，「分块档式」不同** ——
  移动端 `build-corpus.py` 直接 import 桌面端之解析与分词逻辑，
  索引格式亦同（`index.bin` 字节一致），**然正文分块另有归组之后处理**：
  移动端每 `CHUNKS_PER_FILE`（20）块并作一档 `g<k>.json`（内容为块数组），
  并删去原 `<n>.json`、于 `head.json` 补记 `chunksPerFile`
  （因 APK／HAP 为 zip 容器，单档条目上限 65,535，按块分档则逾 12 万条）；
  桌面端为裸目录，无此限，仍按块分档（每块一档 `<n>.json`）。
  故**桌面端须两式皆可读** —— 档式**随包自述**（`head.json` 之
  `chunksPerFile`：有其字段即归组式，缺则按块分档式），
  `corpus.rs` 之 `doc_chunk` 依此而辨（此坑已踩 2026-12-10：
  桌面端只读 `<n>.json`，而 CI 包内只有 `g<k>.json`，
  **Windows 包安装后所有正文皆空** —— 列表与检索皆好，唯正文空）。
  ⚠ 故**打包之前必验语料读得出正文** —— `release-app.yml` 之
  「Verify corpus readability」步骤跑 `cargo test --release --test corpus_read`
  （`tests/corpus_read_test.rs`，以真语料包为输入），
  读不出者构包阶段即失败，毋待读者装后始知。
  快照 tag 须与应用版本同（`corpus-v<版本>`），
  语料更新时须重建并发布新快照、同步更新各工作流之 `CORPUS_RELEASE_TAG`。
  新鲜度之输入含**两端之构建脚本、生僻字表与手写导读**（`ensureCorpus` 之
  `scripts` 清单）—— 移动端脚本 import 桌面端模块，故桌面端脚本亦为其输入。
- 改完须跑一次 build，并确认站内链接无失效、正文相对资源无失效。
- **一键发布管线**（`sutra_lib_tool/sutra/release/`）——
  独立脚本 `python3 sutra_lib_tool/scripts/publish.py <版本>`（不经 main.py），
  五阶段：**校验 → 构建 → 发行包 → 上架文案 → 分发**。
  - **校验**（阻断项不过即不予发布）：版本一致、产物齐备、安卓验签、
    鸿蒙 CodeSignBlock、**语料授权范围**、**版权声明与实际授权相符**、
    **许可档齐备合规**、上架说明页与免责声明俱在、管线内材料齐备。
  - **发行包**：逐平台出 `manifest.json`（含 SHA-256）与 `UPLOAD.md`
    （上传指引＋缺失资质）；安卓可出 AAB（`--aab`）。
  - **上架文案**：中英双语（标题／描述／关键词／分类／内容分级／数据安全／
    审核备注／免责／许可声明），数据居 `sutra/release/data/listing.*.json`。
  - **分发**：自动渠道（GitHub Releases、发布站）实发；人工渠道只备材料。
  - **分级**：`--tier required|optional|all`（默认 `required`）——
    **必选**＝现阶段即可上架（GitHub Releases／发布站／第三方 APK 站／
    F-Droid／Google Play 海外区／App Store 海外区）；
    **可选**＝现阶段发不了（App Store 中国区／华为 AppGallery／
    国内安卓商店 —— 资质所限；Mac App Store／Microsoft Store —— 工程所限）。
    显式点名之平台不受此过滤。
  - **闸门模型**：分「外部资质」（须向机关申请，编号登记于
    `docs/publish-gates.json`）与「管线内材料」（由管线备齐）；
    外部资质未齐之平台**本轮不予上架**，不阻断其他平台。
  - 平台登记表与闸门（含法规依据 URL）为**单一真源**：
    `sutra_lib_tool/sutra/release/platforms.py`。
    平台之视图与命令速查见 `docs/publish-platforms.md`；
    CI 自动化居 `.github/workflows/publish.yml`（workflow_dispatch ——
    取对应版本之 Release 资产 → 校验／发行包／文案，可续跑分发）。
  - **F-Droid 收录** —— 非商店上传，乃**自源码构建**（F-Droid 构建机自行
    clone、装依赖、跑构建、由 F-Droid 自签），材料居
    `f-droid/`（构建脚本＋metadata＋说明）、
    `fastlane/metadata/android/`（上游文案与图标截图）、
    `docs/f-droid.md`（正式说明）。
    ⚠ **三条硬约束**：
    ① **依赖不得含 GMS／Firebase** —— 原带之 `com.google.gms:google-services`
    **已移除**（阅藏不用推送；F-Droid 收录政策明文排斥）；
    ② **构建超时默认 7200 秒** —— metadata 中已放宽至 14400 秒；
    ③ **语料不入源码仓库**（逾 1.5 GB 且 F-Droid 扫描源码会报二进制），
    故构建时自**公开且非 draft** 之 Release 取已校验之语料快照
    （**单个 zip** `sutra-md.zip`，SHA-256 取自 GitHub 资产之 `digest`
    字段并固定于 metadata，故构建可复现）—— **构建机无 GitHub 令牌**，
    故不可用 `gh`。
    ⚠ **APK 体积无上限** —— 官方仓库现存最大 1494.8 MB（实测 `repo/index.xml`），
    阅藏 764.5 MB 在先例之内（此与 Google Play 之 150 MB 上限不同）。
  - **语料快照（F-Droid 等自建渠道所取）** —— 发布为**公开且非 draft** 之
    Release `corpus-v<版本>`（**版本号与应用之 release 版本相同**，
    如应用 v1.0.0 → 快照 corpus-v1.0.0），资产为**单个 zip** `sutra-md.zip`
    （内含移动端语料包 `sutra-app/public/corpus/`）＋ `sutra-md.zip.sha256`。
    发布脚本：`f-droid/publish-snapshot.sh`
    （令牌须有**仓库权限 → Contents → Read and write** —— GitHub 官方
    文档明定「Create a release」「Upload a release asset」皆须此权限；
    ⚠ 随包分发之公开令牌（`keys/github-issue-public-token.txt`）
    **无此权限**（且**不可**授之 —— 随包分发故），实测 403
    `Resource not accessible by personal access token`；
    **发布专用令牌**居 `keys/github-release-token.txt`，用法：
    `SUTRA_FDROID_TOKEN=$(cat keys/github-release-token.txt) \
      bash f-droid/publish-snapshot.sh --version 1.0.1`）。
    ⚠ **release 须公开且非 draft** —— F-Droid 之构建机**无 GitHub 令牌**，
    只能直取公开 URL（draft 取不到）。
    另：`.github/workflows/publish-corpus-snapshot.yml` 可由 CI 自动重建
    并发布（**以 push tag `corpus-v*` 触发** —— 现有令牌无 Actions dispatch
    权限，push tag 则可）。
  - **发布方主体档案** —— `docs/publisher.json`（法定名称、主体类型、
    法定地址、联系电话、电子邮箱、开发者名称）：各商店之开发者申报
    之**单一真源**，由 `listing.*.json` 之 `developer` 段与
    `UPLOAD.md` 之「发布方信息」段读取；校验入管线
    （`scripts/publish.py` 之「发布方档案」，缺项即阻断）。
    ⚠ **本项目之发布主体为个人（非企业）** —— 故
    《互联网宗教信息服务管理办法》第六条之许可（须法人／非法人组织）
    **个人不得申请** → App Store 中国区／华为／国内安卓商店
    **非「资质未齐」而是「主体不能申请」**；
    而 Google Play 个人账号与 App Store Individual 账号
    **皆无须邓白氏编码**，海外渠道不受影响。
    若日后改为组织主体，须补 `duns` 并重办大陆诸资质。
  - 详见 `sutra_lib_tool/AGENTS.md` 与 `docs/发布规划.md`。
- **界面国际化（i18n）** —— 文案之**唯一真源**居
  `packages/sutra-shared/src/i18n/`（`zh-CN` 为键之基准，394 键；
  余八档 `zh-TW`／`en`／`ja`／`ko`／`th`／`my`／`vi`／`bo`
  须键集与占位符全同，由 `scripts/check-i18n.py` 校验，
  另由 `src/i18n/i18n.test.ts` 金标准测试把关）。
  ⚠ **新增键须九档齐备** —— 漏一档则该语种回落基准档（中文），
  即成「同页中英混显」（AGC 机器检测即报此）。
  ⚠ **非中日档之译文须零汉字** —— 英／韩／泰／缅／越／藏六档中
  若残留汉字，则该语种之读者见中文，即混显。
  （专名如篇名、部类名、专辑名、宗派名**不译**，为既定之设计。）
  组件以 `useT()` 取文案；语言择定存 `localStorage` 之
  `yuezangjing.uiLocale`，侦测之序为**用户显择 ＞ 系统语言 ＞ 设备时区
  ＞ 默认 `zh-CN`**；`<html lang>` 随之而变。
  **正文不作国际化** —— 简繁二式由阅读器三钮切换，与界面语言互不相干；
  篇名、部类、专辑名皆专名，不译。
  ⚠ 改文案后须复跑 `python3 packages/sutra-shared/scripts/check-i18n.py`。
  ⚠ **新增语种须五处同改** —— `locales/<id>.ts`（文案档）、
  `detect.ts`（`Locale` 类型与 `localeFromTag`／时区推定）、
  `index.ts` 之 `LOCALES`（选项与 `htmlLang`）、`LOADERS`（动态载入器）
  与 `DICTS`（已载入者）；漏一则该语种不可选或回落。
  ⚠ **余八档皆动态载入**（`import()`）—— 曩者九档静态 import，
  一次不用的八档译文亦在首包内（实测 437,918 B raw／114,201 B gzip，
  占首包 53.3%）；今各档按需载入，首包减半。语种既多，**语言菜单限高而可滚**
  （`.titlebar-lang-menu` 之 `max-height`），勿令其溢出屏外。
- **许可档（版权声明）须齐备且合规** ——
  `LICENSE`（**双许可：MIT 或 Apache-2.0，择一即可**；阅藏编委会；
  覆盖代码与**阅藏经之 Markdown 格式**；并明示语料**不适用**本许可）、
  `LICENSE-APACHE`（Apache-2.0 全文）、
  `sutra_md_zh/LICENSE` 与 `sutra_md_tw/LICENSE`（语料许可全文：
  CBETA 声明要点、阅藏经编排成果之 MIT、再传播之说明、版本信息）、
  `../yuezang-site/copyright.html`（发布站「许可与授权」页，
  含「阅藏经（软件）之版权说明」一节）、
  共享层 `info.ts` 之「阅藏经之版权说明」（应用内「关于」页，两端同见）。
  **隐私声明亦须三处同文** —— **真源为 `packages/sutra-shared/public/privacy.md`**
  （Markdown；公共资源文件之一），由 `packages/sutra-shared/scripts/build-privacy.py`
  生成应用内声明页之数据（`config/privacy.ts`）与发布站
  `../yuezang-site/privacy.html`（商店申报之 URL）**整页**；
  上架文案 `listing.*.json` 之「免费与隐私」与数据安全段与之口径须同。
  **改声明只改 Markdown 一处**（两端构建前自动重生成，勿手改生成物）。
  ⚠ **发布站之声明页为纯渲染** —— **不与站内他页互链**（无页首导航、
  无页脚），**不附加原文所无之文字**（无导语、无版本行、无末尾说明）：
  页中一字一句皆自 Markdown 出，勿手工添附。
  ⚠ **语料不得称 MIT／ApacheV2** —— CBETA 之核心授权为
  **CC BY-NC-SA 4.0**。类别 B 四部（印顺 42、吕澂 7、太虚 21、演培 32，
  共 102 篇）不适用 CC 条款、权利各归其著作权人，**已于 v1.0.1 整体移除**
  （不收录、不分发；`main.py md drop --canon Y,LC,TX,YP`）—— 故现存语料
  **全库皆适用 CC BY-NC-SA 4.0，无例外**。校验已入管线且为**阻断项**
  （`scripts/publish.py --stage preflight` 之「语料授权范围」：发现类别 B
  残留即 BLOCK）。删除工具与流程见 `sutra_lib_tool/AGENTS.md`。
- Rust 测试：`cd sutra-desktop/src-tauri && cargo test --release`
  ⚠ **语料类测试（`corpus_read_test`／`search_test`）在语料包缺失时
  **硬失败**（不静默跳过）** —— 曩者「跳过」而「全绿」，遂成假绿；
  故须先建语料包（`node sutra_lib_tool/scripts/build-dist.mjs corpus`）。
  CI 之发布工作流于铺好语料包之后跑之（见下「CI 语料源」）。
- **测试入口**：`node sutra_lib_tool/scripts/run-tests.mjs`
  （五件 TS 金标准夹具 + 两件 Python 校验：i18n 键集、**分词金标准**；
  CI 之 `ci.yml` 亦跑之）。
  - **分词金标准之夹具为三端共读之一档**
    （`packages/sutra-shared/src/lib/search-golden.json`）——
    JS（`src/lib/search.test.ts`）、Rust（`tests/export_test.rs` 之
    `include_str!`）、Python（`scripts/test_tokenize.py`）皆读之。
    ⚠ **曩者 Python 侧无任何断言**，而其恰为**写索引者** ——
    漂移若发生在写索引侧，读者所见即「检索不出某些词」，
    而另两端之测试皆绿（假绿）。今三端共读一档，改一处则三端报警
    （已实测：故意改坏一例，三端同时失败）。
- 本机若无 pnpm，可用 `sutra_lib_tool/scripts/pnpm.sh`（内含 DSH 运行时之 pnpm）。
- **构建源国内化**（优先国内大厂，皆实测可达）：
  npm/pnpm → npmmirror 阿里（根 `.npmrc`）；
  gradle 发行版 → 腾讯云（`android/gradle/wrapper/gradle-wrapper.properties`，
  改版本时同步改 URL 之版本号）；
  cargo → 阿里云 sparse（根 `.cargo/config.toml`，索引与下载同路）；
  maven → 阿里云（`maven-init.gradle`，管线已注 `-PmavenMirror`）；
  CocoaPods 无大厂国内镜像（本项目 pods 皆本地 `:path` 引用，不取远端
  specs），维持 trunk CDN（IPv6 偶败时 `--no-repo-update` 重试）。
- **shell 脚本中 `$var` 紧接全角标点者，须写 `${var}`** —— bash 在 UTF-8
  locale 下会把全角括号（如 `（`）并入变量名，故 `$checksum（` 报
  「unbound variable」。此坑**已踩四处**
  （`f-droid/build.sh`、`f-droid/publish-snapshot.sh`、
  `sutra_lib_tool/scripts/release-desktop.sh`、
  `keys/desktop/导入证书.sh`），皆已改。
  ⚠ **改后必跑** `python3 sutra_lib_tool/scripts/check-shell-var.py .`
  （**单一真源**）—— 该检查已入发布管线（「Shell 脚本变量引用」）。
- **macOS 代码签名**：DSH 运行时之 node 有 Team ID，rolldown 之原生绑定无签名，
  故须用 Homebrew 之 node（`/opt/homebrew/bin/node`）构建，否则报
  「Cannot find native binding」。

## 模块约定（按需注入）

各子项目自有 AGENTS.md：以 read／write／edit 触及该目录之文件时，
DSH 即自动注入（Claude Code 等具同类层级加载者亦然）；
若仅以 bash 执行命令而未触文件，须自行先读相应之文件。

| 模块 | 文件 | 内容 |
| --- | --- | --- |
| 桌面端 | `sutra-desktop/AGENTS.md` | 版式与色阶、正文渲染／划线／纠错／繁简三钮、分块存储、资源 URL、检索、测试、打包 |
| 移动端 | `sutra-app/AGENTS.md` | 数据访问、配图 URL 替换、分块归组、导出、Android／iOS／鸿蒙打包实测要点 |
| 语料工具链 | `sutra_lib_tool/AGENTS.md` | 产出与路径、繁简关系、专题档布局、交付校验、缺陷修复记录 |
| 公共层 | `packages/sutra-shared/AGENTS.md` | 共用组件与业务逻辑、跨端契约、配置与导读、语料库定位、二进制倒排索引、金标准测试 |
