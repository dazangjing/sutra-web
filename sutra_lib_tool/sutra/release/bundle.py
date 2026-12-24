"""阅藏 · 发行包准备（bundle）。

为每一目标平台备齐「上传物 + 清单」：

- 自 `dist/<平台目录>/` 择取符合命名规范之产物（`*-jk-v<版本>.<扩展名>`），
  记其大小与 SHA-256；
- 生成 `dist/publish/<平台>/manifest.json`（产物清单）与 `UPLOAD.md`
  （人工上传指引 + 缺失资质）；
- 安卓另可出 **AAB**（Google Play 只收 AAB，不收 APK）。

**默认不复制产物**（APK 逾 800 MB、鸿蒙 `.app` 近 2 GB，复制徒耗磁盘）——
清单记其源路径；`--copy` 方实际归集。
"""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
from dataclasses import dataclass

from . import platforms as pf

#: SHA-256 缓存（路径＋大小＋修改时间 → 摘要）
_HASH_CACHE: dict[tuple, str] = {}


@dataclass
class Artifact:
    """一件发行产物。"""

    platform: str
    path: str  # 绝对路径
    name: str
    size: int
    sha256: str

    def as_dict(self, root: str) -> dict:
        return {
            "platform": self.platform,
            "name": self.name,
            "size": self.size,
            "sha256": self.sha256,
            "path": os.path.relpath(self.path, root),
        }


def sha256_of(path: str, chunk: int = 4 * 1024 * 1024) -> str:
    """分块计算文件之 SHA-256（产物动辄数百 MB，勿一次读入内存）。

    同一轮内多个平台常指向同一产物（安卓 APK 之于四个平台），
    故按「路径＋大小＋修改时间」缓存之，免重复读盘数 GB。
    """
    st = os.stat(path)
    ck = (os.path.abspath(path), st.st_size, st.st_mtime_ns)
    if ck in _HASH_CACHE:
        return _HASH_CACHE[ck]
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        while True:
            block = fh.read(chunk)
            if not block:
                break
            h.update(block)
    digest = h.hexdigest()
    _HASH_CACHE[ck] = digest
    return digest


def find_artifacts(root: str, version: str, platform: pf.Platform) -> list[Artifact]:
    """择取某平台符合命名规范之产物。

    命名规范见根 `AGENTS.md`：`sutra-{平台}-{架构缩写}-jk-v{版本}.{扩展名}`。
    """
    if not platform.dist_dir or not platform.ext:
        return []
    d = os.path.join(root, "dist", platform.dist_dir)
    if not os.path.isdir(d):
        return []
    out = []
    exts = [platform.ext] + ([platform.alt_ext] if platform.alt_ext else [])
    for name in sorted(os.listdir(d)):
        if not any(name.endswith(f".{e}") for e in exts):
            continue
        if f"-jk-v{version}" not in name:
            continue
        p = os.path.join(d, name)
        if not os.path.isfile(p):
            continue
        out.append(Artifact(platform.id, p, name, os.path.getsize(p), sha256_of(p)))
    return out


def build_aab(root: str, version: str) -> str | None:
    """出安卓 AAB（Google Play 只收此形）。

    Returns:
        AAB 之路径；失败或环境不足则返回 None。
    """
    android_dir = os.path.join(root, "sutra-app", "android")
    gradlew = os.path.join(android_dir, "gradlew")
    if not os.path.exists(gradlew):
        return None
    env = dict(os.environ)
    if not env.get("JAVA_HOME"):
        for cand in ("/opt/homebrew/opt/openjdk@21", "/opt/homebrew/opt/openjdk@17"):
            if os.path.isdir(cand):
                env["JAVA_HOME"] = cand
                break
    args = [gradlew, "bundleRelease"]
    if os.environ.get("MAVEN_MIRROR"):
        args += ["-I", "maven-init.gradle", f"-PmavenMirror={os.environ['MAVEN_MIRROR']}"]
    try:
        res = subprocess.run(args, cwd=android_dir, env=env, text=True, timeout=3600)
    except (OSError, subprocess.SubprocessError):
        return None
    if res.returncode != 0:
        return None
    out_dir = os.path.join(android_dir, "app", "build", "outputs", "bundle", "release")
    if not os.path.isdir(out_dir):
        return None
    aabs = [f for f in os.listdir(out_dir) if f.endswith(".aab")]
    if not aabs:
        return None
    src = os.path.join(out_dir, aabs[0])
    dest = os.path.join(root, "dist", "sutra-android", f"sutra-android-universal-jk-v{version}.aab")
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    shutil.copy2(src, dest)
    return dest


def write_manifest(out_dir: str, version: str, platform: pf.Platform,
                    artifacts: list[Artifact], extra: dict | None = None) -> str:
    """写 `manifest.json`（产物清单）。"""
    os.makedirs(out_dir, exist_ok=True)
    payload = {
        "platform": platform.id,
        "name": platform.name,
        "version": version,
        "region": platform.region,
        "channel": platform.channel,
        "store": platform.store_url,
        "artifacts": [a.as_dict(out_dir) for a in artifacts],
        "gates": [
            {
                "key": g.key,
                "title": g.title,
                "required": g.required,
                "scope": g.scope,
                "evidence": g.evidence,
                "how": g.how,
                "owner": g.owner,
            }
            for g in platform.gates
        ],
    }
    if extra:
        payload.update(extra)
    path = os.path.join(out_dir, "manifest.json")
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False, indent=2)
    return path


