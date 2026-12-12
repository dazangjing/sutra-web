#!/usr/bin/env node
/**
 * 打包产物之归集（dist 规范）
 *
 * 全仓之打包产物皆汇于根 `dist/` 下，**按最终输出之安装包分类**：
 *
 *     dist/sutra-desktop/   桌面端前端产物（Tauri 之 frontendDist，非安装包）
 *     dist/sutra-app/       移动端前端产物（非安装包）
 *     dist/sutra-macos/     macOS 安装包
 *     dist/sutra-windows/   Windows 安装包
 *     dist/sutra-android/   Android 安装包
 *     dist/sutra-ios/       iOS 安装包
 *     dist/sutra-ohos/      鸿蒙安装包
 *
 * **安装包之命名**：统一为
 *
 *     sutra-{平台}-{架构缩写}-jk-v{主}.{次}.{修订}.{后缀}
 *
 * 例：
 *
 *     sutra-macos-arm64-jk-v1.0.0.dmg
 *     sutra-windows-x64-jk-v1.0.0.msi
 *     sutra-android-arm64-jk-v1.0.0.apk
 *     sutra-ios-arm64-jk-v1.0.0.ipa
 *     sutra-ohos-universal-jk-v1.0.0.app
 *
 * 「jk」者，「阅藏」之简（jiàng zàng jīng —— 取其声母 j/j/j，
 * 简作 jk 之两音节，亦谐「静看」「经卷」）。
 * 架构缩写：x64（Intel）、arm64（Apple Silicon／ARM）、universal（双架构）。
 *
 * 用法：
 *
 *     node sutra_lib_tool/scripts/build-dist.mjs desktop      构建桌面端前端
 *     node sutra_lib_tool/scripts/build-dist.mjs app          构建移动端前端
 *     node sutra_lib_tool/scripts/build-dist.mjs corpus       仅刷新两端语料包（简繁两式）
 *     node sutra_lib_tool/scripts/build-dist.mjs macos        打包 macOS
 *     node sutra_lib_tool/scripts/build-dist.mjs windows      打包 Windows
 *     node sutra_lib_tool/scripts/build-dist.mjs windows-win7 打包 Windows
 *                                                              「7 兼容包」（内置固定版
 *                                                              WebView2 运行时，供 Win7
 *                                                              用；须先备置运行时，见
 *                                                              prepare-webview2-fixed.sh）
 *     node sutra_lib_tool/scripts/build-dist.mjs android      打包 Android
 *     node sutra_lib_tool/scripts/build-dist.mjs ios          打包 iOS
 *     node sutra_lib_tool/scripts/build-dist.mjs ohos         打包鸿蒙
 *     node sutra_lib_tool/scripts/build-dist.mjs all          构建所有桌面端与移动端
 *                                                              （本机不可行者跳过；无参默认）
 *     node sutra_lib_tool/scripts/build-dist.mjs clean        清理中间产物（范围见
 *                                                              CLEAN_BUILD_PATHS
 *                                                              ＋动态扫描）：
 *                                                              各编译工程之全部
 *                                                              构件目录（build／
 *                                                              target／DerivedData
 *                                                              ／.gradle／.hvigor
 *                                                              ／.cxx）、语料包
 *                                                              镜像（两端 build-corpus
 *                                                              产出＋原生工程之 Web
 *                                                              产物，下次打包自动
 *                                                              重建／重同步）、dist/
 *                                                              之非安装包文件；
 *                                                              仅保留规范命名之安装包
 *                                                              （依赖与 cargo 离线
 *                                                              registry 不动）
 *
 * 凡**安装包**目标（macos／windows／android／ios／ohos），构建成功后
 * 默认自动执行 clean（`--no-clean` 可关）—— 故 clean 后首个安装包
 * 构建会连带重建语料（两端各约 16–20 分钟）。
 */

import { spawnSync } from 'node:child_process';
import { cp, mkdir, readdir, rm, stat } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  drift as versionDrift,
  readVersion as readVersionFromRoot,
} from './version.mjs';

const here = dirname(fileURLToPath(import.meta.url));
// 本脚本居 `sutra_lib_tool/scripts/`，故仓库根在其上二级
const repoRoot = resolve(here, '../..');
const distRoot = join(repoRoot, 'dist');

/** 平台 → 其产物目录名 */
export const PLATFORM_DIRS = {
  desktop: 'sutra-desktop',
  app: 'sutra-app',
  macos: 'sutra-macos',
  windows: 'sutra-windows',
  // 「Windows 7 兼容包」与标准包同归一处（`dist/sutra-windows/`），
  // 以文件名之 `win7` 变体标识相别
  'windows-win7': 'sutra-windows',
  android: 'sutra-android',
  ios: 'sutra-ios',
  ohos: 'sutra-ohos',
};

/** 平台 → 其安装包名中之平台标识 */
const PLATFORM_TAGS = {
  macos: 'macos',
  windows: 'windows',
  android: 'android',
  ios: 'ios',
  ohos: 'ohos',
};

/** 规范命名之安装包（`sutra-{平台}-{架构}-jk-v{版本}.{后缀}`） */
const INSTALLER_RE = /^sutra-.*-jk-v\d+\.\d+\.\d+\./;

/** 产安装包之目标（其构建成功后默认自动 clean） */
const INSTALLER_TARGETS = new Set(['macos', 'windows', 'windows-win7', 'android', 'ios', 'ohos']);

/**
 * clean 之清理范围（相对仓库根）——皆**可再生**：
 *
 * · **各编译工程之全部构件目录**（`build`／`target`／`DerivedData`／
 *   `.gradle`／`.hvigor`／`.cxx`）—— 桌面端（cargo `target`）、Android
 *   （gradle `build` ＋`.gradle` 缓存＋NDK `.cxx`）、iOS（xcodebuild
 *   `build`）、鸿蒙（hvigor `build` ＋`.hvigor`）—— 下次打包重编；
 *   清单之外者由**动态扫描**补入（新增模块亦不漏）。
 * · 语料包镜像：两端之 `build-corpus.py` 产出（`resources/corpus`、
 *   `public/corpus`）与自 `dist/sutra-app` 同步入原生工程之 Web 产物
 *   （android `assets/public`、ios `App/public`、ohos `rawfile/web`）
 *   —— 安装包目标于打包前校语料新鲜度，自动重建／重同步
 *   （两端各约 16–20 分钟）。
 *
 * **不触碰**仓库根之语料源（`sutra_md_zh`／`sutra_md_tw`／`sutra_assets`）
 * —— 其乃打包之输入，自 CBETA 底本重建须跑全工具链。
 */
const CLEAN_BUILD_PATHS = [
  // ── 桌面端（Tauri + Rust + Vite）────────────────────────────
  'sutra-desktop/src-tauri/target',          // cargo 之构建输出
  // ── Android（Gradle）────────────────────────────────────────
  'sutra-app/android/build',                 // 根工程之构建输出
  'sutra-app/android/app/build',             // app 模块之构建输出
  'sutra-app/android/.gradle',               // Gradle 工程缓存（数百 MB）
  'sutra-app/android/app/.cxx',              // NDK 之原生构建输出
  'sutra-app/android/capacitor-cordova-android-plugins/build',
  'sutra-app/android/capacitor-cordova-android-plugins/.gradle',
  // ── iOS（Xcode + CocoaPods）──────────────────────────────────
  'sutra-app/ios/build',                     // xcodebuild 之 derivedDataPath
  'sutra-app/ios/App/build',                 // 未指定 derivedDataPath 时之输出
  // ── 鸿蒙（hvigor）────────────────────────────────────────────
  'sutra-app/ohos/build',                    // 根级产物（数 GB）
  'sutra-app/ohos/entry/build',              // 模块级产物
  'sutra-app/ohos/.hvigor',                  // hvigor 之工程缓存
  'sutra-app/ohos/entry/.hvigor',
  'sutra-app/ohos/.cache',                   // tsbuildinfo 缓存
  // ── 语料包镜像与原生工程之 Web 产物镜像 ───────────────────────
  'sutra-desktop/src-tauri/resources/corpus',
  'sutra-app/public/corpus',
  'sutra-app/android/app/src/main/assets/public',
  'sutra-app/ios/App/App/public',
  'sutra-app/ohos/entry/src/main/resources/rawfile/web',
];

/**
 * 构件目录之惯用名（各构建工具之输出目录）——
 * 动态扫描时以此为判准，凡工程内具此名之目录皆视为构件而删之。
 */
const BUILD_DIR_NAMES = new Set([
  'build',
  'target',
  'DerivedData',
  '.gradle',
  '.hvigor',
  '.cxx',
]);

/**
 * **扫描时跳过**之目录名段（皆依赖或缓存，删之须重装／重下载）：
 *
 * · `.home` —— **最要紧者**：构建时 `HOME` 改向之 cargo 离线 registry
 *   （`registry/src/**` 内之 crate 源码目录亦有名为 `build`／`target` 者，
 *   如 `rustversion-<版>/build` —— 误删则离线构建崩坏）；
 * · `node_modules`／`oh_modules`／`Pods` —— 依赖，删之须重装；
 * · `.git` —— 版本库；
 * · `gen` —— Tauri 生成之 schema（已入库）。
 */
