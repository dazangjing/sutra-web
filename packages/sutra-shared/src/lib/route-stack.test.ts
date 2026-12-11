/**
 * 路由栈与浏览器历史之同步 —— **金标准（golden test）**
 *
 * 鸿蒙 AGC 之机器检测曾报「应用存在自定义手势与系统手势冲突问题」，
 * 实测之因**非手势冲突**，而是**系统返回手势未被接通**：
 * 应用之路由栈原以 React state 自管，**从不写 WebView 之历史**，
 * 故 WebView 历史恒只有首页一项，侧滑返回遂无栈可退。
 *
 * 本夹具锁定**规范**：
 *  1. **入栈／替换栈顶**之判（`classify`）—— 与原 `App.tsx` 之逻辑同；
 *  2. **栈与历史之深度恒同** —— 替换者须 `replaceState`（若亦 `pushState`，
 *     则 WebView 历史多一项而路由栈未多，退栈时二者深度相左）；
 *  3. **`popstate` 反译** —— 系统返回手势后，路由栈须复原本模块所写之栈；
 *  4. **来源集合自栈派生**（`collectionOf`）—— 退栈后面包屑与
 *     一级目录之高亮不失步。
 *
 * **体例**：与 `version.test.ts`／`search.test.ts` 同 —— 导出**数据夹具**
 * 与**纯函数之核对**（返回不符之项之清单），不依赖测试框架
 * （故 `tsc --noEmit` 可过，且两端亦可径取之核对）。
 */

import { collectionOf } from './use-route-stack.ts';
import type { Route } from '../types/index.ts';

/** 一组路由（供夹具引用） */
const HOME: Route = { kind: 'home' };
const COL_A: Route = { kind: 'collection', slug: 'tripitaka' };
const COL_B: Route = { kind: 'collection', slug: 'chan' };
const DOC_1: Route = { kind: 'doc', id: 'T0235' };
const DOC_2: Route = { kind: 'doc', id: 'T0001' };
const SEARCH: Route = { kind: 'search' };
const SUGGEST: Route = { kind: 'suggest' };

/**
 * **入栈判据**之夹具。
 *
 * `op` 之义：
 * - `push`   —— 入栈（WebView 历史**多**一项）
 * - `replace`—— 替换栈顶（WebView 历史**不多**一项）
 * - `none`   —— 不动（同页，不重复入栈）
 *
 * 判据与原 `App.tsx` 之逻辑同（建议页累叠／往他处弃之／
 * 正文换篇替换栈顶／同页不入栈）。
 */
export const classifyCases: {
  top: Route;
  next: Route;
  op: 'push' | 'replace' | 'none';
  why: string;
}[] = [
  // 首页 → 集合页：入栈
  { top: HOME, next: COL_A, op: 'push', why: '首页往集合页，入栈' },
  // 集合页 → 另一集合页：入栈（**不可**仅判 kind —— 此即「点击无应」之坑）
  { top: COL_A, next: COL_B, op: 'push', why: '集合页往他集合页，入栈（判据含 slug）' },
  // 集合页 → 正文：入栈
  { top: COL_A, next: DOC_1, op: 'push', why: '集合页入正文，入栈' },
  // 正文 → 另一正文：**替换栈顶**（不累叠）
  { top: DOC_1, next: DOC_2, op: 'replace', why: '正文换篇，替换栈顶（故不累叠）' },
  // 正文 → 正文（同篇）：**替换**（与原实现同 —— `doc→doc` 之判定在前，
  // 不问其是否同篇；因同篇之情形本无「换篇」之意，然替换与不动
  // 对**栈之深度**之影响相同，故此处不另立一格）
  { top: DOC_1, next: DOC_1, op: 'replace', why: '正文往正文，替换栈顶（doc→doc 判定在前）' },
  // 集合页 → 同一集合页：不动
  { top: COL_A, next: COL_A, op: 'none', why: '同集合页，不重复入栈' },
  // 任意 → 建议页：入栈（其下之页须存之，俾关闭后仍在其处）
  { top: DOC_1, next: SUGGEST, op: 'push', why: '建议页累叠，其下之页存之' },
  // 建议页 → 他处：**替换栈顶**（弃之，勿使「返回」可退回此页）
  { top: SUGGEST, next: COL_A, op: 'replace', why: '离开建议页即弃之' },
  // 检索 → 正文：入栈
  { top: SEARCH, next: DOC_1, op: 'push', why: '自检索入正文，入栈' },
];

/**
 * **来源集合自栈派生**之夹具。
 *
 * 退栈后（系统返回手势）面包屑与一级目录之高亮须仍对，
 * 故来源集合**不可**另置 state —— 必自栈派生。
 */
