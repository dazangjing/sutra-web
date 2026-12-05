/**
 * 空格键翻页（一屏滚动）—— 两端共用之钩子。
 *
 * 列表页与正文页皆为**连续滚动式**（列表动态分页续载、正文分块按需装载），
 * 故「翻页」定义为**滚动一屏**（容器之 clientHeight）：
 * - 空格 = 向下翻一页；
 * - Shift+空格 = 向上翻一页。
 *
 * 焦点处理：**不劫持可交互元素上之空格** —— 焦点在按钮／输入框／文本域
 * 等元素上时，空格乃其浏览器默认行为（激活按钮、输入空格），径直放行；
 * 其余处则 `preventDefault` 并滚动目标容器，免页面意外滚动。
 *
 * 与既有快捷键（⌘K 检索、⌘B 侧栏、Escape）无涉 —— 携修饰键
 * （⌘／Ctrl／Alt）之空格一概不接管。
 */

import { useEffect } from 'react';
import type { RefObject } from 'react';

/** 空格在其上须放行（浏览器默认行为）之可交互元素 */
const INTERACTIVE_SELECTOR = [
  'input',
  'textarea',
  'select',
  'button',
  'a[href]',
  '[contenteditable]:not([contenteditable="false"])',
  '[role="button"]',
].join(',');

/**
 * 令 `ref` 所指之滚动容器响应空格翻页。
 *
 * @param ref     滚动容器之 ref（如 `DocList` 之 `.panel-scroll`、
 *                `ReaderCore` 之 `.reader-body-wrap`、首页之 `.page-scroll`）
 * @param enabled 是否启用（默认启用；组件卸载即自动失效）
 */
export function useSpacePaging(ref: RefObject<HTMLElement | null>, enabled = true): void {
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== ' ' && e.code !== 'Space') return;
      // 携修饰键之空格不接管（留给未来之组合键与浏览器默认）
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // 焦点在可交互元素上：空格乃其默认行为（激活／输入），放行
      const target = e.target as HTMLElement | null;
      if (target && typeof target.closest === 'function' && target.closest(INTERACTIVE_SELECTOR)) {
        return;
      }
      const el = ref.current;
      if (!el) return;
      e.preventDefault(); // 免窗口默认滚动
      const dir = e.shiftKey ? -1 : 1;
      el.scrollBy({ top: dir * el.clientHeight });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ref, enabled]);
}