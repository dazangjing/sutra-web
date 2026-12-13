/**
 * 阅读器之**平台适配契约**
 *
 * `ReaderCore`（共享层）之正文渲染、繁简三钮与对照、划线、纠错、
 * 篇目目录、吸顶进度、正文内搜索、PDF 渲染管线 —— 皆为平台无关；
 * 惟「导出之落盘与分享」「全屏」两端不同，故于此定其契约，
 * 两端各实现之。
 *
 * **为何用注入而非各端各写**：
 * 此前两端之 `Reader.tsx` 逐行相近（1,969 / 1,980 行，共同 1,937 行），
 * 差异仅四处（导入、导出落盘、滚动垫片、全屏）——
 * 平行维护则改一处必漏另一处（已发生：移动端 `getDoc` 缺 `lang`
 * 参数、批注导出缺题署行，皆因重复所致）。
 * 故今上提共享主体，两端只余薄壳。
 */

/** 导出 PDF 之落盘方式 */
export interface PdfExporter {
  /**
   * 将 PDF 字节交付于用户。
   *
   * @param fileName 建议文件名（如 `阅藏-金刚般若波罗蜜经.pdf`）
   * @param bytes    PDF 字节
   * @param pages    页数（供提示语）
   * @returns 交付结果之描述（供提示语）；未交付则返回 null
   */
  deliverPdf(fileName: string, bytes: Uint8Array, pages: number): Promise<string | null>;
}

/**
 * **配图之字节读取**（导出 PDF 时之配图入画布）
 *
 * 桌面端之配图源为 `asset://` 协议（Tauri 之 asset 协议），
 * 与页面**跨源**，故：
 *   ① `fetch('asset://…')` **不被支持**（Chromium 之 fetch 不受理
 *      自定义 scheme）→ 取不到字节；
 *   ② 若仍以 `asset://` 之 src 入画布，则画布**被跨源图污染**，
 *      `canvas.toDataURL()` 抛 `SecurityError` —— 整个导出遂失败。
 *
 * 故桌面端须经主进程读文件、取其字节，交前端转 dataURL（同源，
 * 不污染画布）。移动端之配图**同源**（`corpus/assets/…`），
 * `fetch` 即得，故其实现回 null 即可。
 */
export interface AssetByteReader {
  /**
   * 读取配图之字节。
   *
   * @param src 配图之 URL（桌面端为 `asset://localhost/…`）
   * @returns 字节；本端取不到（或无需）则回 null
   */
  readAssetBytes(src: string): Promise<Uint8Array | null>;
}

/** 全屏切换 */
export interface FullscreenToggle {
  /** 切换全屏；回传切换后之状态（true 为已全屏） */
  toggle(): Promise<boolean>;
}

/**
 * **分享图片**（分享海报之落地）
 *
 * 两端之分享机制不同：桌面端无系统分享面板，故经「另存为」对话框
 * 落盘（读者自取）；移动端则写缓存目录后唤起系统分享面板
 * （存入相册、发送友人、另存云端）。
 */
export interface ImageSharer {
  /**
   * 将海报交付于用户。
   *
   * @param fileName 建议文件名（如 `阅藏经.png`）
   * @param bytes PNG 字节
   * @returns 交付结果之描述（供提示语）；未交付则返回 null
   */
  shareImage(fileName: string, bytes: Uint8Array): Promise<string | null>;
}

/**
 * 阅读器之平台适配器。
 *
 * 两端启动时经 `provideReaderPlatform()` 注入
 * （见 `sutra-desktop/src/lib/reader-platform.ts`
 * 与 `sutra-app/src/lib/reader-platform.ts`）。
 */
export interface ReaderPlatform
  extends PdfExporter,
    FullscreenToggle,
    ImageSharer,
    AssetByteReader {}

let current: ReaderPlatform | null = null;

/** 注入本端之平台适配器 */
export function provideReaderPlatform(platform: ReaderPlatform): void {
  current = platform;
}

/** 取当前注入之适配器（未注入则抛错） */
export function getReaderPlatform(): ReaderPlatform {
  if (!current) {
    throw new Error(
      '阅读器平台适配器尚未注入 —— 须于应用启动时调用 provideReaderPlatform()',
    );
  }
  return current;
}
