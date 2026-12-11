// 阅藏 · 版本号之单一真源
//
// **版本号定于仓库根之 `version` 文件**（纯文本一行，如 `1.0.2`）——
// 全仓唯一真源；各端工程（tauri.conf.json／package.json／build.gradle／
// app.json5／project.pbxproj）中之版本字段**皆由本脚本同步**，
// 勿手改（手改则「版本一致」之校验即告警）。
//
// **为何不依赖 AGC profile 之 `version-name`** —— 实测（2026-12-07 查证）：
// profile 内之 `version-name`／`version-code` 乃 **AppProvision（描述文件）
// 规范本身之版本**（2026-11-29 自动签名之 debug profile 载 `2.0.0`/`2`，
// 而彼时应用为 `0.1.0`/`code 1`；debug 与 release、历次下载恒为此值），
// **与应用之版本无关**。旧记述「profile 之 version-name 须与应用一致，
// 否则报 993」**乃误** —— 曾据此误改应用版本号，白绕路，勿复。
//
// 用法：
//   node sutra_lib_tool/scripts/version.mjs            # 显示当前版本与各档一致性
//   node sutra_lib_tool/scripts/version.mjs --check    # 只校验（有漂移则退出码 1）
//   node sutra_lib_tool/scripts/version.mjs --set 1.0.2  # 定版本并同步各档
//
// ⚠ **`versionCode`（安卓）／`CURRENT_PROJECT_VERSION`（iOS）／鸿蒙
// `versionCode` 者为「递增之构建计数」**，与 semver 无关 —— 应用商店据其
// 判新旧，故**只增不减**；其递增由发版流程（`release.mjs`）为之，
// 本脚本**不动**。

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const repoRoot = resolve(here, '..', '..');

/** 版本真源文件（相对仓库根） */
export const VERSION_FILE = 'version';

/** 版本字段所在（相对仓库根）与各自之「取值」／「改写」式 —— 单一真源。
 *
 * `read`：自该档取出版本号（正则第一个命中即顶层字段）。
 * `write`：将版本号写入该档（保持原格式，仅换版本号）。
 */
export const VERSION_FILES = [
  {
    rel: 'sutra-desktop/src-tauri/tauri.conf.json',
    read: (s) => s.match(/"version"\s*:\s*"([^"]+)"/)?.[1] ?? null,
    write: (s, v) => s.replace(/("version"\s*:\s*)"[^"]*"/, `$1"${v}"`),
  },
  {
    rel: 'sutra-desktop/package.json',
    read: (s) => s.match(/"version"\s*:\s*"([^"]+)"/)?.[1] ?? null,
    write: (s, v) => s.replace(/("version"\s*:\s*)"[^"]*"/, `$1"${v}"`),
  },
  {
    rel: 'sutra-app/package.json',
    read: (s) => s.match(/"version"\s*:\s*"([^"]+)"/)?.[1] ?? null,
    write: (s, v) => s.replace(/("version"\s*:\s*)"[^"]*"/, `$1"${v}"`),
  },
  {
    rel: 'sutra-app/android/app/build.gradle',
    read: (s) => s.match(/versionName\s*"([^"]+)"/)?.[1] ?? null,
    write: (s, v) => s.replace(/versionName\s*"[^"]*"/, `versionName "${v}"`),
  },
  {
    rel: 'sutra-app/ohos/AppScope/app.json5',
    read: (s) => s.match(/"versionName"\s*:\s*"([^"]+)"/)?.[1] ?? null,
    write: (s, v) => s.replace(/("versionName"\s*:\s*)"[^"]*"/, `$1"${v}"`),
  },
  {
    rel: 'sutra-app/ios/App/App.xcodeproj/project.pbxproj',
    read: (s) => s.match(/MARKETING_VERSION\s*=\s*([^;]+);/)?.[1]?.trim() ?? null,
    write: (s, v) => s.replace(/MARKETING_VERSION\s*=\s*[^;]+;/g, `MARKETING_VERSION = ${v};`),
  },
  {
    rel: 'package.json',
    read: (s) => s.match(/"version"\s*:\s*"([^"]+)"/)?.[1] ?? null,
    write: (s, v) => s.replace(/("version"\s*:\s*)"[^"]*"/, `$1"${v}"`),
  },
  {
    rel: 'packages/sutra-shared/package.json',
    read: (s) => s.match(/"version"\s*:\s*"([^"]+)"/)?.[1] ?? null,
    write: (s, v) => s.replace(/("version"\s*:\s*)"[^"]*"/, `$1"${v}"`),
  },
  {
    // 发布站首页之版本（首屏大字与页眉徽标同出此一处）
    rel: 'sutra-release/index.html',
    read: (s) => s.match(/data-current-version="([^"]+)"/)?.[1] ?? null,
    write: (s, v) =>
      s
        .replace(/data-current-version="[^"]*"/, `data-current-version="${v}"`)
        .replace(/(id="ver-badge"[^>]*>)[^<]*(<)/, `$1v${v}$2`)
        .replace(/(id="hero-ver"[^>]*>)[^<]*(<)/, `$1v${v}$2`),
  },
];

