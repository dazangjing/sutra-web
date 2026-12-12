import { provideApi } from 'sutra-shared/lib/api-contract';
import { provideReaderPlatform } from 'sutra-shared/lib/reader-platform';
import { renderApp } from 'sutra-shared/lib/render-app';
import App from './App';
import { api } from './lib/api';
import { readerPlatform } from './lib/reader-platform';
import 'sutra-shared/styles/app.css';
import './styles/platform.css';

// 注入本端之数据访问实现 —— 共享层之钩子（如 useChunkedDoc）
// 经此契约取用，故两端虽运行时不同，逻辑可共用。
// 界面语言：读用户显择（无则依设备时区／系统语言推定），
// 并令 <html lang> 与之相合 —— 须于首渲之前，故置于此。
//
// ⚠ **启动之次序归共享层**（`renderApp()`）—— 两端之 `main.tsx`
// 曩者逐字相同（28 行全同），今本体上提共享层：
// 待 i18n 之文案档既绪（余八档皆动态载入，不入首包）而后渲染，
// 否则读者先见中文、俄顷见译文（闪一下）。
provideApi(api);
provideReaderPlatform(readerPlatform);

renderApp(App);
