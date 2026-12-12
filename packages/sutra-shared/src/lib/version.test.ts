/**
 * 版本比较与显示之**金标准（golden test）**
 *
 * 「检查更新」之核心在二事：
 *  1. **版本号之比较** —— 本地 `1.0.0` 与远端 tag `v0.2` 相较，
 *     须得出「远端较旧」（此二者编号体例不同：`v0.2` ⟷ 应用 `0.2.0`，
 *     见 `sutra_lib_tool/AGENTS.md`）；比较若错，则「已是最新」与
 *     「发现新版本」二态颠倒，用户遂被误导。
 *  2. **版本号之显示** —— 本地无 `v` 前缀而远端有之，
 *     故显示时须**择一补之**（否则远端显示为 `vv0.2`，前缀重复）。
 *
 * 本夹具之期望值即**规范**；改比较规则则改此处。
 *
 * **体例**：与 `search.test.ts`／`export.test.ts` 同 —— 导出**数据夹具**
 * 与**纯函数之核对**（返回不符之项之清单），不依赖测试框架
 * （故 `tsc --noEmit` 可过，且两端亦可径取之核对）。
 */

import { compareVersions, formatVersion, parseVersion } from './version.ts';

/** 解析之夹具：[输入, 期望之字段组] */
export const parseCases: { input: string; expect: number[] }[] = [
  // 剥 `v` 前缀，缺段补 0
  { input: 'v0.2', expect: [0, 2, 0] },
  { input: '2.0.0', expect: [2, 0, 0] },
  { input: '0.2', expect: [0, 2, 0] },
  { input: '1', expect: [1, 0, 0] },
  // 预发布／构建号截断
  { input: '2.0.0-beta.1', expect: [2, 0, 0] },
  { input: 'v1.2.3+build', expect: [1, 2, 3] },
  // 非法之段作 0 论
  { input: 'vX.Y.Z', expect: [0, 0, 0] },
  { input: '', expect: [0, 0, 0] },
];

/**
 * 比较之夹具：[甲, 乙, 期望之符号]
 *
 * 符号：负＝甲较旧／零＝同／正＝甲较新。
 *
 * **首条为要**：远端 tag（`v0.2`，仅二段）vs 本地版本（`1.0.0`）——
 * 二者编号体例不同（tag 者为发行序列之标签），须判「远端较旧」，
 * 不误报有新版。
 */
export const compareCases: { a: string; b: string; expect: number }[] = [
  // 编号体例之别（远端 tag 对本地 semver）—— **本地现为 1.0.0**
  { a: 'v0.2', b: '1.0.0', expect: -1 },
  { a: 'v0.2', b: '0.2.0', expect: 0 },
  { a: 'v0.3', b: '0.2.0', expect: 1 },
  { a: 'v1.0.0', b: '1.0.0', expect: 0 },
  // 缺段者补 0（`v0.2` ≡ `0.2.0`）
  { a: 'v0.2', b: '0.2', expect: 0 },
  { a: '0.2', b: '0.2.0', expect: 0 },
  { a: '1', b: '1.0.0', expect: 0 },
  // **数值比较，非字典序** —— `v0.10` 必新于 `v0.9`
  { a: 'v0.10', b: 'v0.9', expect: 1 },
  { a: 'v0.9', b: 'v0.10', expect: -1 },
  { a: 'v0.2.10', b: 'v0.2.9', expect: 1 },
  // 预发布标记截断（其后之段不计）
  { a: '2.0.0-beta.1', b: '2.0.0', expect: 0 },
  { a: 'v1.0.0-rc1', b: 'v1.0.0', expect: 0 },
  // 跨大版本
  { a: 'v1.0', b: '0.2.0', expect: 1 },
  { a: 'v0.2', b: '1.0.0', expect: -1 },
];

/** 显示之夹具：[输入, 期望之显示] */
export const formatCases: { input: string; expect: string }[] = [
  // 本地版本（无 `v`）补前缀
  { input: '2.0.0', expect: 'v2.0.0' },
  { input: '0.2.0', expect: 'v0.2.0' },
  // 远端 tag（有 `v`）不重复加前缀
  { input: 'v0.2', expect: 'v0.2' },
  { input: 'v2.0.0', expect: 'v2.0.0' },
  // 前缀大写亦然
  { input: 'V0.2', expect: 'V0.2' },
];

/** 核对解析（返回不符者） */
export function checkParse(): string[] {
  const bad: string[] = [];
  for (const c of parseCases) {
    const got = parseVersion(c.input);
    if (got.length !== c.expect.length || got.some((n, i) => n !== c.expect[i])) {
      bad.push(`parseVersion(${JSON.stringify(c.input)}) = [${got}]，期望 [${c.expect}]`);
    }
  }
  return bad;
}

/** 核对比较（返回不符者） */
export function checkCompare(): string[] {
  const bad: string[] = [];
  for (const c of compareCases) {
    const got = Math.sign(compareVersions(c.a, c.b));
    if (got !== c.expect) {
      bad.push(`compare(${c.a}, ${c.b}) = ${got}，期望 ${c.expect}`);
    }
  }
  return bad;
}

/** 核对显示（返回不符者） */
export function checkFormat(): string[] {
  const bad: string[] = [];
  for (const c of formatCases) {
    const got = formatVersion(c.input);
    if (got !== c.expect) {
      bad.push(`formatVersion(${JSON.stringify(c.input)}) = ${got}，期望 ${c.expect}`);
    }
  }
  return bad;
}

/** 核对比较之反对称性（返回不符者） */
export function checkAntisymmetry(): string[] {
  const bad: string[] = [];
  for (const c of compareCases) {
    const fwd = Math.sign(compareVersions(c.a, c.b));
    const bwd = Math.sign(compareVersions(c.b, c.a));
    if (fwd !== -bwd) {
      bad.push(`compare(${c.a}, ${c.b}) = ${fwd}，而 compare(${c.b}, ${c.a}) = ${bwd}（非反对称）`);
    }
  }
  return bad;
}

/** 一次核尽（返回全部不符者） */
export function checkAll(): string[] {
  return [...checkParse(), ...checkCompare(), ...checkFormat(), ...checkAntisymmetry()];
}

// ── 直跑（node --experimental-strip-types 本档）──────────────────
const g = globalThis as unknown as {
  process?: { exit(code: number): void };
  console: Console;
};
const failures = checkAll();
if (failures.length) {
  g.console.error(`✗ 版本比较与显示金标准测试失败（${failures.length} 项）：\n`);
  for (const f of failures) g.console.error(`  · ${f}`);
  g.process?.exit(1);
} else {
  g.console.log(
    `✓ 版本比较与显示金标准测试通过（解析 ${parseCases.length} 例／` +
      `比较 ${compareCases.length} 例／显示 ${formatCases.length} 例）`,
  );
}
