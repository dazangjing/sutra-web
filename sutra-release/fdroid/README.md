# 阅藏 · F-Droid 收录

> F-Droid 官方仓库：<https://f-droid.org/>
> 元数据仓库：<https://gitlab.com/fdroid/fdroiddata>
> 状态：快照 `corpus-v1.0.1` 已发布且 SHA-256 已填入 metadata；
> 余待填 `Builds.commit`（须先提交推送上游仓库）后提 GitLab 合并请求
> 本文所据官方文档：<https://f-droid.org/docs/Submitting_to_F-Droid_Quick_Start_Guide/>、
> <https://f-droid.org/docs/Build_Metadata_Reference/>、
> <https://f-droid.org/docs/Inclusion_Policy>、
> <https://f-droid.org/docs/Build_Server_Setup/>

---

## 〇、结论先行

**阅藏可入 F-Droid**，但**须自建**（非商店上传）—— F-Droid 自源码构建并审核。

| 条件 | 状态 | 依据 |
| --- | --- | --- |
| 应用本体为 FLOSS | ✅ | 代码与「阅藏经 Markdown 格式」双许可（MIT OR Apache-2.0） |
| 依赖全为 FLOSS | ✅ | 仅 AndroidX／AGP／Kotlin／Cordova／Capacitor／JUnit，无专有库 |
| 无 GMS／Firebase | ✅ | **已移除** `com.google.gms:google-services`（收录政策明文排斥） |
| 构建工具为 FOSS | ✅ | Node.js／pnpm／Gradle 皆开源 |
| APK 体积 | ✅ | 官方仓库现存最大 **1494.8 MB**（实测 `repo/index.xml`），阅藏 771 MB 在先例之内 |
| 语料版权 | ⚠ | 类别 A 为 CC BY-NC-SA 4.0（可再分发）；**类别 B 四部共 102 篇须另附授权说明** |
| 语料来源 | ⚠ | **须在构建时下载已校验之语料快照**（语料不入源码仓库） |

**关键先例**：F-Droid 官方仓库之 **LibreBible** 乃「GPL 应用 ＋ 外取之圣经数据库」之同构设计
（其 metadata 以 `scanignore` 排除 `app/src/main/assets/database/database_repo`），
阅藏之「GPL/MIT 应用 ＋ 外取之语料快照」与之完全同构。

---

## 一、为什么必须自建

F-Droid **不是商店**，是「自源码构建 + 人工审核」的仓库：

1. 你提交的不是安装包，是**元数据**（`metadata/com.yuezangjing.app.yml`）；
2. F-Droid 的构建机（Debian 虚拟机）**自行 clone 你的源码、装依赖、跑构建**；
3. 产物由 **F-Droid 用自己的密钥签名**（你的签名密钥与 F-Droid 无关）；
4. 审核员人工检查合规性。

故有三条硬约束与本项目直接相关：

### 1.1 依赖与构建工具不得专有

收录政策原文：

> The app should only have FOSS dependencies. **Firebase and GMS are some notable
> examples of non-FOSS libs that are not accepted.** If the app can work (in some
> capacity) without these, please create a flavor/version without them.
> The build tools should also be FOSS.

⚠ **本项目原带 `com.google.gms:google-services:4.4.2`**（Capacitor 模板所留，
为推送而设）。**已移除** —— 阅藏不用推送（建议与纠错皆经 GitHub Issue 提交），
且 F-Droid 明文排斥 GMS。

### 1.2 构建超时默认 7200 秒（可调）

`Build_Metadata_Reference` 之 `Builds.timeout`：

> Time limit for this build (in seconds). After time is up, buildserver VM is
> forcefully terminated. The default is 7200 (2 hours); **0 means no limit.**

本项目已在 metadata 中放宽至 **14400 秒（4 小时）** —— 语料快照之下载与解包
（逾 1.5 GB）＋ Gradle 构建需时甚巨。

### 1.3 源码树中不得有二进制

F-Droid 会扫描源码树，发现二进制文件即报错（`scandelete` 可删、`scanignore` 可略）。
故语料快照**不入源码仓库**，而在构建时下载。

