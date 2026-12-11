/**
 * 阅藏 · 服务模式（基本功能服务 / 全量功能服务）
 *
 * 依《关于阅藏与隐私的声明》之约：应用分「基本功能服务」与「全量功能服务」
 * 两档，由使用者自择（择于「设置」之中，两端同）：
 *
 * - **基本功能服务** —— 不收集任何个人信息，仅提供阅读之基本功能；
 *   不提供「提交建议」「检查更新」等需联网之附加功能。
 * - **全量功能服务** —— 于基本功能之外，另提供上述联网之附加功能
 *   （皆由使用者主动触发，且不含任何个人信息）。
 *
 * **两端共用之唯一真源** —— 桌面端与移动端皆自此取其择，
 * 故改一处两端同变。
 *
 * 持久化于 `localStorage`（键 `yzj-service-mode`），与主题（`yzj-theme`）、
 * 正文字号（`yzj-reader-size`）同法 —— 三者皆为**界面之择**，
 * 不与书架、批注等「本地状态」混同（后者桌面端存 `library.json`，
 * 移动端存系统偏好存储）。
 *
 * @module service-mode
 */

import { useCallback, useState } from 'react';

/** 服务模式之两档 */
export type ServiceMode = 'basic' | 'full';

/** 存储键（与主题、字号同法） */
export const SERVICE_MODE_KEY = 'yzj-service-mode';

/**
 * 缺省之服务模式 —— **全量功能服务**。
 *
 * 保持既有之全部功能（不因升级而使「检查更新」「提交建议」骤失）；
 * 欲减者，由使用者自行择为「基本功能服务」。
 */
export const DEFAULT_SERVICE_MODE: ServiceMode = 'full';

/**
 * 读当前之服务模式。
 *
 * 存储不可用者（隐私模式等）回落缺省值，不报错。
 */
export function readServiceMode(): ServiceMode {
  try {
    const v = globalThis.localStorage?.getItem(SERVICE_MODE_KEY);
    return v === 'basic' ? 'basic' : DEFAULT_SERVICE_MODE;
  } catch {
    return DEFAULT_SERVICE_MODE;
  }
}

/** 存服务模式（存储不可用者，本次会话内仍生效，惟不持久） */
export function writeServiceMode(mode: ServiceMode): void {
  try {
    globalThis.localStorage?.setItem(SERVICE_MODE_KEY, mode);
  } catch {
    // 存储不可用者，忽略（调用方之内存状态已变）
  }
}

/**
 * 服务模式之状态与设定（钩子）。
 *
 * @returns `[当前模式, 设定模式]` —— 设定即写存储，故下次启动仍如所择。
 */
export function useServiceMode(): [ServiceMode, (m: ServiceMode) => void] {
  const [mode, setModeState] = useState<ServiceMode>(readServiceMode);
  const setMode = useCallback((m: ServiceMode) => {
    setModeState(m);
    writeServiceMode(m);
  }, []);
  return [mode, setMode];
}

/** 是否为「基本功能服务」（不联网之档） */
export function isBasicMode(mode: ServiceMode): boolean {
  return mode === 'basic';
}
