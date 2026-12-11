#!/usr/bin/env bash
# 下载并校验 CI 语料快照（单个 zip），展开入工作区。
#
# 快照为**单个 zip 资产** `sutra-md.zip`（内含移动端语料包
# `sutra-app/public/corpus/`），附整包哈希档 `sutra-md.zip.sha256`。
# 旧之分卷 tar.gz 格式已废弃 —— 语料包 zip 后约 720 MB，在 GitHub
# 单资产 2 GB 上限之内，分卷反增复杂度（见 docs/f-droid.md）。
#
# 校验三重：① zip 对 GitHub 资产之 `digest` 字段；② zip 对随附之
# `.sha256` 档；③ 解包后校 manifest 俱在。故构建可复现、可审计。
#
# **Windows 路径之坑**（windows-latest 之 `runner.temp` 居 D 盘）：
# 原生 Windows 程序（`gh`、`node`）须 `D:\...` 式路径；而 bash／unzip 若
# 收到盘符路径，GNU 工具将 `D:` 误判为远程主机。故本脚本分两式路径：
# `*_win` 供 gh／node，`*_posix` 供 bash 文件操作。

set -euo pipefail

tag="${1:?Usage: download-corpus-snapshot.sh <corpus-release-tag>}"
asset="sutra-md.zip"
checksum="sutra-md.zip.sha256"

runner_temp_win="${RUNNER_TEMP:?RUNNER_TEMP is required}"
workspace_win="${GITHUB_WORKSPACE:?GITHUB_WORKSPACE is required}"

# Windows 盘符路径（C:\...）→ POSIX（/c/...）；其余原样通过
to_posix() {
  case "$1" in
    [A-Za-z]:*)
      if command -v cygpath >/dev/null 2>&1; then
        cygpath -u "$1"
      else
        rest="${1#*:}"; rest="${rest#\\}"; rest="${rest//\\//}"
        printf '/%s/%s\n' "${1:0:1}" "$rest" | tr 'A-Z' 'a-z'
      fi
      ;;
    *) printf '%s\n' "$1" ;;
  esac
}

runner_temp_posix="$(to_posix "$runner_temp_win")"
workspace_posix="$(to_posix "$workspace_win")"
archive_dir_win="$runner_temp_win/corpus"
archive_dir_posix="$runner_temp_posix/corpus"
mkdir -p "$archive_dir_posix"

gh release download "$tag" \
  --repo "${GITHUB_REPOSITORY:?GITHUB_REPOSITORY is required}" \
  --pattern "$asset" \
  --dir "$archive_dir_win"
gh release download "$tag" \
  --repo "$GITHUB_REPOSITORY" \
  --pattern "$checksum" \
  --dir "$archive_dir_win"

release_json="$(gh release view "$tag" --repo "$GITHUB_REPOSITORY" --json assets)"
node - "$archive_dir_win" "$asset" "$release_json" <<'NODE'
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const sha256File = async (file) => {
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
};
(async () => {
  const [directory, assetName, payload] = process.argv.slice(2);
  const assets = JSON.parse(payload).assets || [];
  const zip = assets.find((a) => a.name === assetName);
  const sha = assets.find((a) => a.name === `${assetName}.sha256`);
  if (!zip || !sha) throw new Error('Corpus snapshot asset or checksum asset is missing');
  // ① 各资产对其 GitHub digest
  for (const a of [zip, sha]) {
    if (!/^sha256:[a-f0-9]{64}$/.test(a.digest || '')) {
      throw new Error(`Corpus asset has no SHA-256 digest: ${a.name}`);
    }
    const actual = await sha256File(path.join(directory, a.name));
    if (actual !== a.digest.slice('sha256:'.length)) {
      throw new Error(`Corpus asset SHA-256 mismatch: ${a.name}`);
    }
  }
  // ② zip 对随附之整包哈希档
  const line = fs.readFileSync(path.join(directory, `${assetName}.sha256`), 'utf8').trim();
  const expected = line.match(/^([a-f0-9]{64})/)?.[1];
  if (!expected) throw new Error('Corpus checksum file has an invalid format');
  const actual = await sha256File(path.join(directory, assetName));
  if (actual !== expected) throw new Error('Corpus snapshot SHA-256 mismatch (checksum file)');
})().catch((error) => { console.error(error); process.exitCode = 1; });
NODE

# 解包 —— 于 POSIX 目录内为之（盘符路径之 glob 不可靠）。
# ⚠ 须用 `-d`（解出至指定目录）—— Info-ZIP 之 unzip **无 `-C` 选项**
#   （Windows CI 实测：`-C` 被当文件名模式，报「filename not matched」而 exit 11）。
# Windows runner 未必预装 unzip，故以 Python 标准库作跨平台后备。
cd "$archive_dir_posix"
if command -v unzip >/dev/null 2>&1; then
  unzip -oq "$asset" -d "$workspace_posix"
elif command -v python >/dev/null 2>&1; then
  python -m zipfile -e "$asset" "$workspace_win"
else
  echo "::error::Cannot extract corpus snapshot: neither unzip nor Python is available"
  exit 127
fi

# ③ 解包后校 manifest：移动端语料包为硬校验（快照必含）；
#    桌面端语料包为软校验 —— 本快照仅含移动端（F-Droid 只构建
#    Android），桌面构建须另取语料源（见 docs/f-droid.md 与发布规划）。
if [[ ! -s "$workspace_posix/sutra-app/public/corpus/manifest.json" ]]; then
  echo "::error::Corpus snapshot is missing required file: sutra-app/public/corpus/manifest.json"
  exit 1
fi
if [[ ! -s "$workspace_posix/sutra-desktop/src-tauri/resources/corpus/manifest.json" ]]; then
  echo "::warning::语料快照无桌面端语料包（本快照仅含移动端）—— 桌面构建须另取语料源"
fi