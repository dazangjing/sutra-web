import assert from 'node:assert/strict';
import test from 'node:test';
import { createManifest } from './build-pages-manifest.mjs';

test('includes every v1.0.0 installer, including the zipped OHOS app', () => {
  const names = [
    'sutra-macos-arm64-jk-v1.0.0.dmg',
    'sutra-windows-x64-jk-v1.0.0.exe',
    'sutra-android-universal-jk-v1.0.0.apk',
    'sutra-ios-arm64-jk-v1.0.0.ipa',
    'sutra-ohos-universal-jk-v1.0.0.app.zip',
  ];
  const release = {
    assets: names.map((name) => ({
      name,
      size: 1,
      digest: `sha256:${'a'.repeat(64)}`,
      browser_download_url: `https://example.test/${name}`,
    })),
  };

  const manifest = createManifest(release);

  assert.equal(manifest.packageCount, 5);
  assert.deepEqual(
    manifest.packages.map(({ platform, ext }) => [platform, ext]),
    [
      ['macos', 'dmg'],
      ['windows', 'exe'],
      ['android', 'apk'],
      ['ios', 'ipa'],
      ['ohos', 'app.zip'],
    ],
  );
});
