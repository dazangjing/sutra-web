/**
 * 语料包之结构常量（两端共用）
 *
 * **为何在此**：移动端语料诸块按 `CHUNKS_PER_FILE` 归组为 `g<k>.json`，
 * 以避 APK／HAP 之 zip 条目上限（65,535 —— 按块分档时简繁两版合计
 * 逾 12 万条，`gradlew assembleDebug` 遂报「Too many zip entries」）。
 *
 * 该常数此前于**构建脚本**（`sutra-app/scripts/build-corpus.py`）
 * 与**前端**（`sutra-app/src/lib/api.ts`）各存一份，
 * 「改一处必改另一处」—— 故今置于共享层，取单一真源。
 *
 * 桌面端为裸目录，无 zip 上限，故仍按块分档（不归组）——
 * 故此常数**仅移动端用之**。
 */

/** 每档 `g<k>.json` 所含块数（移动端语料归组之粒度） */
export const CHUNKS_PER_FILE = 20;