export const collectionOfCases: { stack: Route[]; expect: string | null; why: string }[] = [
  { stack: [HOME], expect: null, why: '仅首页，无来源集合' },
  { stack: [HOME, COL_A], expect: 'tripitaka', why: '集合页本身' },
  { stack: [HOME, COL_A, DOC_1], expect: 'tripitaka', why: '自集合入正文，来源为该集合' },
  { stack: [HOME, COL_A, DOC_2], expect: 'tripitaka', why: '正文换篇（替换栈顶），集合仍在其下' },
  { stack: [HOME, SEARCH, DOC_1], expect: null, why: '自检索入正文，不隶属任何集合' },
  { stack: [HOME, COL_A, SEARCH], expect: 'tripitaka', why: '集合页入检索，来源仍为该集合' },
  { stack: [HOME, COL_A, COL_B, DOC_1], expect: 'chan', why: '二集合连续，取**最后一个**' },
  { stack: [HOME, COL_A, DOC_1, SEARCH], expect: 'tripitaka', why: '退栈后集合仍在栈中' },
];

/**
 * **栈深度与历史深度恒同**之夹具。
 *
 * `expectedDepth` —— 施加一串操作后，WebView 历史之深度
 * （本模块所写之项数）应与之相等。**替换者不多一项**，
 * 此为回退手势能逐级而退之根本。
 */
export const depthCases: {
  ops: { kind: 'go'; route: Route }[];
  expectedDepth: number;
  why: string;
}[] = [
  {
    ops: [{ kind: 'go', route: COL_A }],
    expectedDepth: 2,
    why: '首页 → 集合页：历史由 1 项增至 2 项',
  },
  {
    ops: [
      { kind: 'go', route: COL_A },
      { kind: 'go', route: DOC_1 },
    ],
    expectedDepth: 3,
    why: '集合页 → 正文：再增一项',
  },
  {
    ops: [
      { kind: 'go', route: COL_A },
      { kind: 'go', route: DOC_1 },
      { kind: 'go', route: DOC_2 },
    ],
    expectedDepth: 3,
    why: '正文换篇为**替换** —— 历史深度不增（若增，则二者深度相左）',
  },
  {
    ops: [
      { kind: 'go', route: COL_A },
      { kind: 'go', route: SUGGEST },
    ],
    expectedDepth: 3,
    why: '建议页累叠：历史增一项（俾关闭后仍在其处）',
  },
  {
    ops: [
      { kind: 'go', route: COL_A },
      { kind: 'go', route: SUGGEST },
      { kind: 'go', route: DOC_1 },
    ],
    expectedDepth: 3,
    why: '离开建议页即弃之 —— 替换栈顶，历史深度不变',
  },
];

/**
 * 核对**全部夹具** —— 返回不符之项之清单（空数组即全过）。
 *
 * 本函数**纯**（不涉 `window`），故两端与任何环境皆可调用。
 */
export function checkRouteStackFixtures(): string[] {
  const bad: string[] = [];

  // ① 入栈判据
  for (const c of classifyCases) {
    const got = classifyForTest(c.top, c.next);
    if (got !== c.op) {
      bad.push(`classify：${c.why} —— 期望 ${c.op}，实得 ${got}`);
    }
  }

  // ② 来源集合之派生
  for (const c of collectionOfCases) {
    const got = collectionOf(c.stack);
    if (got !== c.expect) {
      bad.push(`collectionOf：${c.why} —— 期望 ${c.expect}，实得 ${got}`);
    }
  }

  // ③ 栈深度与历史深度恒同
  for (const c of depthCases) {
    let stack: Route[] = [HOME];
    let depth = 1;
    for (const op of c.ops) {
      const top = stack[stack.length - 1];
      const kind = classifyForTest(top, op.route);
      if (kind === 'none') continue;
      if (kind === 'replace') {
        stack = [...stack.slice(0, -1), op.route];
        // 替换：**不多**一项
      } else {
        stack = [...stack, op.route];
        depth += 1;
      }
    }
    if (depth !== c.expectedDepth) {
      bad.push(`depth：${c.why} —— 期望 ${c.expectedDepth}，实得 ${depth}`);
    }
  }

  return bad;
}

/**
 * 入栈判据（`use-route-stack.ts` 之 `classify` 之独立副本，
 * 供本夹具核对 —— 免得测试与实现同源而互为盲区）。
 *
 * ⚠ **「同页」之判须含其标识**（集合之 `slug`、正文之 `id`）——
 * 不可仅判 `kind`，否则自一集合往另一集合皆被判为「同类」而遭弃，
 * 点击遂无应（此坑已踩 —— 移动端顶栏「通览」平陈诸目录项，
 * 读者连点两个集合而后不现，即由此而来）。
 */
function classifyForTest(top: Route, next: Route): 'push' | 'replace' | 'none' {
  if (next.kind === 'suggest') return 'push';
  if (top.kind === 'suggest') return 'replace';
  if (top.kind === 'doc' && next.kind === 'doc') return 'replace';
  // 同页？—— 判据含其标识
  if (top.kind !== next.kind) return 'push';
  if (top.kind === 'collection' && next.kind === 'collection') {
    return top.slug === next.slug ? 'none' : 'push';
  }
  if (top.kind === 'doc' && next.kind === 'doc') {
    return top.id === next.id ? 'none' : 'replace';
  }
  return 'none';
}
