#!/usr/bin/env node
/**
 * 鸿蒙（OHOS）打包
 *
 * 鸿蒙无 Capacitor 官方支持，故径以 DevEco Studio 之 hvigor 工程打包：
 *
 *   1. 将 `dist/sutra-app` 之 Web 产物同步入 `ohos/entry/src/main/resources/rawfile/web`；
 *   2. 调用 hvigor 之 **assembleApp**，产出 `.app`（应用包，AppGallery 之格式）；
 *   3. 汇入全仓之 `dist/sutra-ohos`。
 *
 * **`.app` 而非 `.hap`** —— 二者之别：
 *   · `.hap`（Harmony Ability Package）—— 单模块包，供**侧载**
 *     （`hdc install`）与本地调试；
 *   · `.app`（应用包）—— 多模块之聚合包，内含 `pack.info`、`pac.json`
 *     与各模块之 `.hap`，为**上架 AppGallery 之格式**
 *     （应用市场要求 `.app`）。
 *   本工程为单模块（`entry`），故 `.app` 内即一个 `entry-default.hap`。
 *
 * **签名**：
 *   · **release** —— 上架 AppGallery 所用。签名配置名 `release`
 *     （`build-profile.json5` 之 `products[0].signingConfig`），
 *     其材料须自 AppGallery Connect 下载而置于 `keys/ohos/`
 *     （详见 `keys/ohos/README.md`）。
 *   · **debug** —— 本地侧载调试所用（profile 带 UDID 白名单）。
 *     **AppGallery 拒收 debug 型 profile**（报错 993「Profile文件非法」）。
 *
 *   故：release 材料齐备则用之，否则回落 debug 并**警告**
 *   （所得包仅可侧载，不可上架）。
 *
 * 用法：
 *
 *   node scripts/build-ohos.mjs            # 仅同步产物
 *   node scripts/build-ohos.mjs --build    # 同步并调用 hvigor 打包（产 `.app`）
 *   node scripts/build-ohos.mjs --build --hap   # 改产 `.hap`（侧载调试用）
 *   node scripts/build-ohos.mjs --build --debug-sign  # 强制用 debug 签名
 *
 * 依赖：DevEco Studio（其自带 Node 与 hvigor 工具链）。
 */

import { cp, mkdir, rm, writeFile, readdir } from 'node:fs/promises';
import {
  closeSync,
  existsSync,
  fstatSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import JSON5 from 'json5';

const here = dirname(fileURLToPath(import.meta.url));
const appRoot = resolve(here, '..');
const repoRoot = resolve(appRoot, '..');

const WEB_DIST = join(repoRoot, 'dist', 'sutra-app');
const OHOS_ROOT = join(appRoot, 'ohos');
const RAWFILE = join(OHOS_ROOT, 'entry', 'src', 'main', 'resources', 'rawfile', 'web');
const OUT_DIR = join(repoRoot, 'dist', 'sutra-ohos');

/** 平台标识（鸿蒙为 ohos） */
const PLATFORM_TAGS = { macos: 'macos', windows: 'windows', android: 'android', ios: 'ios', ohos: 'ohos' };

/** 本机之架构缩写（x64／arm64） */
export function hostArch() {
  const arch = process.arch;
  if (arch === 'arm64') return 'arm64';
  if (arch === 'ia32') return 'x86';
  return 'x64';
}

/**
 * 某平台之架构缩写。
 *
 * **鸿蒙恒为 `universal`** —— 本应用之 `.app`／`.hap` 不含原生库
 * （纯 WebView 之壳），故不受 ABI 限制 —— 标 `arm64` 则名不副实。
 */
export function platformArch(platform) {
  if (platform === 'ohos' || platform === 'android') return 'universal';
  return hostArch();
}

/**
 * 安装包之命名：`sutra-{平台}-{架构}-jk-v{版本}.{后缀}`。
 *
 * 「jk」者，「阅藏」之简（取其声母 j/j/j）。
 */
export function packageName(platform, arch, ext, version) {
  const tag = PLATFORM_TAGS[platform] ?? platform;
  return `sutra-${tag}-${arch}-jk-v${version}.${ext}`;
}

/** 版本号（自桌面端之 tauri.conf.json，两端同源） */
function readVersion() {
  const conf = join(repoRoot, 'sutra-desktop', 'src-tauri', 'tauri.conf.json');
  try {
    const raw = readFileSync(conf, 'utf8');
    const m = raw.match(/"version"\s*:\s*"([^"]+)"/);
    if (m) return m[1];
  } catch {
    /* 略 */
  }
  return '1.0.0';
}

/** 同步 Web 产物入鸿蒙工程之 rawfile */
async function syncWeb() {
  if (!existsSync(WEB_DIST)) {
    throw new Error(`未找到 Web 产物：${WEB_DIST}\n请先运行 \`pnpm --filter sutra-app build\``);
  }
  await rm(RAWFILE, { recursive: true, force: true });
  await mkdir(RAWFILE, { recursive: true });
  await cp(WEB_DIST, RAWFILE, { recursive: true });
  console.log(`已同步 Web 产物 → ${RAWFILE}`);
}

