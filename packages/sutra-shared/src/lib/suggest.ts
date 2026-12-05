/**
 * 建议提交（GitHub Issues）
 *
 * 读者之建议自动创建为 GitHub issue
 * （<https://github.com/dazangjing/sutra-web/issues>）。
 *
 * **凭据**：应用内置个人访问令牌（Personal Access Token，PAT），
 * 于**构建期**注入（`VITE_GITHUB_TOKEN`），随包分发。
 * 故令 PAT 之权限**只限于该仓库之 issues 读写**（`repo` scope 之细粒度
 * 替代者：`public_repo` 权限过宽，故建议用 fine-grained PAT，
 * 只授权 `dazangjing/sutra-web` 之 Issues: Read and write），
 * 且**有效期一年**（到期则须更新令牌）。
 *
 * **时限**：本地限五分钟内仅允许提交一次 —— 免误触之反复提交，
 * 亦免刷屏。记于本地存储（`localStorage`），两端通用。
 *
 * **离线**：应用本为完全离线；然提交建议须联网（GitHub API）。
 * 故失败时给出可复制之 issue 文本，俾用户自行粘贴提交。
 */

/** 建议所提交之仓库 */
export const SUGGEST_REPO = 'dazangjing/sutra-web';

/** issue 之网址（供「自行提交」之便） */
export const SUGGEST_ISSUES_URL = `https://github.com/${SUGGEST_REPO}/issues`;

/** 五分钟之提交间隔（毫秒） */
export const SUGGEST_COOLDOWN_MS = 5 * 60 * 1000;

/** 本地存储之键（记上次提交之时刻） */
const LAST_SUBMIT_KEY = 'yzj.suggest.lastSubmit';

/** 建议之内容 */
export interface SuggestInput {
  /** 提议人（署名） */
  proposer: string;
  /** 标题 */
  title: string;
  /** 建议内容 */
  content: string;
  /** 提交之时刻（ISO 8601） */
  time: string;
  /** 应用版本（附于 issue 之正文，便于追溯） */
  appVersion?: string;
}

/** 提交之结果 */
export type SuggestResult =
  | { ok: true; url: string }
  | { ok: false; reason: 'cooldown' | 'no-token' | 'network' | 'api'; message: string };

/**
 * 距上次提交之剩余毫秒（0 即可提交）。
 *
 * 无记录者返 0（首次可提交）。
 */
export function cooldownRemaining(now = Date.now()): number {
  try {
    const raw = localStorage.getItem(LAST_SUBMIT_KEY);
    if (!raw) return 0;
    const last = Number(raw);
    if (!Number.isFinite(last)) return 0;
    const left = last + SUGGEST_COOLDOWN_MS - now;
    return left > 0 ? left : 0;
  } catch {
    return 0;
  }
}

/** 记本次提交之时刻（提交成功后调用） */
export function markSubmitted(now = Date.now()): void {
  try {
    localStorage.setItem(LAST_SUBMIT_KEY, String(now));
  } catch {
    // 存储不可用（隐私模式等）则不记 —— 然提交仍可成
  }
}

/**
 * 构造 issue 之标题与正文。
 *
 * 正文含提议人、标题、建议内容、系统时间（任务所定之四项），
 * 兼附应用版本与运行环境，便于追溯。
 */
export function buildIssueBody(input: SuggestInput): string {
  const lines = [
    '## 建议内容',
    '',
    input.content.trim(),
    '',
    '---',
    '',
    `- **提议人**：${input.proposer.trim() || '（未署名）'}`,
    `- **标题**：${input.title.trim()}`,
    `- **提交时间**：${input.time}`,
  ];
  if (input.appVersion) {
    lines.push(`- **应用版本**：${input.appVersion}`);
  }
  lines.push(
    '',
    '<!-- 由「阅藏」应用之建议功能自动创建 -->',
  );
  return lines.join('\n');
}

/** 读取内置之 GitHub 令牌（构建期注入；未注入则空串） */
export function getToken(): string {
  // Vite 以 `import.meta.env` 注入构建期常量
  const env = (import.meta as unknown as { env?: Record<string, string> }).env;
  return env?.VITE_GITHUB_TOKEN ?? '';
}

