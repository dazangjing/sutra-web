/**
 * 检查更新（**联网**）—— **备用工具，禁引用**
 *
 * ## 为何独立于此
 *
 * 阅藏之定位是**完全离线**之阅读器：顶栏「版本与更新」**不检查远端版本**
 * （因鸿蒙端未声明 `ohos.permission.INTERNET`，联网请求恒失败，
 * 读者只见「检查失败：网络不通」—— AGC 机器检测即报「检查更新功能异常」）。
 * 今径列**当前版本**与**手动更新方式**（GitHub Releases 与百度网盘）。
 *
 * 故此联网实现**当前无调用者**。曩者它与「版本比较／显示」同处
 * `version.ts`，故：
 * - 其 70 余行（GitHub API 请求、令牌回落、速率限制处理）随之入首包；
 * - 且易被误引 —— 读者见「检查更新」四字即以为可用。
 *
 * 今**移入本文件**并于文件名与首部明标「备用，禁引用」，
 * 使 `version.ts` 只余「比较／显示」之纯函数（其为跨端金标准测试之对象）。
 *
 * ## 若将来要用
 *
 * 须同时解决「鸿蒙无联网权限」之事实：或于鸿蒙端声明 INTERNET 权限
 * （**与「完全离线」之定位相悖**，且须过 AGC 之数据安全审核），
 * 或另作「本机下载后导入更新包」之离线更新机制。
 *
 * @module lib/version.remote
 */

import { compareVersions, CURRENT_VERSION, UPDATE_REPO } from './version.ts';

/** 检查更新之超时（毫秒）—— 免网络不通时久候 */
const FETCH_TIMEOUT_MS = 8000;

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

