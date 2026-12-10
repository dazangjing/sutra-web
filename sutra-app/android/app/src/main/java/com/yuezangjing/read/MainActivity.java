package com.yuezangjing.read;

import com.getcapacitor.BridgeActivity;

/**
 * 阅藏 · 安卓主 Activity。
 *
 * ⚠ **此包名须与 `build.gradle` 之 `namespace` 一致** ——
 * `AndroidManifest.xml` 之 `android:name=".MainActivity"` 是**相对名**，
 * 以 manifest 之 `package`（即 AGP 的 `namespace`）为基准解析；
 * 故类之全名必为 `com.yuezangjing.read.MainActivity`。
 * 若此处声明为别的包名，则运行时抛 `ClassNotFoundException`
 * —— **点击图标即闪退**（此坑已踩，勿复）。
 */
public class MainActivity extends BridgeActivity {}