---

## 二、语料之取得 —— 本方案的核心

### 2.1 为何不重建语料

F-Droid 构建机是纯净的 Debian 虚拟机。**重建语料需 3.2 GB 之 xml-p5 源码
＋ 16–20 分钟之转换**，而：

- xml-p5 仓库（<https://github.com/cbeta-org/xml-p5>）**无 release 资产**
  （实测 `api.github.com/repos/cbeta-org/xml-p5/releases` 返回空），
  只能 `git clone` 3.2 GB —— 构建机磁盘与带宽皆为共享资源，不宜；
- 转换脚本之依赖（本机之 `config.json` 指向绝对路径 `/Users/jk/...`）不适用于构建机。

### 2.2 所采之法：已校验之语料快照

**与本项目 CI 同源**（`sutra-release/download-corpus-snapshot.sh` 亦取此式；
构建机无 `gh`，故 `build.sh` 以 `curl` 直取，校验逻辑一致）：

```
GitHub Release（公开）之 sutra-md.zip（单个 zip）
        ↓ 下载
   校验整包 SHA-256（取自 GitHub 资产之 digest 字段，并与随附
   sutra-md.zip.sha256 比对；固定于构建命令内 → 构建可复现）
        ↓ 解包
移动端语料包（sutra-app/public/corpus）
```

> 快照**仅含移动端**语料包 —— F-Droid 只构建 Android。旧之分卷 tar.gz
> 格式已废弃（zip 后约 720 MB，在 GitHub 单资产 2 GB 上限内）。

> ⚠ **快照之 release 须为「已发布且公开」者** —— 构建机**无 GitHub 令牌**
> （`gh` CLI 亦无），故不能用 `gh release download`，只能直取公开 URL。
> 快照 `corpus-v1.0.1` **已发布**（2026-12-06，公开且非 draft）；
> 重建快照则须重发 —— 须以 `publish-snapshot.sh`（或 CI）发布为**公开且
> 非 draft** 者，否则 F-Droid 构建取不到语料。

### 2.3 构建机之环境差异

| 项 | F-Droid 构建机 | 本脚本之应对 |
| --- | --- | --- |
| Node.js | **无** | 自 nodejs.org 取官方二进制（Node 20 LTS） |
| pnpm | **无** | 经 corepack 启用，回落 `npm i -g pnpm` |
| `gh` CLI／令牌 | **无** | 改用 `curl` 直取公开 Release 资产 |
| Gradle | 有（`gradle-fdroid`） | 用之，不用仓库之 wrapper |
| 源码目录 | `/build/<appid>/` | 脚本自 `BASH_SOURCE` 推仓库根，不依赖当前目录 |

---

## 三、提交之步骤

### 3.1 备妥语料快照（公开 release）

```bash
# ① 造快照（体积逾 2 GB，故分卷；分卷之制作见 CI 之既有流程）
#    产物：sutra-<tag>.part-aa / .part-ab / … 与 sutra-<tag>.sha256
# ② 发为**公开且非 draft**之 release（构建机取不到 draft）
gh release create corpus-v1.0.0 --repo dazangjing/sutra-web \
  --title "语料快照 v1.0.0" --notes "阅藏之语料快照（含简繁两式与倒排索引）" \
  sutra-corpus-v1.0.0.part-* sutra-corpus-v1.0.0.sha256
```

### 3.2 填实 metadata 之三个占位

编辑 `sutra-release/fdroid/metadata/com.yuezangjing.app.yml`：

| 字段 | 现值 | 须改为 |
| --- | --- | --- |
| `Builds[0].commit` | 全零 | **完整之 commit 哈希**（官方明文：「Don't use branch name or tag name. The full commit hash should be used」） |
| `SUTRA_FDROID_CORPUS_TAG` | `corpus-v1.0.0` | 实际之快照 tag |
| `SUTRA_FDROID_CORPUS_SHA256` | 全零 | 快照整包之 SHA-256（`sha256sum sutra-<tag>.tar.gz`） |

