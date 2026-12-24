#!/usr/bin/env node
/**
 * sutra_lib_tool · release —— 一键发布工具
 *
 * 用法：
 *   node sutra_lib_tool/scripts/release.mjs <版本号> [选项]
 *   python3 sutra_lib_tool/main.py release <版本号> [选项]     # 同一入口
 *
 *   <版本号>    目标版本（如 1.0.2；可带 v 前缀）。**可省** ——
 *               默认取**仓库根之 `version` 文件**（版本号之唯一真源）。
 *               所给与真源不同时，以所给为准并**写回真源**
 *               （再由 `version.mjs` 同步各端工程）。
 *               各端工程（tauri.conf.json／package.json／build.gradle／
 *               app.json5／pbxproj）内之版本字段皆为「同步之处」，勿手改。
 *
 * 选项：
 *   --tag <tag>      指定发布 tag（默认依版本推导：0.2.0 → v0.2，0.2.1 → v0.2.1）
 *   --no-build       跳过本地构建（复用 dist/ 现有安装包）
 *   --no-ci          跳过 GitHub 远端 Windows 构建（仅发布本地产物）
 *   --no-push        跳过 commit／push（假定仓库已就绪）
 *   --skip-site      跳过发布站（yuezang-site）之同步（旧名 --skip-pages 仍可用）
 *   --force-tag      远端 tag 指向无关提交时，强制移动至当前 HEAD
 *
 * 流程（版本号之外无其他输入）：
 *   1. 版本同步 —— 写根 `version` 文件并同步各端工程之版本字段
 *      （由 `version.mjs` 司之；`versionCode` 等构建计数于此 +1），并提交推送；
 *   2. 本地构建 —— build-dist.mjs 之 macos（dmg）与 ohos（**app**）目标；
 *   3. 推送 tag —— v0.2 式 tag（已存在且为本 HEAD 之祖先者自动前移）；
 *   4. 云端构建 —— 复用进行中者，或 dispatch release-app.yml（build_macos=false）
 *      专出 Windows（msi／nsis），轮询至完成；
 *   5. 上传本地 dmg／app 至该 release；
 *   6. 定稿 —— 名称「阅藏 <tag>」、说明取自 CHANGELOG.md 相应版本之小节
 *      （无则用默认文案），转正式发布（draft=false）；
 *   7. 同步发布站 —— 独立仓库 `dazangjing/yuezang-site`（默认本仓库之兄弟目录）
 *      之 `sync-release.mjs`：自 GitHub Releases 生成清单、更新首页版本号
 *      与下载地址，提交并推送。
 *
 * 前置：`gh` 已登录且具 `repo` 与 `workflow` scope（`gh auth status` 可查）；
 * macOS 本机构建须用 Homebrew 之 node（DSH 运行时之 node 无 Team ID，
 * rolldown 之原生绑定不能载入）—— 本脚本于 darwin 自动把 /opt/homebrew/bin
 * 置于 PATH 之首。
 */

import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { platform } from 'node:os';
import { readVersion as readVersionFromRoot, setVersion } from './version.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../..');

// macOS：Homebrew 之 node／pnpm／gh 须居 PATH 之首（理由见上）
if (platform() === 'darwin' && existsSync('/opt/homebrew/bin')) {
  process.env.PATH = `/opt/homebrew/bin:${process.env.PATH ?? ''}`;
}

// ── 参数 ──────────────────────────────────────────────────────────────

function fail(msg) {
  console.error(`✗ ${msg}`);
  process.exit(1);
}

