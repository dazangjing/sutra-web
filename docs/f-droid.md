# 阅藏 · F-Droid 收录说明

> F-Droid 官方仓库：<https://f-droid.org/>
> 元数据仓库：<https://gitlab.com/fdroid/fdroiddata>
> 收录方式：**自源码构建**（非商店上传）
> 状态：材料已备；快照 `corpus-v1.0.1` **已发布**（SHA-256 已填入 metadata）；
> 余待填 `Builds.commit`（须先提交推送上游仓库）后提 GitLab 合并请求

---

## 〇、结论先行

**阅藏可入 F-Droid。** 六项硬条件逐一核实：

| 条件 | 状态 | 依据 |
| --- | --- | --- |
| 应用本体为 FLOSS | ✅ | 代码与「阅藏经 Markdown 格式」双许可（MIT OR Apache-2.0） |
| 依赖全为 FLOSS | ✅ | 仅 AndroidX／AGP／Kotlin／Cordova／Capacitor／JUnit |
| 无 GMS／Firebase | ✅ | **已移除** `com.google.gms:google-services`（见下） |
| 构建工具为 FOSS | ✅ | Node.js／pnpm／Gradle 皆开源 |
| APK 体积 | ✅ | 官方仓库现存最大 **1494.8 MB**（实测 2026-12），阅藏 764.5 MB 在先例之内 |
| 语料版权 | ✅ | **全库（无一例外）适用 CC BY-NC-SA 4.0** |

**关键先例** —— F-Droid 官方仓库之 **LibreBible** 是「GPL 应用 ＋ 外取之圣经数据库」
的同构设计（其 metadata 以 `scanignore` 排除 `app/src/main/assets/database/database_repo`）。
阅藏的「MIT 应用 ＋ 外取之语料快照」与之同构，**先例已证其可行**。

---

## 一、F-Droid 与商店之别

F-Droid 不是应用商店，是「**自源码构建 + 人工审核**」的仓库：

1. 提交的不是安装包，是**元数据**（`metadata/com.yuezangjing.read.yml`）；
2. F-Droid 的构建机（**纯净的 Debian 虚拟机**）自行 clone 源码、装依赖、跑构建；
3. 产物由 **F-Droid 用自己的密钥签名**（与阅藏的签名密钥无关）；
4. 审核员人工检查合规性。

由此而来三条硬约束，本项目皆已处理：

### 1.1 依赖与构建工具不得专有

收录政策原文：

> The app should only have FOSS dependencies. **Firebase and GMS are some notable
> examples of non-FOSS libs that are not accepted.** If the app can work (in some
> capacity) without these, please create a flavor/version without them.
> The build tools should also be FOSS.

⚠ **本项目原本带 `com.google.gms:google-services:4.4.2`** —— Capacitor 模板所留，
为推送功能而设。**已移除**：

- 阅藏**不用推送**（建议与纠错皆经 GitHub Issue 提交）；
- 且 F-Droid 明文排斥 GMS。

移除处：`sutra-app/android/build.gradle`（classpath）与
`sutra-app/android/app/build.gradle`（条件 apply 块）。

### 1.2 构建超时

`Builds.timeout` 之默认值 **7200 秒**（2 小时），超时则构建机 VM 被强制终止。
本项目已在 metadata 中放宽至 **14400 秒**（4 小时）—— 语料快照逾 1.5 GB，
其下载与解包 ＋ Gradle 构建需时甚巨。

### 1.3 源码树中不得有二进制

F-Droid 扫描源码树，发现二进制文件即报错。故**语料快照不入源码仓库**，
而在构建时下载（见第三节）。

---

## 二、体积：不是问题

实测 F-Droid 官方仓库（`https://f-droid.org/repo/index.xml`，15,886 个 APK）：

| 指标 | 数值 |
| --- | --- |
| 最大 | **1494.8 MB** |
| 逾 700 MB | 3 个 |
| 逾 400 MB | 9 个 |
| 逾 300 MB | 22 个 |
| 逾 200 MB | 51 个 |
| 逾 150 MB | 151 个 |
| 逾 100 MB | 435 个 |
| **中位** | **9.2 MB** |

