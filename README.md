# 阅藏经 · AI 大藏经全集阅读

完全公开的中文简体佛学阅读软件：桌面端（macOS / Windows）与移动端（Android / iOS / 鸿蒙）
**两端一体**，内置 CBETA 大藏经全量语料，**完全离线可用** —— 不联网、不上传、不追踪、不收费。

- 语料：CBETA 中華電子佛典協會 整理本（繁体底本逐字未改），简体阅读版由工具链转之
- 规模：**4,849 篇 · 244,860,539 字 · 19,496 卷**，简繁两式俱备
- 检索：本地二进制倒排索引（约 220 万词条，97 MB），全库检索毫秒级
- 许可：代码 MIT；语料依 CBETA 整理本，学习与研究自由引用

![首页](docs/preview-home.jpg)

![阅读](docs/preview-reading.jpg)

---

## 一、功能

| 功能 | 说明 |
|---|---|
| 全量正文 | 经律论注疏与近现代撰述，按 24 部类分置；篇首含题署、藏经编号、册次、卷数 |
| 繁简三钮 | 阅读工具条「简体／繁體／对照」直选，默认简体；对照为简繁双栏并排 |
| 全文检索 | 单字级倒排索引（`index.bin`，magic `YZJI`），长词主导、字段加权 |
| 书架 | 收藏篇目、整批导出 Markdown / 纯文本 |
| 阅读进度 | 滚动记录所读段落；启动默认打开首页，续读经侧栏「已读」入口 |
| 批注摘录 | 选中正文加批注（可附注语）、划线（导出作 `<u>引文</u>`）、纠错（带唯一标识） |
| 分类与专辑 | 三大固定分类（大藏经／禅宗／近代著作）与 15 个专辑，同为一级 |
| 精选导读 | 23 篇手写导读按档号并入相应经典正文末尾（「义理提要」），首页择八篇陈列 |
| 配图与生僻字 | 4,574 幅正文插图、10,793 字 CBETA 生僻字字形图随包内置，不裂图、不显豆腐块 |
| 双主题 | 墨夜 ↔ 素白，正文对比 15.6:1（WCAG AAA） |
| 本地持久 | 书架／进度／批注皆存本地（桌面 `library.json`；移动 Capacitor Preferences） |
| PDF 导出 | 阅读页「导出」按钮：取全文渲染打印版（篇末附版权声明），唤起系统打印面板保存为 PDF |

移动端之别：无「另存为」对话框，导出经系统分享面板；正文块另归组（每 20 块一档）
以避 zip 条目上限；安卓／鸿蒙 WebView 无打印接口，导出回落 Markdown 分享。
详见 `sutra-app/README.md` 与 `sutra-app/AGENTS.md`。

---

## 二、跨端架构

本仓库为 monorepo（pnpm workspace），**两端共用一层**：

```
sutra-desktop/          桌面端 —— Tauri 2 + React 18 + TypeScript + Rust
sutra-app/              移动端 —— Capacitor 7 + React 18 + TypeScript
packages/sutra-shared/  公共层 —— 全局配置、手写导读、设计令牌、共享类型、共用脚本
sutra_lib_tool/         语料处理工具链（CBETA xml-p5 → 统一 JSON → 结构化 Markdown）
                    其 scripts/ 兼含打包工具（build-dist.mjs）与专辑生成器（build-albums.py）
dist/                   打包产物，按平台分目录
```

- **语料同源**：两端皆由 `sutra_lib_tool` 产出的阅读版（`sutra_md_zh`／`sutra_md_tw`，
  不入库，由工具链重新生成）于构建期导入 —— 桌面端为段落化 JSON + 二进制倒排索引
  （Rust 侧解析），移动端同格式而索引解析在 JS 侧。
  **两端检索索引之字节须完全一致**（`packages/sutra-shared/scripts/binary_index.py`）。
- **配置同源**：一级分类、专辑、热门篇目、设计令牌、共享类型皆居公共层，
  改一处两端同变。
- **组件并行**：移动端复用桌面端之 React 组件形制（`Reader`／`Home` 等两端各存一份，
  改一端须改另一端）。
- **语料不入库**：阅读版、专题、资源三者分处仓库根三目录
  （`sutra_md_zh`／`sutra_subject`／`sutra_assets`，见 `.gitignore`）。

### 打包产物

全仓产物汇于 `dist/`，**按最终输出之安装包分类**：

| 目录 | 平台 | 产物 |
| --- | --- | --- |
| `dist/sutra-desktop` | 桌面 | 前端产物（Tauri `frontendDist`，非安装包） |
| `dist/sutra-app` | 移动 | 前端产物（非安装包） |
| `dist/sutra-macos` / `sutra-windows` | 桌面 | 安装包（dmg / msi / exe） |
| `dist/sutra-android` / `sutra-ios` / `sutra-ohos` | 移动 | 安装包（apk / ipa / hap） |

