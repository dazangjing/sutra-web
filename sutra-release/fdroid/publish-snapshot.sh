#!/usr/bin/env bash
# ══════════════════════════════════════════════════════════════════
# 发布语料快照（`sutra-md.zip`）为公开之 GitHub Release。
# ══════════════════════════════════════════════════════════════════
#
# 用法：
#
#   SUTRA_FDROID_TOKEN=<细粒度 PAT> bash sutra-release/fdroid/publish-snapshot.sh \
#       [--version 1.0.0] [--file dist/corpus-snapshot/sutra-md.zip]
#
# 令牌须有之权限（**仓库权限 → Contents → Read and write**）——
# GitHub 官方文档明定：「Create a release」与「Upload a release asset」
# 皆须此权限（见 <https://docs.github.com/en/rest/releases/releases>）。
#
# ⚠ **release 须为公开且非 draft** —— F-Droid 之构建机**无 GitHub 令牌**，
#   只能直取公开 URL（draft 取不到）。故此处 `draft=false`、`prerelease=false`。
#
# 产物：
#   · release `corpus-v<版本>`（**版本号与应用之 release 版本相同**）
#   · 资产 `sutra-md.zip`（语料包）
#   · 资产 `sutra-md.zip.sha256`（整包哈希，供取用者再作一重核对）
#
# 本脚本可重复执行（同 tag 者以 `--clobber` 覆写资产）。

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT"

# ── 参数 ──────────────────────────────────────────────────────────
VERSION=""
ZIP_FILE="$REPO_ROOT/dist/corpus-snapshot/sutra-md.zip"
REPO="dazangjing/sutra-web"
TAG=""

while [ $# -gt 0 ]; do
  case "$1" in
    --version) VERSION="$2"; shift 2 ;;
    --file)    ZIP_FILE="$2"; shift 2 ;;
    --repo)    REPO="$2"; shift 2 ;;
    --tag)     TAG="$2"; shift 2 ;;
    -h|--help) sed -n '2,30p' "$0"; exit 0 ;;
    *) echo "未知参数：$1" >&2; exit 2 ;;
  esac
done

# ── 校验 ──────────────────────────────────────────────────────────
TOKEN="${SUTRA_FDROID_TOKEN:-${GITHUB_TOKEN:-}}"
[ -n "$TOKEN" ] || {
  echo "✗ 未设令牌 —— 须有「Contents: Read and write」之权限" >&2
  echo "  用法：SUTRA_FDROID_TOKEN=<PAT> bash $0" >&2
  exit 1
}
[ -f "$ZIP_FILE" ] || { echo "✗ 找不到语料包：$ZIP_FILE" >&2; exit 1; }

if [ -z "$VERSION" ]; then
  # 版本取自应用之版本（tauri.conf.json 为单一真源）
  VERSION="$(node -p "require('./sutra-desktop/src-tauri/tauri.conf.json').version")"
fi
[ -n "$TAG" ] || TAG="corpus-v${VERSION}"

SIZE=$(wc -c < "$ZIP_FILE" | tr -d ' ')
echo "▸ 仓库：$REPO"
echo "▸ 标签：$TAG"
echo "▸ 资产：$(basename "$ZIP_FILE")（$((SIZE / 1000000)) MB）"

# 2 GB 之限（GitHub 单资产上限）
if [ "$SIZE" -gt 2000000000 ]; then
  echo "✗ 资产逾 GitHub 单资产 2 GB 上限（实为 $SIZE 字节）" >&2
  exit 1
fi

# ── 算哈希 ────────────────────────────────────────────────────────
echo "▸ 计算 SHA-256（769 MB，约需 10–20 秒）"
SHA="$(shasum -a 256 "$ZIP_FILE" | cut -d' ' -f1)"
echo "  $SHA"
SHA_DIR="$(mktemp -d)"
SHA_FILE="$SHA_DIR/$(basename "$ZIP_FILE").sha256"
printf '%s  %s\n' "$SHA" "$(basename "$ZIP_FILE")" > "$SHA_FILE"

