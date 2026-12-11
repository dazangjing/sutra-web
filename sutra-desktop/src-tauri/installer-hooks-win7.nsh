; 阅藏（Windows）「Windows 7 兼容包」之安装器钩子
;   —— 经 `tauri.win7.conf.json` 之 `bundle.windows.nsis.installerHooks` 引入
;
; 兼容包与标准包之别：兼容包**内置**固定版 WebView2 运行时（109，
; 末代支持 Windows 7 之版本，见 `bundle.windows.webviewInstallMode.fixedRuntime`），
; 故 Windows 7 上无需联网、无需管理员权限即可运行 —— 标准包之
; 「旧系统且无运行时则中止」守卫（见 `installer-hooks.nsh`）在此不适用，
; 遂不作任何拦截。

!include "LogicLib.nsh"

Section "YuezangLegacyOsGuard"
  ; 兼容包内置运行时，无须守卫；此处仅留一节以维持模板之段落结构。
  DetailPrint "阅藏（Windows 7 兼容版）：已内置 WebView2 运行时 109，无需另行安装。"
SectionEnd
