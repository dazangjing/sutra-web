/**
 * 应用之启动渲染（**两端共用**）
 *
 * ## 为何独立于此
 *
 * 两端之 `main.tsx` 曩者**逐字相同**（28 行全同，仅 `App` 与
 * `api` 之 import 路径有别 —— 实测 `diff` 零差异）。
 * 故「注入契约 → 待 i18n 既绪 → 挂载」这套次序**两端各存一份**，
 * 改一处须改两处；而此次序**关乎读者初见**：
 * 若渲染先于 i18n 之就绪，则读者先见中文（基准档）、
 * 俄顷见译文（闪一下）—— 故其必须两端严格一致。
 *
 * 今上提共享层，两端 `main.tsx` 只余「本端之 `App`／`api`／
 * 平台样式」三项。
 *
 * ## 次序之要
 *
 * 1. **先注入契约**（`provideApi`／`provideReaderPlatform`）——
 *    共享层之钩子（`useChunkedDoc` 等）经此取用本端实现，
 *    故须在**任何组件挂载之前**。
 * 2. **再待 i18n 既绪** —— 余八档之文案档皆**动态载入**
 *    （不入首包，省 53%），故须待 `initI18n()` 兑现而后渲染。
 * 3. **最后挂载** —— React 18 之 `createRoot(...).render(...)`。
 *
 * @module lib/render-app
 */

import React from 'react';
import ReactDOM from 'react-dom/client';
import { initI18n } from '../i18n/index.ts';

/**
 * 待 i18n 之文案档既绪，而后挂载应用。
 *
 * @param Root 应用根组件（各端之 `App`）
 */
export async function renderApp(Root: React.ComponentType): Promise<void> {
  await initI18n();
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <Root />
    </React.StrictMode>,
  );
}