const KEEP_DIR_SEGMENTS = new Set([
  '.home',
  'node_modules',
  'oh_modules',
  'Pods',
  '.git',
  'gen',
]);

/** 待扫描之编译工程（其内之构件目录皆可再生） */
const BUILD_PROJECT_ROOTS = ['sutra-desktop', 'sutra-app'];


/**
 * 版本号之读取 —— 自**仓库根之 `version` 文件**（唯一真源）。
 *
 * **勿取 `tauri.conf.json`** —— 彼乃「同步之处」，非真源
 * （真源在根 `version`；各端工程内之版本字段由
 * `sutra_lib_tool/scripts/version.mjs` 同步）。
 *
 * 打包前并校各档与真源相符 —— 不符即**报错**（免包名与包内版本相异）。
 */
function readVersion() {
  const version = readVersionFromRoot();
  // `drift(root, version)` —— 首参为仓库根，勿误以版本号代之
  const bad = versionDrift(repoRoot, version);
  if (bad.length) {
    throw new Error(
      `版本与真源（${VERSION_FILE} = ${version}）不符：\n` +
        bad.map((b) => `  · ${b.rel}（现为 ${b.got ?? '（缺失）'}）`).join('\n') +
        `\n  改之：node sutra_lib_tool/scripts/version.mjs --set ${version}`,
    );
  }
  return version;
}

/**
 * 安装包之命名：`sutra-{平台}-{架构}-jk-v{版本}.{后缀}`。
 *
 * @param platform 平台键（macos／windows／android／ios／ohos）
 * @param arch 架构缩写（x64／arm64／universal）
 * @param ext 后缀（dmg／msi／apk／ipa／app）
 * @param version 版本号（形如 `1.0.0`）
 * @param variant 变体标识（如 `win7`）—— 置于架构之后、`jk` 之前
 */
export function packageName(platform, arch, ext, version, variant) {
  const tag = PLATFORM_TAGS[platform] ?? platform;
  const v = variant ? `-${variant}` : '';
  return `sutra-${tag}-${arch}${v}-jk-v${version}.${ext}`;
}

/**
 * 本机之架构缩写。
 *
 * - macOS：Apple Silicon 为 `arm64`，Intel 为 `x64`；
 * - Windows：AMD64 为 `x64`，ARM64 为 `arm64`；
 * - Linux：x86_64 为 `x64`，aarch64 为 `arm64`。
 */
export function hostArch() {
  const arch = process.arch;
  if (arch === 'arm64') return 'arm64';
  if (arch === 'ia32') return 'x86';
  return 'x64';
}

/**
 * 某平台之架构缩写。
 *
 * **Android 恒为 `universal`** —— 本应用之 APK 不含原生库
 * （纯 WebView 之壳，无插件编入），故不受 ABI 限制，
 * 任何处理器皆可运行 —— 标 `arm64` 则名不副实。
 *
 * 其余平台则依本机（或打包工具所出）之架构而定。
 */
export function platformArch(platform) {
  if (platform === 'android') return 'universal';
  return hostArch();
}

/** 本机之平台标识 */
const hostPlatform = process.platform === 'darwin' ? 'macos' : process.platform === 'win32' ? 'windows' : 'linux';

/**
 * 是否为**批量**构建（`all`）。
 *
 * 批量者，本机不可行之目标**自动跳过**（既定语义）；
 * 显式点名者**不可静默跳过** —— 当报错退出（免 CI 以「构建成功」
 * 为绿而产物不存在 —— 静默失败，勿复）。
 */
let batchMode = false;

/** 跑一条命令（继承 stdio） */
function run(cmd, args, cwd = repoRoot, extraEnv = {}) {
  const res = spawnSync(cmd, args, {
    cwd,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: { ...process.env, ...extraEnv },
  });
  if (res.status !== 0) {
    throw new Error(`命令失败（${res.status}）：${cmd} ${args.join(' ')}`);
  }
}

/**
 * 完整 Xcode 之开发目录。
 *
 * 本机 `xcode-select` 常仍指向 CommandLineTools，而 `xcodebuild`、
 * `pod install`、`cap sync` 皆需完整 Xcode，故此处显式指定。
 */
function xcodeEnv() {
  if (process.env.DEVELOPER_DIR) return { DEVELOPER_DIR: process.env.DEVELOPER_DIR };
  const full = '/Applications/Xcode.app/Contents/Developer';
  return existsSync(full) ? { DEVELOPER_DIR: full } : {};
}

/**
 * Rust 工具链之环境。
 *
 * Tauri 打包须 `cargo`，而 `cargo` 多由 rustup 装于 `~/.cargo/bin`
 * —— 该目录未必在 PATH 中，故此处显式补入。
 *
 * **不依赖 `HOME`** —— 构建时 `HOME` 常被改向（如 Astro 之缓存），
 * 故此处逐一试常见位置。
 *
 * `RUSTUP_HOME` 亦须正 —— rustup 于其中存工具链设定，
 * 若 HOME 改向而 `RUSTUP_HOME` 未设，则「无默认工具链」之误。
 */
function cargoEnv() {
  const home = process.env.HOME ?? '';
  const rustupHome = process.env.RUSTUP_HOME ?? join(home, '.rustup');

  // **含令牌** —— Windows 目标亦以 `tauri build` 构建，
  // 其 `beforeBuildCommand` 会在其环境内重跑前端构建，
  // 故令牌须随之注入（见 `macosEnv()` 之注）。
  const env = { ...githubTokenEnv() };
  // 工具链设定所在 —— HOME 改向时指回真实之处
  if (!process.env.RUSTUP_HOME) {
    const real = '/Users/jk/.rustup';
    if (existsSync(real) && real !== rustupHome) {
      env.RUSTUP_HOME = real;
    }
  }

  for (const dir of [join(home, '.cargo', 'bin'), '/Users/jk/.cargo/bin', join(rustupHome, '..', '.cargo', 'bin')]) {
    if (!existsSync(join(dir, 'cargo'))) continue;
    const path = process.env.PATH ?? '';
    if (!path.includes(dir)) {
      env.PATH = `${dir}:${path}`;
    }
    break;
  }
  return env;
}

/**
 * macOS 打包之环境。
 *
 * **须 `CI=true`** —— 否则打包脚本会与 Finder 作 AppleScript 交互，
 * 而应用实例驻留镜像卷，致 `hdiutil detach` 报「资源忙」（此坑已踩）。
 */
function macosEnv() {
  // **含令牌** —— `tauri build` 之 `beforeBuildCommand`（`npm run build`）
  // 会在其环境内重跑前端构建，故令牌须随之注入，
  // 否则安装包内之「建议提交」功能无令牌可用（此坑已踩）。
  return { ...githubTokenEnv(), ...cargoEnv(), ...xcodeEnv(), CI: 'true' };
}

/** 本机可用之 pnpm（含 DSH 运行时之内置者） */
function pnpmCmd() {
  const candidates = [
    ['pnpm', []],
    ['node', ['/Users/jk/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/pnpm/bin/pnpm.mjs']],
  ];
  for (const [cmd, prefix] of candidates) {
    const res = spawnSync(cmd, [...prefix, '--version'], { stdio: 'ignore', shell: process.platform === 'win32' });
    if (res.status === 0) return { cmd, prefix };
  }
  throw new Error('未找到 pnpm');
}

/**
 * 删除目录（带重试）。
 *
 * 语料产物逾两万小档，`rm` 偶现 ENOTEMPTY（删竞态，APFS 实测可复现），
 * 故重试之 —— 免得 vite 之 `emptyDir` 半途而废，所出之包半新半旧。
 */
async function rmrf(p) {
  for (let i = 0; i < 3; i++) {
    try {
      await rm(p, { recursive: true, force: true });
      return;
    } catch (e) {
      if (e.code !== 'ENOTEMPTY' || i === 2) throw e;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
}

/** 归集某目录之下所有文件至目标目录 */
async function collectInto(srcDir, destDir) {
  if (!existsSync(srcDir)) return 0;
  await mkdir(destDir, { recursive: true });
  let n = 0;
  const walk = async (dir, rel = '') => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const src = join(dir, entry.name);
      const relPath = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        await walk(src, relPath);
      } else {
        const dst = join(destDir, relPath);
        await mkdir(dirname(dst), { recursive: true });
        await cp(src, dst, { recursive: true, force: true });
        n += 1;
      }
    }
  };
  await walk(srcDir);
  return n;
}

/** 目录体量（字节） */
async function dirSize(dir) {
  if (!existsSync(dir)) return 0;
  let total = 0;
  const walk = async (d) => {
    for (const entry of await readdir(d, { withFileTypes: true })) {
      const p = join(d, entry.name);
      if (entry.isDirectory()) await walk(p);
      else total += (await stat(p)).size;
    }
  };
  await walk(dir);
  return total;
}