const argv = process.argv.slice(2);
const flags = new Set(argv.filter((a) => a.startsWith('--')));
function flagValue(name) {
  const i = argv.indexOf(name);
  if (i === -1) return undefined;
  const v = argv[i + 1];
  if (!v || v.startsWith('--')) fail(`${name} 须带值`);
  return v;
}
const positional = [];
for (let i = 0; i < argv.length; i += 1) {
  if (argv[i].startsWith('--')) {
    if (argv[i] === '--tag') i += 1; // 消费其值
    continue;
  }
  positional.push(argv[i]);
}
if (positional.length > 1) {
  fail('用法：release.mjs [版本号] [选项]（版本号如 1.0.2；省略则取根 `version` 文件）');
}
// 版本号之真源为**仓库根之 `version` 文件**；所给参数若与之不同，
// 则以所给为准并写回真源（如此「一处定，全仓随之」）。
const versionArg = positional[0] ? positional[0].replace(/^v/i, '') : readVersionFromRoot();
const m = versionArg.match(/^(\d+)\.(\d+)\.(\d+)$/);
if (!m) fail(`版本号须为 x.y.z 形式：${versionArg}`);
const [_, MAJ, MIN, PATCH] = m;
const VERSION = `${MAJ}.${MIN}.${PATCH}`;
const tag = flagValue('--tag') ?? `v${MAJ}.${MIN}${PATCH === '0' ? '' : `.${PATCH}`}`;
const NO_BUILD = flags.has('--no-build');
const NO_CI = flags.has('--no-ci');
const NO_PUSH = flags.has('--no-push');
const SKIP_PAGES = flags.has('--skip-pages') || flags.has('--skip-site');
const FORCE_TAG = flags.has('--force-tag');

// ── 子进程 ────────────────────────────────────────────────────────────