const SEMVER = /^\d+\.\d+\.\d+$/;

/** 读根 `version` 文件之版本号（真源） */
export function readVersion(root = repoRoot) {
  const path = join(root, VERSION_FILE);
  if (!existsSync(path)) {
    throw new Error(
      `缺版本真源文件：${VERSION_FILE}（仓库根）—— ` +
        `建之并写入 x.y.z（如 1.0.2）；勿于各端工程内手改版本号。`,
    );
  }
  const v = readFileSync(path, 'utf8').trim();
  if (!SEMVER.test(v)) {
    throw new Error(`版本真源文件 ${VERSION_FILE} 之内容不合：${JSON.stringify(v)}（须为 x.y.z）`);
  }
  return v;
}

/** 各档之版本号（相对根） */
export function readAllVersions(root = repoRoot) {
  const out = {};
  for (const f of VERSION_FILES) {
    const abs = join(root, f.rel);
    out[f.rel] = existsSync(abs) ? f.read(readFileSync(abs, 'utf8')) : null;
  }
  return out;
}

/** 与真源不符之档 */
export function drift(root = repoRoot, version = readVersion(root)) {
  // 防呆：首参若为版本号（形如 x.y.z），则系误用 —— 显式报错，
  // 免得静默去查「1.0.2/version」而误报「缺版本真源文件」。
  if (typeof root === 'string' && /^\d+\.\d+\.\d+$/.test(root)) {
    throw new Error(
      `drift(root, version) 之首参应为仓库根；所给「${root}」形似版本号 —— ` +
        `请写作 drift(repoRoot, version)。`,
    );
  }
  const bad = [];
  for (const [rel, got] of Object.entries(readAllVersions(root))) {
    if (got !== version) bad.push({ rel, got });
  }
  return bad;
}

/**
 * 定版本：写根 `version` 文件并同步各档（**不动 versionCode**）。
 * @returns {{changed: string[], drift: {rel: string, got: string|null}[]}}
 */
export function setVersion(version, root = repoRoot) {
  if (!SEMVER.test(version)) throw new Error(`版本号须为 x.y.z：${version}`);
  const changed = [];
  const path = join(root, VERSION_FILE);
  const prev = existsSync(path) ? readFileSync(path, 'utf8').trim() : null;
  if (prev !== version) {
    writeFileSync(path, `${version}\n`, 'utf8');
    changed.push(VERSION_FILE);
  }
  for (const f of VERSION_FILES) {
    const abs = join(root, f.rel);
    if (!existsSync(abs)) continue;
    const before = readFileSync(abs, 'utf8');
    const after = f.write(before, version);
    if (after !== before) {
      writeFileSync(abs, after, 'utf8');
      changed.push(f.rel);
    }
  }
  return { changed, drift: drift(root, version) };
}

// ── 命令行 ──────────────────────────────────────────────────────────────

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const argv = process.argv.slice(2);
  const setIdx = argv.indexOf('--set');
  if (setIdx >= 0) {
    const v = argv[setIdx + 1];
    if (!v) {
      console.error('用法：version.mjs --set <x.y.z>');
      process.exit(1);
    }
    const { changed, drift: bad } = setVersion(v);
    console.log(`版本真源 → ${v}`);
    console.log(changed.length ? `已同步：${changed.join('、')}` : '（无档需改）');
    if (bad.length) {
      console.error(`✗ 仍有档未同步：${bad.map((b) => `${b.rel}（${b.got ?? '缺失'}）`).join('、')}`);
      process.exit(1);
    }
    console.log('✓ 全仓版本一致');
  } else if (argv.includes('--check')) {
    const v = readVersion();
    const bad = drift();
    console.log(`版本真源（${VERSION_FILE}）：${v}`);
    for (const [rel, got] of Object.entries(readAllVersions())) {
      console.log(`  ${got === v ? '✓' : '✗'} ${rel}：${got ?? '（未识别）'}`);
    }
    if (bad.length) {
      console.error(`✗ ${bad.length} 处与真源不符 —— 改之：node sutra_lib_tool/scripts/version.mjs --set ${v}`);
      process.exit(1);
    }
    console.log('✓ 全仓版本一致');
  } else {
    const v = readVersion();
    console.log(`当前版本（${VERSION_FILE}）：${v}`);
    for (const [rel, got] of Object.entries(readAllVersions())) {
      console.log(`  ${got === v ? '✓' : '✗'} ${rel}：${got ?? '（未识别）'}`);
    }
    const bad = drift();
    if (bad.length) {
      console.log(`\n有 ${bad.length} 处未同步 —— 改之：node sutra_lib_tool/scripts/version.mjs --set ${v}`);
    }
  }
}
