# 阅藏 · 发布手册 —— 应用 meta · 平台 · 发布者 · 命令与管线

> 本文档为**视图**，诸项之**单一真源**另有在：
> 平台登记表与资质闸门 → `sutra_lib_tool/sutra/release/platforms.py`；
> 发布者主体档案 → `docs/publisher.json`；
> 应用版本 → `sutra-desktop/src-tauri/tauri.conf.json`（两端同源）；
> 商店文案 → `sutra_lib_tool/sutra/release/data/listing.<locale>.json`。
> 改上述诸档即本文所述之实；本文随真源更新。
>
> 分级语义：**必选（required）＝现阶段可发表**之平台；**可选（optional）＝
> 不满足发表条件**（资质／工程／账号所限）者 —— 管线为之备齐材料，本轮不上架。
>
> **现况**：**v1.0.3**（当前版本，取仓库根之 `version` 文件）——
> GitHub Releases（apk／ipa／dmg／.app.zip／exe）与发布站实发；
> 人工渠道材料备齐于 `dist/publish/`。
> ⚠ **版本号一处定** —— 本文所记之版本随 `version` 文件而变，
> 改版后须复跑 `node sutra_lib_tool/scripts/version.mjs --set <版本>`
> （各同步之处一并改写），勿手改本文之版本号。

---

## 一、应用 meta 信息

| 项 | 值 | 出处（真源） |
| --- | --- | --- |
| 应用名 | **阅藏**（zh-CN）／ **Yuezang**（en） | `listing.zh-CN.json`／`listing.en.json` 之 `app_name` |
| 副标题 | 遍阅大藏 · 云水禅心 · 永久免费 | `listing.*.json` 之 `subtitle` |
| 版本 | **1.0.3** | `tauri.conf.json` 之 `version`（**单一真源**；安卓 `versionName`、iOS `MARKETING_VERSION`、鸿蒙 `versionName` 皆与之同步，`release.mjs` 自动改写） |
| 构建计数 | Android `versionCode` = **3**；iOS `CURRENT_PROJECT_VERSION` = **3**；鸿蒙 `versionCode` = **3** | `build.gradle`／`project.pbxproj`／`app.json5` —— **只增不减**（商店据其判新旧；`release.mjs` 每次发版自动 +1），与 semver 无关 |
| 桌面端包名 | `com.yuezangjing.desktop` | `tauri.conf.json` 之 `identifier` |
| 安卓包名 | `com.yuezangjing.read` | `build.gradle` 之 `applicationId` |
| iOS 包名 | `com.yuezangjing.read` | `project.pbxproj` 之 `PRODUCT_BUNDLE_IDENTIFIER` |
| 鸿蒙包名 | `com.yuezangjing.read` | `sutra-app/ohos/AppScope/app.json5` 之 `bundleName` |
| 分类 | 图书 | `listing.*.json` 之 `category` |
| 内容 | CBETA 中華電子佛典協會整理本；简 4,745 ＋ 繁 4,733 ＝ **9,478 篇**；18,161 卷；27 部类；完全离线；简繁一键切换 | 语料库（`md verify` 校验） |
| 许可 | 代码 **MIT OR Apache-2.0**（择一）；语料 **CC BY-NC-SA 4.0**（全库无例外 —— 类别 B 已整体移除） | 根 `LICENSE`、两版语料 `LICENSE` |
| 官网 | <https://www.yuezangjing.com/> | `CNAME`（GitHub Pages） |
| 素材 | 图标与截图：`fastlane/metadata/android/`（en-US／zh-CN）；F-Droid 元数据：`f-droid/metadata/com.yuezangjing.read.yml`；上架文案：`dist/publish/<平台>/listing.{zh-CN,en}.md` | 管线 `bundle`／`listing` 阶段产出 |