function sh(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, {
    cwd: opts.cwd ?? repoRoot,
    env: process.env,
    stdio: opts.capture ? ['ignore', 'pipe', 'inherit'] : 'inherit',
  });
  if (res.status !== 0) throw new Error(`命令失败（${res.status}）：${cmd} ${args.join(' ')}`);
  return res;
}
function shOut(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, {
    cwd: opts.cwd ?? repoRoot,
    env: process.env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  if (res.status !== 0) throw new Error(`命令失败（${res.status}）：${cmd} ${args.join(' ')}`);
  return res.stdout.trim();
}
function shOk(cmd, args) {
  return spawnSync(cmd, args, { cwd: repoRoot, stdio: 'ignore' }).status === 0;
}

/**
 * 带重试之 shOut —— GitHub API 偶发瞬断（EOF／超时），
 * 轮询与上传等幂等调用不应因一次网络抖动而中断发布。
 */
async function shOutRetry(fn, attempts = 6, baseMs = 10_000) {
  let lastErr;
  for (let i = 1; i <= attempts; i += 1) {
    try {
      return fn();
    } catch (e) {
      lastErr = e;
      if (i === attempts) break;
      const waitMs = baseMs * i;
      console.log(`  ⚠ API 暂不可达（${i}/${attempts}），${waitMs / 1000}s 后重试…`);
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
  throw lastErr;
}
async function shRetry(fn, attempts = 6, baseMs = 10_000) {
  let lastErr;
  for (let i = 1; i <= attempts; i += 1) {
    try {
      return fn();
    } catch (e) {
      lastErr = e;
      if (i === attempts) break;
      const waitMs = baseMs * i;
      console.log(`  ⚠ API 暂不可达（${i}/${attempts}），${waitMs / 1000}s 后重试…`);
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
  throw lastErr;
}

if (!shOk('gh', ['auth', 'status'])) {
  fail('gh 未登录（或无 repo／workflow 权限）—— 先跑 `gh auth login`');
}
const ghRepo = await shOutRetry(() => shOut('gh', ['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner']));
const branch = shOut('git', ['rev-parse', '--abbrev-ref', 'HEAD']);

console.log(`\n═══ 发布阅藏 ${VERSION}（tag ${tag} · 仓库 ${ghRepo} · 分支 ${branch}）═══`);

// ── 1. 版本同步 ───────────────────────────────────────────────────────

// **真源＝仓库根之 `version` 文件**；各端工程内之版本字段为「同步之处」。
// 所给参数若与真源不同 → 以所给为准并写回真源（`version.mjs --set`）。
const rootVersion = readVersionFromRoot();
if (VERSION !== rootVersion) {
  console.log(`  版本真源（version 文件）：${rootVersion} → ${VERSION}（以所给为准）`);
}
const { changed: versionFiles } = setVersion(VERSION);
console.log(`\n── 1/7 版本同步（真源 ${VERSION}；已同步 ${versionFiles.length} 处）`);

/** 构建计数（versionCode／CURRENT_PROJECT_VERSION）—— 只增不减，**不随**语义版本 */
const BUILD_COUNTER_FILES = [
  [
    'sutra-app/android/app/build.gradle',
    (s) => s.replace(/versionCode\s+(\d+)/, (_, n) => `versionCode ${Number(n) + 1}`),
  ],
  [
    'sutra-app/ohos/AppScope/app.json5',
    (s) => s.replace(/("versionCode"\s*:\s*)(\d+)/, (_, p, n) => `${p}${Number(n) + 1}`),
  ],
];

const changed = [];
for (const [rel, transform] of BUILD_COUNTER_FILES) {
  const abs = join(repoRoot, rel);
  if (!existsSync(abs)) {
    console.warn(`  ⚠ 构建计数档缺失，跳过：${rel}`);
    continue;
  }
  const before = readFileSync(abs, 'utf8');
  const after = transform(before);
  if (after === before) continue;
  writeFileSync(abs, after, 'utf8');
  changed.push(rel);
}
if (changed.length) {
  console.log(`  构建计数已递增：${changed.join('、')}`);
}
if (versionFiles.length) {
  console.log(`  版本字段已同步：${versionFiles.join('、')}`);
}
if (!NO_PUSH && versionFiles.length + changed.length > 0) {
  sh('git', ['add', ...versionFiles, ...changed]);
  sh('git', ['commit', '-m', `发布阅藏 ${tag}`]);
  console.log(`  已提交：${[...versionFiles, ...changed].join('、')}`);
} else if (versionFiles.length + changed.length > 0) {
  console.log(`  已改写（--no-push，未提交）`);
} else {
  console.log('  版本已一致，无需改写');
}

// ── 2. 本地构建（dmg + hap）───────────────────────────────────────────

console.log(`\n── 2/7 本地构建（${NO_BUILD ? '跳过（--no-build）' : 'macos dmg + ohos app'}）`);
if (!NO_BUILD) {
  sh('node', [join(repoRoot, 'sutra_lib_tool', 'scripts', 'build-dist.mjs'), 'macos', '--no-clean']);
  sh('node', [join(repoRoot, 'sutra_lib_tool', 'scripts', 'build-dist.mjs'), 'ohos', '--no-clean']);
}
const hostArch = process.arch === 'arm64' ? 'arm64' : 'x64';
const localAssets = [];
const dmgPath = join(repoRoot, 'dist', 'sutra-macos', `sutra-macos-${hostArch}-jk-v${VERSION}.dmg`);
// 鸿蒙产 `.app`（AppGallery 之应用包格式）—— 非 `.hap`（侧载调试用）
const appPath = join(repoRoot, 'dist', 'sutra-ohos', `sutra-ohos-universal-jk-v${VERSION}.app`);
for (const [p, label] of [[dmgPath, 'macOS dmg'], [appPath, '鸿蒙 app']]) {
  if (existsSync(p)) localAssets.push(p);
  else if (platform() === 'darwin') fail(`缺少本地产物：${p}（${label}）—— 先跑 build-dist.mjs 对应目标，或确认 --no-build 所指存在`);
  else console.warn(`  ⚠ 无本地 ${label}（非 macOS 主机？）：${p}`);
}
if (!localAssets.length) fail('无任何本地安装包可发布');
// 安卓 apk 与 iOS ipa 亦本地产物（build-dist.mjs 之 android／ios 目标）——
// 存在即同发（v1.0.0 之 release 五件俱备），缺失仅警示不阻断。
for (const [p, label] of [
  [join(repoRoot, 'dist', 'sutra-android', `sutra-android-universal-jk-v${VERSION}.apk`), 'Android apk'],
  [join(repoRoot, 'dist', 'sutra-ios', `sutra-ios-arm64-jk-v${VERSION}.ipa`), 'iOS ipa'],
]) {
  if (existsSync(p)) localAssets.push(p);
  else console.warn(`  ⚠ 无本地 ${label}（此项跳过）：${p}`);
}
for (const p of localAssets) console.log(`  ✓ ${p.replace(repoRoot + '/', '')}`);

// ── 3. 推送与 tag ─────────────────────────────────────────────────────

console.log(`\n── 3/7 推送与 tag（${tag}）`);
if (!NO_PUSH) {
  const localSha = shOut('git', ['rev-parse', 'HEAD']);
  const remoteSha = shOk('git', ['rev-parse', `--verify`, `refs/remotes/origin/${branch}`])
    ? shOut('git', ['rev-parse', `refs/remotes/origin/${branch}`])
    : null;
  if (remoteSha !== localSha) {
    await shRetry(() => sh('git', ['push', 'origin', `HEAD:refs/heads/${branch}`]));
    console.log(`  已推送 ${branch}（${localSha.slice(0, 7)}）`);
  } else {
    console.log(`  ${branch} 已与远端一致（${localSha.slice(0, 7)}）`);
  }
}

{
  const lsRemote = () => {
    const ls = spawnSync('git', ['ls-remote', '--tags', 'origin', `refs/tags/${tag}`], { cwd: repoRoot, encoding: 'utf8' });
    if (ls.status !== 0) throw new Error('查询远端 tag 失败（git ls-remote）');
    return ls.stdout.trim().split(/\s+/)[0];
  };
  const sha = await shOutRetry(lsRemote, 8);
  const head = shOut('git', ['rev-parse', 'HEAD']);
  if (!sha) {
    if (NO_PUSH) fail(`tag ${tag} 不存在于远端（--no-push 下不能创建）`);
    sh('git', ['tag', tag, 'HEAD']);
    await shRetry(() => sh('git', ['push', 'origin', tag]));
    console.log(`  已创建并推送 tag ${tag} → ${head.slice(0, 7)}`);
  } else if (sha === head) {
    console.log(`  tag ${tag} 已指向 HEAD（${sha.slice(0, 7)}）`);
  } else if (NO_PUSH) {
    fail(`tag ${tag} 指向 ${sha.slice(0, 7)}，而本地 HEAD 为 ${head.slice(0, 7)}（--no-push 下不移动）`);
  } else {
    const isAncestor = shOk('git', ['merge-base', '--is-ancestor', sha, 'HEAD']);
    if (!isAncestor && !FORCE_TAG) {
      fail(`tag ${tag} 指向 ${sha.slice(0, 7)}，与当前 HEAD（${head.slice(0, 7)}）无祖先关系 —— 加 --force-tag 强制移动，或 --tag 换名`);
    }
    console.log(`  ⚠ tag ${tag} 现指向 ${sha.slice(0, 7)}，将移动至 ${head.slice(0, 7)}（${isAncestor ? '原指向为 HEAD 之祖先' : '--force-tag 强制'}）`);
    sh('git', ['tag', '-f', tag, 'HEAD']);
    await shRetry(() => sh('git', ['push', 'origin', '--force', `refs/tags/${tag}`]));
  }
}

// ── 4. 云端构建（Windows）────────────────────────────────────────────

console.log(`\n── 4/7 云端 Windows 构建（${NO_CI ? '跳过（--no-ci）' : 'release-app.yml'}）`);
if (!NO_CI) {
  const wfId = shOut('gh', [
    'api', `repos/${ghRepo}/actions/workflows`,
    '--jq', '.workflows[] | select(.path == ".github/workflows/release-app.yml") | .id',
  ]);
  if (!/^\d+$/.test(wfId)) fail('找不到工作流 release-app.yml');

  // 复用进行中者（如已有同分支之 dispatch），免得并行两次。
  // 注：REST 之 `workflow_id` 查询参数实测被忽略（CodeQL／Pages 等运行
  // 亦混入返回），故于客户端按运行之 `workflow_id` 字段过滤。
  const findRun = (status) => {
    const out = shOut('gh', ['api', `repos/${ghRepo}/actions/runs?per_page=30&status=${status}`]);
    const runs = JSON.parse(out).workflow_runs ?? [];
    return runs.find((r) => Number(r.workflow_id) === Number(wfId) && r.head_branch === branch) ?? null;
  };
  let run = await shOutRetry(() => findRun('in_progress') ?? findRun('queued'));
  let runUrl;
  if (run) {
    runUrl = run.html_url;
    console.log(`  复用进行中之运行：${runUrl}`);
  } else {
    await shRetry(() => sh('gh', ['workflow', 'run', 'release-app.yml', '--ref', branch,
      '-f', `release_tag=${tag}`, '-f', 'build_macos=false']));
    console.log(`  已 dispatch（release_tag=${tag}, build_macos=false），等待新运行…`);
    const t0 = Date.now();
    for (;;) {
      await new Promise((r) => setTimeout(r, 10_000));
      run = await shOutRetry(() => findRun('in_progress') ?? findRun('queued') ?? findRun('completed'));
      if (run && run.created_at > new Date(t0 - 30_000).toISOString()) break;
      if (Date.now() - t0 > 120_000) fail('dispatch 后 2 分钟仍未见新运行 —— 请查仓库 Actions');
    }
    runUrl = run.html_url;
  }

  const t0 = Date.now();
  const LIMIT_MS = 90 * 60_000;
  for (;;) {
    await new Promise((r) => setTimeout(r, 30_000));
    let r, jobs;
    try {
      r = JSON.parse(await shOutRetry(() => shOut('gh', ['api', `repos/${ghRepo}/actions/runs/${run.id}`]), 3));
      jobs = JSON.parse(await shOutRetry(() => shOut('gh', ['api', `repos/${ghRepo}/actions/runs/${run.id}/jobs?per_page=20`]), 3)).jobs ?? [];
    } catch (e) {
      // 网络抖动不中止发布 —— 构建在 GitHub 侧继续，稍后再查即可
      console.log(`  ⚠ 状态查询暂不可达，30s 后重试：${String(e.message || e).slice(0, 120)}`);
      if (Date.now() - t0 > LIMIT_MS) fail(`等待云端构建逾 90 分钟：${runUrl}`);
      continue;
    }
    const brief = jobs.map((j) => `${j.name.replace('Build ', '').replace(' installers', '')}:${j.status === 'in_progress' ? '…' : j.conclusion ?? j.status}`).join('  ');
    console.log(`  [${Math.round((Date.now() - t0) / 60_000)} min] ${brief}`);
    if (r.status === 'completed') {
      if (r.conclusion !== 'success') fail(`云端构建失败（conclusion: ${r.conclusion}）：${runUrl}`);
      break;
    }
    if (Date.now() - t0 > LIMIT_MS) fail(`等待云端构建逾 90 分钟：${runUrl}`);
  }
  console.log('  云端构建成功');
}

// ── 5. 上传本地产物 ───────────────────────────────────────────────────

console.log(`\n── 5/7 上传本地产物（${localAssets.length} 件）`);
const notesFile = join(tmpdir(), `sutra-release-notes-${tag.replace(/[^a-zA-Z0-9]/g, '')}.md`);
writeFileSync(notesFile, releaseNotes());
const name = `阅藏 ${tag}`;
const releaseExists = () => {
  const res = spawnSync('gh', ['release', 'view', tag, '--repo', ghRepo, '--json', 'id'], { encoding: 'utf8' });
  if (res.status === 0) return true;
  // 区分「release 不存在」（确凿）与网络抖动（应重试）
  const out = `${res.stderr || ''}\n${res.stdout || ''}`;
  if (!/not found|404/i.test(out)) throw new Error(`查询 release 失败（疑似网络抖动）：${out.trim()}`);
  return false;
};
// GitHub 拒收 `.app` 扩展名之资产（422「file extension that is not allowed」；
// v1.0.1 实测）。`.app` 本身即 zip 容器（PK 魔数），故上传时改名 `.app.zip`
// 即可（v1.0.0 之资产亦为此名），勿重压缩。
const uploadAssets = localAssets.map((p) => {
  if (!p.endsWith('.app')) return p;
  const zip = join(tmpdir(), `${basename(p)}.zip`);
  if (!existsSync(zip)) copyFileSync(p, zip);
  return zip;
});
if (await shOutRetry(releaseExists, 8)) {
  await shRetry(() => sh('gh', ['release', 'upload', tag, '--repo', ghRepo, '--clobber', ...uploadAssets]));
} else {
  await shRetry(() => sh('gh', ['release', 'create', tag, '--repo', ghRepo, '--draft',
    '--title', name, '--notes-file', notesFile, ...uploadAssets]));
  console.log('  release 原不存在 —— 已创建草稿并上传');
}

// ── 6. 定稿（正式发布）────────────────────────────────────────────────

console.log(`\n── 6/7 定稿 release（${name}，转正式发布）`);
// REST 之 PATCH 须**数字 id**（`gh release view --json id` 返回者乃 node id，
// 用之必 404）；列表端点含草稿，故自其中取之
const relId = await shOutRetry(() => shOut('gh', [
  'api', `repos/${ghRepo}/releases?per_page=100`,
  '--jq', `.[] | select(.tag_name == "${tag}") | .id`,
]));
if (!/^\d+$/.test(relId)) fail(`找不到 release ${tag} 之数字 id`);
await shRetry(() => sh('gh', ['api', '--method', 'PATCH', `repos/${ghRepo}/releases/${relId}`,
  '-F', 'draft=false', '-F', 'prerelease=false',
  '-f', `name=${name}`, '-f', `body=${readFileSync(notesFile, 'utf8')}`]));

// ── 7. 发布站（独立仓库 yuezang-site）────────────────────────────────

console.log(`\n── 7/7 同步发布站（${SKIP_PAGES ? '跳过（--skip-site）' : 'yuezang-site'}）`);
if (!SKIP_PAGES) {
  // 发布站于 2026-12-23 独立为仓库 dazangjing/yuezang-site（默认兄弟目录）
  const siteDir = process.env.SUTRA_SITE_DIR || resolve(repoRoot, '../yuezang-site');
  const syncScript = join(siteDir, 'sync-release.mjs');
  if (!existsSync(syncScript)) {
    console.warn(`⚠ 找不到发布站同步脚本：${syncScript}\n` +
      '  发布站为独立仓库 dazangjing/yuezang-site —— 请检出为本仓库之兄弟目录，\n' +
      '  或以环境变量 SUTRA_SITE_DIR 指向其检出位置。\n' +
      '  发布本身已成；站点可事后手动同步：node <site>/sync-release.mjs --tag ' + tag);
  } else {
    // ⚠ **同步失败不阻断发布** —— release 已发布，站点可事后补跑
    try {
      await shRetry(() => sh('node', [syncScript, '--tag', tag]));
    } catch (err) {
      console.warn(`⚠ 发布站同步失败（${String(err.message || err).split('\n')[0]}）—— 发布本身已成，未阻断。\n` +
        '  事后手动补跑：node ' + syncScript + ' --tag ' + tag);
    }
  }
}

console.log(`\n═══ 发布完成 ═══`);
console.log(`release：https://github.com/${ghRepo}/releases/tag/${tag}`);
for (const p of localAssets) console.log(`  本地：${p.replace(repoRoot + '/', '')}`);
if (!NO_CI) console.log('  云端：Windows msi / exe（见 release 资产）');

// ── 说明文案：取自 CHANGELOG.md 相应版本之小节 ─────────────────────────

function releaseNotes() {
  const file = join(repoRoot, 'CHANGELOG.md');
  if (existsSync(file)) {
    const lines = readFileSync(file, 'utf8').split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (!/^##[^#]/.test(line)) continue;
      const vs = [...line.matchAll(/v?(\d+)\.(\d+)(?:\.(\d+))?/g)]
        .map((x) => [x[1], x[2], x[3] ?? null]);
      const hit = vs.some(([a, b, c]) => a === MAJ && b === MIN && (c === null || c === PATCH));
      if (!hit) continue;
      const body = [];
      for (let j = i + 1; j < lines.length && !/^##[^#]/.test(lines[j]); j += 1) body.push(lines[j]);
      const text = body.join('\n').trim();
      if (text) return text;
    }
  }
  return `阅藏 ${tag}。安装包内置全量语料，可离线阅读与检索。`;
}