def copy_store_assets(root: str, out_dir: str) -> list[str]:
    """备齐商店素材：图标（Play 512×512／App Store 1024×1024）与截图。

    截图取发布站既有之预览图；图标自公共层母本 `icon.png` 放大
    （各商店皆只认 PNG 方版）。
    """
    import shutil

    assets = os.path.join(out_dir, "assets")
    os.makedirs(assets, exist_ok=True)
    written = []

    icon = os.path.join(root, "packages", "sutra-shared", "public", "icon.png")
    if os.path.exists(icon):
        try:
            from PIL import Image

            with Image.open(icon) as im:
                for size in (512, 1024):
                    out = os.path.join(assets, f"icon-{size}x{size}.png")
                    im.resize((size, size), Image.LANCZOS).save(out)
                    written.append(out)
        except Exception:
            shutil.copy2(icon, os.path.join(assets, "icon.png"))
            written.append(os.path.join(assets, "icon.png"))

    for name in ("preview-home.jpg", "preview-reading.jpg"):
        # 预览图居发布站仓库（独立仓库 dazangjing/yuezang-site）
        src = os.path.join(pf.site_dir(root), name)
        if os.path.exists(src):
            shutil.copy2(src, os.path.join(assets, name))
            written.append(os.path.join(assets, name))
    return written


def write_agc_layered_icons(root: str, out_dir: str) -> list[str]:
    """华为 AppGallery（AGC）之**分层应用图标**：前景＋背景，各 1024×1024。

    华为规范要求应用图标**分为前景图与背景图两层**，每层 **1024×1024**，
    **不得自行裁切圆角、不得在资源内添加内间距**（遮罩与布局由商店／系统侧自为）：
    <https://developer.huawei.com/consumer/cn/doc/doccenter-ux-design/ux-guidelines-general-0000001760708152>

    生成与**视觉风格自检**皆委于公共层之单一真源脚本
    `packages/sutra-shared/scripts/make-layered-icons.py`（自母本
    `packages/sutra-shared/public/icon.png` 析出两层）——
    产出 `assets/icon-foreground-1024.png`、`assets/icon-background-1024.png`
    与 `assets/icon-selfcheck.md`（自检报告）。
    """
    import subprocess
    import sys

    script = os.path.join(root, "packages", "sutra-shared", "scripts", "make-layered-icons.py")
    if not os.path.exists(script):
        return []
    proc = subprocess.run(
        [sys.executable, script, "--out", out_dir],
        cwd=root, capture_output=True, text=True,
    )
    if proc.returncode != 0:
        print(f"  ⚠ 分层图标生成失败：{proc.stderr.strip()[:200]}")
        return []
    assets = os.path.join(out_dir, "assets")
    return [os.path.join(assets, n) for n in
            ("icon-foreground-1024.png", "icon-background-1024.png", "icon-selfcheck.md")
            if os.path.exists(os.path.join(assets, n))]


#: 主体类型之中文标签
_ENTITY_LABEL = {
    "individual": "个人（非企业）",
    "nonEnterprise": "非企业组织",
    "organization": "企业／组织（须另填邓白氏编码）",
}