/**
 * 归集**安装包**并依规范命名。
 *
 * 打包工具（tauri／gradle／xcodebuild／hvigor）所出之档名各异
 * （如 `阅藏_0.1.0_aarch64.dmg`、`app-release-unsigned.apk`），
 * 故归集之后**一律改名为** `sutra-{平台}-{架构}-jk-v{版本}.{后缀}`，
 * 以便发行与归档。
 *
 * @param srcDir 打包工具之产物目录
 * @param destDir 目标目录（`dist/<平台>/`）
 * @param platform 平台键
 * @param arch 架构缩写
 * @param ext 后缀（dmg／msi／apk／ipa／app）
 * @param version 版本号
 * @param variant 变体标识（如 `win7`）—— 可省
 * @returns 归集之件数
 */
async function collectPackages(srcDir, destDir, platform, arch, ext, version, variant) {
  if (!existsSync(srcDir)) return 0;
  await mkdir(destDir, { recursive: true });

  // 寻可打包之档（依后缀）
  const found = [];
  const walk = async (dir) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const p = join(dir, entry.name);
      if (entry.isDirectory()) await walk(p);
      else if (entry.name.toLowerCase().endsWith(`.${ext}`)) found.push(p);
    }
  };
  await walk(srcDir);
  if (found.length === 0) return 0;

  // 依名中之架构线索择之（打包工具常已在名中标架构）
  //
  // **NSIS 之 `.exe` 优先**：Tauri 于 `bundle/nsis/` 出安装器，
  // 而应用本体之 `.exe`（若有）另在他处，故先取 `nsis/` 下者。
  const pick = found.find((p) => ext === 'exe' && p.includes(`${sep}nsis${sep}`))
    ?? found.find((p) => {
      const n = p.toLowerCase();
      if (arch === 'arm64') return n.includes('arm64') || n.includes('aarch64');
      if (arch === 'x64') return n.includes('x64') || n.includes('x86_64');
      return true;
    })
    ?? found[0];

  const name = packageName(platform, arch, ext, version, variant);
  const dest = resolve(destDir, name);
  await cp(pick, dest, { recursive: true, force: true });
  return 1;
}

/**
 * 归集某平台之**全部**安装包（各后缀各一），并依规范命名。
 *
 * 同一平台或有多款安装包（Windows 有 `.msi` 与 `.exe` 两种），
 * 故逐后缀各取其一，分别命名。
 *
 * @param srcDir 打包工具之产物目录
 * @param destDir 目标目录（`dist/<平台>/`）
 * @param platform 平台键
 * @param arch 架构缩写
 * @param exts 后缀之列表
 * @param version 版本号
 * @param variant 变体标识（如 `win7`）—— 可省
 * @returns 归集之件数
 */
async function collectAllPackages(srcDir, destDir, platform, arch, exts, version, variant) {
  let n = 0;
  for (const ext of exts) {
    n += await collectPackages(srcDir, destDir, platform, arch, ext, version, variant);
  }
  return n;
}

// ── 各平台之构建 ────────────────────────────────────────────────

/**
 * 读建议功能之 GitHub 令牌（构建期注入前端产物）。
 *
 * 令牌本体居 `keys/github-issue-public-token.txt`（**不入版本库** ——
 * `keys/` 已列入 `.gitignore`）；环境变数 `YUEZANG_GITHUB_TOKEN` 优先之
 * （CI 自 secrets 供给）。详见 `keys/github-issue-public-token.md`。
 *
 * ⚠ 此乃**随包分发之公开令牌**（仅 Issues 读写）—— 切不可授其
 *   Contents 写权限。发布语料快照另用 `keys/github-release-token.txt`。
 *
 * 未设令牌者，**构建仍成** —— 惟建议提交之功能不可用
 * （提交时提示手动提交之网址）。
 */
function githubTokenEnv() {
  const env = { ...process.env };
  const fromFile = join(repoRoot, 'keys', 'github-issue-public-token.txt');
  let token = env.YUEZANG_GITHUB_TOKEN ?? '';
  if (!token && existsSync(fromFile)) {
    try {
      token = readFileSync(fromFile, 'utf8').trim();
    } catch {
      token = '';
    }
  }
  if (token) {
    env.VITE_GITHUB_TOKEN = token;
  } else if (!env.YUEZANG_GITHUB_TOKEN) {
    console.warn(
      '未找到 GitHub 令牌（keys/github-issue-public-token.txt 或 ' +
        'YUEZANG_GITHUB_TOKEN）—— 建议提交之功能将不可用' +
        '（见 keys/github-issue-public-token.md）。',
    );
  }
  // 应用版本号（注入前端产物，供「关于软件」与「检查更新」显示）
  env.VITE_APP_VERSION = readVersion();
  return env;
}

/**
 * 隐私声明之生成物 —— 应用内声明页之数据与发布站之声明页
 *
 * 真源为 `packages/sutra-shared/public/privacy.md`（Markdown），
 * 由 `packages/sutra-shared/scripts/build-privacy.py` 生成
 * `packages/sutra-shared/src/config/privacy.ts` 与发布站页之正文区。
 *
 * **构建前必重生成** —— 免真源一改而生成物陈旧（声明走样，
 * 商店审核即驳）。
 */
function ensurePrivacyArtifacts() {
  const py = process.platform === 'win32' ? 'python' : 'python3';
  run(py, [join(repoRoot, 'packages', 'sutra-shared', 'scripts', 'build-privacy.py')], repoRoot);
}

/** 桌面端前端（Vite） */
async function buildDesktop() {
  ensurePrivacyArtifacts();
  // 先清旧产物（语料逾两万小档，vite 之 emptyDir 偶现 ENOTEMPTY 竞态）
  await rmrf(join(distRoot, PLATFORM_DIRS.desktop));
  const { cmd, prefix } = pnpmCmd();
  run(cmd, [...prefix, '--filter', 'sutra-desktop', 'build'], repoRoot, githubTokenEnv());
}

/** 移动端前端（Vite） */
async function buildApp() {
  ensurePrivacyArtifacts();
  // 先清旧产物（语料逾两万小档，vite 之 emptyDir 偶现 ENOTEMPTY 竞态）
  await rmrf(join(distRoot, PLATFORM_DIRS.app));
  const { cmd, prefix } = pnpmCmd();
  run(cmd, [...prefix, '--filter', 'sutra-app', 'build'], repoRoot, githubTokenEnv());
}

// ── 语料包预置（安装器目标打包前必走）────────────────────────────
//
// 语料源 `sutra_md_zh`（简体）/ `sutra_md_tw`（繁体）**不入版本库**，
// 各端语料包（桌面 `src-tauri/resources/corpus`、移动 `public/corpus`）
// 由其 `build-corpus.py` 导入简繁两式所出。故凡**安装包**目标，打包
// 前先校语料包之新鲜度：manifest.json 较两式阅读版之全部 md 及语料
// 脚本本身更新者复用，否则重建。简繁缺一即失败 —— 缺语料之包不能
// 读，缺一式之包不能繁简切换。

const CORPUS_OUTS = {
  desktop: {
    manifest: 'sutra-desktop/src-tauri/resources/corpus/manifest.json',
    scripts: [
      'sutra-desktop/scripts/build-corpus.py',
      'sutra-desktop/src/data/gaiji.json',
    ],
    pkg: 'sutra-desktop',
  },
  app: {
    manifest: 'sutra-app/public/corpus/manifest.json',
    scripts: [
      // 移动端脚本 import 桌面端模块（build-corpus.py），
      // 故后者及其生僻字表同为移动语料之输入 —— 漏列则
      // 桌面端脚本一改，移动语料静默失新（此坑已踩，勿复）。
      'sutra-app/scripts/build-corpus.py',
      'sutra-desktop/scripts/build-corpus.py',
      'sutra-desktop/src/data/gaiji.json',
    ],
    pkg: 'sutra-app',
  },
};

/** 简繁阅读版之所在（环境变数 → 工具链配置 → 仓库根，与共享层同序） */
/**
 * 语料库根之定位 —— **单一真源**：
 * 共享层 `packages/sutra-shared/scripts/corpus_paths.py`。
 *
 * 查找序（与 Python 侧同）：环境变数 → 仓库根 → 仓库内共享内容
 * → 工具链配置 → 平级资料库。
 *
 * **为何不自建一套**：此前此函数、工具链之 `common.resolve_root()`
 * 与共享层之 `resolve_corpus_root()` 三处各有一套查找序，
 * 相左时遂生歧义（打包时找到之语料与构建时找到者可能不同）。
 * 故今皆归共享层。此处经 Python 取之（单一实现，
 * 免 JS／Python 两套实现再度相左）。
 */
