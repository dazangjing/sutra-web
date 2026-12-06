import React from 'react';
import ReactDOM from 'react-dom/client';
import { initI18n } from 'sutra-shared/i18n';
import { provideApi } from 'sutra-shared/lib/api-contract';
import { provideReaderPlatform } from 'sutra-shared/lib/reader-platform';
import App from './App';
import { api } from './lib/api';
import { readerPlatform } from './lib/reader-platform';
import 'sutra-shared/styles/app.css';
import './styles/platform.css';

// 注入本端之数据访问实现 —— 共享层之钩子（如 useChunkedDoc）
// 经此契约取用，故两端虽运行时不同，逻辑可共用。
// 界面语言：读用户显择（无则依设备时区／系统语言推定），
// 并令 <html lang> 与之相合 —— 须于首渲之前，故置于此。
initI18n();

provideApi(api);
provideReaderPlatform(readerPlatform);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