/** 构造 issue 之标题（加前缀以便识别） */
export function buildIssueTitle(input: SuggestInput): string {
  const t = input.title.trim() || '（无标题）';
  return `【建议】${t}`;
}

/**
 * GitHub 拒绝之消息 —— **译为可行动之中文**。
 *
 * GitHub 之原文多不可解（如 `Resource not accessible by personal access
 * token`），读者见之也不知所措。故按状态码分类，予以可行动之提示：
 *
 * - **401** —— 令牌无效或已过期（细粒度令牌有效期一年）；
 * - **403** —— 令牌**权限不足**（未授 Issues 写权限，或触发速率限制）；
 * - **404** —— 仓库不可见（私有，或令牌未授权此仓库）；
 * - **422** —— 内容不合 GitHub 之要求（如标题为空）。
 *
 * 末附原文与「手动提交」之网址 —— 令牌既失效，读者仍可自行提交
 * （应用另有「复制 issue 文本」之便）。
 */
export function apiErrorMessage(status: number, detail: string): string {
  const advice: Record<number, string> = {
    401: '令牌无效或已过期',
    403: '令牌权限不足（须授此仓库 Issues 之读写权限），或请求过于频繁',
    404: '仓库不可见（私有，或令牌未授权此仓库）',
    422: '内容不合 GitHub 之要求',
  };
  const why = advice[status];
  const head = why ? `GitHub 拒绝（${status}）：${why}` : `GitHub 拒绝：${detail}`;
  // 原文为中文者（GitHub 偶以中文回覆）则径用之，勿重复
  const tail = /^[\x00-\x7F]*$/.test(detail) ? `（${detail}）` : '';
  return `${head}${tail}——请手动提交至 ${SUGGEST_ISSUES_URL}`;
}

/**
 * 提交建议（创建 GitHub issue）。
 *
 * @param input 建议之内容
 * @param token GitHub 令牌（缺省取内置者）
 */
export async function submitSuggestion(
  input: SuggestInput,
  token = getToken(),
): Promise<SuggestResult> {
  // 时限：五分钟内仅许一次
  const left = cooldownRemaining();
  if (left > 0) {
    const mins = Math.ceil(left / 60000);
    return {
      ok: false,
      reason: 'cooldown',
      message: `五分钟内仅可提交一次，请 ${mins} 分钟后再试`,
    };
  }

  if (!token) {
    return {
      ok: false,
      reason: 'no-token',
      message: '未配置 GitHub 令牌 —— 请手动提交至 ' + SUGGEST_ISSUES_URL,
    };
  }

  const body = {
    title: buildIssueTitle(input),
    body: buildIssueBody(input),
    // 标签取仓库既有之 `enhancement`（`建议` 标签仓库中不存在，
    // GitHub 对未知标签静默忽略，故不设之）
    labels: ['enhancement'],
  };

  try {
    const res = await fetch(`https://api.github.com/repos/${SUGGEST_REPO}/issues`, {
      method: 'POST',
      headers: {
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      let detail = `${res.status} ${res.statusText}`;
      try {
        const j = (await res.json()) as { message?: string };
        if (j?.message) detail = j.message;
      } catch {
        // 非 JSON 之响应（如 403 之 HTML 页）
      }
      return {
        ok: false,
        reason: 'api',
        message: apiErrorMessage(res.status, detail),
      };
    }

    const issue = (await res.json()) as { html_url?: string };
    markSubmitted();
    return { ok: true, url: issue.html_url ?? SUGGEST_ISSUES_URL };
  } catch (e) {
    // 离线或网络不通
    return {
      ok: false,
      reason: 'network',
      message: `网络不通（${e instanceof Error ? e.message : String(e)}）—— 请手动提交至 ${SUGGEST_ISSUES_URL}`,
    };
  }
}

/**
 * 构造可复制之 issue 文本（提交失败时供用户自行粘贴）。
 */
export function buildFallbackText(input: SuggestInput): string {
  return [
    `标题：${buildIssueTitle(input)}`,
    '',
    buildIssueBody(input),
  ].join('\n');
}
