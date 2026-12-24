"""阅藏 · 分发平台登记表。

本模块为「哪一平台、需何种资质、上传何种产物、有何人工闸门」之**单一真源**。
发布管线（`sutra.release`）诸环节皆取此表，勿于他处另写一份。

**表中之依据皆标注来源**（法规文号／官方文档 URL）；
标「未找到明文」者，为行业惯例推断，须于上架前向该平台直接确认。

术语：
- **闸门（Gate）** —— 上架前须先满足之资质或材料。
  `required=True` 者缺则不得上架；`required=False` 为加分项或提醒。
- **范围（scope）** —— `cn`（仅中国大陆区）／`global`（仅非中国大陆区）／
  `both`（两岸三地皆同）。
- **渠道（channel）** —— `auto` 可由管线自动发布（GitHub Releases、发布站）；
  `manual` 须人工登录平台后台上传，管线只备齐材料与指引。
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field


def site_dir(root: str) -> str:
    """发布站之检出处 —— 独立仓库 `dazangjing/yuezang-site`（2026-12-23 自立）。

    默认为本仓库之兄弟目录（`../yuezang-site`），环境变量 `SUTRA_SITE_DIR`
    可覆写；二者皆无则回落旧布局路径（本仓库内 `sutra-release/` ——
    该目录已不存在，仅用于拼错误信息）。
    """
    env = os.environ.get("SUTRA_SITE_DIR")
    if env:
        return env
    sibling = os.path.join(os.path.dirname(os.path.abspath(root)), "yuezang-site")
    if os.path.isdir(sibling):
        return sibling
    return os.path.join(root, "sutra-release")


@dataclass(frozen=True)
class Gate:
    """上架前须满足之一道闸门。"""

    key: str
    title: str
    required: bool
    scope: str
    evidence: str  # 依据（法规文号／官方文档 URL）
    how: str  # 办理方式
    owner: str  # 责任方（个人／主体／平台）
    external: bool = True  # True ＝ 外部资质（须登记编号）；False ＝ 管线内材料

    def line(self) -> str:
        mark = "必需" if self.required else "建议"
        kind = "外部资质" if self.external else "管线内材料"
        return f"[{mark}·{kind}] {self.title} —— {self.how}（依据：{self.evidence}）"


@dataclass(frozen=True)
class Platform:
    """一处分发平台。"""

    id: str
    name: str
    region: str  # 'cn' | 'global' | 'both'
    kind: str  # 'mobile' | 'desktop' | 'web'
    ext: str  # 产物扩展名（'web' 者无）
    dist_dir: str  # dist/ 之下之目录（发布站已独立为仓库 yuezang-site，其平台为空）
    channel: str  # 'auto' | 'manual'
    store_url: str
    gates: tuple[Gate, ...] = ()
    notes: str = ""
    artifact_ready: bool = True  # 本工程当前是否产出该平台所需之产物形态
    alt_ext: str = ""  # 可接受之替代形态（如 Play 暂以 APK 代 AAB）
    store: bool = True  # 是否为「商店」—— 商店须上架文案与上传指引；分发渠道（GitHub／站点）则否
    tier: str = "required"  # 'required'（必选：现阶段即可上架）／'optional'（可选：现阶段发不了）
    blocked_by: str = ""  # 「可选」之因（资质／工程／账号），供报告与指引述之
    extras: dict = field(default_factory=dict)

    def gates_for(self, scope: str = "all") -> tuple[Gate, ...]:
        """取适用于本平台之闸门。

        **以平台自身之 `region` 为主**：地域专属之闸门（`scope='cn'` 者为
        中国大陆区专属）只施于对应地域之平台 —— 故海外区之 App Store
        不会因中国之宗教许可而被拦。
        `scope`（`all`／`cn`／`global`）仅作**收窄**：用于「两岸三地皆发」
        （`region='both'`）之平台，本轮只面向某一市场时，取该市场之闸门。
        """
        out = []
        for g in self.gates:
            if g.scope == "both":
                ok = True
            elif g.scope == self.region:
                ok = True
            elif self.region == "both":
                ok = scope in ("all", g.scope)
            else:
                ok = False
            if ok:
                out.append(g)
        return tuple(out)


# ── 闸门（跨平台复用之常见资质）───────────────────────────────────────────────

GATE_APP_FILING = Gate(
    key="app-filing",
    title="APP 备案（工信部）",
    required=True,
    scope="cn",
    evidence="工信部信管〔2023〕105 号第二条第(九)项：接入／分发／预置方不得为未备案之 APP 提供服务；https://www.miit.gov.cn/zwgk/zcwj/wjfb/tz/art/2023/art_920db564162e4312916a01bed6540ad8.html",
    how="经网络接入服务提供者（阿里云／腾讯云等）自工信部备案系统网上提交，"
    "省通信管理局 20 个工作日内核发；须与包名、签名证书指纹一一对应",
    owner="开发者（个人可办）",
)

GATE_RELIGIOUS_FILING = Gate(
    key="religious-filing",
    title="宗教主管部门审核同意文件（APP 备案之附呈文件）",
    required=True,
    scope="cn",
    evidence="工信部信管〔2023〕105 号第二条第(四)项：从事新闻、出版、教育、影视、宗教等 APP 互联网信息服务者，履行备案手续时应向住所地省级通信管理局提交相关主管部门审核同意的文件",
    how="向住所地省级宗教事务部门（民宗委）申请；各省口径不一，须先咨询",
    owner="开发者（个人可办，但周期不可控）",
)

GATE_INTERNET_RELIGION_PERMIT = Gate(
    key="internet-religion-permit",
    title="《互联网宗教信息服务许可证》",
    required=True,
    scope="cn",
    evidence="《互联网宗教信息服务管理办法》（五部门令第 17 号，2022-03-01 施行）第六条；"
    "Apple《App information》明文：含宗教内容之 App 须取得该项许可，"
    "https://developer.apple.com/help/app-store-connect/reference/app-information/app-information/",
    how="向所在地省级宗教事务部门申请：申请人须为境内依法设立之法人组织或非法人组织"
    "（个人不得申请），具备信息审核人员、管理制度、场所设施资金等六项条件；"
    "省级部门 20 日内决定，许可证有效期 3 年",
    owner="须由法人／非法人组织申请（个人开发者不可）",
)

GATE_NPPA_PUBLISH = Gate(
    key="nppa-publish",
    title="《网络出版服务许可证》（NPPA）",
    required=True,
    scope="cn",
    evidence="Apple《App information》明文：含图书杂志内容之 App 须取得网络出版许可；"
    "https://developer.apple.com/help/app-store-connect/reference/app-information/app-information/",
    how="向国家新闻出版署（省局）申请；须由出版单位主体申请",
    owner="须由出版单位主体申请",
)

GATE_ICP = Gate(
    key="icp-filing",
    title="ICP 备案号",
    required=True,
    scope="cn",
    evidence="Apple《App information》：「China's MIIT requires that some apps possess a valid ICP Filing Number」，"
    "且须与工信部备案信息一致；https://developer.apple.com/help/app-store-connect/reference/app-information/app-information/",
    how="经接入服务商提交工信部备案系统（与 APP 备案同流程）；"
    "境内服务器方能取得，无自有域名者可作「无域名」形态",
    owner="开发者（个人可办）",
)

GATE_SOFTWARE_COPYRIGHT = Gate(
    key="software-copyright",
    title="软件著作权登记证书",
    required=False,
    scope="cn",
    evidence="各国内应用商店之常见上架材料（多为强制或准强制）；未找到统一之全国性强制条文",
    how="中国版权保护中心登记；佛经内容类以「应用软件」名义申办，周期约 30–60 日",
    owner="开发者（个人可办）",
)

GATE_CONTENT_RATING = Gate(
    key="content-rating",
    title="内容分级问卷",
    required=True,
    scope="both",
    evidence="Google Play 与 App Store 均要求提交内容分级问卷（IARC／Apple 年龄分级）",
    how="按问卷如实作答；佛经原文不属「暴力／色情／赌博」任一类，一般为「 Everyone／无分级」",
    owner="开发者",
    external=False,
)

GATE_DATA_SAFETY = Gate(
    key="data-safety",
    title="数据安全表（Data safety）与隐私政策 URL",
    required=True,
    scope="both",
    evidence="Google Play 要求填写 Data safety 表并提供隐私政策链接；"
    "App Store 要求 App 隐私标签与隐私政策 URL",
    how="本应用不收集任何数据，如实填「不收集数据」；隐私政策见 https://www.yuezangjing.com/privacy.html",
    owner="开发者",
    external=False,
)

GATE_IP_PROOF = Gate(
    key="ip-proof",
    title="语料授权举证（知识产权审核）",
    required=True,
    scope="both",
    evidence="Apple 指南 5.2.2：使用第三方服务之内容须按其服务条款获授权，且应请求时提供授权证明；"
    "https://developer.apple.com/app-store/review/guidelines/",
    how="备妥 CBETA 版权声明（https://www.cbeta.org/copyright）与 CC BY-NC-SA 4.0 链接；"
    "全库皆适用 CC BY-NC-SA 4.0；见发布站「许可与授权」页",
    owner="开发者",
    external=False,
)

GATE_APPLE_REVIEW_RELIGION = Gate(
    key="apple-religion-1-1-5",
    title="Apple 指南 1.1.5：不得有煽动性宗教评论或误引经文",
    required=True,
    scope="both",
    evidence="App Store Review Guidelines 1.1.5「Inflammatory religious commentary or inaccurate or "
    "misleading quotations of religious texts」；https://developer.apple.com/app-store/review/guidelines/",
    how="繁体底本逐字未改（可举证 CBETA 原文）；16 篇手写导读须复核措辞，勿涉教义争论与对立宗派贬抑",
    owner="开发者",
    external=False,
)

GATE_PLAY_NO_RELIGION_BAN = Gate(
    key="play-no-religion-ban",
    title="Google Play 无宗教内容禁令（须知即可）",
    required=False,
    scope="global",
    evidence="Play「受限内容」类目为：危害儿童、不当内容、金融服务、现金赌博与竞赛、非法活动、"
    "用户生成内容、健康类、基于区块链、AI 生成内容、年龄受限内容——无宗教类；"
    "https://support.google.com/googleplay/android-developer/topic/9877466",
    how="无须专门资质；惟「AI 生成的内容」政策要求运行时生成内容者内置举报机制——"
    "本应用之 AI 仅用于构建期之繁简转换，不触发该条",
    owner="开发者",
    external=False,
)


# ── 平台表 ──────────────────────────────────────────────────────────────────

PLATFORMS: tuple[Platform, ...] = (
    Platform(
        id="github",
        name="GitHub Releases",
        region="both",
        kind="desktop",
        store=False,
        ext="",
        dist_dir="",
        channel="auto",
        store_url="https://github.com/dazangjing/sutra-web/releases",
        gates=(),
        notes="直链分发，无平台资质门槛；README 与 release 说明须载明许可与免责声明",
    ),
    Platform(
        id="site",
        name="发布站 www.yuezangjing.com",
        region="both",
        kind="web",
        store=False,
        ext="",
        # 发布站为独立仓库 dazangjing/yuezang-site —— 不在 dist/ 下扫产物
        dist_dir="",
        channel="auto",
        store_url="https://www.yuezangjing.com/",
        gates=(),
        notes="独立仓库 dazangjing/yuezang-site（线上托管见其 README）；"
        "须挂「隐私政策」「许可与授权」两页",
    ),
    Platform(
        id="f-droid",
        name="F-Droid",
        region="global",
        kind="mobile",
        ext="apk",
        dist_dir="sutra-android",
        channel="manual",
        store_url="https://f-droid.org/",
        gates=(
            Gate(
                key="fdroid-binary",
                title="F-Droid 收录方式（源码构建 or 二进制）",
                required=True,
                scope="global",
                evidence="F-Droid 收录规范：https://f-droid.org/docs/Submitting_to_F-Droid/",
                how="**自源码构建**（RepoType: git）—— F-Droid 构建机自行 clone、"
                "装依赖、跑构建、由 F-Droid 自签；"
                "本应用语料不入源码仓库，故构建时自公开 Release 取"
                "**已校验之语料快照**（整包 SHA-256 固定于 metadata，故可复现）",
                owner="开发者",
                external=False,
            ),
            Gate(
                key="fdroid-metadata",
                title="F-Droid 元数据与上游 metadata",
                required=True,
                scope="global",
                evidence="字段之义：https://f-droid.org/docs/Build_Metadata_Reference/",
                how="`f-droid/metadata/com.yuezangjing.read.yml` 提交至 "
                "fdroiddata；应用内文案与截图另置 `fastlane/metadata/android/`"
                "（en-US 与 zh-CN 各一），F-Droid 自源码仓库读取之",
                owner="开发者",
                external=False,
            ),
            Gate(
                key="fdroid-floss",
                title="依赖与构建工具皆为 FLOSS（不得含 GMS／Firebase）",
                required=True,
                scope="global",
                evidence="收录政策原文：\"Firebase and GMS are some notable examples "
                "of non-FOSS libs that are not accepted\" —— "
                "https://f-droid.org/docs/Inclusion_Policy",
                how="阅藏原本带 Capacitor 模板所留之 `com.google.gms:google-services`，"
                "**已移除**（阅藏不用推送）；余下依赖皆为 AndroidX／AGP／Kotlin／"
                "Cordova／Capacitor／JUnit",
                owner="开发者",
                external=False,
            ),
            Gate(
                key="fdroid-corpus-license",
                title="语料之授权举证（CC BY-NC-SA 4.0）",
                required=True,
                scope="global",
                evidence="CBETA 版權宣告：https://www.cbeta.org/copyright；"
                "本项目之声明：https://www.yuezangjing.com/copyright.html",
                how="全库皆适用 CC BY-NC-SA 4.0（可再分发，故 F-Droid 收录无碍）；"
                "审核员若问及 CBETA 版權宣告中「不适用 CC 条款」之文献 —— "
                "答曰：阅藏不收录之，语料目录之 LICENSE 档与发布站"
                "「许可与授权」页俱已载明全库统一授权",
                owner="开发者",
                external=False,
            ),
        ),
        notes="无宗教内容审核；惟 F-Droid 拒收闭源与「仅含二进制」之条目。"
        "**APK 体积无明文上限** —— 官方仓库现存最大 1494.8 MB"
        "（实测 repo/index.xml，2026-12），阅藏 764.5 MB 在先例之内；"
        "**构建超时**默认 7200 秒，metadata 中已放宽至 14400 秒；"
        "**语料快照之 release 须为公开且非 draft**（构建机无 GitHub 令牌）",
    ),
    Platform(
        id="apk-archive",
        name="第三方 APK 站（APKPure／Uptodown／Aptoide）",
        region="global",
        kind="mobile",
        ext="apk",
        dist_dir="sutra-android",
        channel="manual",
        store_url="https://apkpure.com/group/com.yuezangjing.read",
        gates=(),
        notes="门槛极低（多为自动扫描签名与恶意代码）；宗教内容尺度宽松；"
        "惟须以自有签名发布，勿上传他人重打包之包",
    ),
    Platform(
        id="google-play",
        name="Google Play",
        region="global",
        kind="mobile",
        ext="aab",
        alt_ext="apk",
        dist_dir="sutra-android",
        channel="manual",
        store_url="https://play.google.com/console",
        gates=(
            GATE_CONTENT_RATING,
            GATE_DATA_SAFETY,
            GATE_IP_PROOF,
            GATE_PLAY_NO_RELIGION_BAN,
            Gate(
                key="play-china-icp",
                title="中国开发者之备案证明（ICP 备案号）",
                required=False,
                scope="global",
                evidence="Google Play 要求中国开发者提供 ICP 备案证明（现行细则逐年调整，未找到稳定之官方页面）",
                how="以工信部备案号与实体信息提交；非中国开发者则不适用",
                owner="开发者",
            ),
        ),
        tier="required",
        blocked_by="账号（$25 一次性；个人账号可用，无须邓白氏编码）"
        "＋体积（APK 764.5 MB，逾 Play 单包 150 MB 上限，"
        "须改用 Play Asset Delivery 或出精简版）",
        notes="须以 **AAB** 上架（APK 不可）；单包 800 MB 上限之下，"
        "本应用 1.5 GB 语料须用 Play Asset Delivery／Feature Delivery 分发，"
        "故须先行改造语料之资源交付方式",
    ),
    Platform(
        id="app-store",
        name="App Store（海外区）",
        region="global",
        kind="mobile",
        ext="ipa",
        dist_dir="sutra-ios",
        channel="manual",
        store_url="https://developer.apple.com/app-store/",
        tier="required",
        blocked_by="账号（$99／年）＋须以正式证书重签（现 CI 所出之 IPA 未签名）",
        gates=(
            GATE_CONTENT_RATING,
            GATE_DATA_SAFETY,
            GATE_IP_PROOF,
            GATE_APPLE_REVIEW_RELIGION,
        ),
        notes="海外区无中国之宗教与出版资质要求；仅须 Apple 审核"
        "（指南 1.1.5 不得有煽动性宗教评论或误引经文）与版权举证",
    ),
    Platform(
        id="app-store-cn",
        name="App Store（中国大陆区）",
        region="cn",
        kind="mobile",
        ext="ipa",
        dist_dir="sutra-ios",
        channel="manual",
        store_url="https://developer.apple.com/app-store/",
        tier="optional",
        blocked_by="【个人主体不可】《互联网宗教信息服务许可证》＋《网络出版服务许可证》（NPPA）"
        "＋ICP 备案号 —— 三者皆须境内法人／非法人组织申请，"
        "而本项目之发布主体为个人（《互联网宗教信息服务管理办法》第六条）",
        gates=(
            GATE_INTERNET_RELIGION_PERMIT,
            GATE_NPPA_PUBLISH,
            GATE_ICP,
        ),
        notes="**中国大陆区闸门最重**：Apple 明文要求宗教内容须《互联网宗教信息服务许可证》、"
        "图书内容须 NPPA 网络出版许可，并须 ICP 备案号。"
        "许可证申请人须为境内依法设立之法人／非法人组织 —— 个人不可申请，"
        "故本阶段列「可选」",
    ),
    Platform(
        id="huawei",
        name="华为应用市场 AppGallery（**中国大陆区**，含鸿蒙）",
        tier="optional",
        blocked_by="【个人主体不可】APP 备案（工信部）＋宗教主管部门审核同意文件"
        "（须境内依法设立之法人／非法人组织），且商店要求企业开发者账号",
        region="cn",
        kind="mobile",
        ext="app",
        # ⚠ **GitHub 拒收 `.app` 扩展名** —— 故上传时改名 `.app.zip`
        # （`.app` 本身即 zip 容器；见 `scripts/release.mjs` 之改名段，
        # 与 `yuezang-site/build-pages-manifest.test.mjs` 之正式资产名）。
        # 而 `preflight.check_artifacts` 只按 `ext` 判定产物之存在，
        # 故须以 `alt_ext` 接受改名者 —— 否则 CI 铺入 `.app.zip` 后，
        # 「发行产物齐备」这一阻断项恒失败（默认 tier 含本平台）。
        alt_ext="app.zip",
        dist_dir="sutra-ohos",
        channel="manual",
        store_url="https://developer.huawei.com/consumer/cn/agconnect/",
        gates=(
            GATE_APP_FILING,
            GATE_RELIGIOUS_FILING,
            GATE_SOFTWARE_COPYRIGHT,
            GATE_DATA_SAFETY,
        ),
        notes="鸿蒙须以 `.app`（多模块聚合包）上架，非 `.hap`；"
        "签名须 release 型 profile 且 profile 之 version-name 与应用一致（此坑已踩）；"
        "compileSdkVersion 须显式指定 release 线之 API（此坑已踩）",
    ),
    Platform(
        id="huawei-global",
        name="华为应用市场 AppGallery（**海外版**，不含中国大陆）",
        tier="required",
        region="global",
        kind="mobile",
        ext="apk",
        dist_dir="sutra-android",
        channel="manual",
        store_url="https://appgallery.huawei.com/",
        gates=(
            GATE_CONTENT_RATING,
            GATE_DATA_SAFETY,
            GATE_IP_PROOF,
        ),
        notes="**海外版之商店页面搜「阅藏」即得** —— 与中国大陆区之 AppGallery "
        "为两套体系（后者须企业主体＋APP 备案＋宗教主管部门审核同意文件，"
        "个人不可申请，故另列 `huawei` 条且为「可选」）。"
        "海外版上架 APK 即可（`.app` 为鸿蒙专用，不入此途）；"
        "开发者账号见 https://developer.huawei.com/consumer/en/agconnect/ ；"
        "⚠ 上架后商店侧之审核与索引有先后，故市场内之版本或稍迟于本站所列。",
    ),
    Platform(
        id="cn-android-stores",
        name="国内安卓应用商店（小米／OPPO／vivo／应用宝／360）",
        tier="optional",
        blocked_by="【个人主体不可】APP 备案（工信部）＋宗教主管部门审核同意文件"
        "（须境内依法设立之法人／非法人组织），且商店要求企业开发者账号",
        region="cn",
        kind="mobile",
        ext="apk",
        dist_dir="sutra-android",
        channel="manual",
        store_url="https://sj.qq.com/",
        gates=(
            GATE_APP_FILING,
            GATE_RELIGIOUS_FILING,
            GATE_SOFTWARE_COPYRIGHT,
            GATE_DATA_SAFETY,
        ),
        notes="多须企业开发者账号；宗教类内容尺度各店不同，"
        "凡涉「算命／占卜／开光／募捐」之措辞皆须回避",
    ),
    Platform(
        id="mac-app-store",
        name="Mac App Store",
        tier="optional",
        blocked_by="工程：Tauri 应用须沙箱化重出 `.pkg`（本工程暂不产出）",
        region="global",
        kind="desktop",
        ext="pkg",
        dist_dir="sutra-macos",
        channel="manual",
        artifact_ready=False,
        store_url="https://developer.apple.com/app-store/mac/",
        gates=(
            GATE_CONTENT_RATING,
            GATE_IP_PROOF,
            GATE_APPLE_REVIEW_RELIGION,
        ),
        notes="Tauri 应用须改以沙箱化之 Xcode 工程重出，"
        "文件系统与进程访问受限（语料读取与导出须逐一适配）",
    ),
    Platform(
        id="microsoft",
        name="Microsoft Store",
        tier="optional",
        blocked_by="工程：现产物为 NSIS exe，须改出 MSIX",
        region="global",
        kind="desktop",
        ext="msix",
        dist_dir="sutra-windows",
        channel="manual",
        artifact_ready=False,
        store_url="https://partner.microsoft.com/",
        gates=(
            GATE_IP_PROOF,
        ),
        notes="须以 MSIX 打包（现有为 NSIS exe）；微软商店审核较宽，无宗教内容限制",
    ),
)

BY_ID = {p.id: p for p in PLATFORMS}

#: 产物目录之约定（与根 AGENTS.md「打包产物之规范」一致）——
#: **各平台之目录已记于其 `dist_dir` 字段，此处不复列**（免成第二真源）。


def resolve(ids: str | list[str] | None = None,
            tier: str | None = None) -> list[Platform]:
    """依逗号分隔之平台 id 取平台表。

    Args:
        ids: 逗号分隔之平台 id（如 "github,app-store"），`all`／None 取全部。
        tier: 'required'（必选：现阶段即可上架）／'optional'（可选：现阶段发不了）／
            None 取全部。**显式点名之平台不受此过滤** —— 点名即有意图。

    Returns:
        平台表之列表（依登记表之序）。

    Raises:
        ValueError: 有未知之平台 id。
    """
    explicit = bool(ids) and ids != "all"
    if isinstance(ids, str):
        ids = [x.strip() for x in ids.split(",") if x.strip()]
    if not explicit and tier in ("required", "optional"):
        return [p for p in PLATFORMS if p.tier == tier]
    if not ids or ids == ["all"]:
        return list(PLATFORMS)
    out = []
    for i in ids:
        if i not in BY_ID:
            raise ValueError(f"未知平台：{i}（已知：{'、'.join(BY_ID)}）")
        out.append(BY_ID[i])
    return out


def tiers() -> dict[str, list[Platform]]:
    """依分级归集平台（供报告与指引分组陈述）。"""
    return {
        "required": [p for p in PLATFORMS if p.tier == "required"],
        "optional": [p for p in PLATFORMS if p.tier == "optional"],
    }


def gates_state_path(repo_root: str) -> str:
    """资质登记档之路径（记录已取得之备案号／许可证号）。"""
    import os

    return os.path.join(repo_root, "docs", "publish-gates.json")


def publisher_path(repo_root: str) -> str:
    """发布方主体档案之路径（法定名称、地址、电话、邮箱、主体类型）。"""
    import os

    return os.path.join(repo_root, "docs", "publisher.json")
