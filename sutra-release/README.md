# 阅藏 · 版本发布

完全公开的中文简体佛学阅读软件：桌面端（macOS / Windows）与移动端（Android / iOS / 鸿蒙）
**两端一体**，内置 CBETA 大藏经全量语料，**完全离线可用** —— 不联网、不上传、不追踪、不收费。

本目录为版本发布站源码（静态站点、无框架、无构建依赖），部署于
<https://yuezangjing.com>；站点依浏览器信息自动识别本机系统，直呈相应安装包。
本 README 内容与站点「全部安装包」「大藏经概要」各节保持一致 —— 改其一须改其二。

## 一、下载地址（当前版本 v1.0.0）

下表链接指向最新已发布之 [GitHub Release](https://github.com/dazangjing/sutra-web/releases/tag/v1.0.0)；
站点清单由 `pages.yml` 自同一来源动态生成，线上以站点为准。发布新版本时同步更新本节。

| 平台 | 安装包 | 架构 | 体积 | 下载 |
| --- | --- | --- | --- | --- |
| macOS | `sutra-macos-arm64-jk-v1.0.0.dmg` | arm64（Apple Silicon） | 770.9 MB | [下载](https://github.com/dazangjing/sutra-web/releases/download/v1.0.0/sutra-macos-arm64-jk-v1.0.0.dmg) |
| Windows | `sutra-windows-x64-jk-v1.0.0.exe` | x64（Intel） | 536.7 MB | [下载](https://github.com/dazangjing/sutra-web/releases/download/v1.0.0/sutra-windows-x64-jk-v1.0.0.exe) |
| Android | `sutra-android-universal-jk-v1.0.0.apk` | universal（不限架构） | 770.7 MB | [下载](https://github.com/dazangjing/sutra-web/releases/download/v1.0.0/sutra-android-universal-jk-v1.0.0.apk) |
| iOS | `sutra-ios-arm64-jk-v1.0.0.ipa` | arm64 | 771.8 MB | [下载](https://github.com/dazangjing/sutra-web/releases/download/v1.0.0/sutra-ios-arm64-jk-v1.0.0.ipa) |
| 鸿蒙 | `sutra-ohos-universal-jk-v1.0.0.app.zip` | universal（不限架构） | 834.6 MB | [下载](https://github.com/dazangjing/sutra-web/releases/download/v1.0.0/sutra-ohos-universal-jk-v1.0.0.app.zip) |

鸿蒙包下载后须先解压，再安装其中的 `.app`。iOS IPA 当前未签名，不能直接安装。

SHA-256 校验（与站点清单所载一致）：

- `sutra-macos-arm64-jk-v1.0.0.dmg`
  `5712459ad92c80909105233c3369fc0052afd98aa1c4c2803fbec5a4f2c5447a`
- `sutra-windows-x64-jk-v1.0.0.exe`
  `d7e0e065f9c1458ec8e3c2941d2623dc4fad3c50ac2e90706d66d7dda82bc340`
- `sutra-android-universal-jk-v1.0.0.apk`
  `285da12ad1245302c3a108d3a044e9cb2e40674df6a32c197e25008bfd894643`
- `sutra-ios-arm64-jk-v1.0.0.ipa`
  `419199212a277e859fbc7aabd8be67b64a3a7d90ca591d519672d86d71469946`
- `sutra-ohos-universal-jk-v1.0.0.app.zip`
  `d741136ca7cdfa0d2c97df32f7ab0c59113bdd9ffe79eb44e0818a1b95029a30`

## 二、内容与统计

阅藏内置 **CBETA 中華電子佛典協會** 整理本之全部大藏经语料：
繁体底本逐字未改，简体阅读版由工具链依「唯一对应才转换」之规则转之，简繁两式俱备，
繁简切换与对照皆在应用内完成。经律论注疏与近现代撰述，按部类分置，
篇首含题署、藏经编号、册次、卷数，正文配图与生僻字字形图随包内置，不裂图、不显豆腐块。

应用完全离线：全文检索用本地二进制倒排索引（约 220 万词条，97 MB），
全库检索毫秒级；书架、阅读进度与续读、批注摘录、正文划线、全文导出皆不依赖网络。

| 指标 | 数值 |
| --- | --- |
| 篇 | 4,849（简体；繁体 4,816 篇） |
| 字 | 244,860,539 |
| 卷 | 19,496 |
| 部类 | 26＋1（二十六部＋近代撰述） |
| 正文配图 | 4,574 幅（515 篇含图） |
| 生僻字字形图 | 10,793 字 |
| 检索索引 | 约 220 万词条，97 MB |

**部类一览**：阿含部 · 本缘部 · 般若部 · 法华部 · 华严部 · 宝积部 · 涅盘部 · 大集部 ·
经集部 · 密教部 · 律部 · 释经论部 · 毗昙部 · 中观部 · 瑜伽部 · 论集部 ·
经疏部 · 律疏部 · 论疏部 · 诸宗部 · 史传部 · 事汇部 · 外教部 · 目录部 ·
古逸部 · 疑似部 · *近代撰述*

## 三、大藏经脉络图

![藏经来源脉络图](sutra-lineage.png)

> 藏经来源脉络 —— 实线为文本承袭与底本来源，虚线为增补与汇入，
> 框内小字为本库实算之档数与卷数。

## 四、功能与预览

- **繁简三钮** —— 工具条「简体／繁體／对照」直选，默认简体；对照为简繁双栏并排。
- **离线全文检索** —— 单字级倒排索引（`index.bin`），长词主导、字段加权，毫秒级。
- **分类与专辑** —— 三大固定分类（大藏经／禅宗／近代著作）与 15 个专辑，同为一级。
- **阅读工具** —— 书架、进度续读、批注摘录、划线、纠错，皆存本地。
- **双主题** —— 墨夜 ↔ 素白，正文对比 15.6:1（WCAG AAA）。
- **全文导出** —— 渲染打印版存为 PDF（篇末附版权声明）；移动端经系统分享。

![首页预览](preview-home.jpg)

*首页 —— 三大固定分类与专辑平级陈列*

![阅读页预览](preview-reading.jpg)

*阅读页 —— 繁简三钮、批注划线、双主题*

## 五、许可

- 代码 MIT / ApacheV2 · 佛经 MIT / ApacheV2
- 语料来源：[CBETA 中華電子佛典協會 xml-p5](https://github.com/cbeta-org/xml-p5)；
  生僻字字形图 CBETA `gaiji-CB`


