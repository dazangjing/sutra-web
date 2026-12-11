#!/usr/bin/env bash
# 备置 WebView2「固定版运行时」之目录，供「Windows 7 兼容包」打包之用。
#
# 缘起：Windows 7 / 8.1 上无法自动安装 WebView2 —— 微软已于 2023-01-10
#   终止对 Windows 7 / 8 / 8.1 之支持（Edge 与 WebView2 运行时**均止于 109**）：
#   Evergreen 引导程序所下发之更新器（MicrosoftEdgeUpdate.exe）依赖
#   Windows 8 才导出之 kernel32 入口 `PackageIdFromFullName`，
#   于 Win7 上报「无法找到入口 PackageIdFromFullName 于动态链接库
#   KERNEL32.dll 上」而失败。
#   唯一可行者为**固定版（Fixed Version）运行时**：109 线（109.0.1518.78 /
#   .95 / .140 皆可；末版为 **109.0.1518.140**）随应用打包（约 +180MB），
#   应用启动时以 `WEBVIEW2_BROWSER_EXECUTABLE_FOLDER` 指向之 ——
#   无须联网、无须管理员权限。
#
# 取固定版（.cab）之途 —— ⚠ **官方下载页之「Fixed Version」只供最新两大
#   版本，109 已不在其中**（故须自归档处取；下皆为已核之途径）：
#   · 微软 Q&A「如何下载 WebView2 runtime 109.0.1518.78」——
#     https://learn.microsoft.com/en-us/answers/questions/1202203/how-can-i-download-webview2-runtime-109-0-1518-78
#     （官方答复：固定版为 .cab；下载页只供最新两版，更旧者「archived elsewhere」）
#   · 社区归档（文件签名经微软工程师在 webview/webview#933 中核验）——
#     https://github.com/westinyang/WebView2RuntimeArchive/releases/tag/109.0.1518.78
#     （含 `Microsoft.WebView2.FixedVersionRuntime.109.0.1518.78.x64.cab`）
#   · 官方更新目录（**装的是运行时本体，非 cab**，供读者「先装运行时再装应用」用）——
#     https://catalog.update.microsoft.com/ScopedViewInline.aspx?updateid=a744501b-6fe9-4cf6-a77b-cb1defafe775
#
# 用法：
#   1) 取固定版 .cab（见上）
#   2) 解到打包所需之目录：
#        bash sutra-desktop/scripts/prepare-webview2-fixed.sh <下载所得之 .cab 或 .exe>
#      结果落于 `sutra-desktop/src-tauri/webview2-fixed/`（须含 msedgewebview2.exe）
#      —— 解压之式须如官方所定：`expand <包> -F:* <目录>`，
#      **勿以资源管理器解压**（目录结构或有误）。
#   3) 出「Windows 7 兼容包」：
#        node sutra_lib_tool/scripts/build-dist.mjs windows-win7
#
# 注：该目录不入版本库（体量大），故 CI 之标准构建不产兼容包；
#     兼容包须于备置就绪之机器上另出（见 build-dist.mjs 之 windowsWin7）。

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
TARGET_DIR="${REPO_ROOT}/sutra-desktop/src-tauri/webview2-fixed"
RUNTIME_EXE="msedgewebview2.exe"

usage() {
  cat <<'EOF'
用法：prepare-webview2-fixed.sh <固定版运行时之 .cab 或 .exe 路径>

  取固定版（109 线，末版 109.0.1518.140）：
    · 官方 Q&A（说明 .cab 之形与「下载页只供最新两版」）：
      https://learn.microsoft.com/en-us/answers/questions/1202203/how-can-i-download-webview2-runtime-109-0-1518-78
    · 社区归档（含 Microsoft.WebView2.FixedVersionRuntime.109.0.1518.78.x64.cab，
      签名经微软工程师于 webview/webview#933 核验）：
      https://github.com/westinyang/WebView2RuntimeArchive/releases/tag/109.0.1518.78

  依赖：.cab 需 cabextract（macOS/Linux）或 expand（Windows 自带）；
        .exe/.zip 需 7z（7zz）或 unzip。
EOF
}