function findMdRoots() {
  const shared = join(repoRoot, 'packages', 'sutra-shared', 'scripts', 'corpus_paths.py');
  if (existsSync(shared)) {
    const out = spawnSync(
      'python3',
      ['-c', [
        'import sys, json',
        `sys.path.insert(0, ${JSON.stringify(dirname(shared))})`,
        'import corpus_paths',
        'zh = str(corpus_paths.resolve_corpus_root(corpus_paths.CORPUS_ZH))',
        'tw = str(corpus_paths.resolve_corpus_root(corpus_paths.CORPUS_TW))',
        'print(json.dumps({"zh": zh, "tw": tw}))',
      ].join('\n')],
      { encoding: 'utf8' },
    );
    if (out.status === 0) {
      try {
        const parsed = JSON.parse(out.stdout);
        if (parsed.zh && parsed.tw) return parsed;
      } catch {
        // 解析失败则回退至本地之序
      }
    }
  }
  // 回退（共享层不可得时）：环境变数 → 工具链配置 → 仓库根
  const cfgPath = join(repoRoot, 'sutra_lib_tool', 'config.json');
  let cfgZh = null;
  if (existsSync(cfgPath)) {
    try {
      const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
      cfgZh = cfg.md_root ?? null;
    } catch {
      cfgZh = null;
    }
  }
  const zh = process.env.SUTRA_MD_ROOT ?? cfgZh ?? join(repoRoot, 'sutra_md_zh');
  const tw = process.env.SUTRA_MD_ROOT_TW ?? (cfgZh ? join(dirname(zh), 'sutra_md_tw') : join(repoRoot, 'sutra_md_tw'));
  return { zh, tw };
}

/**
 * 语料之 **md 内容目录**（简繁两式）—— 指纹计算之对象。
 *
 * **与语料根之别**：`findMdRoots()` 返语料库之**根**（`sutra_md_zh` /
 * `sutra_md_tw`），而正文之 md 在其下之 `sutra_md/` 子目录
 * （根下另有 `assets/` 符号链接、`sutra_meta.json` 等）。
 *
 * **须与构建脚本一致**：`build-corpus.py` 之 `--sutra` 默认值为
 * `<语料根>/sutra_md`，故指纹亦须取此目录 —— 取根则指纹永不相符，
 * 遂每次皆重建（此坑已踩，勿复）。
 */
function findMdContentDirs() {
  const { zh, tw } = findMdRoots();
  return { zh: join(zh, 'sutra_md'), tw: join(tw, 'sutra_md') };
}

/** 目录（递归）内 `*.md` 之最新 mtime（秒；目录缺失为 0） */
async function newestMd(dir) {
  if (!existsSync(dir)) return 0;
  let newest = 0;
  const walk = async (d) => {
    for (const e of await readdir(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) await walk(p);
      else if (e.name.endsWith('.md')) newest = Math.max(newest, (await stat(p)).mtimeMs / 1000);
    }
  };
  await walk(dir);
  return newest;
}

// ── 语料源之内容指纹 ────────────────────────────────────────────
//
// 语料包之新鲜度，旧以 **mtime** 判之（最新 md 之时间戳 vs manifest 之
// 时间戳）。然 mtime 非内容之真相：重新 checkout、复制、解压、备份还原
// 皆可改之而内容不变 —— 遂误判为「已变更」，白白重跑语料构建
// （两端各约 16–20 分钟）。
//
// 故改以**内容指纹**：对简繁两式之全部 md 取 MD5（路径＋内容），
// 指纹不变则内容必不变，语料包直接复用。
//
// 指纹之算法居共享层 `packages/sutra-shared/scripts/corpus_fingerprint.py`
// —— **单一真源**：`build-corpus.py`（写指纹入 manifest）与此处
// （校验指纹）皆取之，勿于 JS 另写一份（两处实现易相左，此坑已踩）。

/**
 * 简繁两式语料源之内容指纹（经共享层 Python 模块计算）。
 *
 * ⚠ **一次进程内只算一次**（下有缓存）—— 语料达 1.5 GB，
 * 实测**全量一次 3.2 秒**（SHA-256，本机 2889 MB/s）。
 * 曩者本函数于一处流程中被调二次（桌面端包之新鲜度、移动端包之
 * 新鲜度），而移动端脚本（`build-corpus.py --from-desktop`）
 * 复算之、桌面端脚本（写 manifest 时）亦复算之 —— 一次重建流程
 * 凡**四次**全量哈希，约 13 秒。今缓存之，一次进程内至多一次。
 */
let _fpCache = null;
function corpusFingerprint(zh, tw) {
  if (_fpCache !== null) return _fpCache;
  const shared = join(repoRoot, 'packages', 'sutra-shared', 'scripts', 'corpus_fingerprint.py');
  if (!existsSync(shared)) return null;
  const out = spawnSync(
    'python3',
    [shared, zh, tw],
    { encoding: 'utf8', maxBuffer: 1 << 20 },
  );
  if (out.status !== 0) return null;
  const fp = (out.stdout || '').trim();
  _fpCache = fp || null;
  return _fpCache;
}

/** 自 manifest.json 取其所记之源指纹（旧 manifest 无此字段则返 null） */
function manifestFingerprint(manifestPath) {
  try {
    const data = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const fp = data?.sourceFingerprint;
    return typeof fp === 'string' && fp ? fp : null;
  } catch {
    return null;
  }
}

/**
 * 校验（必要时重建）某端之语料包，导入简繁两式。
 *
 * @param end 'desktop' | 'app'
 * @param force 为真时无视新鲜度一律重建
 *
 * **两端之关系**：两端之正文与倒排索引**完全相同**（同自一份 md 源、
 * 同用一份解析与分词逻辑、同用一份生僻字表），故移动端不再重跑解析，
 * 而自桌面端语料包**派生**（`build-corpus.py --from-desktop`：
 * 复制正文、资源、索引，再做移动端特有之归组与 docs-index.json）。
 * 如此两端各构建一次之重复劳动遂免 —— 实测省去约 39 分钟。
 *
 * 故 `app` 端之流程为：
 *   1. 确保**桌面端**语料包为最新（正文与索引之真正来源）；
 *   2. 自之派生移动端包（桌面端不可复用时，则先构建之）。
 */
