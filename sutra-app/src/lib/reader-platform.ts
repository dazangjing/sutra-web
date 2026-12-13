/**
 * 移动端之阅读器平台适配
 *
 * 共享层之 `ReaderCore` 于此注入移动端特有之二事：
 *   1. **PDF 之落盘与分享** —— 移动端无桌面端之「另存为」对话框，
 *      故落应用缓存目录后经系统分享面板交予用户
 *      （Capacitor Share；鸿蒙端经 `yzjOhos.share` 桥）；
 *   2. **全屏** —— 经 Web 之 Fullscreen API（Android WebView 支持；
 *      不支持时静默 —— 沉浸模式已由原生壳之状态栏处理）。
 *
 * 桌面端之实现见 `sutra-desktop/src/lib/reader-platform.ts`。
 */

import type { ReaderPlatform } from 'sutra-shared/lib/reader-platform';
import { shareImageFile, shareText, writeImageFile, writePdf } from './api';

/** 移动端之平台适配器 */
export const readerPlatform: ReaderPlatform = {
  /**
   * PDF 落盘与分享：写应用缓存目录 → 唤起系统分享面板。
   *
   * @returns 缓存目录内之路径（分享面板据此取文件）
   */
  async deliverPdf(fileName, bytes, _pages): Promise<string | null> {
    const base64 = bytesToBase64(bytes);
    const path = await writePdf(fileName, base64);
    await shareText(`阅藏 · 导出 ${fileName.replace(/\.pdf$/, '')}`, path);
    return path;
  },

  /**
   * 读取配图之字节 —— **移动端无须**（其配图同源，`fetch` 即得，
   * 且 `prepareSheetImages` 会先行取之）。
   */
  async readAssetBytes(_src: string): Promise<Uint8Array | null> {
    return null;
  },

  /** 全屏切换（Web Fullscreen API） */
  async toggle(): Promise<boolean> {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        return false;
      }
      await document.documentElement.requestFullscreen();
      return true;
    } catch {
      return false;
    }
  },

  /**
   * 分享海报（PNG）：写应用缓存目录 → 唤起系统分享面板。
   *
   * 与 PDF 之分享同法 —— 惟以**文件**相与（`files` 参数），
   * 俾微信等得者收得图片本身，而非一段文字。
   *
   * @returns 缓存目录内之路径（分享面板据此取文件）
   */
  async shareImage(fileName, bytes): Promise<string | null> {
    const base64 = bytesToBase64(bytes);
    const path = await writeImageFile(fileName, base64);
    await shareImageFile(`阅藏 · ${fileName.replace(/\.png$/, '')}`, path);
    return path;
  },
};

/** 字节数组 → base64 字符串（分块转换，避大文件之调用栈溢出） */
function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000; // 每次 32 KB
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}