/** 产出 manifest：记版本与构建时刻，供鸿蒙壳读取 */
async function writeManifest() {
  const pkg = JSON.parse(
    await (await import('node:fs/promises')).readFile(join(appRoot, 'package.json'), 'utf8'),
  );
  const manifest = {
    name: pkg.name,
    version: pkg.version,
    builtAt: new Date().toISOString(),
  };
  await writeFile(join(RAWFILE, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  console.log(`已写 manifest：${manifest.name} ${manifest.version}`);
}

/**
 * release 签名材料是否齐备。
 *
 * 齐备则用 release 签名配置（上架可用）；否则回落 debug
 * （仅可侧载 —— AppGallery 拒收，报错 993）。
 *
 * **三者皆须在位**（缺一则回落 debug）：
 *   · `keys/ohos/yuezang_harmony_release.p12` —— 发布密钥库（含私钥）
 *   · `keys/ohos/yuezang_harmony_release.cer` —— 发布证书
 *   · `keys/ohos/yuezang_harmonyRelease.p7b` —— release profile
 *
 * **勿忘 .cer 与 .p12** —— 仅置 `.p7b`（profile）**不足以**签名：
 * 签名须**证书＋私钥**成对（`.cer` 与 `.p12`），
 * profile 仅授权「可签发何物」。二者缺一，hvigor 遂签不出，
 * 而其 `*-signed.*` 档**照样生成**（内之 .hap 与 unsigned 者逐字节相同）
 * —— 上架遂报 993（此坑已踩，勿复）。
 */
/** 读包内之版本号（`AppScope/app.json5` 之 `app.versionName`） */
function readAppVersionName() {
  try {
    const parsed = JSON5.parse(readFileSync(join(OHOS_ROOT, 'AppScope', 'app.json5'), 'utf8'));
    return parsed.app?.versionName ?? null;
  } catch {
    return null;
  }
}

/**
 * 列出 `keys/ohos/` 下之 profile（`.p7b`）及其所载之版本号。
 *
 * **为何须解析**：profile 之 `version-name` 须与应用之 `versionName`
 * **一致**，否则 AppGallery 报 **993「Profile文件非法」**（此坑已踩）——
 * 而 profile 之档名由下载时所取，**不可据名判版本**（如
 * `harmony_1.0_Release.p7b` 者，其内实载 `2.0.0`，已实测）。
 * 故解析其内嵌之明文 JSON（p7b 之内容为裸 JSON）。
 */
function listProfiles() {
  const dir = join(repoRoot, 'keys', 'ohos');
  if (!existsSync(dir)) return [];
  const out = [];
  for (const name of readdirSync(dir)) {
    if (!name.toLowerCase().endsWith('.p7b')) continue;
    const path = join(dir, name);
    let text = '';
    try {
      text = readFileSync(path).toString('latin1');
    } catch {
      continue;
    }
    const grab = (key) => {
      const m = text.match(new RegExp(`"${key}"\\s*:\\s*"([^"]*)"`));
      return m ? m[1] : null;
    };
    out.push({
      name,
      path,
      versionName: grab('version-name'),
      bundleName: grab('bundle-name'),
      type: grab('type'),
    });
  }
  return out;
}

/**
 * release 签名材料之检核。
 *
 * **三者皆须在位**（缺一则不可签名 —— 仅置 `.p7b`（profile）**不足以**签名：
 * 签名须**证书＋私钥**成对（`.cer` 与 `.p12`），profile 仅授权「可签发何物」）：
 *   · `keys/ohos/*.cer`  —— 发布证书链（**须含完整三张**：根＋中间＋叶）
 *   · `keys/ohos/*.p12`  —— 发布密钥库（含私钥）
 *   · `keys/ohos/*.p7b`  —— release profile，且其 `version-name`
 *     **须与应用之 `versionName` 一致**（否则上架报 993 —— 此坑已踩）
 *
 * **档名不拘**（可自定），故皆通配择取；唯 profile 之版本须核。
 *
 * @returns {{ok: boolean, problems: string[], notes: string[], files: object}}
 */
/**
 * 取 `.p12` 内证书之公钥指纹（SHA-256 前 16 位）—— 用以核其与 `.cer`
 * 是否同源。口令取自环境变量 `OHOS_STORE_PASSWORD`，默认 `yuezang_123`
 * （见 `keys/keygen.md`）。
 *
 * 无 openssl 或解析失败者返回 `null`（**不阻断** —— 校验乃辅，
 * 真正之拦阻在 hvigor）。
 */
function publicKeyOfP12(p12Path) {
  const pwd = process.env.OHOS_STORE_PASSWORD || 'yuezang_123';
  const r = spawnSync(
    'openssl',
    ['pkcs12', '-in', p12Path, '-nokeys', '-clcerts', '-passin', `pass:${pwd}`],
    { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 },
  );
  if (r.status !== 0 || !r.stdout) return null;
  const p = spawnSync('openssl', ['x509', '-pubkey', '-noout'], {
    input: r.stdout,
    encoding: 'utf8',
  });
  if (p.status !== 0 || !p.stdout) return null;
  return createHash('sha256').update(p.stdout).digest('hex').slice(0, 16);
}

/**
 * 取 `.cer` 之**叶证书**公钥指纹（同上，十六位十六进制串）。
 *
 * ⚠ **须取叶证书，勿取第一张** —— AGC 下载之 `.cer` 含**完整三张链**
 * （根＋中间＋叶），而 `openssl x509 -in <档>` **只读第一张**（即根证书，
 * `CA:TRUE`）—— 曩者据此比对，误判「`.cer` 与 `.p12` 不同源」
 * （**此坑已踩 2026-12-24**；实则叶证书公钥与私钥公钥全等）。
 * 故此函数逐张拆出 PEM，取**非 CA 者**（叶证书）之公钥；
 * 无从判 CA 时则取**最后一张**（叶证书恒在末）。
 */
function publicKeyOfCer(cerPath) {
  const raw = readFileSync(cerPath, 'utf8');
  const certs = raw.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g);
  if (!certs || !certs.length) return null;
  for (const cert of certs) {
    const p = spawnSync('openssl', ['x509', '-pubkey', '-noout'], {
      input: cert + '\n',
      encoding: 'utf8',
    });
    if (p.status !== 0 || !p.stdout) continue;
    const t = spawnSync('openssl', ['x509', '-noout', '-text'], {
      input: cert + '\n',
      encoding: 'utf8',
    });
    // 非 CA 者即叶证书
    if (t.status === 0 && !/CA:TRUE/.test(t.stdout || '')) {
      return createHash('sha256').update(p.stdout).digest('hex').slice(0, 16);
    }
  }
  // 全皆 CA 或无从判 —— 取最后一张（叶证书恒在末）
  const last = certs[certs.length - 1];
  const p = spawnSync('openssl', ['x509', '-pubkey', '-noout'], {
    input: last + '\n',
    encoding: 'utf8',
  });
  if (p.status !== 0 || !p.stdout) return null;
  return createHash('sha256').update(p.stdout).digest('hex').slice(0, 16);
}

/**
 * 密钥库（`.p12`）之**明文口令** —— 自环境变量 `OHOS_STORE_PASSWORD` 取，
 * 默认 `yuezang_123`（见 `keys/keygen.md`）。
 */
function storePasswordPlain() {
  return process.env.OHOS_STORE_PASSWORD || 'yuezang_123';
}

/**
 * 取 `.p12` 内之**密钥别名**（friendlyName）—— 如 `yuezang`。
 *
 * ⚠ **须与 p12 内者相符** —— hvigor 以 `keyAlias` 自密钥库中取私钥；
 * 别名不符则报 **11014001「Key alias not found」**
 * （实测 2026-12-24：配置内残留 DevEco 之 `debugKey`，
 * 而发布密钥库之别名为 `yuezang`）。
 *
 * 取不到者返回 `null`（不注入，沿用配置内之别名，由 hvigor 自行报错）。
 */
function keyAliasOfP12(p12Path) {
  const pwd = storePasswordPlain();
  const r = spawnSync(
    'openssl',
    ['pkcs12', '-in', p12Path, '-nokeys', '-info', '-passin', `pass:${pwd}`],
    { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 },
  );
  const text = `${r.stdout || ''}\n${r.stderr || ''}`;
  const m = text.match(/friendlyName:\s*(\S+)/i);
  return m ? m[1] : null;
}

/**
 * 以 `materialDir`（**p12 所在目录**，其下含 `material/`）派生之密钥
 * 加密口令 —— 复用 `ohos-dev-cipher.mjs`（DevEco 之 `DecipherUtil` 复刻）。
 *
 * 失败者返回 `null`（沿用配置内之旧密文，由 hvigor 自行报错）。
 */
function encryptWithMaterial(materialDir, plain) {
  const r = spawnSync(
    process.execPath,
    [join(here, 'ohos-dev-cipher.mjs'), 'encrypt', materialDir, plain],
    { encoding: 'utf8' },
  );
  if (r.status !== 0) return null;
  const out = (r.stdout || '').trim();
  return /^[0-9a-f]{16,}$/i.test(out) ? out : null;
}

function checkReleaseMaterials() {
  const dir = join(repoRoot, 'keys', 'ohos');
  const problems = [];
  const notes = [];
  const files = { cer: null, p12: null, p7b: null };

  if (existsSync(dir)) {
    const names = readdirSync(dir);
    const cers = names.filter((n) => n.toLowerCase().endsWith('.cer'));
    const p12s = names.filter((n) => n.toLowerCase().endsWith('.p12'));
    if (cers.length) files.cer = join(dir, cers.find((n) => /release/i.test(n)) ?? cers[0]);
    if (p12s.length) files.p12 = join(dir, p12s.find((n) => /release/i.test(n)) ?? p12s[0]);
  }

  if (!files.cer) problems.push('缺发布证书 `.cer`（须自 AGC「签名配置 → 发布」下载，须含完整三张：根＋中间＋叶）');
  if (!files.p12) problems.push('缺发布密钥库 `.p12`（含私钥；仅置 profile 不足以签名 —— 此坑已踩）');

  // ⚠ **`.cer` 与 `.p12` 须同源** —— 叶证书之公钥须与密钥库内私钥
  // 之公钥全等（签名方以私钥签、验方以证书公钥验，不同源则签名无效）。
  // 实测 2026-12-24：本机 `keys/ohos/` 之 `.cer`（公钥 9c7731c3…）
  // 与 `.p12`（公钥 e7ab132a…）**不同源**，且 `~/.ohos/config` 下
  // 两组材料亦然（三个 p12 之公钥互异，而三个 .cer 皆同）——
  // 遂 SignHap 报 00303242「Signature material verification failed」。
  // 故此处早核并报明因，勿待 hvigor 报「无法认证数据」而莫辨。
  if (files.cer && files.p12) {
    const pair = publicKeyOfP12(files.p12);
    const cert = publicKeyOfCer(files.cer);
    if (pair && cert && pair !== cert) {
      problems.push(
        `发布材料**不同源** —— \`.p12\`（${basename(files.p12)}）内私钥之公钥 ` +
          `${pair.slice(0, 12)}… 与 \`.cer\`（${basename(files.cer)}）之公钥 ` +
          `${cert.slice(0, 12)}… 不符：签名以私钥而验以证书，不同源则签名必败。` +
          '**须以同一把私钥重走 AGC 换发证书链**（上传与该私钥配对之 CSR）。'
      );
    }
  }
  if (files.p12) {
    // hvigor 自 p12 所在目录推导 `material/`（解密口令所需：ac/ce/fd），
    // 缺之则 `SignHap` 报 00304032「Signing materials … is an empty directory」。
    const mat = join(dir, 'material');
    const miss = ['ac', 'ce', 'fd'].filter((d) => !existsSync(join(mat, d)));
    if (miss.length) {
      problems.push(
        `缺 \`keys/ohos/material/\`（${miss.join('、')} —— hvigor 自 p12 所在目录推导，` +
          '解密口令赖此；缺之报 00304032）—— 径自 `keys/material/` 复制',
      );
    }
  }

  const profiles = listProfiles();
  const appVersion = readAppVersionName();
  const releaseProfiles = profiles.filter((p) => (p.type ?? '').toLowerCase() === 'release');
  if (!releaseProfiles.length) {
    problems.push(
      profiles.length
        ? `keys/ohos 下无 release 型 profile（现有：${profiles.map((p) => `${p.name}（type=${p.type ?? '?'}）`).join('、')}）`
        : '缺 release profile（`.p7b`）—— 自 AGC「签名配置 → 发布」下载',
    );
  } else {
    // **取最新一份 release profile**（按文件修改时间）。
    //
    // ⚠ **不以其 `version-name` 校验应用版本** —— 该字段乃
    // **AppProvision（描述文件）规范本身之版本**（实测：2026-11-29 自动
    // 签名之 debug profile 载 `2.0.0`/`version-code 2`，而彼时应用乃
    // `0.1.0`/`code 1`；debug 与 release、历次下载皆恒为此值 —— 显系
    // 模板之版本，与应用之版本无关）。
    // **应用版本须与 AGC「版本管理」之版本条目相符**（上传时校验），
    // 非与 profile 之字段相符 —— 此为旧记述之误（曾据此误改应用版本号，
    // 白绕路，勿复）。
    const latest = [...releaseProfiles].sort(
      (a, b) => (statSync(a.path)?.mtimeMs ?? 0) - (statSync(b.path)?.mtimeMs ?? 0),
    )[releaseProfiles.length - 1];
    files.p7b = latest.path;
    const others = releaseProfiles.filter((p) => p.path !== files.p7b);
    if (others.length) {
      notes.push(
        `另有 ${others.length} 份 release profile（未采用，取最新者 ${latest.name}）：` +
          others.map((p) => p.name).join('、'),
      );
    }
    notes.push(
      `采用 release profile：${latest.name}（version-name=${latest.versionName ?? '?'} —— ` +
        `乃 AppProvision 模板版本，非应用版本）；应用 versionName=${appVersion ?? '?'}`,
    );
  }

  return { ok: problems.length === 0, problems, notes, files, appVersion, profiles };
}

/**
 * 择签名配置。
 *
 * **release 材料不全或版本不符者 —— 明确阻断**（不再静默回落 debug）：
 * 静默回落所出之包仅可侧载、不可上架（AppGallery 拒收，993），
 * 徒令误以为「已出可上架之包」—— 此坑已踩（2026-12-07 实见）。
 * 确欲侧载调试者，显式加 `--debug-sign`。
 *
 * @param {boolean} forceDebug 显式令用 debug（侧载调试）
 * @returns {string} 签名配置之名
 */
function pickSigningConfig(forceDebug) {
  if (forceDebug) {
    console.warn('已指定 --debug-sign —— 用 debug 签名（所得之包仅可侧载，不可上架）。');
    return 'default';
  }
  const check = checkReleaseMaterials();
  for (const n of check.notes) console.log(`  · ${n}`);
  if (check.ok) return 'release';

  console.error(
    '\n✗ release 签名材料不合 —— 已中止（不再静默回落 debug 签名）。\n' +
      check.problems.map((p) => `  · ${p}`).join('\n') +
      '\n\n  上架请见 keys/ohos/README.md；' +
      '若仅欲侧载调试，可加 --debug-sign。\n',
  );
  process.exitCode = 1;
  return null;
}

/**
 * 校签名配置之口令长度（**DevEco 要求 ≥ 32 字符**）。
 *
 * hvigor 于此不满足时报 **00303116 Configuration Error**
 * （「The length of the storePassword or keyPassword field in the
 * signature configuration is less than 32」）——
 * 于 `SignHap` 阶段方现，而此时语料已构建（十余分钟），
 *  wastes 甚多。故于构建**之前**校之，先行报错。
 *
 * @param {string} signingConfig 签名配置之名
 * @returns {string[]} 问题之述（空则无问题）
 */
function checkPasswordLength(signingConfig) {
  const profilePath = join(OHOS_ROOT, 'build-profile.json5');
  let parsed;
  try {
    parsed = JSON5.parse(readFileSync(profilePath, 'utf8'));
  } catch {
    return []; // 解析失败交由 hvigor 自行报错
  }
  const cfg = (parsed.app?.signingConfigs ?? []).find((c) => c.name === signingConfig);
  if (!cfg) return [];

  const problems = [];
  for (const field of ['keyPassword', 'storePassword']) {
    const v = cfg.material?.[field];
    // DevEco 之内建 debug 口令为 85 字符；不足 32 即被拒
    if (typeof v === 'string' && v.length > 0 && v.length < 32) {
      problems.push(
        `${signingConfig}.material.${field} 仅 ${v.length} 字符（须 ≥ 32，否则 hvigor 报 00303116）`,
      );
    }
  }
  return problems;
}

/**
 * 生成**有效之** `build-profile.json5`（临时改写，构建后还原）。
 *
 * **为何须如此**：hvigor 会校验 `signingConfigs` 中**全部**配置之材料
 * —— 故即便以 `default`（debug）构建，只若 `release` 配置内之
 * `.p12` 不存在，构建亦报「Invalid storeFile value」而中断
 * （此坑已踩）。
 *
 * 故：择定签名配置后，**只留所需之配置**，
 * 余者剔除 —— 如此 debug 构建不须 release 材料，release 构建亦然。
 */
function applyEffectiveProfile(signingConfig) {
  const profilePath = join(OHOS_ROOT, 'build-profile.json5');
  const backup = join(OHOS_ROOT, 'build-profile.json5.bak');
  // 上次构建若中途崩溃而未及还原，.bak 即真原件（当前文件或为过滤版）
  // —— 以 .bak 为准，免得将过滤版当原件备份，真原件遂失。
  const original = existsSync(backup)
    ? readFileSync(backup, 'utf8')
    : readFileSync(profilePath, 'utf8');
  writeFileSync(backup, original, 'utf8');
  try {
    // 逐配置剔除：保留所择者，删其余
    const parsed = JSON5.parse(original);
    const configs = parsed.app?.signingConfigs ?? [];
    const kept = configs.filter((c) => c.name === signingConfig);
    if (!kept.length) throw new Error(`build-profile.json5 中无签名配置：${signingConfig}`);
    parsed.app.signingConfigs = kept;
    // release 配置：注入**实际在位**之材料路径（档名可自定 ——
    // 如 `harmony_1.0_Release.p7b`，故不可硬编码）。
    if (signingConfig === 'release') {
      const check = checkReleaseMaterials();
      const rel = (abs) => '../../' + relative(repoRoot, abs).split(sep).join('/');
      for (const cfg of parsed.app.signingConfigs) {
        if (cfg.name !== 'release') continue;
        if (check.files.cer) cfg.material.certpath = rel(check.files.cer);
        if (check.files.p12) cfg.material.storeFile = rel(check.files.p12);
        if (check.files.p7b) cfg.material.profile = rel(check.files.p7b);
        // ⚠ **口令密文须与材料同源** ——
        // hvigor 自 **p12 所在目录**推导 `material/` 并以其派生密钥
        // 解密 `keyPassword`／`storePassword`（AES-128-GCM）；
        // 故注入 `keys/ohos/` 之材料时，口令亦须以 **`keys/ohos/material`**
        // 加密（`ohos-dev-cipher.mjs encrypt`）。
        // 曩者沿用 `build-profile.json5` 内之旧密文（配 DevEco 的
        // `~/.ohos/config/material`），与 `keys/ohos/material` 不同源 ⇒
        // 解密必败，SignHap 报 00303242「Signature material verification
        // failed, as: Unsupported state or unable to authenticate data」
        // （**此坑已踩 2026-12-24，勿复**）。
        if (check.files.p12) {
          const pwd = encryptWithMaterial(dirname(check.files.p12), storePasswordPlain());
          if (pwd) {
            cfg.material.keyPassword = pwd;
            cfg.material.storePassword = pwd;
          }
          // ⚠ **别名亦须与 p12 内者相符**（如 `yuezang`）——
          // 曩者配置内残留 DevEco 之 `debugKey`，
          // hvigor 遂报 11014001「Key alias not found」（**此坑已踩 2026-12-24**）。
          const alias = keyAliasOfP12(check.files.p12);
          if (alias) cfg.material.keyAlias = alias;
        }
      }
    }
    for (const product of parsed.app.products ?? []) {
      product.signingConfig = signingConfig;
    }
    writeFileSync(profilePath, JSON.stringify(parsed, null, 2), 'utf8');
    console.log(`已生成有效签名配置：${signingConfig}`);
  } catch (e) {
    // 解析失败则还原，仍以原文件构建（由 hvigor 自行报错）
    console.warn(`生成有效签名配置失败：${e.message ?? e}`);
    return () => writeFileSync(profilePath, original, 'utf8');
  }
  return () => {
    try {
      writeFileSync(profilePath, original, 'utf8');
      rmSync(backup, { force: true });
    } catch (e) {
      // 还原失败则留 .bak 供人工复原（勿静默 —— 此前还原失败而无迹可循）
      console.warn(`⚠ 还原 build-profile.json5 失败（.bak 已留存）：${e.message ?? e}`);
    }
  };
}


/** 寻得 DevEco Studio 之目录 */
function findDevEco() {
  const candidates = [
    '/Applications/DevEco-Studio.app/Contents',
    '/Applications/DevEco Studio.app/Contents',
    join(process.env.HOME ?? '', 'Applications', 'DevEco-Studio.app', 'Contents'),
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return null;
}

/**
 * 调用 hvigor 打包。
 *
 * **任务之别**：
 *   · `assembleApp` —— **根级**任务，产 `.app`（应用包，AppGallery 之格式）。
 *     不可加 `--mode module`（那是模块级，`assembleApp` 不在其列，
 *     加之则报「Task not found in the project」—— 此坑已踩）。
 *   · `assembleHap` —— 模块级任务，产 `.hap`（侧载调试用）。
 *
 * **SDK 路径**：家于 `Contents/sdk`（all-in-one 布局，实测之取值；
 * 指 `sdk/default` 则报 00303312「Cannot find the corresponding SDK version」）。
 */
function buildPackage(kind /* 'app' | 'hap' */, signingConfig) {
  const task = kind === 'app' ? 'assembleApp' : 'assembleHap';
  const deveco = findDevEco();
  if (!deveco) {
    console.warn(
      '未找到 DevEco Studio —— 请先安装之（其自带 Node 与 hvigor 工具链）。\n' +
        '产物已同步至 rawfile，可直接在 DevEco Studio 中运行。',
    );
    return false;
  }

  // 新版 DevEco 之 hvigorw 居 `tools/hvigor/bin/`，旧版居 `tools/hvigor/`
  const hvigorwJs = [
    join(deveco, 'tools', 'hvigor', 'bin', 'hvigorw.js'),
    join(deveco, 'tools', 'hvigor', 'hvigorw.js'),
  ].find((p) => existsSync(p));
  const node = join(deveco, 'tools', 'node', 'bin', 'node');
  if (!hvigorwJs) {
    console.warn(`未在 ${deveco} 寻得 hvigorw.js —— 请于 DevEco Studio 中同步 hvigor 工具链。`);
    return false;
  }

  const sdkHome = join(deveco, 'sdk');
  // `-p signingConfig=<名>` —— 择签名配置（release／default 即 debug）
  const args = [
    hvigorwJs,
    task,
    ...(kind === 'app' ? [] : ['--mode', 'module']),
    '-p', 'product=default',
    '-p', `signingConfig=${signingConfig}`,
  ];
  const res = spawnSync(
    existsSync(node) ? node : 'node',
    args,
    {
      cwd: OHOS_ROOT,
      stdio: 'inherit',
      env: { ...process.env, DEVECO_SDK_HOME: existsSync(sdkHome) ? sdkHome : deveco },
    },
  );
  // hvigor 失败须掷错（勿仅返 false）—— 否则与「无工具链」之优雅回落
  // 混为一途，管线照常 EXIT=0，dist/ 旧包仍在，极易误发（此坑已踩）。
  if (res.status !== 0) {
    throw new Error(`hvigor ${task} 失败（exit ${res.status}）—— 详见上方日志。`);
  }
  return true;
}

/**
 * 华为签名块（CodeSignBlock）之魔数。
 *
 * 鸿蒙之签名**非** zip 内之条目（如 `META-INF/`），而是**附于 zip 中央
 * 目录之后、EOCD 之前**之一段「额外数据块」，其首部以 8 字节魔数起首。
 * 魔数取自 DevEco 之 `hap-sign-tool.jar` 内
 * `CodeSignBlockHeader.MAGIC_NUM`（`0xCDFC8953C6C846E0`，小端）。
 *
 * （旁证：`hap-sign-tool.jar verify-app` 报
 * 「can not find codesign block」者，即无签名。）
 */
const CODE_SIGN_BLOCK_MAGIC = Buffer.from('cdfc8953c6c846e0', 'hex');

/**
 * 产物**是否已签名**。
 *
 * **为何须验**：hvigor 之 `assembleApp` 恒同时产出 `*-signed.app` 与
 * `*-unsigned.app` 两个档 —— **即便签名材料缺失**，前者亦照样生成，
 * 且二者之内之 `.hap` **逐字节相同**（皆无签名块）。
 * 故仅凭档名判断「已签名」必误 —— 归集了无签名之包，
 * 上架 AppGallery 遂报 **993「Profile文件非法」**（此坑已踩，勿复）。
 *
 * **判准**：
 *   · `.app` —— 以官方 hap-sign-tool `verify-app` 验之（**权威**）。
 *     `.app` 为**压缩** zip，内含之 `.hap` 经 deflate 压缩，
 *     魔数不可径于 `.app` 原样字节中搜得；且 `.app` 自身之签名结构
 *     （SignApp 所加）与 hap 之 CodeSignBlock 不同形 ——
 *     此前以「解包内 hap 而搜魔数」之法恒误报「无签名」（此坑已踩）。
 *   · `.hap` —— 自身须含 CodeSignBlock（魔数 `cdfc8953c6c846e0`）。
 *
 * @param {string} file 包之路径（`.app` 或 `.hap`）
 * @returns {boolean} 是否已真签名
 */
function hasSignatureBlock(file) {
  if (file.endsWith('.hap')) return hasCodeSignBlock(file);
  return verifyAppSigned(file);
}

/**
 * 以官方 hap-sign-tool `verify-app` 校验 `.app` 是否真签名。
 *
 * verify-app 直寻签名块并验摘要（秒级）——
 * 其报「can not find codesign block」者即无签名。
 *
 * @param {string} appFile `.app` 之路径
 * @returns {boolean} 是否已真签名
 */
function verifyAppSigned(appFile) {
  const tool = findHapSignTool();
  if (!tool) {
    console.warn('⚠ 未寻得 hap-sign-tool.jar —— 无以官方校验 .app 签名，视为未签名。');
    return false;
  }
  const tmp = mkdtempSync(join(tmpdir(), 'verify-app-'));
  try {
    const res = spawnSync(
      tool.java,
      [
        '-jar', tool.jar, 'verify-app',
        '-inFile', appFile,
        '-outCertChain', join(tmp, 'cert.cer'),
        '-outProfile', join(tmp, 'profile.p7b'),
      ],
      { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
    );
    return res.status === 0;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/**
 * 寻 hap-sign-tool 与其 java。
 *
 * @returns {{ java: string, jar: string } | null} 未寻得则 null
 */
function findHapSignTool() {
  const deveco = findDevEco();
  const jar = deveco
    ? join(deveco, 'sdk', 'default', 'openharmony', 'toolchains', 'lib', 'hap-sign-tool.jar')
    : null;
  if (!jar || !existsSync(jar)) return null;
  // DevEco 自带 JRE（jbr）；无则回落 PATH 之 java
  const javaCandidates = deveco
    ? [join(deveco, 'jbr', 'Contents', 'Home', 'bin', 'java'), 'java']
    : ['java'];
  const java = javaCandidates.find((c) => c === 'java' || existsSync(c)) ?? 'java';
  return { java, jar };
}

/**
 * 提取 `.app` 内嵌之 profile 并返其类型。
 *
 * **背景**：release 材料缺失时脚本回落 debug 签名，所得之包虽「有签名块」
 * 却内嵌 **debug 型 profile** —— AppGallery 拒收（993）。
 * 仅验「有签名」不敷，须更验「内嵌 profile 为 release 型」（此坑已踩，勿复）。
 *
 * @param {string} appFile `.app` 之路径
 * @returns {string | null} profile 之 `type`（如 'release'/'debug'）；
 *   验签或解析失败则 null
 */
function embeddedProfileType(appFile) {
  const tool = findHapSignTool();
  if (!tool) {
    console.warn('⚠ 未寻得 hap-sign-tool.jar —— 无以校验内嵌 profile 之类型。');
    return null;
  }
  const tmp = mkdtempSync(join(tmpdir(), 'verify-profile-type-'));
  try {
    const profileP7b = join(tmp, 'profile.p7b');
    const resApp = spawnSync(
      tool.java,
      [
        '-jar', tool.jar, 'verify-app',
        '-inFile', appFile,
        '-outCertChain', join(tmp, 'cert.cer'),
        '-outProfile', profileP7b,
      ],
      { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
    );
    if (resApp.status !== 0) return null;
    const profileJson = join(tmp, 'profile.json');
    const resProf = spawnSync(
      tool.java,
      ['-jar', tool.jar, 'verify-profile', '-inFile', profileP7b, '-outFile', profileJson],
      { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 },
    );
    if (resProf.status !== 0) return null;
    try {
      return JSON.parse(readFileSync(profileJson, 'utf8'))?.content?.type ?? null;
    } catch {
      return null;
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/**
 * 某档是否含 CodeSignBlock（华为签名块）。
 *
 * **查法**：全档扫描魔数 `cdfc8953c6c846e0`。
 * 然档甚大（近 2 GB），故**分段读**（1 MB 之窗）——
 * 免整体载入内存；命中即止。
 *
 * @param {string} file 档之路径
 * @returns {boolean} 是否含签名块
 */
function hasCodeSignBlock(file) {
  let fd;
  try {
    fd = openSync(file, 'r');
  } catch {
    return false;
  }
  try {
    const CHUNK = 1024 * 1024;
    const size = fstatSync(fd).size;
    const buf = Buffer.alloc(CHUNK);
    let pos = 0;
    while (pos < size) {
      const want = Math.min(CHUNK, size - pos);
      const read = readSync(fd, buf, 0, want, pos);
      if (read <= 0) break;
      if (buf.subarray(0, read).includes(CODE_SIGN_BLOCK_MAGIC)) return true;
      pos += want;
    }
    return false;
  } catch {
    return false;
  } finally {
    closeSync(fd);
  }
}

/** 汇产物入 dist/sutra-ohos */
async function collect(kind /* 'app' | 'hap' */, signingConfig) {
  await mkdir(OUT_DIR, { recursive: true });
  const ext = kind === 'app' ? 'app' : 'hap';
  const name = packageName('ohos', platformArch('ohos'), ext, readVersion());

  // 产物所在：`.app` 于工程根之 `build/outputs/default/`；
  // `.hap` 于模块之 `entry/build/default/outputs/default/`
  const dirs = kind === 'app'
    ? [
        join(OHOS_ROOT, 'build', 'outputs', 'default'),
        join(OHOS_ROOT, 'build', 'outputs'),
      ]
    : [
        join(OHOS_ROOT, 'entry', 'build', 'default', 'outputs', 'default'),
        join(OHOS_ROOT, 'entry', 'build', 'default', 'outputs'),
      ];

  let found = null;
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    const entries = await readdir(dir, { recursive: true });
    // **取已签名者** —— 排序之序：
    //   1. `*all-signed*` —— **「全量应用包」**（AppGallery 之格式；
    //      其内之 `.hap` 已逐一签名 —— 见 `buildOption.packOptions.appWithSignedPkg`）
    //   2. `*signed*` —— 普通之 signed 包
    //   3. `*unsigned*`
    // **勿凭档名判断「已签名」** —— 档名含 `signed` 者**未必**真有签名
    // （`ohos-default-signed.app` 内之 `.hap` 实为未签名者，
    //  真签名者在 `ohos-default-all-signed.app` 内）——
    // 故归集后必验签名块（见 `hasSignatureBlock`）。
    const candidates = entries
      .filter((e) => e.endsWith(`.${ext}`))
      .sort((a, b) => {
        const rank = (s) => {
          if (s.includes('all-signed')) return 0;
          // ⚠ 'unsigned' 含 'signed' 子串 —— 须先判 'unsigned'，
          //   否则 entry-default-unsigned.hap 与 signed 者同级，
          //   复按名长取较长者而误择未签名之包（此坑已踩）。
          if (s.includes('unsigned')) return 2;
          if (s.includes('signed')) return 1;
          return 3;
        };
        const d = rank(a) - rank(b);
        if (d !== 0) return d;
        // 同级者取较大者（后出者通常较新）
        return b.length - a.length;
      });
    if (candidates.length) {
      found = join(dir, candidates[0]);
      break;
    }
  }

  if (found) {
    // **验签名** —— 档名含 `signed` 者**未必**真有签名（见 `hasSignatureBlock`）
    const signed = hasSignatureBlock(found);
    if (!signed) {
      console.error(
        `\n❌ 产物**无签名块**：${found}\n` +
          `   （hvigor 恒产出同名之 signed 档，然其内之 .hap 与 unsigned 者逐字节相同 —— ` +
          `皆未真正签名。）\n` +
          `   故此包**不可上架 AppGallery**（报 993「Profile文件非法」）。\n` +
          `   注：真签名之包为 \`ohos-default-all-signed.app\`（内含之 .hap 已逐一签名），\n` +
          `   须以 buildOption.packOptions.appWithSignedPkg: true 开启之。\n` +
          (signingConfig === 'release'
            ? `   请查 release 签名材料是否齐备且有效：\n` +
              `     · keys/ohos/yuezang_harmony_release.p12（密钥库，口令须与 build-profile.json5 相合）\n` +
              `     · keys/ohos/yuezang_harmony_release.cer（发布证书）\n` +
              `     · keys/ohos/yuezang_harmonyRelease.p7b（release profile）\n` +
              `   详见 keys/ohos/README.md。\n`
            : `   当前签名配置为 \`${signingConfig}\`（debug）—— debug 型 profile\n` +
              `   本就不可上架（AppGallery 拒收， 993）。\n`),
      );
      process.exitCode = 1;
      return;
    }
    // **release 包须内嵌 release 型 profile** —— release 材料缺失时
    // 脚本回落 debug 签名，所得之包虽「有签名块」却内嵌 debug 型
    // profile，AppGallery 拒收（993）。仅验「有签名」不敷（此坑已踩）。
    if (signingConfig === 'release' && kind === 'app') {
      const profType = embeddedProfileType(found);
      if (profType !== 'release') {
        console.error(
          `\n❌ 产物内嵌之 profile 为 \`${profType ?? '未知'}\` 型，非 \`release\` —— 不可上架。\n` +
            `   AppGallery 拒收 debug 型 profile（993「Profile文件非法」）。\n` +
            `   常见因：构建时 release 材料缺失（.cer／.p12／.p7b 三件），\n` +
            `   脚本遂回落 debug 签名 —— 见 keys/ohos/README.md。\n`,
        );
        process.exitCode = 1;
        return;
      }
      console.log('已验内嵌 profile 为 release 型');
    }
    await cp(found, join(OUT_DIR, name));
    console.log(
      `已汇入 ${join(OUT_DIR, name)}（自 ${found}）—— 已验含签名块` +
        (signingConfig === 'release'
          ? '、release 型 profile'
          : '（debug 签名，仅可侧载，不可上架）'),
    );
  } else {
    console.warn(`未找到 .${ext} 产物（可于 DevEco Studio 中手动构建）。`);
  }

  // Web 产物（随包资源）—— 无论安装包是否已出，皆须归集，
  // 俾 dist/sutra-ohos 反映此平台之实载内容。
  // 先清旧档再拷（`cp force` 仅覆盖同名，旧布局之余档会残留 —— 此坑已踩）
  await rm(join(OUT_DIR, 'web'), { recursive: true, force: true });
  await cp(RAWFILE, join(OUT_DIR, 'web'), { recursive: true });
  console.log(`已汇入 ${join(OUT_DIR, 'web')}`);
}

const main = async () => {
  // 仅校验 release 签名材料（不构建）—— 材料下载后先行自查，免待构建
  if (process.argv.includes('--check-sign')) {
    const c = checkReleaseMaterials();
    console.log(`应用版本（AppScope/app.json5 之 versionName）：${c.appVersion ?? '（未读到）'}`);
    console.log('keys/ohos 下之 profile：');
    if (!c.profiles.length) console.log('  （无）');
    for (const p of c.profiles) {
      console.log(`  · ${p.name} —— version-name=${p.versionName ?? '?'}、type=${p.type ?? '?'}、bundle=${p.bundleName ?? '?'}`);
    }
    if (c.notes.length) for (const n of c.notes) console.log(`  · ${n}`);
    if (c.ok) {
      console.log('\n✓ release 签名材料齐备 —— 可出上架之包。');
      console.log('  （应用版本号取自仓库根之 `version` 文件；profile 之 version-name 为'
        + ' AppProvision 模板版本，与应用版本无关，故不参与校验。）');
      process.exitCode = 0;
    } else {
      console.error('\n✗ release 签名材料不合：\n' + c.problems.map((p) => `  · ${p}`).join('\n'));
      process.exitCode = 1;
    }
    return;
  }
  // `--hap` 则改产 `.hap`（侧载调试用）；默认产 `.app`（上架格式）
  const kind = process.argv.includes('--hap') ? 'hap' : 'app';
  // `--no-sync`：跳过 syncWeb（磁盘紧张时，rawfile 已同步为最新者用之；
  // 仍执行 writeManifest —— 唯写 manifest.json 一档）。
  if (process.argv.includes('--no-sync')) {
    if (!existsSync(join(RAWFILE, 'index.html'))) {
      console.error('❌ --no-sync 而 rawfile/web 无内容 —— 请先完整同步一次（去掉 --no-sync）。');
      process.exitCode = 1;
      return;
    }
    console.log('已指定 --no-sync —— 跳过 Web 产物同步（rawfile 现状为准）。');
  } else {
    await syncWeb();
  }
  await writeManifest();
  if (process.argv.includes('--build')) {
    const signingConfig = pickSigningConfig(process.argv.includes('--debug-sign'));
    if (!signingConfig) return; // release 材料不合 —— 已报错并阻断（勿静默回落 debug）
    console.log(`签名配置：${signingConfig}`);

    // **构建前**校口令长度（DevEco 要求 ≥ 32；否则 hvigor 于
    // `SignHap` 阶段报 00303116，而彼时语料已构建十余分钟）
    const pwProblems = checkPasswordLength(signingConfig);
    if (pwProblems.length) {
      console.error(
        `\n❌ 签名配置之口令长度不合（hvigor 将报 00303116 Configuration Error）：\n` +
          pwProblems.map((p) => `   · ${p}\n`).join('') +
          `  请改 sutra-app/ohos/build-profile.json5 之 ${signingConfig} 配置。\n` +
          `  （DevEco 之内建 debug 口令为 85 字符，可作参照。）\n`,
      );
      process.exitCode = 1;
      return;
    }

    // 有效之签名配置（剔除不需之配置，免 hvigor 校验其材料而中断）
    const restore = applyEffectiveProfile(signingConfig);
    let built = false;
    try {
      built = buildPackage(kind, signingConfig);
    } finally {
      restore();
    }
    if (built) await collect(kind, signingConfig);
    else {
      // 无 hvigor 工具链时，亦归集 Web 产物，俾 dist 规范完整
      await mkdir(OUT_DIR, { recursive: true });
      await rm(join(OUT_DIR, 'web'), { recursive: true, force: true });
      await cp(RAWFILE, join(OUT_DIR, 'web'), { recursive: true });
      console.log(`已汇入 ${join(OUT_DIR, 'web')}（未打包 .${kind}）`);
    }
  }
};

main().catch((e) => {
  console.error(e.message ?? e);
  process.exit(1);
});
