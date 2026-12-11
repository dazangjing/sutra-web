/**
 * 阅藏 · 鸿蒙端主页面
 *
 * 以 Web 组件承载全离线之阅读界面：
 * 随包之 Web 产物置于 `resources/rawfile/web`，
 * 由 `scripts/build-ohos.mjs` 自 `dist/sutra-app` 同步而来。
 *
 * **承载方式：虚拟 https 域 + `onInterceptRequest` 拦截供源**
 * （此坑已踩，勿复改回 `resource://rawfile/...`）——
 * ArkWeb 视 `resource://` 页面为 **origin 'null'**，
 * Vite 产物之 `<script type="module" crossorigin>` 与 `<link crossorigin>`
 * 皆以 CORS 模式请求，而 resource 协议不在 CORS 支持之列，JS/CSS 尽遭拦截；
 * 应用之语料访问走 `fetch()`（默认亦 CORS 模式），同样必死。
 * 故自建 `https://app.yuezangjing.local/` 虚拟域：真 https origin，
 * 同源请求无 CORS 之虞，localStorage 亦得稳定 origin；
 * `onInterceptRequest` 自 rawfile 逐档供源（`getRawFileContentSync`），
 * 非虚拟域之请求（如更新检查之 GitHub API）返 null 放行。
 * 详见官方 FAQ「ArkWeb本地资源跨域问题和解决方案」（faqs-arkweb-193）。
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
 * 由用户存入文件、发送或另存云端（与安卓端之 Capacitor Share 等价）；
 * `openUrl(url)` 唤起系统浏览器打开链接（建议提交之 issue 链接）。
 */

import { webview } from '@kit.ArkWeb';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { util } from '@kit.ArkTS';
import { fileIo, fileUri } from '@kit.CoreFileKit';
import { common, Want } from '@kit.AbilityKit';
import { uniformTypeDescriptor as utd } from '@kit.ArkData';
import { systemShare } from '@kit.ShareKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { resourceManager } from '@kit.LocalizationKit';

/** 应用之包标识（与 `AppScope/app.json5` 之 `bundleName` 同） */
const DOMAIN = 'com.yuezangjing.read';
const TAG = 'SutraOHOS';

/** 承载 Web 产物之虚拟域（真实 https origin，故同源请求无 CORS 之虞） */
const WEB_ORIGIN = 'https://app.yuezangjing.local';

/** 扩展名 → MIME 之映射 */
function mimeOf(path: string): string {
  const lower: string = path.toLowerCase();
  if (lower.endsWith('.html')) {
    return 'text/html';
  }
  if (lower.endsWith('.js') || lower.endsWith('.mjs')) {
    return 'text/javascript';
  }
  if (lower.endsWith('.css')) {
    return 'text/css';
  }
  if (lower.endsWith('.json') || lower.endsWith('.webmanifest')) {
    return 'application/json';
  }
  if (lower.endsWith('.gif')) {
    return 'image/gif';
  }
  if (lower.endsWith('.png')) {
    return 'image/png';
  }
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) {
    return 'image/jpeg';
  }
  if (lower.endsWith('.svg')) {
    return 'image/svg+xml';
  }
  if (lower.endsWith('.ico')) {
    return 'image/x-icon';
  }
  if (lower.endsWith('.md')) {
    return 'text/markdown';
  }
  if (lower.endsWith('.txt')) {
    return 'text/plain';
  }
  if (lower.endsWith('.woff') || lower.endsWith('.woff2')) {
    return 'font/woff2';
  }
  return 'application/octet-stream';
}

/** MIME 是否为文本类（须设编码） */
function isTextMime(mime: string): boolean {
  return mime.startsWith('text/') || mime === 'application/json';
}

/**
 * 主档读取失败之自愈页：先自动重试（sessionStorage 计数，随应用启动重置），
 * 屡败则示「重启／卸载重装」之指引并附错误信息（便报障）。
 * —— 实测异常关机可致已装包 rawfile 不可读（getRawFileContentSync 恒抛错），
 * 裸「Not Found」无自愈亦无提示，故有此页。
 */
