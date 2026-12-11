/**
 * 阅藏 · 视口宽度之订阅（共享层）
 *
 * **为何须此** —— 移动端之顶栏形态（compact／窄屏形态）须**依视口宽度**
 * 而定：手机（≤560px）用窄屏形态（一级目录折入「更多」下拉），
 * **平板（>560px）则应与桌面同形**（工具组平陈、「书架」直达、
 * 检索框展开）—— 平板横向空间充裕，若仍走手机形态，
 * 则「书架」等常用入口被深埋于「更多」下拉之末，
 * 且顶栏诸钮之命中区因 44pt 放大规则锁在 `@media (max-width:560px)`
 * 之内而**仅 28×26 px**（AGC 机器检测即报「平板上『收藏』按钮
 * 无法正常工作」—— HarmonyOS 7.0.0／MatePad 11.5 S／API 26.0.1）。
 *
 * **实现** —— 订阅 `window.matchMedia` 之变更，
 * 以 `useSyncExternalStore` 取之（React 18 内建，无需额外依赖）。
 *
 * @module use-media-query
 */

import { useCallback, useSyncExternalStore } from 'react';

/**
 * 视口是否满足某媒体查询。
 *
 * @param query CSS 媒体查询（如 `'(max-width: 560px)'`）
 * @returns 是否满足
 */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (typeof window === 'undefined' || !window.matchMedia) return () => {};
      const mql = window.matchMedia(query);
      // `addEventListener` 为现代 API；旧式 `addListener` 备之
      if (mql.addEventListener) {
        mql.addEventListener('change', onChange);
        return () => mql.removeEventListener('change', onChange);
      }
      mql.addListener(onChange);
      return () => mql.removeListener(onChange);
    },
    [query],
  );

  const getSnapshot = useCallback(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia(query).matches;
  }, [query]);

  // 服务端渲染之快照须恒定（避免 hydration 不符）
  const getServerSnapshot = useCallback(() => false, []);

  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/** 窄屏之判（与移动端 `platform.css` 之断点同值：560px） */
export const NARROW_QUERY = '(max-width: 560px)';

/**
 * 是否为**窄屏**（手机形态）。
 *
 * 两端共用 —— 桌面端虽不窄，然其亦据此调整某些布局。
 */
export function useIsNarrow(): boolean {
  return useMediaQuery(NARROW_QUERY);
}
