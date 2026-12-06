#!/usr/bin/env bash
# ══════════════════════════════════════════════════════════════════
# 阅藏 · F-Droid 构建脚本
# ══════════════════════════════════════════════════════════════════
#
# 由 F-Droid 构建服务器调用（`fdroiddata` 之 metadata.yml 之
# `build:` 段）。其环境为**纯净之 Debian**（bullseye/trixie）虚拟机：
#   · 有 git、python3、java、gradle（fdroid 之 gradle-fdroid）；
#   · **无 Node.js、无 pnpm** —— 故须自行取之；
#   · **无 `gh` CLI、无 GitHub 令牌** —— 故语料快照须自公开
#     Release 资产直取（不能用 `gh release download`）。
#
# 流程（五步）：
#   1. 取 Node.js 官方二进制（Debian bullseye 配 Node 20 LTS）；
#   2. 取 pnpm（经 corepack 或 npm 之 `-g`）；
#   3. `pnpm install`；
#   4. **下载并校验语料快照**（单 zip 资产 `sutra-md.zip`，见下）；
#   5. 构建前端 → `cap sync` → 构建 APK。
#
# 环境变数：
#   SUTRA_FDROID_CORPUS_TAG       语料快照之 release 标签（**必填**）
#   SUTRA_FDROID_CORPUS_REPO      快照所在仓库（**须公开** —— 构建机无令牌）
#   SUTRA_FDROID_CORPUS_SHA256    快照整包之 SHA-256（**必填**，可复现之关键）
#   SUTRA_FDROID_CORPUS_ASSET     快照之资产名（缺省 `sutra-md.zip`）
#   SUTRA_FDROID_CORPUS_DIR       快照之解包目录（缺省 `fdroid-corpus`）
#   SUTRA_FDROID_NODE_VERSION     Node.js 版本（缺省 v20.18.1）
#   SUTRA_FDROID_MAVEN_MIRROR     Maven 镜像（如官方源不可达时；F-Droid 构建机在
#                                 境外，可直连，故缺省不用）
#   SUTRA_FDROID_API_BASE         GitHub API 基址（缺省 https://api.github.com）
#   SUTRA_FDROID_DOWNLOAD_BASE    Release 资产下载基址（缺省 https://github.com）
#
# ⚠ **为何不于构建时自 xml-p5 重建语料** ——
#   语料转换须 16–20 分钟（两端合计）且需 3.2 GB 之 xml-p5 源码；
#   而 F-Droid 之构建超时默认 7200 秒（可调），且构建机之磁盘与
#   带宽皆为共享资源。故循 CI 之既有做法：**取已校验之语料快照**
#   （`sutra-<tag>.part-*` 分卷 ＋ `sutra-<tag>.sha256` 整包哈希）。
#   此亦合 F-Droid「可复现构建」之要求 —— 哈希固定于 `CORPUS_TAG`
#   与 `CORPUS_SHA256` 二变量，构建结果可复现。
#
# 用法（供本地演练）：
#   SUTRA_FDROID_CORPUS_TAG=corpus-v1.0.1 \
#   SUTRA_FDROID_CORPUS_SHA256=<64 位十六进制> \
#   bash sutra-release/fdroid/build.sh
# ══════════════════════════════════════════════════════════════════

set -euo pipefail

# ── 配置（可由环境变数覆写）────────────────────────────────────────

#: 语料快照之 release 标签
CORPUS_TAG="${SUTRA_FDROID_CORPUS_TAG:-corpus-v1.0.1}"
#: 语料快照所在之仓库（**须为公开仓库** —— 构建机无令牌）
CORPUS_REPO="${SUTRA_FDROID_CORPUS_REPO:-dazangjing/sutra-web}"
#: 语料快照之资产名（zip）
CORPUS_ASSET="${SUTRA_FDROID_CORPUS_ASSET:-sutra-md.zip}"
#: 语料快照整包之 SHA-256（**须填实值**，否则构建不可复现）
CORPUS_SHA256="${SUTRA_FDROID_CORPUS_SHA256:-}"
#: Node.js 版本（Debian bullseye 配 20 LTS）
NODE_VERSION="${SUTRA_FDROID_NODE_VERSION:-v20.18.1}"
#: GitHub API 之基址（可覆写，供测试或镜像）
API_BASE="${SUTRA_FDROID_API_BASE:-https://api.github.com}"
#: Release 资产之下载基址（可覆写，供测试或镜像）
DOWNLOAD_BASE="${SUTRA_FDROID_DOWNLOAD_BASE:-https://github.com}"
#: 语料快照之解包目标（相对仓库根）

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT"