故 **764.5 MB 之 APK 在先例之内**，无虞。

> ⚠ 与 Google Play 不同：Play 之单包上限为 150 MB，阅藏之 APK **逾之**
> （须改用 Play Asset Delivery 或出精简版）。F-Droid **无此限制**。

---

## 三、语料之取得 —— 本方案的核心

### 3.1 为何不重建语料

F-Droid 构建机是纯净 Debian 虚拟机。**重建语料需 3.2 GB 之 xml-p5 源码
＋ 16–20 分钟之转换**，而：

- xml-p5 仓库（<https://github.com/cbeta-org/xml-p5>）**无 release 资产**
  （实测 GitHub API 返回空），只能 `git clone` 3.2 GB —— 构建机磁盘与带宽
  皆为共享资源，不宜；
- 转换脚本依赖本机绝对路径（`config.json` 之 `src` 指向 `/Users/jk/...`），
  不适用于构建机。

### 3.2 所采之法：已校验之语料快照

**单个 zip 资产**，名为 **`sutra-md.zip`**，发布于**公开且非 draft** 之
Release `corpus-v<版本>`（**版本号与应用之 release 版本相同** ——
应用 v1.0.1 → 快照 `corpus-v1.0.1`）：

```
GitHub Release（公开）之 sutra-md.zip
        ↓ 下载
   校验 SHA-256（取自 GitHub 资产之 digest 字段）
        ↓
   校验整包 SHA-256（固定于 metadata → 构建可复现）
        ↓ 解包
移动端语料包（sutra-app/public/corpus/）
```

> **为何是单个 zip 而非分卷** —— 语料包 zip 后为 **720 MB**，
> 在 GitHub 单资产 2 GB 上限之内，故无须分卷（分卷反增复杂度）。
> 快照内含**移动端**语料包即可 —— F-Droid 只构建 Android。
>
> **实测**（2026-12）：720 MB 之 zip 上传与校验皆通。

> **实测**（2026-12，本机以 mock 服务端到端演练 `build.sh` 之取得环节）：
>
> | 用例 | 结果 |
> | --- | --- |
> | 各卷 SHA-256 与 `digest` 字段相符 | ✅ 通过 |
> | 归并后整包 SHA-256 与 metadata 所记相符 | ✅ 通过 |
> | 与 release 之 `sha256` 档相符 | ✅ 通过 |
> | 解包后两端语料包俱在（护栏） | ✅ 通过 |
> | **负例**：整包哈希不符 | ✅ **拒绝**（报出版本库所记与实得二者） |
> | **负例**：分卷不连续（首卷非 `aa`） | ✅ **拒绝**（报出缺失之 `part-aa`） |
>
> 又以真实之公开资产（562 MB）验之，下载后 SHA-256 与 GitHub `digest`
> 字段**逐字节相符**。

### 3.3 构建机之环境差异

| 项 | F-Droid 构建机 | 本脚本之应对 |
| --- | --- | --- |
| Node.js | **无** | 自 nodejs.org 取官方二进制（Node 20 LTS） |
| pnpm | **无** | 经 corepack 启用，回落 `npm i -g pnpm` |
| `gh` CLI／令牌 | **无** | 改用 `curl` 直取公开 Release 资产 |
| Gradle | 有（`gradle-fdroid`） | 用之；本地演练时回落仓库之 `gradlew` |
| 源码目录 | `/build/<appid>/` | 脚本自 `BASH_SOURCE` 推仓库根，不依赖当前目录 |

> ⚠ **快照之 release 须为「已发布且公开」者** —— 构建机**无 GitHub 令牌**，
> draft 或私有者取不到。快照 `corpus-v1.0.1` **已发布**（2026-12-06，
> 公开且非 draft，资产 `sutra-md.zip` 754,851,030 字节 ＋
> `sutra-md.zip.sha256`，整包 SHA-256 `a0a88f0c…`）；旧 `corpus-v0.2.0`
> 之旧分卷格式之 draft release **已删除**（2026-12-06）——
> 其所含为**授权净化之前**之旧语料，留之徒增混淆。
> 重建快照则须重发，并以 `publish-snapshot.sh`
> （令牌须有 Contents: Read and write）或 CI（push tag `corpus-v*` 触发）
> 发布为公开且非 draft 者。

