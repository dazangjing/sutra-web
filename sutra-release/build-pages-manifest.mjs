#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

function packageDetails(asset) {
  // 变体包（如 Windows「7 兼容包」`sutra-windows-x64-win7-jk-v1.0.2.exe`）
  // 于「架构」之后、「jk」之前缀一节变体标识
  const modern = asset.name.match(
    /^sutra-(macos|windows|android|ios|ohos)-(x64|arm64|universal)(?:-([a-z0-9][a-z0-9-]*))?-jk-v(\d+\.\d+\.\d+)\.(dmg|msi|exe|apk|ipa|hap|app(?:\.zip)?)$/
  );
  if (modern) {
    const [, platform, arch, variant, version, ext] = modern;
    return variant ? { platform, arch, variant, version, ext } : { platform, arch, version, ext };
  }

  const legacy = asset.name.match(
    /^_?(\d+\.\d+\.\d+)_(x64|arm64|aarch64)(?:_zh-CN|-setup)?\.(dmg|msi|exe)$/
  );
  if (!legacy) return null;

  const [, version, sourceArch, ext] = legacy;
  return {
    platform: ext === 'dmg' ? 'macos' : 'windows',
    arch: sourceArch === 'aarch64' ? 'arm64' : sourceArch,
    version,
    ext,
  };
}

export function createManifest(release) {
  const packages = (release.assets || [])
    .map((asset) => {
      const details = packageDetails(asset);
      if (!details) return null;
      if (!asset.browser_download_url || !/^sha256:[a-f0-9]{64}$/.test(asset.digest || '')) {
        throw new Error(`Release asset lacks a download URL or SHA-256 digest: ${asset.name}`);
      }
      return {
        ...details,
        name: asset.name,
        size: asset.size,
        sha256: asset.digest.slice('sha256:'.length),
        packagedAt: asset.updated_at,
        path: asset.browser_download_url,
        source: asset.browser_download_url,
      };
    })
    .filter(Boolean);

  const versions = [...new Set(packages.map((pkg) => pkg.version))];
  if (versions.length !== 1) {
    throw new Error(`Expected one release version, found: ${versions.join(', ') || 'no packages'}`);
  }

  return {
    name: 'sutra-release',
    title: '阅藏',
    version: versions[0],
    generatedAt: new Date().toISOString(),
    packageCount: packages.length,
    packages,
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [inputPath, outputPath] = process.argv.slice(2);
  if (!inputPath || !outputPath) {
    throw new Error('Usage: node build-pages-manifest.mjs <github-release.json> <output.json>');
  }
  const releaseData = JSON.parse(await readFile(inputPath, 'utf8'));
  const releases = Array.isArray(releaseData) ? releaseData : [releaseData];
  const release = releases.find(
    (candidate) =>
      !candidate.draft &&
      (candidate.assets || []).some((asset) => packageDetails(asset))
  );
  if (!release) {
    throw new Error('No published release with recognized installer assets was found');
  }
  const manifest = createManifest(release);
  await writeFile(outputPath, `${JSON.stringify(manifest, null, 2)}\n`);
  const scriptPath = join(dirname(outputPath), 'release.js');
  await writeFile(
    scriptPath,
    `/* Generated from GitHub release ${release.tag_name}. */\nwindow.RELEASE_MANIFEST = ${JSON.stringify(manifest)};\n`
  );
  console.log(`Generated ${outputPath} and ${scriptPath} from ${release.tag_name}: ${manifest.packageCount} packages`);
}
