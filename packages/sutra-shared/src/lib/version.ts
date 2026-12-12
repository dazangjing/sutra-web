/**
 * 版本与更新检查
 *
 * 两端共用（桌面 Tauri / 移动 Capacitor），故此为**唯一真源**：
 * 版本号之比较规则、手动更新链接，皆在此定义，两端改一处即同变。
 *
 * ⚠ **联网之「检查更新」不在此** —— 阅藏完全离线，该功能已废
 * （详见根 `AGENTS.md`「版本与更新」）。其旧实现移于
 * `version.remote.ts`，标「备用，禁引用」。
 *
 * **版本号格式**：`主.次.修订`（如 `1.0.0`）；GitHub tag 带 `v` 前缀
 * （如 `v0.2`），比较时剥之。缺段者以 0 补之
 * （如 `v0.2` 视作 `0.2.0`）。
 */

/**
 * 应用之当前版本。
 *
 * **构建期注入**（`VITE_APP_VERSION`）—— 两端之 `vite.config.ts`
 * 于**配置期**自仓库根之 `version` 文件（**唯一真源**）读出注入，
 * 故开发期（`vite dev`）与构建期**皆同**，不须另设环境变数。
 *
 * ⚠ **缺省值仅为兜底** —— 若两处皆未注入（如单测直跑此档），
 * 则取 `'0.0.0'` 而**非某个真实版本号**：盖一具体版本号，
 * 读者见「v1.0.0」而实为别版，遂误判（曩者缺省为 `'1.0.0'`，
 * 而实际版本已 1.0.3）。
 */
export const CURRENT_VERSION: string =
  (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_APP_VERSION ||
  '0.0.0';

/** 更新检查所据之仓库 */
export const UPDATE_REPO = 'dazangjing/sutra-web';

/** GitHub releases 之网址（手动下载之一） */
export const RELEASES_URL = `https://github.com/${UPDATE_REPO}/releases`;

/** 百度网盘（手动下载之二；提取码 `dywe`） */
export const BAIDU_PAN_URL = 'https://pan.baidu.com/s/1ojfNYdX7Zm1vaUSOplV_cQ?pwd=dywe';

/** 百度网盘之提取码 */
export const BAIDU_PAN_CODE = 'dywe';

/**
 * 版本号之解析 —— 转为可比较之数字段组。
 *
 * 接受 `v0.2`、`0.2.0`、`2.0.0-beta.1` 等形：
 * 前缀 `v` 剥之；非数字之段（如预发布标记）截断；
 * 缺段者补 0，故 `0.2` 与 `0.2.0` 等值。
 */
export function parseVersion(v: string): number[] {
  const cleaned = v.trim().replace(/^v/i, '');
  const core = cleaned.split(/[-+]/)[0] ?? '';
  const parts = core
    .split('.')
    .map((p) => {
      const n = Number.parseInt(p, 10);
      return Number.isFinite(n) ? n : 0;
    })
    .filter((n) => n >= 0);
  while (parts.length < 3) parts.push(0);
  return parts;
}

/**
 * 版本号之比较 —— `a` 大于 `b` 则返正数，小于则返负数，相等返 0。
 *
 * 逐段比较；段数不等者以 0 补齐（`0.2` ≡ `0.2.0`）。
 */
export function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const x = pa[i] ?? 0;
    const y = pb[i] ?? 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

/**
 * 版本号之显示形 —— 补 `v` 前缀（若无）。
 *
 * **本地版本**形如 `1.0.0`（无 `v`），而**远端 tag** 形如 `v0.2`（有 `v`）。
 * 二者同屏显示，故须统一其形 —— 否则远端版本显示为 `vv0.2`（前缀重复）。
 * 故凡显示版本处，皆经此函数，勿于组件中直写 `v{version}`。
 */
export function formatVersion(v: string): string {
  const s = v.trim();
  return /^v/i.test(s) ? s : `v${s}`;
}

/** 手动更新之链接（二选一） */
export interface ManualUpdateLink {
  /** 标题 */
  label: string;
  /** 说明 */
  desc: string;
  /** 网址 */
  url: string;
}

/** 手动更新之链接（GitHub releases 与百度网盘） */
export const MANUAL_UPDATE_LINKS: readonly ManualUpdateLink[] = [
  {
    label: 'GitHub Releases',
    desc: '下载各平台之安装包（dmg / exe / apk / ipa）',
    url: RELEASES_URL,
  },
  {
    label: '百度网盘',
    desc: `提取码：${BAIDU_PAN_CODE}`,
    url: BAIDU_PAN_URL,
  },
] as const;
