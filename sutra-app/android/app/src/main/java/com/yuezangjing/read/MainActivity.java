package com.yuezangjing.read;

import android.webkit.WebView;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;

/**
 * 阅藏 · 安卓主 Activity。
 *
 * ⚠ **此包名须与 `build.gradle` 之 `namespace` 一致** ——
 * `AndroidManifest.xml` 之 `android:name=".MainActivity"` 是**相对名**，
 * 以 manifest 之 `package`（即 AGP 之 `namespace`）为基准解析；
 * 故类之全名必为 `com.yuezangjing.read.MainActivity`。
 * 若此处声明为别的包名，则运行时抛 `ClassNotFoundException`
 * —— **点击图标即闪退**（此坑已踩，勿复）。
 */
public class MainActivity extends BridgeActivity {

    /**
     * **接管系统返回键／手势**（导航栏之返回钮、侧滑返回）。
     *
     * **缘起** —— Capacitor 7 之 `BridgeActivity` **不覆写 `onBackPressed()`**，
     * 故系统返回键直落 Activity 之默认行为（`finish()`）——
     * **无论应用内尚有几何页可退，皆直接退出应用**
     * （读者于「入门 → 某篇」途中按返回，遂出应用 —— 此坑已踩 2026-12-11）。
     *
     * **解法** —— 若 WebView 之历史可退，则退之：
     * Web 侧已将路由栈**镜像**于浏览器历史
     * （共享层 `use-route-stack.ts`：`pushState` 入栈／`popstate` 退栈），
     * 故 `goBack()` 所退者即是应用之路由栈，
     * Web 侧之 `popstate` 监听遂收其讯而退栈。
     * ⚠ 二者**互补而非重复**：原生侧提供「返回被系统送达」之通路，
     * Web 侧提供「有栈可退」之内容。
     *
     * 于栈无可退时（已在首页）则交默认处置 —— **退出应用**，
     * 此乃系统预期之行为（「已在顶层，退即退出」）。
     *
     * （鸿蒙侧另有其法：`Index.ets` 之 `onBackPress()` 调
     *  `controller.backward()`，义同此。）
     */
    @Override
    @SuppressWarnings("deprecation") // Android 13 之预测式返回未启用，故此覆写仍为通路
    public void onBackPressed() {
        Bridge bridge = getBridge();
        if (bridge != null) {
            WebView webView = bridge.getWebView();
            if (webView != null && webView.canGoBack()) {
                webView.goBack();
                return;
            }
        }
        super.onBackPressed();
    }
}
