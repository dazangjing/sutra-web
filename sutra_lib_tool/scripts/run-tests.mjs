#!/usr/bin/env node
/**
 * 阅藏 · 测试入口（一处跑尽「非语料」之测试）
 *
 * ## 为何有此
 *
 * 曩者全仓之测试**无人调用** —— 五个「金标准」夹具
 * （`export.test.ts`／`search.test.ts`／`version.test.ts`／
 * `route-stack.test.ts`／`i18n/i18n.test.ts`）只导出数据夹具而
 * **从不相较**，且其中四件连自跑块皆无；CI 亦一道测试不跑
 * （`grep -rn "cargo test|pnpm test" .github/workflows/` 零命中）。
 * 故回归无人拦，「工作流绿」不代表功能正确。
 *
 * 今：五件夹具皆有自跑块（直跑即核，不符则退出码 1），
 * 本脚本一处跑尽之，并附 i18n 键集校验（Python）。
 *
 * ## 用法
 *
 * ```
 * node sutra_lib_tool/scripts/run-tests.mjs
 * ```
 *
 * 退出码 0 为全过；任一项失败则打印其失败项并以 1 退出。
 *
 * ## 不含者
 *
 * **语料相关之 Rust 测试不在此** —— 其须以真语料包为输入
 * （`tests/corpus_read_test.rs`、`tests/search_test.rs`），
 * 故由 CI 之发布工作流于铺好语料包之后运行
 * （见 `.github/workflows/release-app.yml`）。
 */

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** 须直跑之 TS 夹具（各有自跑块） */
const TS_TESTS = [
  'packages/sutra-shared/src/lib/export.test.ts',
  'packages/sutra-shared/src/lib/search.test.ts',
  'packages/sutra-shared/src/lib/version.test.ts',
  'packages/sutra-shared/src/lib/route-stack.test.ts',
  'packages/sutra-shared/src/i18n/i18n.test.ts',
];

/** 须运行之 Python 校验脚本（键集与占位符；分词金标准） */
const PY_CHECKS = [
  'packages/sutra-shared/scripts/check-i18n.py',
  // **分词金标准（Python 侧）** —— 三份分词实现（Python 写索引／
  // Rust 检索／JS 检索）共读 `src/lib/search-golden.json` 一档；
  // 曩者 Python 侧无任何断言，而其恰为**写索引者** —— 漂移若发生在
  // 此侧，读者所见即「检索不出某些词」，而另两端之测试皆绿。
  'packages/sutra-shared/scripts/test_tokenize.py',
  // **祖师图谱之法脉校验** —— A 之 disciples 含 B，则 B 之 teachers
  // 须含 A（反之亦然）；否则法脉之图有断线（师徒单向，不可通）。
  'packages/sutra-shared/scripts/check-masters.py',
];

let failed = 0;

/** 跑一命令，记其成败 */
function run(cmd, args, label) {
  const r = spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit' });
  if (r.error) {
    console.error(`✗ ${label}：无法运行 ${cmd}（${r.error.message}）`);
    failed += 1;
    return;
  }
  if (r.status !== 0) {
    console.error(`✗ ${label}：退出码 ${r.status}`);
    failed += 1;
  }
}

console.log('── 阅藏 · 测试（非语料）──────────────────────────────\n');

for (const f of TS_TESTS) {
  if (!existsSync(join(ROOT, f))) {
    console.error(`✗ 夹具缺失：${f}`);
    failed += 1;
    continue;
  }
  run('node', ['--experimental-strip-types', f], f);
}

for (const f of PY_CHECKS) {
  if (!existsSync(join(ROOT, f))) {
    console.error(`✗ 脚本缺失：${f}`);
    failed += 1;
    continue;
  }
  run('python3', [f], f);
}

console.log('');
if (failed) {
  console.error(`✗ 测试失败：${failed} 项`);
  process.exit(1);
}
console.log('✓ 测试全过');
