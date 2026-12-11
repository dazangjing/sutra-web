/**
 * 阅藏 · 路由栈之共用钩子（两端同变）
 *
 * 将「路由栈」与「浏览器（WebView）历史」**绑定**为一体：
 * - `go` 入栈时 `pushState`，栈顶被替换时 `replaceState`；
 * - `back` 出栈时 `history.back()`（系统返回手势与「返回」钮皆由此）；
 * - `popstate`（系统返回手势／浏览器后退）反译回路由栈。
 *
 * **两端皆用此钩子** —— 桌面端（Tauri）与移动端（Capacitor／鸿蒙）
 * 之 WebView 同理，皆无「返回手势」之通路，若不写历史，
 * 系统手势（鸿蒙左缘侧滑、安卓返回键）皆无栈可退。
 *
 * @module use-route-stack
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Route } from '../types/index.ts';
import { sameRoute } from '../types/index.ts';
import { initHistory, onPopState, popStack, pushStack, replaceStack } from './route-history.ts';

/** `go` 之判栈结果：入栈／替换栈顶／不变 */
type StackOp = 'push' | 'replace' | 'none';

/**
 * 判一入栈操作对栈之影响。
 *
 * 与 `App.tsx` 原之逻辑同（两端一致）：
 * - 建议页：开之则**累叠**（其下之页须存之，俾关闭后仍在其处）；
 *   往他处则**弃之**（既已离开，闭矣，且不使「返回」可退回此页）。
 * - 正文换篇：替换栈顶，不累叠。
 * - 同路由则不重复入栈（判据须含其标识，见 `sameRoute`）。
 */
export function classify(top: Route, next: Route): StackOp {
  if (next.kind === 'suggest') return 'push';
  if (top.kind === 'suggest') return 'replace';
  if (top.kind === 'doc' && next.kind === 'doc') return 'replace';
  if (sameRoute(top, next)) return 'none';
  return 'push';
}

/**
 * 由路由栈派生「当前正文所自之集合」。
 *
 * **自栈派生而非另置 state** —— 栈会因系统返回手势（`popstate`）
 * 而**整体替换**，若另置 state，则退栈后二者失步（面包屑与
 * 一级目录之高亮皆错位）。自栈派生则恒与栈一致。
 *
 * 取栈中**最后一个** `collection` 路由 —— 即读者「自何处而来」：
 * - 集合页 → 正文：栈含该集合 ✓
 * - 正文换篇（替换栈顶）：集合仍在其下 ✓
 * - 自检索／书架入正文：栈中无集合 → `null` ✓
 *
 * @param stack 当前路由栈
 * @returns 集合之 slug；无则 `null`
 */
export function collectionOf(stack: Route[]): string | null {
  for (let i = stack.length - 1; i >= 0; i--) {
    const r = stack[i];
    if (r.kind === 'collection') return r.slug;
  }
  return null;
}

/**
 * 路由栈之钩子。
 *
 * @param initial 初始路由（一般为首页）
 * @returns `[当前路由, 路由栈, 入栈函数, 出栈函数]`
 */
export function useRouteStack(initial: Route): [
  Route,
  Route[],
  (r: Route) => void,
  () => void,
] {
  const [stack, setStack] = useState<Route[]>([initial]);
  const route = stack[stack.length - 1];

  /** 当前栈之镜像（供回调内读取最新值，免闭包过期） */
  const stackRef = useRef<Route[]>(stack);
  stackRef.current = stack;

  /** 启动时将首项写入历史（如此系统返回可判定「已无栈可退」） */
  useEffect(() => {
    initHistory(stackRef.current);
  }, []);

  /**
   * 系统返回手势／浏览器后退 → 反译回路由栈。
   *
   * 收到 `null`（退至无本模块所写状态之处，如应用初启之首项）
   * 则**不改动**路由栈 —— 此时应由原生侧处置（退出应用）。
   */
  useEffect(() => {
    return onPopState((next) => {
      if (!next || next.length === 0) return;
      setStack(next);
    });
  }, []);

  const go = useCallback((r: Route) => {
    const prev = stackRef.current;
    const top = prev[prev.length - 1];
    const op = classify(top, r);
    if (op === 'none') return;
    // 新栈：替换栈顶者，取栈顶替之；入栈者，叠之
    const next =
      op === 'replace' ? [...prev.slice(0, -1), r] : [...prev, r];
    stackRef.current = next;
    setStack(next);
    // 镜像于浏览器历史 —— **替换者须 replaceState**，
    // 否则 WebView 历史多一项而路由栈未多，退栈时二者深度相左。
    if (op === 'replace') replaceStack(next);
    else pushStack(next);
  }, []);

  const back = useCallback(() => {
    // 以 `history.back()` 退 —— 如此浏览器历史与路由栈之深度恒同。
    // 无栈可退时（已在首页）则**不做事**：页面留原状，
    // 系统返回手势于此时应交原生侧处置（退出应用）。
    popStack();
  }, []);

  return [route, stack, go, back];
}
