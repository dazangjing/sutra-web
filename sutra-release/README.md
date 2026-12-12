# 阅藏 · 版本发布

完全公开的中文简体佛学阅读软件：桌面端（macOS / Windows）与移动端（Android / iOS / 鸿蒙）
**两端一体**，内置 CBETA 大藏经全量语料，**完全离线可用** —— 不联网、不上传、不追踪、不收费。

本目录为版本发布站源码（静态站点、无框架、无构建依赖），部署于
<https://www.yuezangjing.com>；站点依浏览器信息自动识别本机系统，直呈相应安装包。
本 README 内容与站点「全部安装包」「大藏经概要」各节保持一致 —— 改其一须改其二。

## 一、下载地址（当前版本 v1.0.2）

**首选：百度网盘** —— 全量安装包（文件名 `yuezang_dist`，提取码 `dywe`）：

<https://pan.baidu.com/s/1ojfNYdX7Zm1vaUSOplV_cQ?pwd=dywe>

亦可自 [GitHub Release](https://github.com/dazangjing/sutra-web/releases) 取各平台直链；
站点清单由 `pages.yml` 自该源动态生成，线上以站点为准。发布新版本时同步更新本节。

| 平台 | 安装包 | 架构 | 体积 |
| --- | --- | --- | --- |
| macOS | `sutra-macos-arm64-jk-v1.0.2.dmg` | arm64（Apple Silicon） | 723.9 MB |
| Windows | `sutra-windows-x64-jk-v1.0.2.exe` | x64（Intel） | （云端 CI 出包） |
| Android | `sutra-android-universal-jk-v1.0.2.apk` | universal（不限架构） | 723.9 MB |
| iOS | `sutra-ios-arm64-jk-v1.0.2.ipa` | arm64 | 724.1 MB |
| 鸿蒙 | `sutra-ohos-universal-jk-v1.0.2.app` | universal（不限架构） | 782.1 MB |

鸿蒙包若下载为 zip 须先解压，再安装其中的 `.app`。iOS IPA 当前未签名，不能直接安装。

SHA-256 校验（实测本地产物；与站点清单所载一致）：

- `sutra-macos-arm64-jk-v1.0.2.dmg`
  `928012c9cbc857cc0fbcc87cf31ef5f4173b724833f1d991a1a8176ce8080d33`
- Windows 之 `sutra-windows-x64-jk-v1.0.2.exe` 由云端 CI 出包，
  其 SHA-256 以 GitHub Release 资产之 `digest` 为准。
- `sutra-android-universal-jk-v1.0.2.apk`
  `dcb86f6af9ba9a90433b7006a9297db063afe45f0e3789f5f1614f584b1c1d8a`
- `sutra-ios-arm64-jk-v1.0.2.ipa`
  `2ba91d0d0e651cd974bfdab56e4a4e94693092a73b240f7045c4ff229bb29715`
- `sutra-ohos-universal-jk-v1.0.2.app`
  `a46f014f0db377d2002f0019375538a845f5309348ea4e8b8e5f571821ea5ef0`

## 二、内容与统计

阅藏内置 **CBETA 中華電子佛典協會** 整理本之全部大藏经语料：
繁体底本逐字未改，简体阅读版由工具链依「唯一对应才转换」之规则转之，简繁两式俱备，
繁简切换与对照皆在应用内完成。经律论注疏与近现代撰述，按部类分置，
篇首含题署、藏经编号、册次、卷数，正文配图与生僻字字形图随包内置，不裂图、不显豆腐块。

应用完全离线：全文检索用本地二进制倒排索引（约 220 万词条，97 MB），
全库检索毫秒级；书架、阅读进度与续读、批注摘录、正文划线、全文导出皆不依赖网络。

| 指标 | 数值 |
| --- | --- |
| 篇 | 4,745（简体；繁体 4,733 篇） |
| 字 | 232,743,071 |
| 卷 | 18,161 |
| 部类 | 26＋1（二十六部＋近代撰述） |
| 正文配图 | 4,135 幅（460 篇含图） |
| 生僻字字形图 | 10,793 字 |
| 检索索引 | 约 220 万词条，97 MB |

**部类一览**：阿含部 · 本缘部 · 般若部 · 法华部 · 华严部 · 宝积部 · 涅盘部 · 大集部 ·
经集部 · 密教部 · 律部 · 释经论部 · 毗昙部 · 中观部 · 瑜伽部 · 论集部 ·
经疏部 · 律疏部 · 论疏部 · 诸宗部 · 史传部 · 事汇部 · 外教部 · 目录部 ·
古逸部 · 疑似部 · *近代撰述*

## 三、大藏经脉络图

![藏经来源脉络图](sutra-lineage.webp)

> 藏经来源脉络 —— 实线为文本承袭与底本来源，虚线为增补与汇入，
> 框内小字为本库实算之档数与卷数。

## 四、功能与预览

- **繁简三钮** —— 工具条「简体／繁體／对照」直选，默认简体；对照为简繁双栏并排。
- **离线全文检索** —— 单字级倒排索引（`index.bin`），长词主导、字段加权，毫秒级。
- **分类与专辑** —— 两大固定分类（大藏经／禅宗）与 15 个专辑，同为一级。
- **阅读工具** —— 书架、进度续读、批注摘录、划线、纠错，皆存本地。
- **双主题** —— 墨夜 ↔ 素白，正文对比 15.6:1（WCAG AAA）。
- **全文导出** —— 渲染打印版存为 PDF（篇末附版权声明）；移动端经系统分享。

![首页预览](preview-home.jpg)

*首页 —— 两大固定分类与专辑平级陈列*

![阅读页预览](preview-reading.jpg)

*阅读页 —— 繁简三钮、批注划线、双主题*

## 五、许可

- 代码 MIT / ApacheV2 · 佛经 MIT / ApacheV2
- 语料来源：[CBETA 中華電子佛典協會 xml-p5](https://github.com/cbeta-org/xml-p5)；
  生僻字字形图 CBETA `gaiji-CB`