**安装包命名**：`sutra-{平台}-{架构缩写}-jk-v{版本}.{后缀}`（如
`sutra-macos-arm64-jk-v0.1.0.dmg`）；版本取自
`sutra-desktop/src-tauri/tauri.conf.json` 之 `version`（两端同源）。
Android 与鸿蒙恒为 `universal`（纯 WebView 壳，无原生库）。

---

## 三、语料管线

```
CBETA xml-p5 ──sutra_lib_tool──▶ sutra_md_zh/（简 4,849 篇）+ sutra_md_tw/（繁 4,816 篇）
                                      │
                 ┌────────────────────┴────────────────────┐
        build-corpus.py（桌面）               build-corpus.py（移动，import 桌面模块）
                 ▼                                          ▼
   resources/corpus/（段落 JSON + index.bin）     public/corpus/（同式，块归组 g<k>.json）
```

- **繁体为底本原貌**（逐字未改），简体由繁体经繁简转换（唯一对应才转换；歧义字保留繁体）。
- **繁简缺一即构建失败**：`build-corpus.py` 于繁体目录缺失时报错退出。
- **交付前校验**：`python3 sutra_lib_tool/main.py md verify` —— 查简繁两版之
  资源链接（`assets` 符号链接、每一处图片引用）、正文非空、繁简配对；
  `build-corpus.py` 另设零正文与缺图护栏，任一触发即构建失败。
- **生僻字**：对照表（`sutra-desktop/scripts/build-gaiji.py` 扫 XML 档头与语料用字
  生成）字形图缺档者不收 —— 宁显原码位，勿出裂图。

---

## 四、构建

```bash
export PATH="/opt/homebrew/bin:$PATH" HOME="$PWD/.home"
node sutra_lib_tool/scripts/build-dist.mjs list       # 列出全部目标
node sutra_lib_tool/scripts/build-dist.mjs corpus     # 仅刷新两端语料包（各约 16–20 分钟）
node sutra_lib_tool/scripts/build-dist.mjs desktop    # 桌面端前端 → dist/sutra-desktop
node sutra_lib_tool/scripts/build-dist.mjs app        # 移动端前端 → dist/sutra-app

# 出包（产安装包者打包前自动校语料新鲜度，语料缺失即失败）：
node sutra_lib_tool/scripts/build-dist.mjs macos      # macOS 安装包（dmg）→ dist/sutra-macos
node sutra_lib_tool/scripts/build-dist.mjs windows    # Windows 安装包（msi／exe）→ dist/sutra-windows
node sutra_lib_tool/scripts/build-dist.mjs android    # Android 安装包（apk）→ dist/sutra-android
node sutra_lib_tool/scripts/build-dist.mjs ios        # iOS 安装包（ipa）→ dist/sutra-ios
node sutra_lib_tool/scripts/build-dist.mjs ohos       # 鸿蒙安装包（hap）→ dist/sutra-ohos
node sutra_lib_tool/scripts/build-dist.mjs all        # 依序构建全部（本机不可行者跳过并警告）

# 出包后刷新版本发布站（生成 release.json／release.js 与 packages/ 链接）：
node sutra-release/build.mjs
```

- 本机若无 pnpm，可用 `sutra_lib_tool/scripts/pnpm.sh`。
- **出包之平台限制**：macOS／iOS 须于 macOS 机器打包，Windows 须于
  Windows 机器或 CI 中打包（环境不符时脚本跳过并警告，不致失败）。
- **macOS 代码签名**：须用 Homebrew 之 node（`/opt/homebrew/bin/node`）构建。
- Rust 测试：`cd sutra-desktop/src-tauri && cargo test --release`（语料未构建时自动跳过）。
- 移动端打包之实测要点（Android 签名／iOS 部署目标／鸿蒙工具链）见
  `sutra-app/AGENTS.md`。

**CI**（`.github/workflows/`）：桌面端与移动端之发布工作流自仓库 secrets 取签名材料，
缺之即先行失败；语料数据源未定，「Check corpus sources」步缺语料即显式失败。

---

## 五、约定

- 面向读者之文案用中文；经文正文（繁体底本）逐字勿改。
- 不手工编辑生成物（语料包、`albums.ts` 等）—— 改工具链后重新生成。
- 改完须跑一次构建；各模块之细则见各子项目 `AGENTS.md`
  （根 `AGENTS.md` 为跨端契约总目）。
- 变更记于根 `CHANGELOG.md`（发布前必更）。

## 六、许可

- 代码：MIT/ApacheV2
- 佛经：MIT/ApacheV2
- 佛经版权声明: 佛经数千年以来从古印度到中国到全世界, 版权属于释迦牟尼佛, 任何组织和个人不得对佛经声明版权, 如若声明拥有版权则非佛弟子, 在法理和教理上非法. 默认最开放的MIT/ApacheV2版权
- 语料来源：https://github.com/cbeta-org/xml-p5
- 生僻字字形图：CBETA `gaiji-CB`
