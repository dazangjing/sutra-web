/**
 * 阅藏经 · 鸿蒙端主页面
 *
 * 以 Web 组件承载全离线之阅读界面：
 * 随包之 Web 产物置于 `resources/rawfile/web`，
 * 由 `scripts/build-ohos.mjs` 自 `dist/sutra-app` 同步而来。
 *
 * 本地状态（书架 / 进度 / 批注 / 纠错）由 Web 侧之
 * Capacitor Preferences 之等价实现（鸿蒙端以 localStorage 承载），
 * 故三端之数据结构一致，语料与界面亦同源。
 *
 * 原生桥 `window.yzjOhos`（`javaScriptProxy`）：
 * 导出与分享须经原生之手 ——
 * `writeFile(name, content)` 落盘于应用缓存目录并回其文件路径；
 * `writeFileBase64(name, base64)` 解码 base64 后落盘（PDF 导出之二进制）；
 * `share(title, uri)` 唤起系统分享面板（ShareKit），
 * 由用户存入文件、发送或另存云端（与安卓端之 Capacitor Share 等价）。
 */

import { webview } from '@kit.ArkWeb';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { util } from '@kit.ArkTS';
import { fileIo } from '@kit.CoreFileKit';
import { common } from '@kit.AbilityKit';
import { uniformTypeDescriptor as utd } from '@kit.ArkData';
import { systemShare } from '@kit.ShareKit';
import { BusinessError } from '@kit.BasicServicesKit';

const DOMAIN = 'com.yuezangjing.app';
const TAG = 'SutraOHOS';

/** Web 侧经 `javaScriptProxy` 调用之原生桥（导出与分享） */
class YzjOhosBridge {
  private ctx: common.UIAbilityContext;

  constructor(ctx: common.UIAbilityContext) {
    this.ctx = ctx;
  }

  /** 将导出之文本写入缓存目录，回其文件绝对路径（失败回空串） */
  writeFile(name: string, content: string): string {
    try {
      const safe = name.replace(/[\\/:*?"<>|]/g, '_');
      const path = `${this.ctx.cacheDir}/${safe}`;
      const file = fileIo.openSync(
        path,
        fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.CREATE | fileIo.OpenMode.TRUNC,
      );
      fileIo.writeSync(file.fd, content);
      fileIo.closeSync(file);
      return path;
    } catch (e) {
      hilog.error(0x0000, TAG, 'writeFile 失败：', JSON.stringify(e));
      return '';
    }
  }

  /** 将 base64 二进制写入缓存目录（PDF 导出），回其文件绝对路径（失败回空串） */
  writeFileBase64(name: string, base64: string): string {
    try {
      const safe = name.replace(/[\\/:*?"<>|]/g, '_');
      const path = `${this.ctx.cacheDir}/${safe}`;
      // ArkTS 之 Buffer 无 toArrayBuffer（Node 风格 API 不可用），
      // 经官方 Base64Helper 解码（API 9+ 形态：new util.Base64Helper()），
      // 再取其底层 ArrayBuffer。
      const u8: Uint8Array = new util.Base64Helper().decodeSync(base64);
      const bytes: ArrayBuffer = u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
      const file = fileIo.openSync(
        path,
        fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.CREATE | fileIo.OpenMode.TRUNC,
      );
      fileIo.writeSync(file.fd, bytes);
      fileIo.closeSync(file);
      return path;
    } catch (e) {
      hilog.error(0x0000, TAG, 'writeFileBase64 失败：', JSON.stringify(e));
      return '';
    }
  }

  /** 唤起系统分享面板（uri 可为 file:// 或绝对路径） */
  share(title: string, uri: string): void {
    try {
      const fileUri = uri.startsWith('file://') ? uri : `file://${uri}`;
      // PDF 等二进制导出按通用二进制类型分享（本 SDK 之 UniformDataType
      // 无 PDF 专用项），余为文本
      const isPdf = fileUri.toLowerCase().endsWith('.pdf');
      const data = new systemShare.SharedData({
        utd: isPdf ? utd.UniformDataType.OCTET_STREAM : utd.UniformDataType.PLAIN_TEXT,
        uri: fileUri,
        title: title,
      });
      new systemShare.ShareController(data)
        .show(this.ctx, {})
        .catch((e: BusinessError) => {
          hilog.error(0x0000, TAG, 'share 面板唤起失败：', JSON.stringify(e));
        });
    } catch (e) {
      hilog.error(0x0000, TAG, 'share 失败：', JSON.stringify(e));
    }
  }
}

@Entry
@Component
struct Index {
  controller: webview.WebviewController = new webview.WebviewController();
  /** Web 产物之本地地址（随包资源，不经网络） */
  private readonly url: string = 'resource://rawfile/web/index.html';
  private bridge: YzjOhosBridge | undefined = undefined;

  aboutToAppear(): void {
    const ctx = this.getUIContext().getHostContext();
    if (ctx) {
      this.bridge = new YzjOhosBridge(ctx as common.UIAbilityContext);
    }
  }

  build() {
    Column() {
      Web({ src: this.url, controller: this.controller })
        .javaScriptAccess(true)
        .domStorageAccess(true)
        .fileAccess(true)
        .databaseAccess(true)
        .javaScriptProxy({
          name: 'yzjOhos',
          controller: this.controller,
          object: this.bridge,
          methodList: ['writeFile', 'writeFileBase64', 'share'],
        })
        .onPageEnd((event) => {
          if (!event) {
            return;
          }
          hilog.info(0x0000, TAG, '页面加载完成：%{public}s', this.url);
        })
        .onConsole((event: OnConsoleEvent): boolean => {
          if (!event) {
            return false;
          }
          hilog.info(0x0000, TAG, '%{public}s', event.message.getMessage());
          return false;
        })
        .onErrorReceive((event: OnErrorReceiveEvent): void => {
          if (!event) {
            return;
          }
          hilog.error(0x0000, TAG, '加载出错：%{public}s', event.error.getErrorInfo());
        })
        .width('100%')
        .height('100%')
        .layoutMode(WebLayoutMode.NONE)
    }
    .width('100%')
    .height('100%')
    .backgroundColor('#2b2f35');
  }
}
