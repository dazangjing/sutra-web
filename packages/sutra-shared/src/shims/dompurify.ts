/**
 * DOMPurify 之**占位替身**（仅供构建期之 `resolve.alias` 用）
 *
 * ## 为何有此
 *
 * jsPDF 之 `html()` API（以 HTML 生成 PDF）内部 `import('dompurify')`
 * 以净洗 HTML。本工程**从无** `jspdf.html()` 之调用 —— 其 PDF 管线
 * 自绘屏外纸面（`.print-sheet`）后经 `html2canvas` 取像，再交 jsPDF
 * 排版（见 `ReaderCore.tsx` 之 `handleExport`）。故此净化器于运行期
 * **永不加载**。
 *
 * 然其仍被打包：jsPDF 一包（390 KB）连带 `dompurify`（31.5 KB）与
 * `html2canvas`（202 KB）—— 白占安装包体积。
 *
 * 故两端之 `vite.config.ts` 以 `resolve.alias` 之：
 * - `html2canvas` → `html2canvas-pro`（pro 为其超集，功能兼容；
 *   本工程本就只用 pro），省 202 KB；
 * - `dompurify` → 本替身，省 31.5 KB。
 *
 * ## ⚠ 替身之行为：**显式报错**，非静默放行
 *
 * 若他日有人调用 `jspdf.html()`，则此处**抛错**（而非静默返回未净洗之
 * HTML）—— 免得生成含脚本之 PDF 而不自知。
 *
 * @module shims/dompurify
 */

/**
 * 净洗 HTML —— **本替身不净洗**，直接报错。
 *
 * @throws Error 恒抛 —— 谓 jsPDF 之 `html()` 于本工程不可用。
 */
export function sanitize(_dirty: string): string {
  throw new Error(
    'DOMPurify 未入此构建（jsPDF 之 html() 不可用）—— ' +
      '本工程之 PDF 管线自绘纸面后经 html2canvas 取像，不用 jsPDF 之 html()。',
  );
}

/** jsPDF 以 `import('dompurify')` 之默认导出取用净化器 */
const DOMPurify = { sanitize };
export default DOMPurify;
