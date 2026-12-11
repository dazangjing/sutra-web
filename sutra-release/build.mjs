#!/usr/bin/env node
/**
 * sutra-release · 构建脚本
 *
 * 扫描仓库根 `dist/` 下各平台之安装包，生成：
 *   1. `release.json` —— 机器可读之发布清单（平台／架构／版本／体积／SHA-256）
 *   2. `release.js`   —— 同一清单注入 `window.RELEASE_MANIFEST`（免 fetch，`file://` 亦可用）
 *   3. `packages/`    —— 指向 `dist/` 实际文件之符号链接（勿复制 800 MB 之体量）
 *   4. `privacy.html` —— 自 `packages/sutra-shared/public/privacy.md`
 *      （隐私声明之唯一真源）**整页**生成，故发布之声明与应用内声明恒同文；
 *      该页不与站内他页互链，亦不附加原文所无之文字
 *
 * 用法：
 *   node sutra-release/build.mjs
 *
 * 约定见根 AGENTS.md「打包产物之规范」：
 *   安装包命名 `sutra-{平台}-{架构缩写}-jk-v{版本}.{后缀}`。
 * 不符合命名之文件不入清单（仅警告），以免杂乱之原名入发行目录。
 */

import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { mkdir, readdir, lstat, rm, symlink, writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');
const distRoot = path.join(repoRoot, 'dist');

/**
 * 隐私声明页之正文区 —— 自 Markdown 真源生成
 *
 * 真源：`packages/sutra-shared/public/privacy.md`（唯一真源）；
 * 生成：应用内声明页之数据（`config/privacy.ts`）与本页之正文区。
 * 故发布之声明与应用内声明恒同文 —— 改文案只改 Markdown 一处。
 */
function buildPrivacyPage() {
  const py = process.platform === 'win32' ? 'python' : 'python3';
  const script = path.join(repoRoot, 'packages', 'sutra-shared', 'scripts', 'build-privacy.py');
  const res = spawnSync(py, [script], { cwd: repoRoot, stdio: 'inherit' });
  if (res.status !== 0) {
    throw new Error(`隐私声明生成失败（${res.status}）：${py} ${script}`);
  }
}

/** 平台 → dist 子目录与后缀（顺序即页面陈列序）
 *
 * ⚠ 鸿蒙之产物为 **`.app`**（AppGallery 之应用包格式，内含 entry-default.hap），
 * 非 `.hap`（后者为侧载用之单模块包）—— 见根 `AGENTS.md`「打包产物之规范」。
 * Windows 只出 NSIS `exe`（MSI 逾 WiX 单 CAB 之 65535 上限，不可出）。
 */
const PLATFORMS = [
  { key: 'macos', dir: 'sutra-macos', exts: ['dmg'] },
  { key: 'windows', dir: 'sutra-windows', exts: ['exe'] },
  { key: 'android', dir: 'sutra-android', exts: ['apk'] },
  { key: 'ios', dir: 'sutra-ios', exts: ['ipa'] },
  { key: 'ohos', dir: 'sutra-ohos', exts: ['app'] },
];

const NAME_RE = /^sutra-(macos|windows|android|ios|ohos)-(x64|arm64|universal)-jk-v(\d+\.\d+\.\d+)\.(dmg|exe|apk|ipa|app)$/;

/** SHA-256 缓存：按「文件名＋体积＋修改时间」判键，免重复哈希 800 MB 之体量 */
const CACHE_FILE = path.join(here, '.sha256-cache.json');
let cache = {};
try {
  cache = JSON.parse(await readFile(CACHE_FILE, 'utf8'));
} catch {
  /* 无缓存则从零起 */
}

async function sha256(file, key) {
  const cached = cache[key];
  if (cached) return cached;
  const hash = createHash('sha256');
  await new Promise((res, rej) => {
    createReadStream(file, { highWaterMark: 1 << 20 })
      .on('data', (d) => hash.update(d))
      .on('end', res)
      .on('error', rej);
  });
  const hex = hash.digest('hex');
  cache[key] = hex;
  return hex;
}

/* ── 隐私声明页：自 Markdown 真源生成正文区 ───────────────── */

buildPrivacyPage();

/* ── 扫描 dist/ ─────────────────────────────────────────── */

const packages = [];
const warnings = [];

for (const p of PLATFORMS) {
  const dir = path.join(distRoot, p.dir);
  let entries = [];
  try {
    entries = await readdir(dir);
  } catch {
    continue; // 目录不存在（如 windows 未打包）
  }
  for (const name of entries) {
    if (name.startsWith('.')) continue;
    const abs = path.join(dir, name);
    const st = await lstat(abs);
    if (!st.isFile()) continue;
    const m = name.match(NAME_RE);
    if (!m) {
      warnings.push(`跳过不符合命名规范之文件：dist/${p.dir}/${name}`);
      continue;
    }
    const [, platform, arch, version, ext] = m;
    const key = `${name}:${st.size}:${st.mtimeMs}`;
    const sha = await sha256(abs, key);
    packages.push({
      platform,
      arch,
      version,
      ext,
      name,
      size: st.size,
      sha256: sha,
      packagedAt: new Date(st.mtimeMs).toISOString(),
      path: `packages/${name}`,
      source: `dist/${p.dir}/${name}`,
    });
  }
}

const version = packages.length
  ? [...new Set(packages.map((x) => x.version))].sort((a, b) =>
      b.localeCompare(a, undefined, { numeric: true })
    )[0]
  : null;

const manifest = {
  name: 'sutra-release',
  title: '阅藏',
  version,
  generatedAt: new Date().toISOString(),
  packageCount: packages.length,
  packages,
};

await writeFile(path.join(here, 'release.json'), JSON.stringify(manifest, null, 2) + '\n');
await writeFile(path.join(here, 'release.js'), `/* 由 build.mjs 生成，勿手改 */\nwindow.RELEASE_MANIFEST = ${JSON.stringify(manifest)};\n`);
await writeFile(CACHE_FILE, JSON.stringify(cache, null, 2) + '\n');

/* ── 同步 packages/ 符号链接 ─────────────────────────────── */

await mkdir(path.join(here, 'packages'), { recursive: true });
const wanted = new Set(packages.map((x) => x.name));
for (const entry of await readdir(path.join(here, 'packages'))) {
  if (!wanted.has(entry)) {
    const abs = path.join(here, 'packages', entry);
    const st = await lstat(abs);
    if (st.isSymbolicLink()) {
      await rm(abs);
      console.log(`- 移除失效链接 packages/${entry}`);
    } else {
      warnings.push(`packages/${entry} 非符号链接且不在清单，未动`);
    }
  }
}
for (const pkg of packages) {
  const link = path.join(here, 'packages', pkg.name);
  const target = path.join('..', '..', pkg.source);
  try {
    const st = await lstat(link);
    if (st.isSymbolicLink()) {
      const cur = await readFile(link, { encoding: 'utf8' }).catch(() => null);
      if (cur === null) await rm(link);
      else {
        // 已为符号链接：核对指向
        const real = path.resolve(path.join(here, 'packages'), cur);
        if (real !== path.resolve(here, target)) {
          await rm(link);
          await symlink(target, link, 'junction');
        }
        continue;
      }
    }
  } catch {
    /* 不存在，创建 */
  }
  await symlink(target, link, 'junction');
}

/* ── 汇总 ───────────────────────────────────────────────── */

const fmt = (n) => (n >= 1 << 30 ? `${(n / (1 << 30)).toFixed(1)} GB` : `${(n / (1 << 20)).toFixed(1)} MB`);
console.log(`版本 v${version}，共 ${packages.length} 件安装包：`);
for (const p of packages) console.log(`  ${p.name}  ${fmt(p.size)}  ${p.sha256.slice(0, 12)}…`);
for (const w of warnings) console.warn(`警告：${w}`);
console.log('→ release.json / release.js / packages/ 已更新');