---

## 四、提交之步骤

### 4.1 备妥公开之语料快照

快照**已制成**（`dist/corpus-snapshot/sutra-md.zip`）。发布用：

```bash
# 令牌须有「仓库权限 → Contents → Read and write」
SUTRA_FDROID_TOKEN=<PAT> bash ../yuezang-site/fdroid/publish-snapshot.sh
```

该脚本会：建 release `corpus-v1.0.1`（**公开且非 draft**）→
上传 `sutra-md.zip` 与 `sutra-md.zip.sha256` → 复核。

> ⚠ **令牌之权限** —— GitHub 官方文档明定：「Create a release」与
> 「Upload a release asset」皆须 **Contents: Read and write**
> （<https://docs.github.com/en/rest/releases/releases>）。
> **随包分发之公开令牌（`keys/github-issue-public-token.txt`）无此权限** ——
> 实测 403 `Resource not accessible by personal access token`
> （创建 release、上传资产、触发 workflow、创建仓库，四者皆 403；
> 而读仓库／读 release／读写 Issues 皆 200）。
> ⚠ **不可给该令牌授 Contents 写权限** —— 其嵌于安装包中随包分发，
> 读者解包即可提取。故另备**发布专用**之令牌
> `keys/github-release-token.txt`（**不随应用分发**，仅本机发布时
> 经环境变量 `SUTRA_FDROID_TOKEN` 用之）。
>
> **另法**：`.github/workflows/publish-corpus-snapshot.yml` 可由 CI 自动
> 重建并发布 —— **以 push tag `corpus-v*` 触发**（因令牌无 Actions
> dispatch 权限，push tag 则可）。CI 自 CBETA xml-p5 重建语料
> （约 2–3 小时）。

### 4.2 填实 metadata 之三个占位

编辑 `../yuezang-site/fdroid/metadata/com.yuezangjing.read.yml`：

| 字段 | 现值 | 状态 |
| --- | --- | --- |
| `Builds[0].commit` | 全零 | **须填完整之 commit 哈希**（官方明文：「Don't use branch name or tag name. The full commit hash should be used」） |
| `SUTRA_FDROID_CORPUS_TAG` | `corpus-v1.0.1` | ✅ 已填 |
| `SUTRA_FDROID_CORPUS_ASSET` | `sutra-md.zip` | ✅ 已填 |
| `SUTRA_FDROID_CORPUS_SHA256` | `a0a88f0c74cb684b72454bf51a4c37b1338e05b8d6818328862a329f2ce75903` | ✅ 已填（**快照重打则须更新**） |

**快照之现值**（2026-12 于本机构成）：

| 项 | 值 |
| --- | --- |
| 文件 | `dist/corpus-snapshot/sutra-md.zip` |
| 体积 | 754,851,030 字节（720 MB） |
| SHA-256 | `a0a88f0c74cb684b72454bf51a4c37b1338e05b8d6818328862a329f2ce75903` |
| 内容 | `sutra-app/public/corpus/`（移动端语料包） |
| 语料规模 | 4,747 篇 / 232,743,071 字 / 源指纹 `e28613d262b1cb6c7decfd32e7fde73a` |
| 备用 | ~~`sutra-md-both.zip`~~（旧包已销毁 —— 授权不确定之内容不留存） |

⚠ **此表记「已发布之快照」之实况**（体积／SHA-256／源指纹三者相扣，
皆指 `corpus-v1.0.1` 那一版语料源）—— 故其篇数作 **4,747**，
与今之 **4,745** 不同。