#: 快照之解包目录 —— **绝对化**（相对者相对于仓库根）
case "${SUTRA_FDROID_CORPUS_DIR:-fdroid-corpus}" in
  /*) CORPUS_DIR="${SUTRA_FDROID_CORPUS_DIR}" ;;
  *)  CORPUS_DIR="${REPO_ROOT}/${SUTRA_FDROID_CORPUS_DIR:-fdroid-corpus}" ;;
esac

log() { printf '\n\033[1;34m▸ %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m⚠ %s\033[0m\n' "$*" >&2; }
die() { printf '\033[1;31m✗ %s\033[0m\n' "$*" >&2; exit 1; }

[ -n "$CORPUS_SHA256" ] || die \
  "须设 SUTRA_FDROID_CORPUS_SHA256（语料快照整包之 SHA-256）——
   无此则构建不可复现，F-Droid 不会接受。"

# ── 1. Node.js ────────────────────────────────────────────────────
install_node() {
  if command -v node >/dev/null 2>&1; then
    local v; v="$(node --version)"
    case "$v" in
      v2[0-9].*|v[3-9][0-9].*)
        log "Node.js 已在：$v"; return ;;
    esac
    warn "既有 Node.js 之版本过低（${v}），改取 $NODE_VERSION"
  fi
  local arch; arch="$(uname -m)"
  case "$arch" in
    x86_64) arch=x64 ;;
    aarch64|arm64) arch=arm64 ;;
    *) die "不支持之架构：$arch" ;;
  esac
  local tarball="node-${NODE_VERSION}-linux-${arch}.tar.xz"
  local url="https://nodejs.org/dist/${NODE_VERSION}/${tarball}"
  log "取 Node.js ${NODE_VERSION}（${arch}）"
  mkdir -p /opt/node
  curl -fsSL --retry 3 -o "/tmp/$tarball" "$url" \
    || die "Node.js 下载失败：$url"
  tar -xJf "/tmp/$tarball" -C /opt/node --strip-components=1 \
    || die "Node.js 解包失败"
  rm -f "/tmp/$tarball"
  export PATH="/opt/node/bin:$PATH"
  node --version
}

# ── 2. pnpm ───────────────────────────────────────────────────────
install_pnpm() {
  if command -v pnpm >/dev/null 2>&1; then
    log "pnpm 已在：$(pnpm --version)"; return
  fi
  log "取 pnpm（经 corepack）"
  corepack enable 2>/dev/null || true
  if ! command -v pnpm >/dev/null 2>&1; then
    # corepack 不可用时，回落 npm 全域安装
    npm install -g pnpm@9 >/dev/null || die "pnpm 安装失败"
  fi
  pnpm --version
}

# ── 3. 依赖 ───────────────────────────────────────────────────────
install_deps() {
  log "安装依赖（pnpm install --frozen-lockfile）"
  pnpm install --frozen-lockfile --prefer-offline
}

# ── 4. 语料快照 ───────────────────────────────────────────────────
#
# 快照为**单个 zip 资产**（名 `sutra-md.zip`），内含语料包
# （`sutra-app/public/corpus/` 与 `sutra-desktop/src-tauri/resources/corpus/`）。
#
# 校验有三：
#   · 资产之 SHA-256 —— 取自 GitHub Release 资产之 `digest` 字段
#     （`sha256:<64 hex>`，2025 年起 GitHub 为所有资产提供）；
#   · 整包之 SHA-256 —— 本脚本之 `CORPUS_SHA256`（**固定于版本库**，
#     故构建可复现）；
#   · 解包后之护栏（两端语料包俱在）。
#
# ⚠ **构建机上无 GitHub 令牌**，故一切皆取自公开 URL。
fetch_corpus() {
  local api="${API_BASE}/repos/${CORPUS_REPO}/releases/tags/${CORPUS_TAG}"
  local list; list="$(curl -fsSL --retry 3 -H 'Accept: application/vnd.github+json' "$api")" \
    || die "语料快照之 release 元数据取不到：${api}
   （release 须为**已发布且公开**者 —— draft 或私有者，构建机取不到）"

  local asset="${CORPUS_ASSET}"
  local checksum="${CORPUS_ASSET%.zip}.sha256"

  log "下载语料快照：${CORPUS_REPO}@${CORPUS_TAG}（${asset}）"
  mkdir -p /tmp/sutra-corpus
  cd /tmp/sutra-corpus

  # 资产须在 release 之清单中（免得下载到 404 页面当 zip 解）
  printf '%s' "$list" | python3 -c "
import json,sys
d=json.load(sys.stdin)
name=sys.argv[1]
names={a['name'] for a in d.get('assets',[])}
if name not in names:
    raise SystemExit('release 中无此资产：'+name+'（现有：'+', '.join(sorted(names))+'）')
" "$asset" || die "语料快照资产不存在"

  rm -f "$asset"
  curl -fsSL --retry 3 -o "$asset" \
    "${DOWNLOAD_BASE}/${CORPUS_REPO}/releases/download/${CORPUS_TAG}/${asset}" \
    || die "语料快照下载失败：${asset}"
  [ -s "$asset" ] || die "下载所得之快照为空"

  # 资产之 SHA-256 —— 与 GitHub 所记之 digest 相较
  log "校验资产 SHA-256"
  printf '%s' "$list" | python3 -c "
import json,sys,hashlib,pathlib
d=json.load(sys.stdin)
name=sys.argv[1]
a=next((x for x in d.get('assets',[]) if x['name']==name), None)
if a is None: raise SystemExit('资产不在清单中：'+name)
dg=a.get('digest') or ''
if not dg.startswith('sha256:'):
    raise SystemExit('GitHub 未提供 digest 字段（无法校验）')
want=dg.split(':',1)[1]
h=hashlib.sha256()
with pathlib.Path(name).open('rb') as fh:
    for chunk in iter(lambda: fh.read(1<<20), b''): h.update(chunk)
if h.hexdigest()!=want:
    raise SystemExit('哈希不符：期望 '+want+'，实得 '+h.hexdigest())
print('  ✓ 与 GitHub 资产之 digest 相符')
" "$asset" || die "资产校验失败"

  # 整包之 SHA-256 —— 与版本库所记者相较（**可复现之关键**）
  log "校验整包 SHA-256"
  local actual; actual="$(sha256sum "$asset" | cut -d' ' -f1)"
  if [ "$actual" != "$CORPUS_SHA256" ]; then
    die "整包 SHA-256 不符：
  版本库所记：${CORPUS_SHA256}
  实得：      ${actual}"
  fi
  echo "  ✓ 整包哈希相符"

  # release 之 sha256 档（双重核对；若发布者附之）
  if curl -fsSL --retry 2 -o "$checksum" \
      "${DOWNLOAD_BASE}/${CORPUS_REPO}/releases/download/${CORPUS_TAG}/${checksum}" 2>/dev/null; then
    local want; want="$(cut -d' ' -f1 < "$checksum")"
    if [ -n "$want" ] && [ "$want" != "$actual" ]; then
      die "与 release 之 sha256 档不符（${want} ≠ ${actual}）"
    fi
    echo "  ✓ 与 release 之 sha256 档相符"
  else
    warn "release 中无 ${checksum}（略过此重核）"
  fi

  log "解包语料快照至 ${CORPUS_DIR}"
  mkdir -p "$CORPUS_DIR"
  # ⚠ `unzip` 须于构建机可得（Debian 之 unzip 已入基础镜像）；
  #   若无，则以 python3 之 zipfile 代之（Debian 必有 python3）。
  if command -v unzip >/dev/null 2>&1; then
    unzip -q "$asset" -d "$CORPUS_DIR"
  else
    python3 -c "
import sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as z: z.extractall(sys.argv[2])
" "$asset" "$CORPUS_DIR"
  fi
  cd "$REPO_ROOT"

  # 护栏：快照须含**移动端**之语料包（F-Droid 只构建 Android，故此为必需）；
  # 桌面端之语料包**可选**（有则一并解出，供桌面端 CI 用；无亦无妨）。
  if [ ! -s "${CORPUS_DIR}/sutra-app/public/corpus/manifest.json" ]; then
    die "语料快照缺必需之档：sutra-app/public/corpus/manifest.json"
  fi
  echo "  ✓ 快照含移动端语料包"
  if [ -s "${CORPUS_DIR}/sutra-desktop/src-tauri/resources/corpus/manifest.json" ]; then
    echo "  ✓ 快照亦含桌面端语料包"
  else
    echo "  · 快照不含桌面端语料包（无妨 —— F-Droid 只构建 Android）"
  fi
}

# ── 5. 构建 ───────────────────────────────────────────────────────
build() {
  # 语料快照已解于 `fdroid-corpus/`。**须先置于 Capacitor 之 webDir**
  # （`sutra-app/public/`），方能被 `vite build` 收入 `dist/sutra-app/`，
  # 再由 `cap sync` 送入 Android 工程之 assets。
  # （故置于 build 之前，而非之后 —— 此序不可颠倒。）
  if [ -d "$CORPUS_DIR/sutra-app/public/corpus" ]; then
    log "置语料包于 webDir（sutra-app/public/corpus）"
    mkdir -p "$REPO_ROOT/sutra-app/public/corpus"
    cp -a "$CORPUS_DIR/sutra-app/public/corpus/." \
          "$REPO_ROOT/sutra-app/public/corpus/"
    echo "  ✓ 语料包已置（$(du -sh "$REPO_ROOT/sutra-app/public/corpus" | cut -f1)）"
  else
    die "语料快照中无 sutra-app/public/corpus —— 无法构建"
  fi

  log "构建前端（Vite）"
  pnpm --filter sutra-app build

  log "同步至 Android 工程（cap sync android）"
  # **此步不可省** —— Capacitor 由此将 `dist/sutra-app` 之内容
  # （含语料）复制入 Android 工程之 `app/src/main/assets/public/`。
  # 缺之则 APK 无语料，阅藏不可读（此坑已踩于本机之出包流程）。
  ( cd "$REPO_ROOT/sutra-app" && pnpm exec cap sync android )

  log "构建 APK（Gradle）"
  export ANDROID_HOME="${ANDROID_HOME:-/opt/android-sdk}"
  # F-Droid 之构建机上用 `gradle-fdroid`（F-Droid 之 Gradle 封装，
  # 已含其所需之配置）；本地演练时无之，故回落仓库之 wrapper。
  local gradle_cmd
  if command -v gradle-fdroid >/dev/null 2>&1; then
    gradle_cmd="gradle-fdroid"
  elif [ -x "$REPO_ROOT/sutra-app/android/gradlew" ]; then
    gradle_cmd="$REPO_ROOT/sutra-app/android/gradlew"
  else
    die "既无 gradle-fdroid，亦无仓库之 gradlew"
  fi

  # Maven 源：官方源在本机不可达（TLS 握手被断），故走国内镜像。
  # F-Droid 构建机在境外，可直连官方源 —— 故镜像**由环境变数控制**，
  # 缺省不用（`mavenMirror` 为空则不加 `-I` 参数）。
  local gradle_args=(--no-daemon assembleRelease)
  if [ -n "${SUTRA_FDROID_MAVEN_MIRROR:-}" ]; then
    gradle_args+=(-I maven-init.gradle "-PmavenMirror=${SUTRA_FDROID_MAVEN_MIRROR}")
  fi

  ( cd "$REPO_ROOT/sutra-app/android" && "$gradle_cmd" "${gradle_args[@]}" ) \
    || die "Gradle 构建失败"

  # 产物：app/build/outputs/apk/release/app-release-unsigned.apk
  local apk="$REPO_ROOT/sutra-app/android/app/build/outputs/apk/release/app-release-unsigned.apk"
  [ -f "$apk" ] || die "未产出 APK：$apk"
  log "✓ APK 已出：${apk}（$(du -h "$apk" | cut -f1)）"
}

# ── 主流程 ────────────────────────────────────────────────────────
install_node
install_pnpm
install_deps
fetch_corpus
build

log "构建完成"
