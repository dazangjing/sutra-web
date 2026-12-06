/**
 * 版本与更新检查
 *
 * 两端共用（桌面 Tauri / 移动 Capacitor），故此为**唯一真源**：
 * 版本号之比较规则、GitHub tag 之取得、手动更新链接，
 * 皆在此定义，两端改一处即同变。
 *
 * **版本号格式**：`主.次.修订`（如 `1.0.0`）；GitHub tag 带 `v` 前缀
 * （如 `v0.2`），比较时剥之。缺段者以 0 补之
 * （如 `v0.2` 视作 `0.2.0`）。
 */

/**
 * 应用之当前版本。
 *
 * **构建期注入**（`VITE_APP_VERSION`，由 `build-dist.mjs` 自
 * `tauri.conf.json` 之 `version` 读出注入）；开发期或未注入者，
 * 取缺省值。
 */
export const CURRENT_VERSION: string =
  (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_APP_VERSION ||
  '1.0.0';

/** 更新检查所据之仓库 */
export const UPDATE_REPO = 'dazangjing/sutra-web';

/** GitHub tags 之网址（网页版，人可读） */
export const TAGS_URL = `https://github.com/${UPDATE_REPO}/tags`;

/** GitHub releases 之网址（手动下载之一） */
export const RELEASES_URL = `https://github.com/${UPDATE_REPO}/releases`;

/** 百度网盘（手动下载之二；提取码 `bdsq`） */
export const BAIDU_PAN_URL = 'https://pan.baidu.com/s/1EJqwxpdErqAB4PKvv0IKtA?pwd=bdsq';

/** 百度网盘之提取码 */
export const BAIDU_PAN_CODE = 'bdsq';

/** 检查更新之超时（毫秒）—— 免网络不通时久候 */
const FETCH_TIMEOUT_MS = 8000;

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

/** 检查更新之结果 */
export type UpdateCheckResult =
  | { kind: 'latest'; version: string }
  | { kind: 'outdated'; version: string; latest: string }
  | { kind: 'error'; message: string };

/**
 * 读取内置之 GitHub 令牌（构建期注入；未注入则空串）。
 *
 * **用于提高 GitHub API 之速率限制额度** —— 未认证之请求限
 * 60 次/小时/IP（`rate_limit` 之 `core.limit`），
 * 而应用随包分发、众人共用同一出口 IP，额度易被耗尽，
 * 遂致「检查更新」误报失败。
 * 故取内置之令牌（与「建议提交」同一枚，见
 * `keys/github-issue-public-token.md`）。
 *
 * **该令牌仅授权 Issues 读写**（fine-grained），读公开仓库之 tag
 * 本不需令牌（公开仓库之 tags 任何人可读）—— 故带令牌仅为**提高额度**，
 * 非为权限；令牌失效或未注入者，**回落未认证之请求**（仍可读，
 * 惟额度较低）。
 */
function getToken(): string {
  const env = (import.meta as unknown as { env?: Record<string, string> }).env;
  return env?.VITE_GITHUB_TOKEN ?? '';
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

/**
 * 检查更新 —— 取仓库之最新 tag，与本地版本比较。
 *
 * 经 GitHub API（`/repos/{repo}/tags`）取 tag 列表，
 * 取其中**版本号最大**者为准（列表未必按版本排序）。
 *
 * 失败（网络不通、超时、非 JSON、无 tag）则返 `error`，
 * 俾调用方提示并给出手动更新链接。
 */
export async function checkForUpdate(
  current: string = CURRENT_VERSION,
  repo: string = UPDATE_REPO,
  token: string = getToken(),
): Promise<UpdateCheckResult> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const baseHeaders: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    };
    // 带令牌则额度倍增（未认证者仅 60 次/小时/IP）
    let headers = token ? { ...baseHeaders, Authorization: `Bearer ${token}` } : baseHeaders;

    let res = await fetch(`https://api.github.com/repos/${repo}/tags`, {
      headers,
      signal: ctrl.signal,
    });

    // 令牌失效（401／403）者，**回落未认证之请求** ——
    // 公开仓库之 tags 任何人可读，故仍能查出结果，
    // 免因令牌过期而「检查更新」恒失败（令牌有效期一年）。
    if (!res.ok && token && (res.status === 401 || res.status === 403)) {
      headers = baseHeaders;
      res = await fetch(`https://api.github.com/repos/${repo}/tags`, {
        headers,
        signal: ctrl.signal,
      });
    }

    if (!res.ok) {
      return { kind: 'error', message: `GitHub 返回 ${res.status} ${res.statusText}` };
    }
    const list = (await res.json()) as unknown;
    if (!Array.isArray(list)) {
      return { kind: 'error', message: 'GitHub 之响应格式异常' };
    }
    const names = list
      .map((t) => (t && typeof t === 'object' && 'name' in t ? String((t as { name: unknown }).name) : ''))
      .filter((n) => n.length > 0);
    if (names.length === 0) {
      return { kind: 'error', message: '仓库尚无版本标签' };
    }
    // 取版本号最大之 tag（列表未必有序）
    let latest = names[0];
    for (const n of names) {
      if (compareVersions(n, latest) > 0) latest = n;
    }
    if (compareVersions(latest, current) > 0) {
      return { kind: 'outdated', version: current, latest };
    }
    return { kind: 'latest', version: latest };
  } catch (e) {
    const msg =
      e instanceof DOMException && e.name === 'AbortError'
        ? '网络超时'
        : e instanceof Error
          ? e.message
          : String(e);
    return { kind: 'error', message: `网络不通（${msg}）` };
  } finally {
    clearTimeout(timer);
  }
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
