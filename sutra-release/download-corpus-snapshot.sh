#!/usr/bin/env bash
set -euo pipefail

tag="${1:?Usage: download-corpus-snapshot.sh <corpus-release-tag>}"
prefix="sutra-${tag}.part-"
checksum="sutra-${tag}.sha256"
archive_dir="${RUNNER_TEMP:?RUNNER_TEMP is required}/corpus"
archive="$archive_dir/sutra-${tag}.tar.gz"
mkdir -p "$archive_dir"

gh release download "$tag" \
  --repo "${GITHUB_REPOSITORY:?GITHUB_REPOSITORY is required}" \
  --pattern "$prefix*" \
  --dir "$archive_dir"
gh release download "$tag" \
  --repo "$GITHUB_REPOSITORY" \
  --pattern "$checksum" \
  --dir "$archive_dir"

release_json="$(gh release view "$tag" --repo "$GITHUB_REPOSITORY" --json assets)"
node - "$archive_dir" "$prefix" "$checksum" "$release_json" <<'NODE'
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

for part in "$archive_dir"/"$prefix"*; do
  cat "$part" >> "$archive"
done
node - "$archive" "$archive_dir/expected.sha256" <<'NODE'
const fs = require('node:fs');
const { createHash } = require('node:crypto');
(async () => {
  const [file, expectedFile] = process.argv.slice(2);
  const expected = fs.readFileSync(expectedFile, 'utf8').trim();
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  const actual = hash.digest('hex');
  if (actual !== expected) throw new Error(`Reassembled corpus SHA-256 mismatch: ${actual}`);
})().catch((error) => { console.error(error); process.exitCode = 1; });
NODE
if [[ "${RUNNER_OS:-}" == "Windows" ]]; then
  tar --force-local -tzf "$archive" >/dev/null
  tar --force-local -xzf "$archive" -C "${GITHUB_WORKSPACE:?GITHUB_WORKSPACE is required}"
else
  tar -tzf "$archive" >/dev/null
  tar -xzf "$archive" -C "${GITHUB_WORKSPACE:?GITHUB_WORKSPACE is required}"
fi
for manifest in \
  "$GITHUB_WORKSPACE/sutra-desktop/src-tauri/resources/corpus/manifest.json" \
  "$GITHUB_WORKSPACE/sutra-app/public/corpus/manifest.json"; do
  if [[ ! -s "$manifest" ]]; then
    echo "::error::Corpus snapshot is missing required file: $manifest"
    exit 1
  fi
done