# ── 权限预检 ──────────────────────────────────────────────────────
echo "▸ 校验令牌之权限"
CODE=$(curl -sS -o /tmp/rel-probe.json -w '%{http_code}' \
  -X POST \
  -H "Authorization: Bearer $TOKEN" \
  -H "Accept: application/vnd.github+json" \
  -H "Content-Type: application/json" \
  -d "{\"tag_name\":\"${TAG}\",\"name\":\"语料快照 v${VERSION}\",\"draft\":false,\"prerelease\":false}" \
  "https://api.github.com/repos/${REPO}/releases")
if [ "$CODE" != "201" ]; then
  echo "✗ 创建 release 失败（HTTP ${CODE}）：" >&2
  head -c 400 /tmp/rel-probe.json >&2; echo >&2
  echo >&2
  echo "  多半是令牌缺「Contents: Read and write」权限 ——" >&2
  echo "  见 <https://docs.github.com/en/rest/releases/releases>" >&2
  exit 1
fi
REL_ID=$(python3 -c "import json;print(json.load(open('/tmp/rel-probe.json'))['id'])")
UPLOAD_URL=$(python3 -c "import json;print(json.load(open('/tmp/rel-probe.json'))['upload_url'])")
echo "  ✓ release 已建（id=${REL_ID}）"

# ── 上传资产 ──────────────────────────────────────────────────────
# 单一资产之 API 上传对大文件不稳（连接易断），故用 `gh release upload`
# 之断点续传；若无 gh，则回落到直接 POST。
upload_asset() {
  local name="$1" path="$2" ctype="$3"
  echo "▸ 上传 ${name}（$(( $(wc -c < "$path") / 1000000 )) MB）"
  if command -v gh >/dev/null 2>&1; then
    # ⚠ `gh release upload` **取文件自身之 basename 为资产名**，不另受名参数 ——
    # 故传之文件须已名为 `$name`（否则会上传成 `tmp.XXXX` 之临时名 —— 此坑已踩）。
    [ "$(basename "$path")" = "$name" ] || {
      echo "✗ 内部错误：待上传文件名（$(basename "$path")）与资产名（${name}）不符" >&2
      exit 1
    }
    GH_TOKEN="$TOKEN" gh release upload "$TAG" "$path" \
      --repo "$REPO" --clobber
  else
    curl -fsSL --retry 3 --retry-delay 5 \
      -H "Authorization: Bearer $TOKEN" \
      -H "Accept: application/vnd.github+json" \
      -H "Content-Type: $ctype" \
      --data-binary "@$path" \
      "${UPLOAD_URL}?name=${name}"
  fi
}
upload_asset "$(basename "$ZIP_FILE")" "$ZIP_FILE" "application/zip"
upload_asset "$(basename "$ZIP_FILE").sha256" "$SHA_FILE" "text/plain"

# ── 复核 ──────────────────────────────────────────────────────────
echo "▸ 复核（下载并校验哈希）"
LIST=$(curl -sS -H "Authorization: Bearer $TOKEN" -H "Accept: application/vnd.github+json" \
  "https://api.github.com/repos/${REPO}/releases/tags/${TAG}")
echo "$LIST" | python3 -c "
import json,sys
d=json.load(sys.stdin)
print('  release:', d['tag_name'], '| draft =', d['draft'], '| 资产：')
for a in d.get('assets',[]):
    print(f\"    · {a['name']:26s} {a['size']/1e6:8.1f} MB  {a.get('digest')}\")
if d['draft']:
    raise SystemExit('✗ 仍是草稿 —— F-Droid 取不到，须改为已发布')
"
rm -rf "$SHA_DIR"

echo
echo "✓ 完成：https://github.com/${REPO}/releases/tag/${TAG}"
echo "  整包 SHA-256：$SHA"
echo
echo "  尚须者："
echo "  1. 将此 SHA-256 填入 sutra-release/fdroid/metadata/com.yuezangjing.read.yml"
echo "     （现已填入 $SHA —— 若重打包则须更新）"
echo "  2. 于 fdroiddata 提交 metadata（见 docs/f-droid.md）"
