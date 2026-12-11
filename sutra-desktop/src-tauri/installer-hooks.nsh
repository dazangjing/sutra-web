; 阅藏（Windows）安装器之自定义钩子
;   —— 经 `bundle.windows.nsis.installerHooks` 引入（路径相对 tauri.conf.json 所在目录）
;
; 缘起（Windows 7 安装报错）：
;   阅藏之界面由 Microsoft Edge WebView2 运行时承载，安装器默认会装之。
;   然微软已于 2023-01-10 终止对 Windows 7 / 8 / 8.1 之 WebView2 支持：
;   Evergreen 引导程序所下发之更新器（MicrosoftEdgeUpdate.exe）依赖
;   Windows 8 才导出之 kernel32 入口 `PackageIdFromFullName`，
;   于 Windows 7 上遂报「无法找到入口 PackageIdFromFullName 于动态链接库
;   KERNEL32.dll 上」而失败 —— 读者只见天书般的系统报错框。
;
;   然**仅装上 WebView2 仍不足**：本应用所依之 Tauri 2.12（tauri 2.12.7，
;   其 `tauri-runtime-wry` 依赖 `webview2-com 0.39` 与 `windows 0.62`）
;   已于官方 2.12 之公告中放弃 Windows 7 支持 —— 其二进制在 Windows 7 /
;   8 / 8.1 上根本起不来（`windows 0.62` 起改绑 `combase.dll`，Win7 无此库）。
;   故于旧版 Windows 上，阅藏桌面版**不可用**。
;
; 本钩子于安装之先探一探：系统主版本号为 6 者（Vista / 7 / 8 / 8.1），
;   即以中文说明原委并中止安装 —— 免得读者被那个系统报错框唬住，
;   亦免得装成之后双击应用却起不来。
;
; ⚠ 若日后将 Tauri 钉回 2.11.6（最后支持 Win7 之线）并改出「7 兼容包」
;   （内置固定版 WebView2 运行时 109），则本守卫须相应放宽 —— 见
;   `tauri.win7.conf.json` 与根 `AGENTS.md`「Windows 7 之 WebView2」。

!include "LogicLib.nsh"

Section "YuezangLegacyOsGuard"
  ; —— 探系统主版本号（6 = Vista/7/8/8.1；10 = Windows 10 及以后）——
  ReadRegStr $1 HKLM "SOFTWARE\Microsoft\Windows NT\CurrentVersion" "CurrentMajorVersionNumber"
  ${If} $1 == ""
    ReadRegStr $1 HKLM "SOFTWARE\WOW6432Node\Microsoft\Windows NT\CurrentVersion" "CurrentMajorVersionNumber"
  ${EndIf}
  ${If} $1 != "6"
    Goto yz_guard_end
  ${EndIf}

  ; —— 旧版 Windows：阅藏桌面版不可用，以中文说明并中止 ——
  IfSilent yz_guard_silent
  Abort "检测到本机为 Windows 7 / 8 / 8.1 等旧版 Windows。$\r$\n$\r$\n阅藏（Windows 版）不支持 Windows 7 及更早系统，其因有二：$\r$\n一、微软已于 2023 年 1 月终止对 Windows 7 / 8 / 8.1 之 WebView2 运行时支持 —— 安装时会出现「无法找到入口 PackageIdFromFullName 于动态链接库 KERNEL32.dll 上」的报错；$\r$\n二、本应用所依之 Tauri 2.12 亦已放弃 Windows 7 支持，其程序在旧版 Windows 上无法启动。$\r$\n$\r$\n请择一处置：$\r$\n一、升级至 Windows 10 或更高版本（推荐）；$\r$\n二、改用阅藏之 Android / iOS / 鸿蒙版（功能相同，完全离线）。$\r$\n$\r$\n安装现已中止。"
  yz_guard_silent:
  Abort

  yz_guard_end:
SectionEnd