**版本字段九处**（管线 `preflight`「版本一致」所查，不符即阻断）：
`tauri.conf.json`、`sutra-desktop/package.json`、`sutra-app/package.json`、
安卓 `build.gradle`、鸿蒙 `app.json5`、iOS `project.pbxproj`、
根 `package.json`、共享层 `packages/sutra-shared/package.json`、
**发布站首页 `../yuezang-site/index.html`**。
单一真源为**仓库根之 `version` 文件**（`tauri.conf.json` 之 `version` 亦为
同步之处）；`release.mjs` 版本同步自动改写
安卓 `build.gradle`、鸿蒙 `app.json5`、iOS `project.pbxproj` 与移动端
`package.json`，并自动 +1 构建计数（安卓 `versionCode`／鸿蒙 `versionCode`／
iOS `CURRENT_PROJECT_VERSION` —— 只增不减）。

---

## 二、平台信息

### 2.1 当前版本可发表之平台（tier = required，7 个）

| 平台 | 渠道 | 产物 | 商店／入口 | 现状 |
| --- | --- | --- | --- | --- |
| `github` —— GitHub Releases | **自动**（管线实发） | dmg／apk／ipa／.app.zip／exe（Windows 由云端 CI 出 NSIS） | <https://github.com/dazangjing/sutra-web/releases> | `release.mjs` 全流程自动化；**v1.0.3 已发**（五件资产） |
| `site` —— 发布站 www.yuezangjing.com | **自动**（管线实发） | — | <https://www.yuezangjing.com/> | 发版时自动同步（独立仓库 `yuezang-site` 之 `sync-release.mjs`；`release.mjs` 第 7 步）。⚠ CI 内跳过（无该仓库写权限）；⚠ 线上托管於腾讯云 COS，同步后须跑 `yuezang-site/deploy-cos.sh --clean` |
| `f-droid` —— F-Droid | 人工（材料已备） | apk（F-Droid 自源码构建） | <https://f-droid.org/> | 材料居 `f-droid/`；向 fdroiddata 提 PR 即收录 |
| `apk-archive` —— 第三方 APK 站（APKPure／Uptodown／Aptoide） | 人工（材料已备） | apk | <https://apkpure.com/group/com.yuezangjing.read> 等 | 照 `dist/publish/apk-archive/UPLOAD.md` 提交 |
| `google-play` —— Google Play | 人工（材料已备） | **aab**（`--aab` 出） | [Play Console](https://play.google.com/console) | 待开发者账号（$25）；**体积须先解**（apk 723 MB 逾 Play 单包 150 MB 上限 —— 须 Play Asset Delivery 或精简版，产品决策） |
| `app-store` —— App Store（海外区） | 人工（材料已备） | ipa | [App Store Connect](https://developer.apple.com/app-store/) | 待开发者账号（$99／年）；须以正式证书重签（CI 所出 ipa 未签名） |
| `huawei-global` —— 华为应用市场（**海外版**，不含中国大陆） | 人工（材料已备） | apk | <https://appgallery.huawei.com/>（搜「阅藏」） | 与大陆区为两套体系（[AGC 海外](https://developer.huawei.com/consumer/en/agconnect/)）；**无中国大陆之资质门槛**（APP 备案／宗教审核／软著皆为大陆区所要求） |

### 2.2 不满足发表条件之平台（tier = optional，5 个）

| 平台 | 产物 | 阻塞之因 |
| --- | --- | --- |
| `app-store-cn` —— App Store（中国大陆区） | ipa | **【个人主体不可】**《互联网宗教信息服务许可证》＋NPPA 许可＋ICP 备案 —— 皆须境内法人／非法人组织申请（《互联网宗教信息服务管理办法》第六条） |
| `huawei` —— 华为应用市场 AppGallery（**中国大陆区**，含鸿蒙） | .app | **【个人主体不可】**APP 备案＋宗教主管部门审核同意文件；商店要求企业开发者账号（[AGC 中国](https://developer.huawei.com/consumer/cn/agconnect/)） |
| `cn-android-stores` —— 国内安卓商店（小米／OPPO／vivo／应用宝／360） | apk | **【个人主体不可】**同上；商店要求企业开发者账号 |
| `mac-app-store` —— Mac App Store | pkg | **工程**：Tauri 应用须沙箱化重出 `.pkg`（本工程暂不产出） |
| `microsoft` —— Microsoft Store | msix | **工程**：现产物为 NSIS exe，须改出 MSIX |

可选平台并非弃置 —— 管线为之备齐 `manifest.json`、`UPLOAD.md` 与上架文案，
资质或工程一旦具备，登记于 `docs/publish-gates.json`（外部资质）即可转必选。

---

## 三、发布者 meta 信息

单一真源：`docs/publisher.json`（管线 `preflight`「发布方档案」校验，缺项即阻断；
`UPLOAD.md` 之「发布方信息」段亦读取之）。

| 字段 | 值 |
| --- | --- |
| 开发者名称（商店所显） | 阅藏 |
| 法定名称 | Shijinkui |
| 主体类型 | **个人（individual）** —— 无邓白氏编码（`duns: null`） |
| 法定地址 | 浙江省杭州市翠苑街道 |
| 联系电话 | +8618806718330 |
| 电子邮箱 | yuezangjing@163.com |

**主体资格之影响**（决定各渠道可发性）：

- ✅ 可发 —— Google Play（个人账号，无须邓白氏编码）、App Store 海外区
  （Individual 账号）、GitHub Releases／发布站／第三方 APK 站（不审主体）；
- ⚠️ 须自建 —— F-Droid（非商店，自源码构建并审核；许可与版权证明须齐备）；
- ❌ 不可发 —— App Store 中国区／华为／国内安卓商店：宗教与网络出版许可
  **个人主体不得申请**（非「资质未齐」而是「主体不能申请」）。

若日后改为组织主体：须补 `duns` 与组织之法定名称、地址、电话、官网，
并重办 ICP／软著／宗教与网络出版许可 —— 大陆渠道之闸门即由「资质未取得」
变为「资质可申请」。

---

## 四、平台之 publish 命令与管线

### 4.1 逐平台命令一览

| 平台 | 命令／操作 | 说明 |
| --- | --- | --- |
| `github` | `python3 sutra_lib_tool/scripts/publish.py <版本> --platforms github` | 实发：内部调用 `release.mjs`（版本同步 → 推 tag → 云端出 Windows → 上传 → 定稿 → 重部署发布站）；幂等，可重跑 |
| `site` | 随 `github` 自动触发；或 `node ../yuezang-site/sync-release.mjs` | 发布站同步（独立仓库 `yuezang-site`） |
| `f-droid` | 备料后向 [fdroiddata](https://gitlab.com/fdroid/fdroiddata) 提 PR | 元数据 `f-droid/metadata/com.yuezangjing.read.yml`；构建脚本 `f-droid/build.sh`；语料快照 tag 须为 `corpus-v<版本>` 且**公开非 draft** |
| `apk-archive` | 照 `dist/publish/apk-archive/UPLOAD.md` 逐站提交 | 人工；apk 即 GitHub 同件 |
| `huawei-global` | `python3 sutra_lib_tool/scripts/publish.py <版本> --platforms huawei-global` → AGC 海外站上传 apk | 人工；搜「阅藏」即见；**不含中国大陆区** |
| `google-play` | `python3 sutra_lib_tool/scripts/publish.py <版本> --platforms google-play --aab` → Play Console 上传 aab | 待账号；体积闸门未解前不可传 |
| `app-store` | `python3 sutra_lib_tool/scripts/publish.py <版本> --platforms app-store` → 正式证书重签 → App Store Connect 上传 ipa | 待账号；ipa 须重签 |
| 其余可选 5 平台 | 同管线备料（`--tier all` 或点名），**闸门未齐不上架** | 材料见 `dist/publish/<平台>/UPLOAD.md`；资质齐后登记 `docs/publish-gates.json` 即转必选 |

### 4.2 一键发布管线（独立脚本，不经 main.py）

```bash
python3 sutra_lib_tool/scripts/publish.py <版本> [选项]
```

五阶段累积执行：**校验 → 构建 → 发行包 → 上架文案 → 分发**。

| 选项 | 用途 |
| --- | --- |
| `--stage all\|preflight\|build\|bundle\|listing\|publish` | 执行至何阶段为止（默认 `all`） |
| `--platforms all\|<逗号分隔>` | 目标平台（默认 `all`）；**显式点名不受 `--tier` 过滤** |
| `--tier required\|optional\|all` | 分级（默认 `required`＝当前可发表者） |
| `--scope all\|cn\|global` | 本轮市场（仅收窄「两岸三地皆发」之平台） |
| `--out <目录>` | 输出目录（默认 `dist/publish`） |
| `--no-build` | 跳过构建阶段（复用 `dist/` 现有安装包） |
| `--no-github` / `--no-site` | 不发 GitHub Releases／不部署发布站 |
| `--aab` | 出安卓 AAB（Google Play 只收 AAB） |
| `--copy` | 产物实际复制到输出目录（默认只记路径） |
| `--dry-run` | 只演算，不实发 |

常用例：

```bash
# 当前版本可发表之平台全流程（自动渠道实发，人工渠道备料）
python3 sutra_lib_tool/scripts/publish.py 1.0.3 --no-build

# 必选＋可选全平台备料（可选平台只备材料，闸门未齐者自动标记不上架）
python3 sutra_lib_tool/scripts/publish.py 1.0.3 --no-build --tier all

# 只跑校验（阻断项不过即不予发布）
python3 sutra_lib_tool/scripts/publish.py 1.0.3 --stage preflight

# 点名平台试演（不受 --tier 过滤，不实发）
python3 sutra_lib_tool/scripts/publish.py 1.0.3 --platforms google-play,app-store --dry-run

# 出 AAB（Google Play 用），不发 GitHub
python3 sutra_lib_tool/scripts/publish.py 1.0.3 --aab --no-github
```

### 4.3 GitHub Release 编排（`release.mjs`）

```bash
python3 sutra_lib_tool/main.py release <版本> [选项]   # 或 node sutra_lib_tool/scripts/release.mjs
```

七步：版本同步 → 本地构建（dmg＋鸿蒙 app）→ 推 tag → 云端出 Windows
（`release-app.yml`，桌面语料以移动端快照包充 `resources/corpus`）→
上传（dmg／apk／ipa／.app.zip；`.app` 改名 `.app.zip` 上传 —— GitHub 拒收
`.app` 扩展名）→ 定稿正式发布（文案取 `CHANGELOG.md` 相应小节）→
重部署发布站。选项：`--tag`／`--no-build`／`--no-ci`／`--no-push`／
`--skip-pages`／`--force-tag`（详见 `main.py release --help`）。

### 4.4 配套渠道

```bash
# 语料快照（F-Droid 等自建渠道所取；tag 须为 corpus-v<版本>）
SUTRA_FDROID_TOKEN=$(cat keys/github-release-token.txt) \
  bash f-droid/publish-snapshot.sh --version 1.0.3

# 云端构建（均已自动化）
#   .github/workflows/release-app.yml             —— 桌面端（Windows 云端构建）
#   .github/workflows/release-mobile.yml          —— 移动端（apk／ipa，workflow_dispatch）
#   .github/workflows/publish-corpus-snapshot.yml —— 语料快照（push tag corpus-v* 触发）
#   .github/workflows/publish.yml                 —— 发布管线 CI（workflow_dispatch：
#                                                     取对应版本 Release 资产 → 校验／
#                                                     发行包／文案，run_publish 可续跑分发）
#   （发布站已独立为仓库 dazangjing/yuezang-site —— 同步与部署见其 README）
```

### 4.5 产物与报告

- 逐平台产出 `dist/publish/<平台>/`：`manifest.json`（含 SHA-256）、`UPLOAD.md`
  （上传指引＋资质闸门＋缺失项）、`listing.{zh-CN,en}.md`、`assets/`；
- 总报告 `dist/publish/report.md`／`report.json`；
- **商店实际上传皆人工**（App Store／Google Play／华为／国内商店等）——
  管线只备材料；自动渠道仅 GitHub Releases 与发布站。

### 4.6 资质登记

外部资质（须向机关申请）编号登记于 `docs/publish-gates.json` ——
填入即视为该闸门已过；未登记者视同未取得，该平台本轮不予上架（不阻断其他平台）。
发布方主体档案居 `docs/publisher.json`（个人主体 —— 大陆诸资质不可得，见§三）。
