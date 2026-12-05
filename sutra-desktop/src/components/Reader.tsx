/**
 * 桌面端之阅读器（薄壳）
 *
 * 正文渲染、繁简三钮与对照、划线、纠错、篇目目录、吸顶进度、
 * 正文内搜索、PDF 渲染管线 —— 皆平台无关，居共享层
 * （`sutra-shared/components/ReaderCore`）。
 *
 * 桌面端特有者（导出之落盘与分享、全屏）经
 * `sutra-desktop/src/lib/reader-platform.ts` 注入，
 * 故此处仅一转手。
 */

import ReaderCore, { type Props } from 'sutra-shared/components/ReaderCore';

export type ReaderProps = Props;

/** 桌面端之阅读器 */
export default function Reader(props: ReaderProps) {
  return <ReaderCore {...props} />;
}
