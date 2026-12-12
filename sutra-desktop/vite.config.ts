import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * 应用之版本号 —— **取仓库根之 `version` 文件**（唯一真源）。
 *
 * ⚠ **为何在此注入** —— 曩者版本号由 `build-dist.mjs` 以环境变数
 * `VITE_APP_VERSION` 注入，故**开发期（`vite dev`）无之**，
 * 共享层 `lib/version.ts` 遂回落缺省值 `'1.0.0'` —— 而实际版本为
 * 1.0.3，于是开发期界面所示之版本与实际不符（读者所提 issue 标注
 * 版本亦随之而错）。
 *
 * 今由 vite 配置**于配置期读之**（配置文件为 Node 环境，可读档），
 * 故开发期与构建期一致，且**仍取同一真源**（根 `version` 文件）——
 * 未另立一份实现。
 */
const APP_VERSION = readFileSync(
  fileURLToPath(new URL('../version', import.meta.url)),
  'utf-8',
).trim();

// 桌面端固定端口，避免与移动端（5184）冲突
export default defineConfig({
  plugins: [react()],
  define: {
    'import.meta.env.VITE_APP_VERSION': JSON.stringify(APP_VERSION),
  },
  resolve: {
    /**
     * **省 234 KB 之死重** —— jsPDF 一包（390 KB）连带 `html2canvas`
     * （202 KB）与 `dompurify`（31.5 KB），二者皆为其 `html()` API 所用，
     * 而本工程**从无** `jspdf.html()` 之调用（PDF 管线自绘屏外纸面
     * `.print-sheet` 后经 `html2canvas-pro` 取像，再交 jsPDF 排版）。
     * 故：
     * - `html2canvas` → `html2canvas-pro`（pro 为其超集，功能兼容；
     *   本工程本就只用 pro）；
     * - `dompurify` → 共享层之替身（`shims/dompurify.ts`），
     *   其**显式报错**而非静默放行 —— 免他日误用 `jspdf.html()`
     *   而生成含脚本之 PDF 而不自知。
     */
    alias: {
      html2canvas: 'html2canvas-pro',
      dompurify: fileURLToPath(
        new URL('../packages/sutra-shared/src/shims/dompurify.ts', import.meta.url),
      ),
    },
  },
  clearScreen: false,
  server: {
    port: 5183,
    strictPort: true,
    watch: {
      // 语料包体积大（187 MB），不在开发期监听重载
      ignored: ['**/src-tauri/resources/**'],
    },
  },
  build: {
    /**
     * 前端产物目录：`dist/sutra-desktop`。
     *
     * 全仓之打包产物皆汇于根 `dist/` 下，按平台分目录，
     * 命名规范为 `sutra-{硬件平台}`（web / macos / windows / android / ios / ohos）。
     * Tauri 之 `frontendDist` 指向此目录。
     */
    outDir: '../dist/sutra-desktop',
    emptyOutDir: true,
    target: 'es2021',
    sourcemap: false,
    chunkSizeWarningLimit: 900,
  },
});