def write_upload_guide(out_dir: str, version: str, platform: pf.Platform,
                        artifacts: list[Artifact], gates_state: dict,
                        scope: str = "all", publisher: dict | None = None) -> str:
    """写 `UPLOAD.md` —— 人工上传指引与缺失资质清单。

    人工闸门之内容须可直接照做：上哪儿、点什么、带什么。
    """
    os.makedirs(out_dir, exist_ok=True)
    lines = [
        f"# {platform.name} · 上架指引（v{version}）",
        "",
        f"- 平台：<{platform.store_url}>",
        f"- 范围：{'中国大陆' if platform.region == 'cn' else '全球' if platform.region == 'global' else '两岸三地'}",
        f"- 渠道：{'管线自动发布' if platform.channel == 'auto' else '人工登录平台后台上传'}",
        "",
        "## 一、待上传之产物",
        "",
    ]
    if artifacts:
        lines.append("| 文件 | 大小 | SHA-256 |")
        lines.append("| --- | --- | --- |")
        for a in artifacts:
            mb = a.size / (1024 * 1024)
            lines.append(f"| `{a.name}` | {mb:,.1f} MB | `{a.sha256}` |")
    else:
        lines.append("（本轮未出产物 —— 先跑构建目标）")
    lines += ["", "## 二、资质闸门", ""]
    gates = platform.gates_for(scope)
    if not gates:
        lines.append("（无 —— 本平台无资质门槛）")
    for g in gates:
        got = gates_state.get(g.key)
        if isinstance(got, dict):
            got = got.get("number") or got.get("id")
        if not g.external:
            mark = "📄 由管线备齐（文案见 listing）"
        elif got:
            mark = "✅ 已具备"
        elif g.required:
            mark = "❗ 必需，尚未取得"
        else:
            mark = "○ 建议，尚未取得"
        lines.append(f"### {g.title} —— {mark}")
        lines.append(f"- 办理：{g.how}")
        lines.append(f"- 责任方：{g.owner}")
        lines.append(f"- 依据：{g.evidence}")
        if got:
            lines.append(f"- 编号：{got}")
        lines.append("")
    lines += [
        "## 三、发布方（开发者）申报信息",
        "",
    ]
    if publisher:
        lines += [
            "填入商店之「开发者资料」处 —— 档案之单一真源为 `docs/publisher.json`。",
            "",
            "| 字段 | 内容 |",
            "| --- | --- |",
            f"| 开发者名称（商店所显） | {publisher.get('displayName', '')} |",
            f"| 法定名称 | {publisher.get('legalName', '')} |",
            f"| 主体类型 | {_ENTITY_LABEL.get(publisher.get('entityType', ''), publisher.get('entityType', ''))} |",
            f"| 法定地址 | {publisher.get('legalAddress', '')} |",
            f"| 联系电话（国际格式） | {publisher.get('phone', '')} |",
            f"| 电子邮箱 | {publisher.get('email', '')} |",
            "",
        ]
        if publisher.get("entityType") == "individual":
            lines += [
                "⚠ **本项目之发布主体为个人（非企业）** —— 其影响：",
                "",
                "- ✅ Google Play：个人账号可用，**无须邓白氏编码**；"
                "中国大陆为「支持 Play 开发者注册」之地区"
                "（<https://support.google.com/googleplay/android-developer/answer/9306917>）；"
                "个人账号之验证须提供政府签发之身份证件、设备验证、开发者邮箱与电话号码。",
                "- ✅ App Store 海外区：Individual 开发者账号，**无须邓白氏编码**。",
                "- ❌ **中国大陆区之应用商店（App Store 中国区／华为 AppGallery／国内安卓商店）："
                "个人主体不可** —— 《互联网宗教信息服务管理办法》第六条明定申请主体"
                "须为「境内依法设立的法人组织或非法人组织」，"
                "个人不得申请，故宗教与网络出版许可无从取得；"
                "国内安卓商店另要求企业主体＋软著＋ICP 备案＋APP 备案。",
                "",
            ]
    else:
        lines += [
            "（`docs/publisher.json` 缺失或不可读 —— 须先补齐发布方主体信息）",
            "",
        ]
    lines += [
        "## 四、上架素材",
        "",
        "文案见同目录 `listing.zh-CN.md` 与 `listing.en.md`（含标题、描述、关键词、"
        "审核备注、内容分级与数据安全说明）。截图与图标见 `assets/`。",
        "",
    ]
    if platform.id == "huawei":
        lines += [
            "### 应用图标须**分层上传**（AGC 之硬性要求）",
            "",
            "华为规范：应用图标资源须**分为前景图与背景图两层**，每层 **1024×1024**，"
            "**不得自行裁切圆角、不得在资源内添加内间距**（遮罩与布局由系统施加）：",
            "<https://developer.huawei.com/consumer/cn/doc/doccenter-ux-design/ux-guidelines-general-0000001760708152>",
            "",
            "故 AGC 后台**须分别上传下列两张**，不可传扁平合成图：",
            "",
            "| 层 | 文件 | 说明 |",
            "| --- | --- | --- |",
            "| 前景 | `assets/icon-foreground-1024.png` | 1024×1024 透明底（标识） |",
            "| 背景 | `assets/icon-background-1024.png` | 1024×1024 方形满幅纯色 |",
            "",
            "视觉风格自检报告见 `assets/icon-selfcheck.md`（逐项判据与实测）。",
            "",
            "⚠ **前景含「阅」字**（母本之形制，未改）—— 小尺寸下辨识度有限，"
            "AGC「视觉风格自检」或提示；此为提示项，非硬性违规，"
            "如被退回可另出纯圆相（无字）之母本重制。",
            "",
            "✓ **包内之图标资源亦已分层** —— `AppScope/resources/base/media/` "
            "与 `entry/src/main/resources/base/media/` 各置 `foreground.png`／"
            "`background.png`（各 1024×1024）／`layered_image.json`，"
            "`app.json5` 与 ability 之 `icon` 指 `$media:layered_image`。"
            "故 HarmonyOS 7 之桌面（Mate 60 Pro／Mate X6 等 7.0.0.111 机型）"
            "按前景、背景二层合成渲染，可随深浅主题适配。",
            "",
        ]
    lines += [
        "## 五、发布后",
        "",
        "1. 记下商店之应用链接与版本号，回填 `docs/publish-gates.json`（如涉新取得之资质）；",
        "2. 依 `release.mjs` 之流程发版至 GitHub Releases 与发布站，使下载链接一致；",
        "3. 若应用含语料更新，须同步更新本目录之 SHA-256 清单。",
        "",
    ]
    path = os.path.join(out_dir, "UPLOAD.md")
    with open(path, "w", encoding="utf-8") as fh:
        fh.write("\n".join(lines))
    return path