⚠ **语料已更正，快照须重出** —— 曩者语料目录中混有工具链之说明档
（`README.md`／`CHANGELOG.md`），构建时一并并入篇目集，故**虚增二篇**；
今构建期排除之（`build-corpus.py` 之 `iter_corpus_md`），
真值为 **4,745 篇**。故下次发布语料快照时：
① 重出（`../yuezang-site/fdroid/publish-snapshot.sh --version <版本>`）；
② 更新此表之体积／SHA-256／源指纹；
③ 同步 `metadata/com.yuezangjing.read.yml` 之
`SUTRA_FDROID_CORPUS_SHA256` 与 `SUTRA_FDROID_CORPUS_TAG`；
④ 同步各发布工作流之 `CORPUS_RELEASE_TAG`。

### 4.3 提合并请求

```bash
git clone https://gitlab.com/fdroid/fdroiddata.git
cd fdroiddata
mkdir -p metadata
cp /path/to/com.yuezangjing.read.yml metadata/
git add metadata/com.yuezangjing.read.yml
git commit -m "Add 阅藏 (Yuezang) — offline Buddhist Canon reader"
git push origin HEAD
```

然后开合并请求：<https://gitlab.com/fdroid/fdroiddata/-/merge_requests/new>

### 4.4 审核员必问之事（预先备好）

| 事项 | 答复 |
| --- | --- |
| 语料之授权？ | **全库适用 CBETA 之 CC BY-NC-SA 4.0，无一例外** —— 见 <https://www.yuezangjing.com/copyright.html> |
| APK 如此之大（764.5 MB）？ | 内置全量大藏经（4,745 篇 / 232,743,071 字），离线可用；官方仓库现存最大 1494.8 MB |
| 语料如何取得？ | 构建时自公开 Release 取已校验之快照（整包 SHA-256 固定于 metadata，故可复现） |
| 有无追踪？ | 无任何第三方 SDK；唯二对外请求为「检查更新」之 GitHub API 只读调用，与「提交建议」之浏览器跳转（用户自行提交） |
| 内容分级？ | 纯历史文献数字化；不提供算命、占卜、开光、募捐、代祈等服务 |

---

## 五、材料清单

| 位置 | 内容 |
| --- | --- |
| `../yuezang-site/fdroid/build.sh` | 构建机所执行之脚本（取 Node → 取 pnpm → 装依赖 → 取语料快照 → 构建 APK） |
| `../yuezang-site/fdroid/metadata/com.yuezangjing.read.yml` | 提交至 fdroiddata 之元数据 |
| `../yuezang-site/fdroid/README.md` | 提交者须知（本文之操作向版本） |
| `fastlane/metadata/android/en-US/` | 英文之应用标题、短描述、长描述、图标、三张手机截图、变更日志 |
| `fastlane/metadata/android/zh-CN/` | 简体中文之同上 |

**上游 metadata 机制** —— F-Droid 会自源码仓库之 `fastlane/` 目录读取
（官方《Quick Start Guide》之「Upstream metadata」段）。
故**更新应用文案或截图时，须同步更新 `fastlane/metadata/android/`**。

---

## 六、管线校验

`scripts/publish.py` 之校验阶段含「**F-Droid 收录材料**」一项，检查：

- 元数据档、构建脚本、上游 metadata（含图标与手机截图）俱在；
- 英文 `short_description` **≤ 80 字符且无尾点**（Fastlane 之规范）；
- 至少一张手机截图；
- 快照 SHA-256 与 commit 哈希若仍为占位，**则提醒**（不阻断 —— 快照未发，
  其哈希无处可填）。

---

## 七、参考文献

- 快速指南 —— <https://f-droid.org/docs/Submitting_to_F-Droid_Quick_Start_Guide/>
- 收录政策 —— <https://f-droid.org/docs/Inclusion_Policy>
- 元数据字段参考 —— <https://f-droid.org/docs/Build_Metadata_Reference/>
- 构建服务器 —— <https://f-droid.org/docs/Build_Server_Setup/>
- 官方仓库体积实测 —— <https://f-droid.org/repo/index.xml>
- 开发者 FAQ —— <https://f-droid.org/docs/FAQ_-_App_Developers/>