async function ensureCorpus(end, force = false) {
  const { manifest, scripts, pkg } = CORPUS_OUTS[end];
  const manifestPath = join(repoRoot, manifest);
  const { zh, tw } = findMdRoots();
  // 指纹取**md 内容目录**（语料根下之 `sutra_md/`）—— 与构建脚本一致
  const mdDirs = findMdContentDirs();

  for (const [label, dir] of [['简体', zh], ['繁体', tw]]) {
    if (!existsSync(dir)) {
      throw new Error(
        `找不到${label}语料 ${dir} —— 打包须导入 sutra_md_zh 与 sutra_md_tw` +
          `（可用 SUTRA_MD_ROOT / SUTRA_MD_ROOT_TW 指其所在）`,
      );
    }
  }
  for (const [label, dir] of [['简体', mdDirs.zh], ['繁体', mdDirs.tw]]) {
    if (!existsSync(dir)) {
      throw new Error(`找不到${label}语料正文目录 ${dir} —— 打包须导入 sutra_md_zh/sutra_md 与 sutra_md_tw/sutra_md`);
    }
  }

  const py = process.platform === 'win32' ? 'python' : 'python3';

  // ── 移动端：自桌面端语料包派生 ──────────────────────────────
  if (end === 'app') {
    // 桌面端语料包为正文与索引之来源 —— 须先确保其为最新
    const desktop = CORPUS_OUTS.desktop;
    const desktopManifest = join(repoRoot, desktop.manifest);
    await ensureCorpus('desktop', force);

    // 移动端自身之输入（归组规则之来源）：
    //   · 移动端脚本 —— 归组与 docs-index 之逻辑在此
    // 桌面端脚本与生僻字表之新鲜度，已由上一步之 `ensureCorpus('desktop')` 判定
    // （正文与索引之源）；此处不再重复判之，否则桌面端一改即误重建移动端
    // （实为正确，然移动端包可由新桌面端包派生，无须先行重跑）。
    //
    // **指纹之判**：移动端包自桌面端包派生，故其 manifest 之
    // `sourceFingerprint` 即桌面端者。若桌面端包方经重建（源内容已变），
    // 则移动端包之指纹与当前源不符 —— 纵移动端脚本未改，亦须重新派生。
    // 故此处以**当前源指纹**与移动端 manifest 所记者相较。
    if (!force && existsSync(manifestPath)) {
      const recorded = manifestFingerprint(manifestPath);
      const current = corpusFingerprint(mdDirs.zh, mdDirs.tw);
      if (!recorded || !current) {
        console.log(
          `语料（${pkg}）无可用之源指纹（manifest 旧版或指纹计算失败）—— 重新派生以生指纹`,
        );
      } else if (recorded !== current) {
        console.log(`语料（${pkg}）之源内容已变（指纹 ${recorded} → ${current}）—— 重新派生`);
      } else {
        // 内容未变 —— 再校移动端归组逻辑是否变动
        const m = (await stat(manifestPath)).mtimeMs / 1000;
        const inputs = [
          (await stat(join(repoRoot, 'sutra-app', 'scripts', 'build-corpus.py'))).mtimeMs / 1000,
        ];
        // **桌面端语料包亦为输入** —— 移动端包自之派生，
        // 故桌面端包一重建（内容变，如增章节目录）即须重新派生。
        const desktopManifestPath = join(repoRoot, desktop.manifest);
        if (existsSync(desktopManifestPath)) {
          inputs.push((await stat(desktopManifestPath)).mtimeMs / 1000);
        }
        if (!inputs.some((t) => t > m)) {
          console.log(
            `语料（${pkg}）已为最新 —— 复用 ${manifest}（源指纹 ${current} 未变）`,
          );
          return;
        }
        console.log(`语料（${pkg}）之归组逻辑已变 —— 重新派生`);
      }
    }

    console.log(
      `派生语料（${pkg}）：复用桌面端语料包（${desktop.manifest}）…`,
    );
    // **传源指纹** —— 移动端脚本自须校「桌面端包与当前语料源相符」，
    // 曩者由其自行全量哈希（1.5 GB，约 3.2 秒）；今由本工具算毕
    // （有缓存，一次进程内至多一次）而径传之，**免其复算**。
    const srcFp = corpusFingerprint(mdDirs.zh, mdDirs.tw);
    run(
      py,
      [
        join(repoRoot, scripts[0]),
        '--from-desktop',
        // **传目录**，非 manifest 之路径 —— `build_from_desktop()` 自
        // 此目录取 `manifest.json` 与 `index.bin`（`--from-desktop`
        // 之 help 亦云「桌面端语料包目录」）。旧法传 manifest 之路径，
        // 遂致其寻 `<manifest路径>/manifest.json` 而不得，
        // 报「桌面端语料包不完整」—— 此坑已踩，勿复。
        dirname(desktopManifest),
        ...(srcFp ? ['--source-fingerprint', srcFp] : []),
      ],
      repoRoot,
    );
    return;
  }

  // ── 桌面端：构建正文与倒排索引 ──────────────────────────────
  //
  // 新鲜度之判有二，二者皆须过，方可复用：
  //
  //   ① **语料内容指纹**（主判）：简繁两式之 md 内容指纹，与 manifest
  //      所记者相符即内容未变 —— 复用，不重跑（16–20 分钟之省）。
  //      指纹之算须遍历全库 md（1.5 GB，实测约 5 秒），
  //      远快于重建语料。
  //   ② **解析逻辑之版本**（辅判）：构建脚本、生僻字表、手写导读
  //      一改，语料包虽内容相符亦须重建（正文与索引之产出方式已变）。
  //      此判仍以 mtime 为之 —— 脚本变动本不频繁，且改脚本时
  //      本就该重建一次。
  if (!force && existsSync(manifestPath)) {
    const recorded = manifestFingerprint(manifestPath);
    const current = corpusFingerprint(mdDirs.zh, mdDirs.tw);

    // 旧 manifest（未记指纹者）无从判定 —— 重建一次后即有指纹。
    if (!recorded || !current) {
      console.log(
        `语料（${pkg}）无可用之源指纹（manifest 旧版或指纹计算失败）—— 重建以生指纹`,
      );
    } else if (recorded !== current) {
      console.log(`语料（${pkg}）之源内容已变（指纹 ${recorded} → ${current}）—— 重建`);
    } else {
      // 内容未变 —— 再校解析逻辑之输入是否变动
      const m = (await stat(manifestPath)).mtimeMs / 1000;
      const inputs = [
        // 手写导读并入正文，故同为输入
        await newestMd(join(repoRoot, 'packages', 'sutra-shared', 'content', 'guide')),
      ];
      for (const s of scripts) {
        inputs.push((await stat(join(repoRoot, s))).mtimeMs / 1000);
      }
      // **章节目录亦为输入** —— 语料包之 `head.json` 含之，
      // 故目录一变（工具改、CBETA 源改）亦须重建 —— 否则语料包
      // 仍是旧目录（读者于下拉目录中见不到古制章节）。
      for (const chDir of [join(zh, 'chapters'), join(tw, 'chapters')]) {
        try {
          const st = await stat(chDir);
          inputs.push(st.mtimeMs / 1000);
        } catch {
          // 无目录（未生成）—— 不以其为输入
        }
      }
      if (!inputs.some((t) => t > m)) {
        console.log(
          `语料（${pkg}）已为最新 —— 复用 ${manifest}（源指纹 ${current} 未变）`,
        );
        return;
      }
      console.log(`语料（${pkg}）之解析逻辑已变（脚本／导读／章节目录）—— 重建`);
    }
  }

  console.log(`构建语料（${pkg}）：导入简繁两式（${zh} + ${tw}）…`);
  // 各端之入口脚本居其 scripts 清单之首（余为输入依赖）
  const args = [join(repoRoot, scripts[0])];
  // 章节目录（依古制章节法）—— 工具链 `md chapters` 自 CBETA XML 直抽。
  // 缺则读者于下拉目录中只见卷／品两级（见 `build-corpus.py` 之 `--chapters`）。
  const chArgs = await ensureChapters();
  if (chArgs) args.push(...chArgs);
  run(py, args, repoRoot);
}

/**
 * **章节目录之生成**（工具链 `md chapters`）—— 产出简繁两份。
 *
 * 目录数据取自 CBETA XML（`cb:div`／`cb:mulu` 所载之古制章节结构），
 * 而阅读版之 Markdown 已失其层级（分／章降为正文段落），
 * 故须自 XML 另抽一份，于语料构建期并入篇首档。
 *
 * 产出目录居 `<md_root>/chapters/`（简体）与 `<md_root>/chapters_tw/`
 * （繁体）—— 两者皆不入版本库（与语料同）。
 *
 * @returns 传给 `build-corpus.py` 之参数（无目录则 null）
 */
async function ensureChapters() {
  // CBETA XML 源 —— 环境变数 → 工具链配置之 `src` → 无
  const cfgPath = join(repoRoot, 'sutra_lib_tool', 'config.json');
  let xmlRoot = process.env.SUTRA_XML_ROOT ?? null;
  if (!xmlRoot && existsSync(cfgPath)) {
    try {
      const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
      xmlRoot = cfg.src ?? null;
    } catch {
      xmlRoot = null;
    }
  }
  if (!xmlRoot || !existsSync(xmlRoot)) {
    console.log('（无 CBETA XML 源 —— 语料不含章节目录，读者目录仍为卷／品两级）');
    return null;
  }
  const py = process.platform === 'win32' ? 'python' : 'python3';
  const tool = join(repoRoot, 'sutra_lib_tool', 'main.py');
  const { zh, tw } = findMdRoots();
  const zhOut = join(zh, 'chapters');
  const twOut = join(tw, 'chapters');
  for (const [label, out, simple] of [
    ['简体', zhOut, true],
    ['繁体', twOut, false],
  ]) {
    let has = false;
    try {
      has = (await readdir(out)).some((f) => f.endsWith('.json'));
    } catch {
      has = false;
    }
    if (!has) {
      console.log(`生成${label}章节目录（自 CBETA XML）…`);
      const args = [tool, 'md', 'chapters', '--src', xmlRoot, '--out', out];
      if (simple) args.push('--simplified');
      run(py, args, repoRoot);
    }
  }
  return [
    '--chapters', zhOut,
    '--chapters-tw', twOut,
  ];
}

/** 仅刷新两端语料包（不产安装包） */
async function buildCorpusOnly() {
  await ensureCorpus('desktop');
  await ensureCorpus('app');
}

/**
 * 清理全仓之**中间产物**（范围见 `CLEAN_BUILD_PATHS` 与 `dist/`），
 * 仅保留 `dist/` 下规范命名之安装包（`sutra-{平台}-{架构}-jk-v{版本}.{后缀}`）。
 *
 * 清理者：`dist/` 内之前端产物（可经 `desktop`／`app` 目标再生）与
 * 打包工具暂存文件；各工程之构建工具输出（cargo／gradle／hvigor／
 * xcodebuild）；语料包之五处镜像（两端 build-corpus 产出＋同步入
 * 原生工程之 Web 产物）—— 下次打包自动重建／重同步。
 */
/**
 * 扫描一工程内之全部构件目录（相对仓库根之路径）。
 *
 * 逐层下行，凡目录名在 `BUILD_DIR_NAMES` 中者即收之，**不再下行**其中
 * （其内皆为该构件之内容）；`KEEP_DIR_SEGMENTS` 之目录名段则整个跳过
 * （依赖与缓存，见其注释）。
 *
 * 如此则新增之模块／工程（其 `build` 目录名皆同）亦不漏删，
 * 而 cargo 离线 registry 之 crate 源码目录（名为 `build`／`target`）
 * 因居 `.home` 之下而不被触及。
 */
