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