function retryPageHtml(errorInfo: string): string {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
body{margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#2b2f35;color:#c8cdd4;font-family:'PingFang SC',sans-serif}
.box{max-width:78vw;text-align:center;line-height:1.9;font-size:16px}
h1{font-size:20px;font-weight:500;color:#e8eaed;margin:0 0 14px}
button{margin-top:18px;padding:10px 30px;border:1px solid #5a6472;border-radius:20px;background:transparent;color:#9ab4c8;font-size:15px}
</style></head><body><div class="box" id="box"><h1>正在加载……</h1></div>
<script>
var n = (+sessionStorage.rdFail || 0) + 1;
sessionStorage.rdFail = n;
if (n < 4) {
  setTimeout(function () { location.reload(); }, 600);
} else {
  document.getElementById('box').innerHTML =
    '<h1>资源读取失败</h1>' +
    '<div>错误信息：${errorInfo}</div>' +
    '<div>请完全关闭应用后重新打开；若仍失败，请卸载后重新安装应用。</div>' +
    '<button onclick="sessionStorage.rdFail=0;location.reload()">重试</button>';
}
</script></body></html>`;
}

/** Web 侧经 `javaScriptProxy` 调用之原生桥（导出与分享） */
class YzjOhosBridge {
  private ctx: common.UIAbilityContext;
  /** 上一次分享之失败之因（空串＝无失败）—— 供 Web 侧查询 */
  private lastShareError: string = '';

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

  /**
   * 唤起系统分享面板。
   *
   * ⚠ **URI 须为官方之 App file URI** —— ShareKit 之 `SharedData.uri`
   * 明文只接受「App file URI and user file URI」，且注「method to obtain
   * the file URI from the sandbox path」；故**沙箱路径须经
   * `fileUri.getUriFromPath()` 转换**（`@kit.CoreFileKit` 之 `fileUri`）。
   *
   * **此前手拼 `file://` + 绝对路径（`file:///data/storage/el2/base/cache/…`）
   * 必败** —— 既非 App file URI，且文件名含中文（`阅藏-我的数据-….json`）
   * 亦未作 URI 编码；`ShareController.show()` 遂抛 401 或被 ShareKit 拒，
   * 而错误被 `.catch()` 吞掉，Web 侧毫不知情 ——
   * 读者所见即「点了导出我的，什么都没发生」（AGC 机器检测即报此）。
   *
   * @param title 分享标题
   * @param uri 文件之沙箱绝对路径（或已是 file URI 者）
   * @returns 空串＝成功；非空＝失败之因（供 Web 侧提示读者）
   */
  share(title: string, uri: string): string {
    try {
      // 沙箱路径 → App file URI（官方要求；已是 URI 者则原样取用）
      let appFileUri: string;
      if (uri.startsWith('file://')) {
        appFileUri = uri;
      } else {
        try {
          appFileUri = fileUri.getUriFromPath(uri);
        } catch (e2) {
          // 官方转换失败（如路径不在沙盒内）—— 退而求其次：手拼 file URI
          // 并作百分号编码（文件名含中文，不编码则 URI 非法）。
          const enc = encodeURIComponent(uri);
          appFileUri = `file://${enc}`;
          hilog.warn(0x0000, TAG, 'getUriFromPath 失败，退回手拼 URI');
        }
      }
      // PDF 等二进制导出按通用二进制类型分享（本 SDK 之 UniformDataType
      // 无 PDF 专用项）；**图片按图片类型**（分享海报之 PNG 须为 `general.png`，
      // 否则受者按纯文本收得，微信等即不视为图）；余为文本
      const lowerUri: string = appFileUri.toLowerCase();
      const isPdf: boolean = lowerUri.endsWith('.pdf');
      const isPng: boolean = lowerUri.endsWith('.png');
      const isJpg: boolean = lowerUri.endsWith('.jpg') || lowerUri.endsWith('.jpeg');
      const data = new systemShare.SharedData({
        utd: isPdf
          ? utd.UniformDataType.OCTET_STREAM
          : isPng
            ? utd.UniformDataType.PNG
            : isJpg
              ? utd.UniformDataType.JPEG
              : utd.UniformDataType.PLAIN_TEXT,
        uri: appFileUri,
        title: title,
      });
      // ⚠ 失败须**回传** —— `show()` 为 Promise，异步失败无法在此同步得知；
      //   故另记一标志，由 Web 侧于短暂延时后查询（`shareResult`）。
      this.lastShareError = '';
      new systemShare.ShareController(data)
        .show(this.ctx, {})
        .catch((e: BusinessError) => {
          const msg = `分享面板唤起失败：${e.code} ${e.message}`;
          hilog.error(0x0000, TAG, '%{public}s', msg);
          this.lastShareError = msg;
        });
      return '';
    } catch (e) {
      const err = e as BusinessError;
      const msg = `分享失败：${err.code} ${err.message}`;
      hilog.error(0x0000, TAG, '%{public}s', msg);
      this.lastShareError = msg;
      return msg;
    }
  }

  /**
   * 查上一次分享之结果（空串＝成功或未分享；非空＝失败之因）。
   *
   * `share()` 之 `show()` 为异步（Promise），失败无法同步回传，
   * 故由 Web 侧于唤起后稍候查询之 —— 免得失败无声，读者只觉「无反应」。
   */
  shareResult(): string {
    return this.lastShareError;
  }

  /**
   * 唤起系统浏览器打开链接（更新弹窗之下载链接等）。
   *
   * 鸿蒙无 Browser 插件之等价物，故以**隐式 Want**（`action.browsable`
   * 之标准动作）交由系统浏览器处理。
   */
  openUrl(url: string): string {
    try {
      const want: Want = {
        action: 'action.browsable',
        uri: url,
      };
      this.ctx.startAbility(want).catch((e: BusinessError) => {
        hilog.error(0x0000, TAG, 'openUrl 失败：%{public}d %{public}s', e.code, e.message);
      });
      return '';
    } catch (e) {
      const err = e as BusinessError;
      const msg = `打开链接失败：${err.code} ${err.message}`;
      hilog.error(0x0000, TAG, '%{public}s', msg);
      return msg;
    }
  }
}

@Entry
@Component
struct Index {
  controller: webview.WebviewController = new webview.WebviewController();
  /** Web 产物之虚拟域入口（经 onInterceptRequest 自 rawfile 供源） */
  private readonly url: string = `${WEB_ORIGIN}/index.html`;
  private bridge: YzjOhosBridge | undefined = undefined;
  private resMgr: resourceManager.ResourceManager | undefined = undefined;
  /** 最近一次 rawfile 读取失败之错误信息（消毒后），入自愈页便报障 */
  private lastRawFileError: string = '';

  aboutToAppear(): void {
    const ctx = this.getUIContext().getHostContext();
    if (ctx) {
      const actx = ctx as common.UIAbilityContext;
      this.bridge = new YzjOhosBridge(actx);
      this.resMgr = actx.resourceManager;
    }
  }

  /**
   * **接管系统返回手势**（左缘侧滑返回／系统返回键／导航栏返回）。
   *
   * 官方语义（`component/common.d.ts` 之 `onBackPress`）：
   * 返回 `true` 即**由本页自行处置返回**，不再走默认之页面路由；
   * 返回 `false`（或不返回）则由系统默认处置（如退出应用）。
   *
   * **为何须接管** —— 系统之侧滑返回手势**不会**自动递交给 Web 组件
   * 之页面历史；须由本页显式将手势转为 WebView 之后退
   * （`controller.backward()`），方可逐级退回。
   *
   * **为何 WebView 侧已有栈可退** —— Web 侧已将路由栈镜像于
   * 浏览器历史（共享层 `use-route-stack.ts`：`pushState`／`popstate`），
   * 故 `backward()` 所退者即是应用之路由栈；Web 侧之 `popstate`
   * 监听遂收其讯而退栈。
   * ⚠ 二者**互补而非重复**：原生侧提供「手势被送达」之通路，
   * Web 侧提供「有栈可退」之内容。若 Web 侧不写历史，
   * 则 `backward()` 无所退，读者侧滑只回首页 —— 此正是
   * AGC 机器检测所报「手势与系统手势冲突」之实况。
   *
   * 于首页（栈仅一项）则**返回 `false`**，交系统退出应用 ——
   * 此为系统预期之行为（「已在顶层，退即退出」）。
   */
  onBackPress(): boolean {
    try {
      if (this.controller.accessBackward()) {
        this.controller.backward();
        return true;
      }
    } catch (e) {
      const err = e as BusinessError;
      hilog.error(0x0000, TAG, '后退失败：code=%{public}d %{public}s', err.code, err.message);
    }
    // 无栈可退（已在首页）—— 交系统默认处置（退出应用）
    return false;
  }

  /**
   * 拦截虚拟域之请求，自 rawfile/web 逐档供源；
   * 非虚拟域者（外部网络请求，如更新检查之 GitHub API）返 null 放行。
   */
  serveLocal(event: OnInterceptRequestEvent): WebResourceResponse | null {
    const response = new WebResourceResponse();
    const reqUrl: string = event.request.getRequestUrl();
    if (!reqUrl.startsWith(`${WEB_ORIGIN}/`)) {
      return null;
    }
    // 取路径：去 query、去 hash、解码、去首斜杠
    let path: string = reqUrl.substring(WEB_ORIGIN.length);
    const qIdx: number = path.indexOf('?');
    if (qIdx >= 0) {
      path = path.substring(0, qIdx);
    }
    const hIdx: number = path.indexOf('#');
    if (hIdx >= 0) {
      path = path.substring(0, hIdx);
    }
    try {
      path = decodeURIComponent(path);
    } catch (e) {
      path = '';
    }
    if (path === '' || path === '/') {
      path = '/index.html';
    }
    const rel: string = path.startsWith('/') ? path.substring(1) : path;
    // 越界防护：路径段含 .. 者拒之
    const segments: string[] = rel.split('/');
    if (rel === '' || segments.includes('..')) {
      this.fillNotFound(response, rel);
      return response;
    }
    if (!this.resMgr) {
      hilog.error(0x0000, TAG, 'resourceManager 未就绪');
      this.fillNotFound(response, rel);
      return response;
    }
    // favicon 无此档：返 204 免其 404 日志噪音（每启两发）
    if (rel === 'favicon.ico') {
      response.setResponseData('');
      response.setResponseMimeType('image/x-icon');
      response.setResponseCode(204);
      response.setReasonMessage('No Content');
      return response;
    }
    const u8: Uint8Array | undefined = this.readRawFileWithRetry(`web/${rel}`);
    if (u8 === undefined) {
      this.fillNotFound(response, rel);
      return response;
    }
    try {
      const bytes: ArrayBuffer = u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
      const mime: string = mimeOf(rel);
      response.setResponseData(bytes);
      response.setResponseMimeType(mime);
      response.setResponseCode(200);
      response.setReasonMessage('OK');
      if (isTextMime(mime)) {
        response.setResponseEncoding('utf-8');
      }
      const noStore: Header = { headerKey: 'Cache-Control', headerValue: 'no-store' };
      response.setResponseHeader([noStore]);
    } catch (e) {
      const err = e as BusinessError;
      hilog.error(0x0000, TAG, '供源异常：%{public}s code=%{public}d %{public}s', rel, err.code, err.message);
      this.fillNotFound(response, rel);
    }
    return response;
  }

  /**
   * 读 rawfile，瞬时失败重试至多 3 次；
   * 屡败则记**错误码与错误信息**（此前 catch 吞之，致盲诊——
   * 实测异常关机后已装包 rawfile 恒不可读，无错误码无从定位）。
   */
  private readRawFileWithRetry(rel: string): Uint8Array | undefined {
    const mgr: resourceManager.ResourceManager | undefined = this.resMgr;
    if (!mgr) {
      return undefined;
    }
    let lastCode = -1;
    let lastMsg = '';
    for (let i = 0; i < 3; i++) {
      try {
        return mgr.getRawFileContentSync(rel);
      } catch (e) {
        const err = e as BusinessError;
        lastCode = err.code;
        // 消毒：仅留安全字符（防注入自愈页）
        lastMsg = err.message.replace(/[^0-9a-zA-Z :.,_-]/g, '');
      }
    }
    hilog.error(0x0000, TAG, 'rawfile 读取失败：%{public}s code=%{public}d %{public}s', rel, lastCode, lastMsg);
    this.lastRawFileError = `code ${lastCode} ${lastMsg}`.trim();
    return undefined;
  }

  /** 404 应答：主档以自愈页代裸「Not Found」，余者仍纯文本 */
  private fillNotFound(response: WebResourceResponse, rel: string): void {
    if (rel === 'index.html') {
      response.setResponseData(retryPageHtml(this.lastRawFileError));
      response.setResponseMimeType('text/html');
    } else {
      response.setResponseData('Not Found');
      response.setResponseMimeType('text/plain');
    }
    response.setResponseCode(404);
    response.setReasonMessage('Not Found');
    response.setResponseEncoding('utf-8');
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
          methodList: ['writeFile', 'writeFileBase64', 'share', 'shareResult', 'openUrl'],
        })
        .onInterceptRequest((event: OnInterceptRequestEvent): WebResourceResponse | null => {
          if (!event) {
            return null;
          }
          return this.serveLocal(event);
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