async function findBuildDirs(rel, depth = 0) {
  if (depth > 8) return [];
  let entries;
  try {
    entries = await readdir(join(repoRoot, rel), { withFileTypes: true });
  } catch {
    return [];
  }
  const out = [];
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    if (KEEP_DIR_SEGMENTS.has(e.name)) continue;
    const child = `${rel}/${e.name}`;
    if (BUILD_DIR_NAMES.has(e.name)) {
      out.push(child);
      continue;
    }
    out.push(...(await findBuildDirs(child, depth + 1)));
  }
  return out;
}

async function cleanAll() {
  const removed = [];

  // 显式清单 ＋ 动态扫描（工程内其余之构件目录，亦补入）
  const targets = new Set(CLEAN_BUILD_PATHS);
  for (const proj of BUILD_PROJECT_ROOTS) {
    for (const rel of await findBuildDirs(proj)) targets.add(rel);
  }

  for (const rel of targets) {
    if (!existsSync(join(repoRoot, rel))) continue;
    await rmrf(join(repoRoot, rel));
    removed.push(rel);
  }
  if (existsSync(distRoot)) {
    for (const dirName of Object.values(PLATFORM_DIRS)) {
      const dir = join(distRoot, dirName);
      if (!existsSync(dir)) continue;
      for (const entry of await readdir(dir, { withFileTypes: true })) {
        // 仅保留规范命名之安装包（余皆中间产物，含 .DS_Store）
        if (entry.isFile() && INSTALLER_RE.test(entry.name)) continue;
        removed.push(`dist/${dirName}/${entry.name}`);
      }
    }
    for (const rel of removed) {
      if (rel.startsWith('dist/')) await rmrf(join(repoRoot, rel));
    }
  }
  console.log(removed.length
    ? `已清理中间产物 ${removed.length} 项（保留规范安装包）：\n  ${removed.join('\n  ')}`
    : '无中间产物可清理');
}

/** macOS 安装包（Tauri） */
async function buildMacos() {
  await ensureCorpus('desktop');
  const { cmd, prefix } = pnpmCmd();
  // 直接调 tauri CLI（不经 npm script）——
  // npm/pnpm 之参数传递层会吃掉 `--bundles` 之分隔符，
  // 致 `tauri build -- --bundles dmg` 而 tauri 不识其后的 `--`。
  run(
    cmd,
    [...prefix, '--filter', 'sutra-desktop', 'exec', 'tauri', 'build', '--bundles', 'dmg'],
    join(repoRoot, 'sutra-desktop'),
    macosEnv(),
  );
  // Tauri 产物在 sutra-desktop/src-tauri/target/release/bundle/
  const src = join(repoRoot, 'sutra-desktop', 'src-tauri', 'target', 'release', 'bundle');
  const dest = join(distRoot, PLATFORM_DIRS.macos);
  const n = await collectPackages(src, dest, 'macos', hostArch(), 'dmg', readVersion());
  console.log(`→ dist/${PLATFORM_DIRS.macos}（${n} 件）`);
}

/** Windows 安装包（Tauri） */
async function buildWindows() {
  await ensureCorpus('desktop');
  const { cmd, prefix } = pnpmCmd();
  run(
    cmd,
    [...prefix, '--filter', 'sutra-desktop', 'exec', 'tauri', 'build', '--bundles', 'msi,nsis'],
    join(repoRoot, 'sutra-desktop'),
    cargoEnv(),
  );
  const src = join(repoRoot, 'sutra-desktop', 'src-tauri', 'target', 'release', 'bundle');
  const dest = join(distRoot, PLATFORM_DIRS.windows);
  const version = readVersion();
  // Windows 有二式安装包：MSI（WiX）与之 NSIS（.exe）
  const n = await collectAllPackages(src, dest, 'windows', hostArch(), ['msi', 'exe'], version);
  console.log(`→ dist/${PLATFORM_DIRS.windows}（${n} 件）`);
}

/**
 * 读 `Cargo.lock` 中某包之版本（无则 null）。
 *
 * @param {string} lockPath Cargo.lock 路径
 * @param {string} pkg 包名
 * @returns {string|null}
 */
function cargoLockVersion(lockPath, pkg) {
  if (!existsSync(lockPath)) return null;
  const txt = readFileSync(lockPath, 'utf8');
  const m = txt.match(new RegExp(`\\[\\[package\\]\\]\\s*\\nname = "${pkg}"\\s*\\nversion = "([^"]+)"`));
  return m ? m[1] : null;
}

/**
 * 版本号之比较（语义化版本；`a < b` 则负，`a === b` 则零）。
 *
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
function cmpVersion(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i += 1) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

/**
 * Windows「7 兼容包」（NSIS .exe）—— 内置固定版 WebView2 运行时。
 *
 * **缘起**：Windows 7 / 8.1 上无法自动安装 WebView2 —— 微软已于 2023-01-10
 * 终止对 Windows 7 之 WebView2 支持，Evergreen 引导程序下发之更新器
 * （MicrosoftEdgeUpdate.exe）依赖 Windows 8 才导出之 kernel32 入口
 * `PackageIdFromFullName`，于 Win7 上遂报「无法找到入口 …KERNEL32.dll 上」。
 * 唯一可行者为**固定版运行时**（末代支持 Win7 者为 109 线）：
 * 随应用打包（约 +180MB），启动时以 `WEBVIEW2_BROWSER_EXECUTABLE_FOLDER`
 * 指向之 —— 无须联网、无须管理员权限。
 *
 * ⚠ **须先降 Tauri 之版本，方能真于 Win7 上运行** —— 官方 2.12 之公告
 * 已宣告放弃 Win7 支持（`tauri-runtime-wry` 依赖 `webview2-com 0.39`
 * 与 `windows 0.62`，其二进制在 Win7 上起不来）。最后支持 Win7 之线为
 * **tauri 2.11.6**（Rust 1.77.2、`webview2-com 0.38`、`windows 0.61`）。
 * 故本目标**先查 Cargo.lock**：锁于 2.12 及以后者，拒绝出包（免得出了
 * 一个装得上、跑不起来的包）。
 *
 * **前置**：固定版运行时须先备置于 `sutra-desktop/src-tauri/webview2-fixed/`
 * （含 `msedgewebview2.exe`）—— 见 `sutra-desktop/scripts/prepare-webview2-fixed.sh`
 * （须自归档处取 109 线之 .cab 自行解压；该目录体量大，不入版本库，
 * 故 CI 之标准构建不产此包，须于备置就绪之 Windows 机器上另出）。
 */
async function buildWindowsWin7() {
  const lock = join(repoRoot, 'sutra-desktop', 'src-tauri', 'Cargo.lock');
  const tauriVer = cargoLockVersion(lock, 'tauri');
  if (!tauriVer) {
    console.error(`✗ 未能在 ${lock} 中读出 tauri 之版本 —— 无法判定 Win7 兼容性。`);
    process.exit(1);
  }
  if (cmpVersion(tauriVer, '2.11.6') > 0) {
    console.error(`✗ 现锁定 tauri ${tauriVer} —— Windows 7 不受支持。`);
    console.error('  Tauri 自 2.12 起放弃 Windows 7 支持（官方 2.12 公告；其运行时依赖');
    console.error('  `webview2-com 0.39` 与 `windows 0.62`，二进制在 Win7 上无法启动）。');
    console.error('  最后支持 Win7 之线为 tauri 2.11.6 —— 须先降依赖（并锁 Rust 1.77.2），');
    console.error('  方能出真正可用之 Win7 包。详见根 AGENTS.md「Windows 7 之 WebView2」。');
    process.exit(1);
  }

  const fixedDir = join(repoRoot, 'sutra-desktop', 'src-tauri', 'webview2-fixed');
  if (!existsSync(join(fixedDir, 'msedgewebview2.exe'))) {
    console.error(
      '✗ 未备置固定版 WebView2 运行时（缺 sutra-desktop/src-tauri/webview2-fixed/msedgewebview2.exe）',
    );
    console.error('  备置之法：bash sutra-desktop/scripts/prepare-webview2-fixed.sh <固定版 .cab/.exe>');
    console.error('  （109 线之 .cab 取处见该脚本之注释）');
    process.exit(1);
  }
  await ensureCorpus('desktop');
  const { cmd, prefix } = pnpmCmd();
  run(
    cmd,
    [
      ...prefix, '--filter', 'sutra-desktop', 'exec', 'tauri', 'build',
      '--bundles', 'nsis',
      // 覆盖配置：webviewInstallMode 改 fixedRuntime、钩子改兼容包者
      '--config', 'src-tauri/tauri.win7.conf.json',
    ],
    join(repoRoot, 'sutra-desktop'),
    cargoEnv(),
  );
  const src = join(repoRoot, 'sutra-desktop', 'src-tauri', 'target', 'release', 'bundle');
  const dest = join(distRoot, PLATFORM_DIRS.windows);
  const version = readVersion();
  const n = await collectAllPackages(src, dest, 'windows', hostArch(), ['exe'], version, 'win7');
  console.log(`→ dist/${PLATFORM_DIRS.windows}（Windows 7 兼容包 ${n} 件）`);
}

