#!/usr/bin/env bash
# 下载并校验 CI 语料快照（分卷 tar.gz），展开入工作区。
#
# 分卷缘由：GitHub 单资产上限 2 GB，语料快照逾之，故切为 400 MB 分卷
# （`sutra-<tag>.part-aa` 起），并附 `sutra-<tag>.sha256`（整包哈希）。
#
# **Windows 路径之坑**（windows-latest 之 `runner.temp` 居 D 盘）：
# 原生 Windows 程序（`gh`、`node`）须 `D:\...` 式路径；而 bash／tar 若收到
# 盘符路径，GNU tar 将 `D:` 误判为远程主机（「Cannot connect to D:」）。
# 故本脚本分两式路径：`*_win` 供 gh／node，`*_posix` 供 bash 文件操作；
# 归并分卷更以**相对路径**为之，彻底避开盘符。

set -euo pipefail

tag="${1:?Usage: download-corpus-snapshot.sh <corpus-release-tag>}"
prefix="sutra-${tag}.part-"
checksum="sutra-${tag}.sha256"
archive_name="sutra-${tag}.tar.gz"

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
  --pattern "$prefix*" \
  --dir "$archive_dir_win"
gh release download "$tag" \
  --repo "$GITHUB_REPOSITORY" \
  --pattern "$checksum" \
  --dir "$archive_dir_win"

release_json="$(gh release view "$tag" --repo "$GITHUB_REPOSITORY" --json assets)"
node - "$archive_dir_win" "$prefix" "$checksum" "$release_json" <<'NODE'
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
(async () => {
  const [directory, prefix, checksumName, payload] = process.argv.slice(2);
  const assets = JSON.parse(payload).assets || [];
  const parts = assets.filter((asset) => asset.name.startsWith(prefix)).sort((a, b) => a.name.localeCompare(b.name));
  const checksumAsset = assets.find((asset) => asset.name === checksumName);
  if (!parts.length || !checksumAsset) throw new Error('Corpus snapshot parts or checksum asset are missing');
  for (let index = 0; index < parts.length; index += 1) {
    const suffix = String.fromCharCode(97 + Math.floor(index / 26), 97 + (index % 26));
    const expectedName = `${prefix}${suffix}`;
    if (parts[index].name !== expectedName) throw new Error(`Missing or unexpected corpus part: ${expectedName}`);
  }
  for (const asset of [...parts, checksumAsset]) {
    if (!/^sha256:[a-f0-9]{64}$/.test(asset.digest || '')) {
      throw new Error(`Corpus asset has no SHA-256 digest: ${asset.name}`);
    }
    const hash = createHash('sha256');
    const file = path.join(directory, asset.name);
    for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
    const actual = hash.digest('hex');
    if (actual !== asset.digest.slice('sha256:'.length)) {
      throw new Error(`Corpus asset SHA-256 mismatch: ${asset.name}`);
    }
  }
  const line = fs.readFileSync(path.join(directory, checksumName), 'utf8').trim();
  const expectedArchiveHash = line.match(/^([a-f0-9]{64})\s+sutra-[a-z0-9.-]+\.tar\.gz$/)?.[1];
  if (!expectedArchiveHash) throw new Error('Corpus checksum file has an invalid format');
  fs.writeFileSync(path.join(directory, 'expected.sha256'), expectedArchiveHash);
})().catch((error) => { console.error(error); process.exitCode = 1; });
NODE

# 归并分卷 —— 于 POSIX 目录内以相对路径为之（盘符路径之 glob／重定向皆不可靠）
cd "$archive_dir_posix"
shopt -s nullglob
parts=("$prefix"*)
if [ "${#parts[@]}" -eq 0 ]; then
  echo "::error::未找到分卷档：$archive_dir_posix/$prefix*"
  exit 1
fi
rm -f "$archive_name"
for part in "${parts[@]}"; do
  cat "$part" >> "$archive_name"
done
if [ ! -s "$archive_name" ]; then
  echo "::error::归并后之快照为空：$archive_dir_posix/$archive_name"
  exit 1
fi
ls -la
tar -tzf "$archive_name" >/dev/null
tar -xzf "$archive_name" -C "$workspace_posix"
for manifest in \
  "$workspace_posix/sutra-desktop/src-tauri/resources/corpus/manifest.json" \
  "$workspace_posix/sutra-app/public/corpus/manifest.json"; do
  if [[ ! -s "$manifest" ]]; then
    echo "::error::Corpus snapshot is missing required file: $manifest"
    exit 1
  fi
done