### 3.3 提合并请求

```bash
git clone https://gitlab.com/fdroid/fdroiddata.git
cd fdroiddata
mkdir -p metadata
cp /path/to/com.yuezangjing.app.yml metadata/
git add metadata/com.yuezangjing.app.yml
git commit -m "Add 阅藏 (Yuezang) - offline Buddhist Canon reader"
git push origin HEAD
```

然后开合并请求：<https://gitlab.com/fdroid/fdroiddata/-/merge_requests/new>

### 3.4 审核员必问之事（预先备好）

| 事项 | 答复 |
| --- | --- |
| 语料之授权？ | **全库适用 CBETA 之 CC BY-NC-SA 4.0**；类别 B 四部（印顺 42／吕澂 7／太虚 21／演培 32，共 102 篇）不适用 CC 条款，已于 v1.0.1 整体移除（不收录、不分发）—— 见 <https://yuezangjing.com/copyright.html> |
| APK 如此之大（771 MB）？ | 内置全量大藏经（4,747 篇 / 232,743,071 字），离线可用；官方仓库现存最大 1494.8 MB |
| 语料如何取得？ | 构建时自公开 Release 取已校验之快照（整包 SHA-256 固定于 metadata，故可复现） |
| 有无追踪？ | 无任何第三方 SDK；唯二对外请求为「检查更新」之 GitHub API 只读调用，与「提交建议」之浏览器跳转（用户自行提交） |
| 内容分级？ | 纯历史文献数字化；不提供算命、占卜、开光、募捐、代祈等服务 |

---

## 四、本目录之文件

| 文件 | 作用 |
| --- | --- |
| `build.sh` | F-Droid 构建机所执行之脚本（取 Node → 取 pnpm → 装依赖 → 取语料快照 → 构建 APK） |
| `metadata/com.yuezangjing.app.yml` | 提交至 fdroiddata 之元数据 |
| `README.md` | 本文 |

应用内之文案与截图另置于 `fastlane/metadata/android/`（en-US 与 zh-CN 各一），
F-Droid 会自源码仓库之 `fastlane/` 目录读取（官方《Quick Start Guide》所述
「Upstream metadata」机制），故更新应用文案时**须同步更新该目录**。

---

## 五、本地演练

```bash
# 校验构建脚本之语法
bash -n sutra-release/fdroid/build.sh

# 实测语料取得（须先备公开之快照 release）
SUTRA_FDROID_CORPUS_TAG=corpus-v1.0.0 \
SUTRA_FDROID_CORPUS_REPO=dazangjing/sutra-web \
SUTRA_FDROID_CORPUS_SHA256=<实值> \
bash sutra-release/fdroid/build.sh
```

> ⚠ 本地无 `gradle-fdroid`（F-Droid 之 Gradle 封装），故最后一步之
> Gradle 调用须改用仓库之 wrapper（`./gradlew`）。脚本内已按
> `gradle-fdroid` → `./gradlew` 之序回落。
>
> ⚠ 本机 Maven Central 不可达（TLS 握手被断），须加镜像：
> ```
> SUTRA_FDROID_MAVEN_MIRROR=https://maven.aliyun.com/repository/public
> ```
> F-Droid 构建机在境外，可直连官方源，故此变数缺省为空。

### 实测记录（2026-12）

- **移除 GMS 后 Android 工程构建成功** —— `./gradlew assembleRelease`
  → `BUILD SUCCESSFUL`，产出 `app-release-unsigned.apk`，
  且 APK 内 **GMS／Firebase 痕迹为 0**。
- **语料取得环节端到端演练通过**（以 mock 服之）—— 三重哈希校验
  （各卷 `digest`、整包 SHA-256、release 之 `sha256` 档）皆过；
  负例（整包哈希不符、分卷不连续）皆**正确拒绝**。
- **实测中抓到并已修之 bug** —— bash 在 UTF-8 locale 下会把
  `$var（` 之全角括号并入变量名，故 `$checksum（` 报
  「unbound variable」；全文 5 处同类隐患皆改为 `${var}`。