/** Android 安装包（Capacitor + Gradle） */
async function buildAndroid() {
  await ensureCorpus('app');
  const { cmd, prefix } = pnpmCmd();
  run(cmd, [...prefix, '--filter', 'sutra-app', 'build'], repoRoot, githubTokenEnv());
  run(cmd, [...prefix, '--filter', 'sutra-app', 'exec', 'cap', 'sync', 'android'], join(repoRoot, 'sutra-app'));

  const androidDir = join(repoRoot, 'sutra-app', 'android');
  const gradlew = join(androidDir, process.platform === 'win32' ? 'gradlew.bat' : 'gradlew');
  if (!existsSync(gradlew)) {
    // ⚠ **显式点名者当报错，批量方为跳过** —— 曩者二者皆仅 warn
    // 而后 `return`，故 `build-dist.mjs android` 于无 Android SDK 之机
    // 上「成功」退出（退出码 0）而**未出一包** —— CI 遂以「构建成功」
    // 为绿，产物却不存在（静默失败，勿复）。
    const why = '未找到 gradlew —— 须有 Android SDK（gradle wrapper）方能构建安卓包。';
    if (batchMode) {
      console.warn(`跳过 android（${why}）`);
      return;
    }
    throw new Error(
      `${why}\n` +
      '  （批量构建 `all` 则自动跳过本机不可行者；显式点名者不可静默跳过。）',
    );
  }

  // 镜像：若本机屏蔽 Maven Central（403），经初始化脚本替换之
  const mirror = process.env.MAVEN_MIRROR;
  const gradleArgs = ['assembleRelease'];
  if (mirror) {
    gradleArgs.push('-I', 'maven-init.gradle', `-PmavenMirror=${mirror}`);
  }

  const env = { ...process.env };
  // 签名：仓库统一签名材料目录 `keys/`（gitignore，含私钥不入库）。
  // keystore 默认取 `keys/yuezang_android.jks`（环境变数可覆写，
  // CI 自 secrets 供给）；密码缺省取 keys/keygen.md 所载默认值，
  // 环境变数 `YUEZANG_STORE_PASS` 可覆写。
  const defaultJks = join(repoRoot, 'keys', 'yuezang_android.jks');
  const keystore = env.YUEZANG_KEYSTORE ?? (existsSync(defaultJks) ? defaultJks : undefined);
  // 缺省口令：实际可用者为 `yuezang`（实测 2026-12-07；`yuezang_123` 亦在
  // keygen.md 所载之列，但开启不了本 keystore）—— 另设环境变数可覆写。
  let storePass = env.YUEZANG_STORE_PASS ?? 'yuezang';
  if (keystore && existsSync(keystore) && !storePass) {
    console.warn('keystore 既在而 YUEZANG_STORE_PASS 未设 —— 请设之（见 keys/keygen.md）。');
  }
  // JDK：Gradle 8.11 不支持 JDK 24+，故取 21（若无则用系统之）
  if (!env.JAVA_HOME) {
    const jdk = '/opt/homebrew/opt/openjdk@21';
    if (existsSync(jdk)) env.JAVA_HOME = jdk;
  }
  // Android SDK：Gradle 须知其所在（`local.properties` 或环境变数）
  if (!env.ANDROID_HOME) {
    const homes = [process.env.HOME ?? '', '/Users/jk'].filter(Boolean);
    for (const h of homes) {
      const sdk = join(h, 'Library', 'Android', 'sdk');
      if (existsSync(sdk)) {
        env.ANDROID_HOME = sdk;
        break;
      }
    }
  }
  // 签名：keystore 既在即一律签名（未签名之 APK 安装时即拒，不得入仓）。
  // 先以 keytool 预验密码 —— 密码误则**即败**，
  // 免得 gradle 半途而废，方知所出之包不可用（此坑已踩）。
  const signed = Boolean(keystore && existsSync(keystore));
  if (!signed) {
    console.warn('未找到 keystore（keys/yuezang_android.jks）—— 将出未签名之 APK，可后以 apksigner 补签。');
  } else if (storePass) {
    const probe = (pass) =>
      spawnSync('keytool', ['-list', '-keystore', keystore, '-storepass', pass], {
        stdio: 'pipe',
      }).status;
    if (probe(storePass) === null) {
      console.warn('未找到 keytool —— 跳过 keystore 密码之预验（gradle 将复验之）。');
    } else if (probe(storePass) !== 0) {
      // keys/keygen.md 所载默认有二（`yuezang_123` 或 `yuezang`）——
      // 环境变数未显设时，以另一者回退；皆不能开启即败
      if (!env.YUEZANG_STORE_PASS) {
        for (const alt of ['yuezang', 'yuezang_123']) {
          if (alt === storePass || probe(alt) !== 0) continue;
          console.warn(`默认密码未开启 keystore —— 候选 '${alt}' 成功（可设 YUEZANG_STORE_PASS 固定）`);
          storePass = alt;
          break;
        }
      }
      if (probe(storePass) !== 0) {
        throw new Error(
          `无法开启 keystore ${keystore} —— YUEZANG_STORE_PASS 未设或误（默认值见 keys/keygen.md）`,
        );
      }
    }
    console.log(`✓ keystore 可用：${basename(keystore)}`);
  }
  // 签名材料注 gradle 之环境（app/build.gradle 自环境变数读之）
  if (signed) {
    env.YUEZANG_KEYSTORE = keystore;
    env.YUEZANG_STORE_PASS = storePass;
    if (env.YUEZANG_KEY_PASS === undefined) env.YUEZANG_KEY_PASS = storePass;
  }

  const res = spawnSync(gradlew, gradleArgs, { cwd: androidDir, stdio: 'inherit', env });
  if (res.status !== 0) {
    // ⚠ **失败即抛错** —— 曩者仅 `console.warn` 后 return，故
    // `main()` 走完而**退出码 0**：CI 遂「绿灯」交付一个没有 APK 的发行版。
    // 且 `cleanAll()` 于其后执行，语料包与构建目录遂被删去，
    // 下一轮又得从零重建（+16–20 分钟）。故此处抛错，中止即止。
    throw new Error(
      `Gradle 构建失败（${res.status}）—— 可加 MAVEN_MIRROR=https://maven.aliyun.com/repository/public 重试。`,
    );
  }

  // 签名之验（apksigner）
  const apkSrc = join(androidDir, 'app', 'build', 'outputs', 'apk', 'release');
  if (signed) await verifyApkSignature(apkSrc, env.ANDROID_HOME);
  const src = join(apkSrc);
  const dest = join(distRoot, PLATFORM_DIRS.android);
  const n = await collectPackages(src, dest, 'android', platformArch('android'), 'apk', readVersion());
  console.log(`→ dist/${PLATFORM_DIRS.android}（${n} 件）`);
}

/**
 * 以 `apksigner` 校验 APK 之签名。
 *
 * **必验** —— 签名若缺（keystore 未设或密码误），安装时系统即拒，
 * 且其时方知，为时已晚。故于归集之前先验之。
 *
 * @param apkDir APK 所在之目录
 * @param sdkHome Android SDK 之根（`ANDROID_HOME`）
 */
