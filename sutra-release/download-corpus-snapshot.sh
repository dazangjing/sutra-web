#!/usr/bin/env bash
set -euo pipefail

tag="${1:?Usage: download-corpus-snapshot.sh <corpus-release-tag>}"
asset="sutra-${tag}.tar.gz"
archive_dir="${RUNNER_TEMP:?RUNNER_TEMP is required}/corpus"
archive="$archive_dir/$asset"
mkdir -p "$archive_dir"

gh release download "$tag" \
  --repo "${GITHUB_REPOSITORY:?GITHUB_REPOSITORY is required}" \
  --pattern "$asset" \
  --dir "$archive_dir"

release_json="$(gh release view "$tag" --repo "$GITHUB_REPOSITORY" --json assets)"
expected="$(node - "$asset" "$release_json" <<'NODE'
const [name, payload] = process.argv.slice(2);
const asset = JSON.parse(payload).assets?.find((item) => item.name === name);
if (!asset || !/^sha256:[a-f0-9]{64}$/.test(asset.digest || '')) {
  throw new Error(`Corpus asset has no SHA-256 digest: ${name}`);
}
process.stdout.write(asset.digest.slice('sha256:'.length));
NODE
)"
node - "$archive" "$expected" <<'NODE'
const fs = require('node:fs');
const { createHash } = require('node:crypto');
(async () => {
  const [file, expected] = process.argv.slice(2);
  if (!/^[a-f0-9]{64}$/.test(expected || '')) throw new Error('Corpus asset has no SHA-256 digest');
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  const actual = hash.digest('hex');
  if (actual !== expected) throw new Error(`Corpus SHA-256 mismatch: ${actual}`);
})().catch((error) => { console.error(error); process.exitCode = 1; });
NODE

tar -xzf "$archive" -C "${GITHUB_WORKSPACE:?GITHUB_WORKSPACE is required}"
for manifest in \
  "$GITHUB_WORKSPACE/sutra-desktop/src-tauri/resources/corpus/manifest.json" \
  "$GITHUB_WORKSPACE/sutra-app/public/corpus/manifest.json"; do
  if [[ ! -s "$manifest" ]]; then
    echo "::error::Corpus snapshot is missing required file: $manifest"
    exit 1
  fi
done
