/**
 * 桌面端之阅读器平台适配
 *
 * 共享层之 `ReaderCore` 于此注入桌面端特有之二事：
 *   1. **PDF 之落盘** —— 经「另存为」对话框（`plugin-dialog` 之 `save()`），
 *      字节交主进程 `write_pdf` 命令写入；
 *   2. **全屏** —— 经 Tauri 之 `getCurrentWindow().setFullscreen()`。
 *
 * 移动端之实现见 `sutra-app/src/lib/reader-platform.ts`。
 */

import { save } from '@tauri-apps/plugin-dialog';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type { ReaderPlatform } from 'sutra-shared/lib/reader-platform';
import { api } from './api';

/** 桌面端之平台适配器 */
export const readerPlatform: ReaderPlatform = {
  /**
   * PDF 落盘：另存为对话框 → 主进程写盘。
   *
   * 用户取消则回 null（调用方静默返回，不报错）。
   */
  async deliverPdf(fileName, bytes, _pages): Promise<string | null> {
    const target = await save({
      defaultPath: fileName,
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (!target) return null;
    await api.writePdf(target, bytes);
    return target;
  },

  /**
   * 读取配图之字节（经主进程）—— 桌面端之配图源为 `asset://`，
   * `fetch` 取不到（自定义 scheme 不受 fetch 支持），且以其入画布
   * 则画布被跨源污染。故经主进程读文件、取其字节。
   *
   * 取不到者回 null（调用方将移除该图，免导出失败）。
   */
  async readAssetBytes(src: string): Promise<Uint8Array | null> {
    try {
      const b64 = await api.readAssetBytes(src);
      if (!b64) return null;
      const binary = atob(b64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      return bytes;
    } catch {
      return null;
    }
  },

  /** 全屏切换（原生窗口） */
  async toggle(): Promise<boolean> {
    try {
      const win = getCurrentWindow();
      const next = !(await win.isFullscreen());
      await win.setFullscreen(next);
      return next;
    } catch {
      return false;
    }
  },

  /**
   * 分享海报（PNG）：另存为对话框 → 主进程写盘。
   *
   * 桌面端无系统分享面板 —— 故止于「另存为」，由读者自取
   * （发友人、贴群、传云端皆在其后手）。
   *
   * 用户取消则回 null（调用方静默返回，不报错）。
   */
  async shareImage(fileName, bytes): Promise<string | null> {
    const target = await save({
      defaultPath: fileName,
      filters: [{ name: 'PNG 图片', extensions: ['png'] }],
    });
    if (!target) return null;
    await api.writeImage(target, bytes);
    return target;
  },
};