async function verifyApkSignature(apkDir, sdkHome) {
  // 寻 apksigner（取最新之 build-tools）
  let signer = null;
  const btDir = join(sdkHome ?? '', 'build-tools');
  if (existsSync(btDir)) {
    const versions = (await readdir(btDir)).sort().reverse();
    for (const v of versions) {
      const p = join(btDir, v, 'apksigner');
      if (existsSync(p)) {
        signer = p;
        break;
      }
    }
  }
  if (!signer) {
    // ⚠ **阻断而非跳过** —— 签名若缺（keystore 未设或密码误），安装时
    // 系统即拒，且其时方知，为时已晚。曩者「跳过校验」而包仍归集，
    // 遂有「未签名之包进 dist/，到商店上传才暴露」。
    throw new Error(
      '未找到 apksigner —— 无法校验 APK 签名，故中止（' +
        '请设 ANDROID_HOME 或装 Android SDK 之 build-tools）。',
    );
  }

  const apks = (await readdir(apkDir, { withFileTypes: true }))
    .filter((f) => !f.isDirectory() && f.name.endsWith('.apk'))
    .map((f) => join(apkDir, f.name));
  if (apks.length === 0) return;

  for (const apk of apks) {
    const res = spawnSync(signer, ['verify', '--print-certs', apk], { stdio: 'pipe' });
    if (res.status === 0) {
      const out = String(res.stdout);
      const m = out.match(/Signer #1 certificate SHA-256 digest: ([0-9a-f]+)/);
      console.log(`✓ 签名有效：${apk.split('/').pop()}${m ? `（SHA-256 ${m[1].slice(0, 16)}…）` : ''}`);
    } else {
      // ⚠ **阻断** —— 签名无效之 APK 不可归集（装即被系统拒）。
      throw new Error(`签名无效：${apk.split('/').pop()}`);
    }
  }
}

/** iOS 安装包（Capacitor + Xcode） */
async function buildIos() {
  await ensureCorpus('app');
  const { cmd, prefix } = pnpmCmd();
  run(cmd, [...prefix, '--filter', 'sutra-app', 'build'], repoRoot, githubTokenEnv());
  run(cmd, [...prefix, '--filter', 'sutra-app', 'exec', 'cap', 'sync', 'ios'], join(repoRoot, 'sutra-app'), xcodeEnv());

  const iosApp = join(repoRoot, 'sutra-app', 'ios', 'App');
  const workspace = join(iosApp, 'App.xcworkspace');
  if (!existsSync(workspace)) {
    throw new Error(
      '未找到 App.xcworkspace —— 请先跑 `cap sync ios`（须完整 Xcode，非仅 CommandLineTools）。',
    );
  }

  // 完整 Xcode 之路径（`xcode-select` 常仍指向 CommandLineTools）
  const env = { ...process.env, ...xcodeEnv() };

  const derived = join(repoRoot, 'sutra-app', 'ios', 'build');
  const res = spawnSync(
    'xcodebuild',
    [
      '-workspace', 'App.xcworkspace',
      '-scheme', 'App',
      '-configuration', 'Release',
      '-sdk', 'iphoneos',
      '-derivedDataPath', derived,
      // 正式发布须自备证书与描述文件；此处仅验编译之可行性
      'CODE_SIGNING_ALLOWED=NO',
      'build',
    ],
    { cwd: iosApp, stdio: 'inherit', env },
  );
  if (res.status !== 0) {
    // ⚠ **失败即抛错**（同 Android）—— 否则退出码 0，CI 遂以「无 IPA」为成功。
    throw new Error(
      `xcodebuild 失败（${res.status}）—— 请检查 Xcode 版本与部署目标（须 ≥ iOS 15）。`,
    );
  }

  const src = join(derived, 'Build', 'Products', 'Release-iphoneos');
  const dest = join(distRoot, PLATFORM_DIRS.ios);
  const n = await collectIpa(src, dest, platformArch('ios'), readVersion());
  console.log(`→ dist/${PLATFORM_DIRS.ios}（${n} 件）`);
}

/**
 * 归集 iOS 之 `.ipa`。
 *
 * `xcodebuild` 所出者为 `.app`（未打包之应用目录），
 * 须以 `Payload/` 之结构打包为 `.ipa` 方为可分发之安装包：
 *
 *     <名>.ipa
 *     └── Payload/
 *         └── 阅藏.app/…
 *
 * @param srcDir `Release-iphoneos` 目录（含 `.app`）
 * @param destDir 目标目录
 * @param arch 架构缩写
 * @param version 版本号
 */
async function collectIpa(srcDir, destDir, arch, version) {
  if (!existsSync(srcDir)) {
    throw new Error(`未找到 iOS 产物目录：${srcDir}`);
  }
  await mkdir(destDir, { recursive: true });

  // 寻 `.app`
  let app = null;
  for (const entry of await readdir(srcDir, { withFileTypes: true })) {
    if (entry.isDirectory() && entry.name.endsWith('.app')) {
      app = join(srcDir, entry.name);
      break;
    }
  }
  if (!app) {
    throw new Error(`${srcDir} 内无 .app —— xcodebuild 或未产出应用。`);
  }

  // 组 `Payload/` 之结构（暂存于系统临时目录）
  const stage = join(tmpdir(), `sutra-ipa-${Date.now()}`);
  const payload = join(stage, 'Payload');
  await mkdir(payload, { recursive: true });
  await cp(app, join(payload, basename(app)), { recursive: true, force: true });

  // 打包为 zip（ipa 即 zip 改名）
  // 注：`zip` 于 `stage` 中执行，故目标须为**绝对路径**
  const name = packageName('ios', arch, 'ipa', version);
  const dest = resolve(destDir, name);
  const res = spawnSync('zip', ['-qry', dest, 'Payload'], { cwd: stage, stdio: 'inherit' });
  await rm(stage, { recursive: true, force: true });
  // ⚠ **失败即抛错** —— 曩者返回 0 而只打印「0 件」，故「无 IPA」与
  // 「已出 IPA」同形，CI 遂「绿灯」交付一个没有 IPA 的发行版。
  if (res.status !== 0) {
    throw new Error(`打包 ipa 失败（zip 退出码 ${res.status}）。`);
  }
  return 1;
}

/** 鸿蒙安装包（hvigor） */
async function buildOhos() {
  await ensureCorpus('app');
  const { cmd, prefix } = pnpmCmd();
  run(cmd, [...prefix, '--filter', 'sutra-app', 'build'], repoRoot, githubTokenEnv());
  const script = join(repoRoot, 'sutra-app', 'scripts', 'build-ohos.mjs');
  run('node', [script, '--build'], repoRoot);
}
// ── 入口 ────────────────────────────────────────────────────────

const BUILDERS = {
  desktop: buildDesktop,
  app: buildApp,
  corpus: buildCorpusOnly,
  macos: buildMacos,
  windows: buildWindows,
  'windows-win7': buildWindowsWin7,
  android: buildAndroid,
  ios: buildIos,
  ohos: buildOhos,
  clean: cleanAll,
};

async function main() {
  const target = process.argv[2] ?? 'all';
  const noClean = process.argv.includes('--no-clean');

  if (target === 'list') {
    console.log('可用目标：');
    for (const k of Object.keys(BUILDERS)) {
      const dest = PLATFORM_DIRS[k] ? `dist/${PLATFORM_DIRS[k]}`
        : k === 'clean' ? '（清理 dist/ 中间产物）'
          : '（语料包，不产安装包）';
      console.log(`  ${k}  →  ${dest}`);
    }
    return;
  }

  // `all`：构建所有桌面端与移动端目标（clean 于全部完成后执行一次）
  // —— 「Windows 7 兼容包」除外：其须先备置固定版运行时（体量大，不入库），
  //    故不在 `all` 之内，须显式点名。
  const isBatch = target === 'all';
  batchMode = isBatch;
  const targets = isBatch
    ? Object.keys(BUILDERS).filter((t) => t !== 'clean' && t !== 'windows-win7')
    : [target];

  /**
   * 本机不可行者之处置。
   *
   * ⚠ **显式点名者当报错，批量（`all`）方为跳过** ——
   * 曩者二者皆仅 `console.warn` 而后 `continue`，故
   * `build-dist.mjs windows` 于 macOS 上「成功」退出（退出码 0）
   * 而**未出一包** —— CI 遂以「构建成功」为绿，产物却不存在
   * （此即「静默失败」之一种，勿复）。
   *
   * 批量（`all`）则当跳过 —— 「本机不可行者跳过」乃其既定语义
   * （如 macOS 上不出 Windows 包）。
   */
  const skipOrFail = (t, why) => {
    if (isBatch) {
      console.warn(`跳过 ${t}（当前为 ${hostPlatform}）；${why}`);
      return true;
    }
    throw new Error(
      `无法构建 ${t}：${why}\n` +
      '  （批量构建 `all` 则自动跳过本机不可行者；显式点名者不可静默跳过。）',
    );
  };

  for (const t of targets) {
    const fn = BUILDERS[t];
    if (!fn) {
      console.error(`未知目标：${t}（可用：${Object.keys(BUILDERS).join(', ')}）`);
      process.exit(1);
    }
    if (t === 'windows' && hostPlatform !== 'windows') {
      if (skipOrFail(t, 'Windows 须于 Windows 机器或 CI 中打包。')) continue;
    }
    if (t === 'windows-win7' && hostPlatform !== 'windows') {
      if (skipOrFail(t, '须于 Windows 机器打包。')) continue;
    }
    if ((t === 'macos' || t === 'ios') && hostPlatform !== 'macos') {
      if (skipOrFail(t, '须于 macOS 机器打包。')) continue;
    }
    const dest = PLATFORM_DIRS[t] ? ` → dist/${PLATFORM_DIRS[t]}`
      : t === 'clean' ? '' : '';
    console.log(`\n═══ ${t === 'clean' ? '清理' : '构建'} ${t}${dest} ═══`);
    await fn();
    // 安装包目标：构建成功后默认自动清理中间产物
    if (INSTALLER_TARGETS.has(t) && !noClean) await cleanAll();
  }

  if (target === 'all' && !noClean) await cleanAll();

  console.log('\n产物一览：');
  if (existsSync(distRoot)) {
    for (const entry of (await readdir(distRoot, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.isDirectory()) continue;
      const dir = join(distRoot, entry.name);
      const size = (await dirSize(dir)) / 1024 / 1024;
      console.log(`  dist/${entry.name}  ${size.toFixed(1)} MB`);
      // 安装包之名（依规范命名者）
      const files = (await readdir(dir, { withFileTypes: true }))
        .filter((f) => !f.isDirectory() && INSTALLER_RE.test(f.name))
        .map((f) => f.name)
        .sort();
      for (const f of files) console.log(`    └─ ${f}`);
    }
  }
}

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