[[ $# -ge 1 ]] || { usage; exit 1; }
SRC="$1"

[[ -f "${SRC}" ]] || { echo "✗ 找不到文件：${SRC}" >&2; usage; exit 1; }

case "${SRC}" in
  *.cab|*.CAB) KIND="cab" ;;
  *.exe|*.EXE) KIND="exe" ;;
  *.zip|*.ZIP) KIND="zip" ;;
  *) echo "✗ 不认识之格式：${SRC}（应为 .cab / .exe / .zip）" >&2; exit 1 ;;
esac

TMP="$(mktemp -d)"
trap 'rm -rf "${TMP}"' EXIT

echo "→ 解压：${SRC}"
case "${KIND}" in
  cab)
    if command -v cabextract >/dev/null 2>&1; then
      cabextract -d "${TMP}" "${SRC}" >/dev/null
    elif command -v 7zz >/dev/null 2>&1; then
      7zz x -y -o"${TMP}" "${SRC}" >/dev/null
    elif command -v 7z >/dev/null 2>&1; then
      7z x -y -o"${TMP}" "${SRC}" >/dev/null
    elif command -v cmd.exe >/dev/null 2>&1; then
      # Windows（Git Bash）：用系统自带之 expand 解 .cab
      cmd.exe //c expand -F:"*" "${SRC}" "${TMP}\\" >/dev/null
    else
      echo "✗ 无 cab 解压工具 —— 请装 cabextract（brew install cabextract）或 7-Zip" >&2
      exit 1
    fi
    ;;
  exe)
    if command -v 7zz >/dev/null 2>&1; then
      7zz x -y -o"${TMP}" "${SRC}" >/dev/null
    elif command -v 7z >/dev/null 2>&1; then
      7z x -y -o"${TMP}" "${SRC}" >/dev/null
    else
      echo "✗ 无 .exe 解包工具 —— 请装 7-Zip（brew install p7zip）" >&2
      exit 1
    fi
    ;;
  zip)
    if command -v unzip >/dev/null 2>&1; then
      unzip -q -d "${TMP}" "${SRC}"
    elif command -v 7zz >/dev/null 2>&1; then
      7zz x -y -o"${TMP}" "${SRC}" >/dev/null
    else
      echo "✗ 无 zip 解包工具 —— 请装 unzip 或 7-Zip" >&2
      exit 1
    fi
    ;;
esac

# 运行时之根：含 msedgewebview2.exe 者（可能在子目录中）
ROOT="$(dirname "$(find "${TMP}" -type f -iname "${RUNTIME_EXE}" -print -quit)")"
if [[ -z "${ROOT}" || ! -f "${ROOT}/${RUNTIME_EXE}" ]]; then
  echo "✗ 解压后未见 ${RUNTIME_EXE} —— 所取文件恐非 WebView2 固定版运行时" >&2
  find "${TMP}" -maxdepth 3 | head -20 >&2
  exit 1
fi

rm -rf "${TARGET_DIR}"
mkdir -p "${TARGET_DIR}"
cp -R "${ROOT}/." "${TARGET_DIR}/"

[[ -f "${TARGET_DIR}/${RUNTIME_EXE}" ]] || { echo "✗ 备置失败" >&2; exit 1; }

VER="$(grep -a -o -m1 '1[0-9][0-9]\.[0-9]\.[0-9]\.[0-9]*' "${TARGET_DIR}/${RUNTIME_EXE}" 2>/dev/null | head -1 || true)"
echo "✓ 已备置：${TARGET_DIR}"
echo "  运行时版本（粗取）：${VER:-未识别}（Windows 7 须为 109.x）"
echo "  目录体积：$(du -sh "${TARGET_DIR}" | cut -f1)"
echo
echo "下一步：node sutra_lib_tool/scripts/build-dist.mjs windows-win7"
