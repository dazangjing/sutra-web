"""阅藏 · 上架素材生成（listing）。

依平台之所需，生成可**照抄**之文案：应用名、副标题、简短说明、完整描述、
关键词、分类、内容分级问卷之答案、数据安全说明、审核备注（App Review Notes）、
免责声明、许可声明。

素材之事实内容居 `data/listing.<locale>.json`（改文案只改该档，
勿于代码中另写一份）；本模组只负责**按平台裁剪与排版**。

平台之差异：
- **Google Play** —— 简短说明 ≤ 80 字；完整说明 ≤ 4000 字；须填内容分级与
  Data safety 表。
- **App Store** —— 副标题 ≤ 30 字；描述 ≤ 4000 字；须填 App 隐私标签；
  另需 App Review Notes（供审核员阅）。
- **国内安卓商店** —— 简介须「四无」合规：不作宗教宣传、不含算命占卜、
  不含募捐、不涉宗教活动。
"""

from __future__ import annotations

import json
import os
from dataclasses import dataclass

from . import platforms as pf

DATA_DIR = os.path.join(os.path.dirname(__file__), "data")
LOCALES = ("zh-CN", "en")


def load_listing(locale: str) -> dict:
    """读取某语言之素材档。"""
    path = os.path.join(DATA_DIR, f"listing.{locale}.json")
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)


@dataclass
class Listing:
    """某平台之完整上架素材。"""

    platform: pf.Platform
    locale: str
    data: dict

    @property
    def app_name(self) -> str:
        return self.data["app_name"]

    @property
    def short_description(self) -> str:
        return self.data["short_description"]

    @property
    def full_description(self) -> str:
        return self.data["full_description"]


def build(platform: pf.Platform, locale: str) -> Listing:
    """组合某平台、某语言之素材。"""
    return Listing(platform=platform, locale=locale, data=load_listing(locale))


def render(listing: Listing, version: str = "") -> str:
    """渲染为 Markdown（可直接照抄入平台后台）。"""
    p = listing.platform
    d = listing.data
    out: list[str] = []
    a = out.append

    a(f"# {p.name} · 上架文案（{listing.locale}）")
    a("")
    a(f"> 版本：v{version or '（未指定）'}　·　平台：<{p.store_url}>")
    a("> 平台：Google Play 与 App Store 之后台字段名各异，故此处按「字段」列出，"
      "照此填入相应栏位即可。")
    a("")

    a("## 一、基本信息")
    a("")
    a("| 字段 | 内容 |")
    a("| --- | --- |")
    a(f"| 应用名 | {d['app_name']} |")
    if p.id in ("app-store", "mac-app-store"):
        a(f"| 副标题（≤ 30 字） | {d['subtitle']} |")
    a(f"| 简短说明（≤ 80 字） | {d['short_description']} |")
    a(f"| 分类 | {d['category']} |")
    a(f"| 关键词 | {'、'.join(d['keywords'])} |")
    a(f"| 隐私政策 URL | {d['privacy_policy_url']} |")
    a(f"| 许可与授权 URL | {d['license_url']} |")
    a(f"| 支持 URL | {d['support_url']} |")
    a(f"| 营销 URL | {d['marketing_url']} |")
    a("")

    # ── 发布方（开发者）信息 ─────────────────────────────────────
    dev = d.get("developer")
    if dev:
        a("### 发布方（开发者）信息")
        a("")
        a("> 各商店之开发者申报栏位 —— 填入账号设置之「开发者资料」处。")
        a("")
        a("| 字段 | 内容 |")
        a("| --- | --- |")
        a(f"| 开发者名称（商店所显） | {dev.get('display_name', '')} |")
        a(f"| 法定名称 | {dev.get('legal_name', '')} |")
        a(f"| 主体类型 | {dev.get('entity_type', '')} |")
        a(f"| 法定地址 | {dev.get('legal_address', '')} |")
        a(f"| 联系电话 | {dev.get('phone', '')} |")
        a(f"| 电子邮箱 | {dev.get('email', '')} |")
        a("")

    a("## 二、完整描述")
    a("")
    a(d["full_description"])
    a("")

    a("## 三、内容分级（问卷之答案）")
    a("")
    a("| 问题 | 答案 |")
    a("| --- | --- |")
    for k, v in d["content_rating"].items():
        a(f"| {k} | {v} |")
    a("")

    a("## 四、数据安全 / 隐私标签")
    a("")
    a("| 字段 | 内容 |")
    a("| --- | --- |")
    for k, v in d["data_safety"].items():
        a(f"| {k} | {v} |")
    a("")

    a("## 五、审核备注（App Review Notes）")
    a("")
    a("> 供审核员阅 —— 释明应用之离线性质、语料来源与授权、内容边界。")
    a("")
    a(d["app_review_notes"])
    a("")

    a("## 六、免责声明")
    a("")
    a(d["disclaimer"])
    a("")

    a("## 七、许可与授权声明")
    a("")
    a(d["license_statement"])
    a("")

    a("## 八、素材清单")
    a("")
    a("| 素材 | 要求 | 现状 |")
    a("| --- | --- | --- |")
    a("| 应用图标 | 512×512 PNG（Play）／1024×1024（App Store） | 须自 `packages/sutra-shared/public/icon.png` 导出 |")
    a("| 商店截图 | Play 至少 2 张；App Store 至少 1 张（依屏幕尺寸多组） | `../yuezang-site/public/preview-home.jpg`、`preview-reading.jpg` |")
    a("| 功能图（App Store） | 1024×600 等 | 可自发布站截图裁切 |")
    a("| 隐私政策 | 公开 URL | `../yuezang-site/privacy.html` |")
    a("| 许可声明 | 公开 URL | `../yuezang-site/copyright.html` |")
    a("")
    return "\n".join(out)


def check_limits(listing: Listing) -> list[str]:
    """校验字数是否逾各平台之上限（Play 简短说明 80 字／描述 4000 字；
    App Store 副标题 30 字／描述 4000 字）。返回逾限之说明。"""
    bad = []
    d = listing.data
    if len(d["short_description"]) > 80:
        bad.append(f"简短说明 {len(d['short_description'])} 字（上限 80）")
    if len(d["full_description"]) > 4000:
        bad.append(f"完整描述 {len(d['full_description'])} 字（上限 4000）")
    if len(d["subtitle"]) > 30:
        bad.append(f"副标题 {len(d['subtitle'])} 字（上限 30）")
    return bad


def write(out_dir: str, platform: pf.Platform, locales=LOCALES,
          version: str = "") -> list[str]:
    """生成各语言之文案档，返回其路径。"""
    os.makedirs(out_dir, exist_ok=True)
    paths = []
    for loc in locales:
        lst = build(platform, loc)
        over = check_limits(lst)
        if over:
            print(f"  ⚠ {platform.id}／{loc}：" + "；".join(over))
        path = os.path.join(out_dir, f"listing.{loc}.md")
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(render(lst, version))
        paths.append(path)
    return paths
