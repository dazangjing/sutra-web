# sutra-release · 阅藏经版本发布站

静态站点（无框架、无构建依赖），三段式：

1. **为当前系统安装** —— 依浏览器 `userAgent` / `platform` /
   User-Agent Client Hints 识别 OS 与架构，择取相应之安装包；
2. **全部安装包** —— 本版本全部发行件之清单（平台、文件名、架构、版本、
   体积、SHA-256），皆可下载；
3. **大藏经概要** —— 语料规模、部类、阅读功能，及首页／阅读页预览
   （`preview-home.jpg` / `preview-reading.jpg`）与藏经来源脉络图
   （`sutra-lineage.png`）。

## 生成

```bash
node sutra-release/build.mjs
```

自仓库根 `dist/` 扫描符合命名规范
（`sutra-{平台}-{架构}-jk-v{版本}.{后缀}`，见根 `AGENTS.md`）之安装包，产出：

- `release.json` —— 机器可读清单（体积与 SHA-256 实测，哈希结果缓存于
  `.sha256-cache.json`，按「文件名＋体积＋修改时间」判键，不重复哈希）；
- `release.js` —— 同一清单注入 `window.RELEASE_MANIFEST`
  （页面以 `<script>` 载入，`file://` 直接打开亦可用）；
- `packages/` —— 指向 `dist/` 实际文件之**符号链接**（勿复制数百 MB 之体量）。

不符合命名之文件不入清单（仅警告）；`dist/` 缺某平台目录（如未打包
Windows）则该平台自然缺席，页面于「全部安装包」下注明「尚未发布」。

## 预览

```bash
python3 -m http.server 8080 --directory sutra-release
# → http://localhost:8080
```

或直接 `open sutra-release/index.html`。

## GitHub Pages 部署

`.github/workflows/pages.yml` 于 `main` 更新、release 发布或手动触发时部署本站。
工作流从最新含可识别安装包的已发布 GitHub Release 读取资产，以正式下载 URL、体积及
SHA-256 生成 `release.json`；安装包不复制进 Pages，避免超出 Pages 体积限制。
`CNAME` 保留自定义域名 `yuezangjing.com`。本地生成的 `release.json` 与
`release.js` 仅供预览，不作为线上版本清单；Pages 工作流在上传站点前会由同一
发布资产信息重生两者。

### 发起桌面端发布

桌面端发布由 `.github/workflows/release-app.yml` 构建并发布，完成后自动触发 Pages。
`sutra_lib_tool/scripts/release-desktop.sh` 会校验本地 `main` 与 GitHub `main` 一致、
版本号、远端标签、目标草稿 Release 及对应语料快照，再触发该工作流；本地未提交
文件不会被脚本修改或纳入发布。先在仓库根执行：

```bash
bash sutra_lib_tool/scripts/release-desktop.sh v0.2 --dry-run
bash sutra_lib_tool/scripts/release-desktop.sh v0.2
```

完整重跑会构建 macOS 与 Windows 安装包。若 macOS 已成功、仅需重跑 Windows，
须提供 macOS 构建成功且含 `sutra-macos-installer` artifact 的 Actions run ID：

```bash
bash sutra_lib_tool/scripts/release-desktop.sh v0.2 --windows-only <macOS-run-ID>
```

脚本不会创建或移动 Git 标签，不会直接上传／发布 Release，也不存放凭据；
需先用 `gh auth login` 完成认证。通过 `gh run watch` 确认发布工作流成功后，
再检查 Release 资产及 `https://yuezangjing.com/release.json`。

## 素材来源

- `preview-home.jpg` / `preview-reading.jpg` / `sutra-lineage.png`：
  自 `docs/` 复制（`docs/` 为源，勿在本站目录手改后回拷）。
- 语料数字（4,849 篇 / 244,860,539 字 / 19,496 卷等）：
  见根 `README.md` 与 `CHANGELOG.md` 之实测记载。
