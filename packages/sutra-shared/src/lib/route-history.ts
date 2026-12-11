/**
 * 阅藏 · 路由栈与**浏览器（WebView）历史**之同步
 *
 * **为何须此** —— 应用之路由栈原以 React state 自管（`App.tsx` 之
 * `history`），**从不写 WebView 之历史**。故 WebView 永远只有一条
 * 历史项（首页），系统之返回手势（鸿蒙之左缘侧滑、安卓之返回键）
 * 无栈可退 —— 读者于「入门 → 某篇」之途中侧滑，页面纹丝不动。
 * 鸿蒙 AGC 之机器检测即据此判「应用存在自定义手势与系统手势冲突问题」
 * （实则非冲突，而是**系统返回手势未被接通**）。
 *
 * **解法** —— 将路由栈**镜像**于 WebView 之历史：
 * - 入栈（`push`）时 `history.pushState()`；
 * - 出栈（`pop`）时 `history.back()`（由系统手势与返回键触发）；
 * - 监听 `popstate`，将浏览器历史之变动**反译**回路由栈。
 *
 * 如此则**两端同变**（桌面端之 Tauri 亦有 WebView，故亦受益），
 * 且浏览器预览（`vite dev`）中按浏览器「后退」亦可退 —— 此前不可。
 *
 * ## 为何不用「原生侧调 `controller.backward()`」一途
 *
 * 鸿蒙原生侧确可于 `onBackPress` 中调 `WebviewController.backward()`，
 * 然 `backward()` 所退者为 **WebView 之历史** —— 而 WebView 之历史
 * 正是本模块所写。故两者**同一件事**：原生侧调 `backward()`，
 * Web 侧之 `popstate` 监听遂收其讯而退栈。二者**互补而非重复**：
 * 本模块提供「有栈可退」之内容，原生侧提供「手势被系统送达」之通路。
 * 若仅做原生侧而不写历史，则 `backward()` 无所退（返回首页），
 * 读者于「入门 → 某篇」途中侧滑仍只回首页，不逐级退 —— 此正是
 * AGC 检测所报之现象。
 *
 * ## 状态之编码
 *
 * 浏览器历史项之 `state` 存**路由栈之快照**（`Route[]`）。
 * 如此 `popstate` 时可直接据此复原路由栈，无须「由栈长反推」，
 * 且**后退亦能前进**（`forward()`）—— 状态皆在其中。
 *
 * ⚠ **仅存栈、不存 URL** —— 以 `pushState` 改 URL 会令 Tauri 窗口
 * 地址栏与 Android 之任务栈语义混乱（且 Tauri 之窗口无地址栏可依）。
 * 故 URL 恒为原样，仅以 `state` 承载路由。
 *
 * @module route-history
 */

import type { Route } from '../types/index.ts';

/** 历史项之 `state` 之键（路由栈之快照所在） */
const STACK_KEY = '__yzjRouteStack';

/** 判定某历史项是否本模块所写（外来项 —— 如首项 —— 则无此键） */
function readStack(state: unknown): Route[] | null {
  if (!state || typeof state !== 'object') return null;
  const s = state as Record<string, unknown>;
  const stack = s[STACK_KEY];
  return Array.isArray(stack) ? (stack as Route[]) : null;
}

/**
 * 当前之历史栈（自 `history.state` 取）。
 *
 * 首项（应用初启，尚未 `pushState`）无本模块所写之 `state`，
 * 故返回 `null` —— 意即「无栈可退」，此时系统返回应交应用自行处置
 * （如退出应用），而非退栈。
 */
export function currentStack(): Route[] | null {
  if (typeof window === 'undefined' || !window.history) return null;
  return readStack(window.history.state);
}

/**
 * 将路由栈**推入**浏览器历史（入栈时调用）。
 *
 * @param stack 推入后之**完整**路由栈（含栈顶）
 */
export function pushStack(stack: Route[]): void {
  if (typeof window === 'undefined' || !window.history) return;
  try {
    window.history.pushState({ [STACK_KEY]: stack }, '');
  } catch {
    /* 某些环境（隐私模式等）禁用 history API —— 略过，功能降级而已 */
  }
}

/**
 * 将路由栈**替换**当前历史项（栈顶被替换时调用 —— 如正文换篇）。
 *
 * ⚠ **不可用 `pushState`** —— 正文换篇乃「替换栈顶」而非「入栈」，
 * 若亦推入，则 WebView 历史多一项而路由栈未多，退栈时两者的深度遂相左。
 */
export function replaceStack(stack: Route[]): void {
  if (typeof window === 'undefined' || !window.history) return;
  try {
    window.history.replaceState({ [STACK_KEY]: stack }, '');
  } catch {
    /* 同上 */
  }
}

/**
 * **退栈**（出栈时调用 —— 如读者点「返回」钮）。
 *
 * 以 `history.back()` 退，而非直接改路由栈 —— 如此浏览器历史与
 * 路由栈之深度恒同（否则二者相左，`popstate` 反译遂乱）。
 *
 * @param onFallback 无历史可退时之回调（如退出应用）；
 *                   缺省则**不做事**（页面留原状）
 * @returns 是否已发起后退
 */
export function popStack(onFallback?: () => void): boolean {
  if (typeof window === 'undefined' || !window.history) {
    onFallback?.();
    return false;
  }
  // 有栈可退？—— 以当前 `state` 判之
  const stack = currentStack();
  const canGoBack = stack !== null && stack.length > 1;
  if (!canGoBack) {
    onFallback?.();
    return false;
  }
  try {
    window.history.back();
    return true;
  } catch {
    onFallback?.();
    return false;
  }
}

/**
 * 监听浏览器历史之变动（`popstate`）—— 系统返回手势与
 * 浏览器「后退」皆由此而来。
 *
 * @param onPop 收到新栈时调用（栈为空则表示退至无栈处，如首页）
 * @returns 注销函数
 */
export function onPopState(onPop: (stack: Route[] | null) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (e: PopStateEvent) => {
    onPop(readStack(e.state));
  };
  window.addEventListener('popstate', handler);
  return () => window.removeEventListener('popstate', handler);
}

/**
 * **初始化**历史（应用启动时调用一次）。
 *
 * 将当前路由栈（一般为首页）写入**首项**之 `state` ——
 * 如此系统返回手势于首项时即可判定「已无栈可退」，
 * 交由原生侧处置（退出应用），而不致留下一个「伪栈」。
 *
 * @param stack 启动时之路由栈
 */
export function initHistory(stack: Route[]): void {
  if (typeof window === 'undefined' || !window.history) return;
  // 已有本模块所写之状态者（如页面刷新后仍在同一历史项）—— 不覆之
  if (readStack(window.history.state) !== null) return;
  replaceStack(stack);
}
