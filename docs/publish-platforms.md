# 阅藏 · 发布平台登记与工具命令

> 本文档为**视图**；平台登记表与资质闸门之**单一真源**为
> `sutra_lib_tool/sutra/release/platforms.py`（改平台须改彼处，本文随之更新）。
> 分级语义：**必选（required）＝现阶段可发表**之平台；**可选（optional）＝
> 不满足发表条件**（资质／工程／账号所限）者 —— 管线为之备齐材料，本轮不上架。

---

## 一、当前版本可发表之平台（tier = required，6 个）

| 平台 | 渠道 | 产物 | 现状 |
| --- | --- | --- | --- |
| `github` —— GitHub Releases | **自动**（管线实发） | dmg／apk／ipa／.app（Windows 由云端 CI 出 nsis） | `release.mjs` 全流程自动化 |
| `site` —— 发布站 yuezangjing.com | **自动**（管线实发） | — | 触发 `pages.yml` 部署 |
| `f-droid` —— F-Droid | 人工（材料已备） | apk（源码自构建） | 材料居 `sutra-release/fdroid/`；提 PR 即收录 |
| `apk-archive` —— 第三方 APK 站（APKPure／Uptodown／Aptoide） | 人工（材料已备） | apk | 照 `dist/publish/apk-archive/UPLOAD.md` 提交 |
| `google-play` —— Google Play | 人工（材料已备） | **aab**（`--aab`） | 待开发者账号（$25）；**体积须先解**（APK 771 MB 逾 Play 单包 150 MB 上限 —— 须 Play Asset Delivery 或精简版，产品决策） |
| `app-store` —— App Store（海外区） | 人工（材料已备） | ipa | 待开发者账号（$99／年）；须以正式证书重签（CI 所出 ipa 未签名） |

## 二、不满足发表条件之平台（tier = optional，5 个）

| 平台 | 产物 | 阻塞之因 |
| --- | --- | --- |
| `app-store-cn` —— App Store（中国大陆区） | ipa | **【个人主体不可】**《互联网宗教信息服务许可证》＋NPPA 许可＋ICP 备案 —— 皆须境内法人／非法人组织申请（《互联网宗教信息服务管理办法》第六条） |
| `huawei` —— 华为 AppGallery（含鸿蒙） | .app | **【个人主体不可】**APP 备案＋宗教主管部门审核同意文件；商店要求企业开发者账号 |
| `cn-android-stores` —— 国内安卓商店（小米／OPPO／vivo／应用宝／360） | apk | **【个人主体不可】**同上；商店要求企业开发者账号 |
| `mac-app-store` —— Mac App Store | pkg | **工程**：Tauri 应用须沙箱化重出 `.pkg`（本工程暂不产出） |
| `microsoft` —— Microsoft Store | msix | **工程**：现产物为 NSIS exe，须改出 MSIX |

可选平台并非弃置 —— 管线为之备齐 `manifest.json`、`UPLOAD.md` 与上架文案，
资质或工程一旦具备，登记于 `docs/publish-gates.json`（外部资质）即可转必选。

---

## 三、工具命令

### 3.1 一键发布管线（独立脚本，不经 main.py）

```bash
python3 sutra_lib_tool/scripts/publish.py <版本> [选项]
```

| 选项 | 用途 |
| --- | --- |
| `--stage all\|preflight\|build\|bundle\|listing\|publish` | 执行至何阶段为止（默认 `all`；五阶段累积执行） |
| `--platforms all\|<逗号分隔>` | 目标平台（默认 `all`）；**显式点名不受 `--tier` 过滤** |
| `--tier required\|optional\|all` | 分级（默认 `required`＝当前可发表者；`all`＝两者俱备料） |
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
python3 sutra_lib_tool/scripts/publish.py 1.0.1 --no-build

# 必选＋可选全平台备料（可选平台只备材料，闸门未齐者自动标记不上架）
python3 sutra_lib_tool/scripts/publish.py 1.0.1 --no-build --tier all

# 只跑校验（阻断项不过即不予发布）
python3 sutra_lib_tool/scripts/publish.py 1.0.1 --stage preflight

# 点名平台试演（不受 --tier 过滤，不实发）
python3 sutra_lib_tool/scripts/publish.py 1.0.1 --platforms google-play,app-store --dry-run

# 出 AAB（Google Play 用），不发 GitHub
python3 sutra_lib_tool/scripts/publish.py 1.0.1 --aab --no-github
```

### 3.2 GitHub Release 编排（`release.mjs`）

```bash
python3 sutra_lib_tool/main.py release <版本> [选项]   # 或 node sutra_lib_tool/scripts/release.mjs
```

版本同步 → 本地构建（dmg＋鸿蒙 app）→ 推 tag → 云端出 Windows（`release-app.yml`）→
上传 → 定稿正式发布 → 重部署发布站。选项：`--tag`／`--no-build`／`--no-ci`／
`--no-push`／`--skip-pages`／`--force-tag`（详见 `main.py release --help`）。

### 3.3 配套渠道

```bash
# 语料快照（F-Droid 等自建渠道所取；tag 须为 corpus-v<版本>）
SUTRA_FDROID_TOKEN=$(cat keys/github-release-token.txt) \
  bash sutra-release/fdroid/publish-snapshot.sh --version 1.0.1

# 云端构建（均已自动化，workflow_dispatch 触发）
#   .github/workflows/release-app.yml             —— 桌面端（Windows 等）
#   .github/workflows/release-mobile.yml          —— 移动端（apk／ipa 等）
#   .github/workflows/publish-corpus-snapshot.yml —— 语料快照（tag corpus-v* 触发）
#   .github/workflows/publish.yml                 —— 发布管线自动化（校验＋发行包＋文案，可含分发）
#   .github/workflows/pages.yml                   —— 发布站部署
```

### 3.4 产物与报告

- 逐平台产出 `dist/publish/<平台>/`：`manifest.json`（含 SHA-256）、`UPLOAD.md`
  （上传指引＋缺失资质）、`listing.{zh-CN,en}.md`、`assets/`；
- 总报告 `dist/publish/report.md`／`report.json`；
- **商店实际上传皆人工**（App Store／Google Play／华为／国内商店等）——
  管线只备材料；自动渠道仅 GitHub Releases 与发布站。

### 3.5 资质登记

外部资质（须向机关申请）编号登记于 `docs/publish-gates.json` ——
填入即视为该闸门已过；未登记者视同未取得，该平台本轮不予上架（不阻断其他平台）。
发布方主体档案居 `docs/publisher.json`（个人主体 —— 大陆诸资质不可得，见上表）。