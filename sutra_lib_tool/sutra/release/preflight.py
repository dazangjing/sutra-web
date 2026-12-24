"""阅藏 · 发布前校验（preflight）。

一键发布之前，先验「可不可发」。校验分三级：

- **block**（阻断）—— 不通过则不得发布（缺产物、版本不一致、签名缺、
  版权声明与实际授权不符……）；
- **warn**（警示）—— 可发布，但须人确认（如语料含类别 B 文献、暂缺软著）；
- **info**（提示）—— 仅供留痕。

每一检查皆返回一条 `Check`，含**依据**，使校验结果可复核、可追责。
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import zipfile
from dataclasses import dataclass, field

from . import platforms as pf

BLOCK = "block"
WARN = "warn"
INFO = "info"

PASS = "pass"
FAIL = "fail"
SKIP = "skip"


@dataclass
class Check:
    """一条校验结果。"""

    key: str
    title: str
    level: str  # BLOCK / WARN / INFO
    status: str  # PASS / FAIL / SKIP
    detail: str = ""
    evidence: str = ""

    @property
    def ok(self) -> bool:
        return self.status in (PASS, SKIP)

    @property
    def blocking(self) -> bool:
        return self.level == BLOCK and self.status == FAIL

    def icon(self) -> str:
        if self.status == PASS:
            return "✓"
        if self.status == SKIP:
            return "—"
        return "✗"


#: CBETA 版权声明「类别 B」之文献（不适用 CC BY-NC-SA，须另洽授权）
#: —— https://www.cbeta.org/copyright
#: 以语料抬头之「藏经」栏为准（勿以正文出现之作者名计 ——
#: 他家著作之序跋亦常提及他人，易误判归属）
CATEGORY_B = {
    "印顺法师佛学著作集": ("Y", "印顺文教基金会"),
    "吕澂佛学著作集": ("LC", "吕应中等"),
    "太虚大师全书": ("TX", "印顺文教基金会"),
    "演培法师全集": ("YP", "演培法师全集出版委员会"),
}

#: 版本字段所在（相对仓库根）—— **皆为「同步之处」**，
#: 真源乃**仓库根之 `version` 文件**（见 `sutra_lib_tool/scripts/version.mjs`）
#: ⚠ **此清单须与 `sutra_lib_tool/scripts/version.mjs` 之清单相同**（8 处）。
#: 曩者第九处乃发布站首页 `sutra-release/index.html` 之版本徽标 ——
#: 发布站于 2026-12-23 独立为仓库 `dazangjing/yuezang-site`，其版本号
#: 由该仓库之 `sync-release.mjs` 于发版时同步，不复在此清单。
VERSION_FILES = (
    "sutra-desktop/src-tauri/tauri.conf.json",
    "sutra-desktop/package.json",
    "sutra-app/package.json",
    "sutra-app/android/app/build.gradle",
    "sutra-app/ohos/AppScope/app.json5",
    "sutra-app/ios/App/App.xcodeproj/project.pbxproj",
    "package.json",
    "packages/sutra-shared/package.json",
)

#: 版本真源文件（相对仓库根）
VERSION_FILE = "version"


def _root_version(root: str) -> str | None:
    """读根 `version` 文件之版本号（唯一真源）。"""
    path = os.path.join(root, VERSION_FILE)
    if not os.path.exists(path):
        return None
    try:
        with open(path, encoding="utf-8") as fh:
            v = fh.read().strip()
    except OSError:
        return None
    return v or None


def _ohos_profile_version(root: str) -> str | None:
    """读 `keys/ohos/` 下 release profile 所载之 `version-name`（**仅供参考**）。

    ⚠ 该字段乃 **AppProvision（描述文件）规范本身之版本**（实测：2026-11-29
    自动签名之 debug profile 载 `2.0.0`，而彼时应用为 `0.1.0` —— 恒为此值，
    与应用之版本无关）。旧记述「profile 之 version-name 须与应用一致，
    否则报 993」**乃误** —— 勿据之阻断。
    """
    keys_dir = os.path.join(root, "keys", "ohos")
    if not os.path.isdir(keys_dir):
        return None
    for name in sorted(os.listdir(keys_dir)):
        if not name.lower().endswith(".p7b"):
            continue
        try:
            with open(os.path.join(keys_dir, name), "rb") as fh:
                text = fh.read().decode("latin1")
        except OSError:
            continue
        typ = re.search(r'"type"\s*:\s*"([^"]*)"', text)
        if typ and typ.group(1).lower() != "release":
            continue
        ver = re.search(r'"version-name"\s*:\s*"([^"]*)"', text)
        if ver:
            return ver.group(1)
    return None



def repo_root() -> str:
    """仓库根（本模块位于 `<root>/sutra_lib_tool/sutra/release/`）。"""
    return os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))


def _read(path: str) -> str:
    try:
        with open(path, encoding="utf-8") as fh:
            return fh.read()
    except OSError:
        return ""


def _run(cmd: list[str], cwd: str | None = None) -> tuple[int, str]:
    try:
        res = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, timeout=120)
        return res.returncode, (res.stdout or "") + (res.stderr or "")
    except (OSError, subprocess.SubprocessError) as exc:
        return 1, str(exc)


# ── 各别校验 ────────────────────────────────────────────────────────────────

def check_version(root: str, version: str) -> Check:
    """各端版本字段须与**真源**（根 `version` 文件）一致。

    **真源优先于所给版本号** —— 真源存在时以其为准（并记所给之差异）；
    不存在则退而核所给版本号（兼容旧流程）。
    """
    src = _root_version(root)
    target = src or version
    detail = []
    bad = []
    if src and src != version:
        bad.append(f"所给版本号 {version} 与真源（{VERSION_FILE}）{src} 不符")
    for rel in VERSION_FILES:
        abs_path = os.path.join(root, rel)
        if not os.path.exists(abs_path):
            bad.append(f"{rel}（缺失）")
            continue
        text = _read(abs_path)
        found = None
        if rel.endswith("tauri.conf.json") or rel.endswith("package.json"):
            found = re.search(r'"version"\s*:\s*"([^"]+)"', text)
        elif rel.endswith("build.gradle"):
            found = re.search(r'versionName\s*"([^"]+)"', text)
        elif rel.endswith("app.json5"):
            found = re.search(r'"versionName"\s*:\s*"([^"]+)"', text)
        elif rel.endswith("project.pbxproj"):
            found = re.search(r"MARKETING_VERSION\s*=\s*([^;]+);", text)
        elif rel.endswith("index.html"):
            # 发布站首页之版本（首屏大字与页眉徽标同出 `data-current-version`）
            # —— 与 `version.mjs` 之读取式**逐字同**（故两处必同）。
            found = re.search(r'data-current-version="([^"]+)"', text)
        if not found:
            bad.append(f"{rel}（未识别版本字段）")
        elif found.group(1).strip() != target:
            bad.append(f"{rel}（现为 {found.group(1).strip()}）")
        else:
            detail.append(rel)
    if bad:
        return Check("version", "版本一致", BLOCK, FAIL,
                     "与版本真源不符：" + "；".join(bad), "; ".join(detail))
    note = f"皆为 {target}"
    if src:
        note += f"（真源：{VERSION_FILE}）"
    prof = _ohos_profile_version(root)
    if prof:
        note += f"；鸿蒙 profile 之 version-name={prof}（AppProvision 模板版本，非应用版本，不参与校验）"
    return Check("version", "版本一致", BLOCK, PASS, note, "; ".join(detail))


def check_worktree(root: str) -> Check:
    """工作区应洁净（免得发布之物与仓库不一致）。"""
    code, out = _run(["git", "status", "--porcelain"], cwd=root)
    if code != 0:
        return Check("worktree", "工作区洁净", INFO, SKIP, "非 git 仓库或 git 不可用")
    dirty = [ln for ln in out.splitlines() if ln.strip()]
    if dirty:
        return Check("worktree", "工作区洁净", WARN, FAIL,
                     f"有 {len(dirty)} 项未提交之更改（发布之物可能与仓库不符）："
                     + "；".join(d[:1] for d in dirty[:5]))
    return Check("worktree", "工作区洁净", INFO, PASS, "无未提交之更改")


def check_artifacts(root: str, version: str, targets: list[pf.Platform]) -> Check:
    """目标平台之产物须存在且命名合规。

    本工程**尚未产出**产物形态之平台（`artifact_ready=False`）只作提示，
    不阻断 —— 彼为「待建管线」，非本次发布之过失。
    """
    missing = []
    found = []
    pending = []
    for p in targets:
        if not p.dist_dir or not p.ext:
            continue
        if not p.artifact_ready:
            pending.append(f"{p.id}（.{p.ext} 待建管线）")
            continue
        d = os.path.join(root, "dist", p.dist_dir)
        if not os.path.isdir(d):
            missing.append(f"{p.id}：dist/{p.dist_dir} 不存在")
            continue
        exts = [p.ext] + ([p.alt_ext] if p.alt_ext else [])
        hits = [f for f in os.listdir(d)
                if any(f.endswith(f".{e}") for e in exts) and f"-jk-v{version}" in f]
        if not hits:
            missing.append(f"{p.id}：dist/{p.dist_dir} 无 *-jk-v{version}."
                           + f"{{{','.join(exts)}}}")
        else:
            found.append(f"{p.id}：{hits[0]}")
    if missing:
        return Check("artifacts", "发行产物齐备", BLOCK, FAIL, "；".join(missing))
    detail = "；".join(found) or "本轮无产物类平台"
    if pending:
        detail += "（待建管线：" + "、".join(pending) + "）"
    return Check("artifacts", "发行产物齐备", BLOCK, PASS, detail)


def check_android_signature(root: str, version: str) -> Check:
    """安卓之 APK 须已签名（未签名者安装即被系统拒）。"""
    d = os.path.join(root, "dist", "sutra-android")
    if not os.path.isdir(d):
        return Check("apk-sign", "安卓签名", BLOCK, SKIP, "未构建安卓产物")
    apks = [f for f in os.listdir(d) if f.endswith(".apk")]
    if not apks:
        return Check("apk-sign", "安卓签名", BLOCK, SKIP, "无 APK")
    # ⚠ **SDK 之查找须涵盖各平台** —— 曩者只认 `ANDROID_HOME` 与
    # macOS 之 `~/Library/Android/sdk`；故于 Linux（CI 之 ubuntu runner、
    # 或他人之机器）未设 `ANDROID_HOME` 时**误判为「无 SDK」而阻断**
    # （然 SDK 实存）。今依次尝试：
    #   ① `ANDROID_HOME` ② `ANDROID_SDK_ROOT`（GitHub runner 两者皆设）
    #   ③ Linux 之 `/usr/local/lib/android/sdk`（ubuntu runner 之默认）
    #   ④ macOS 之 `~/Library/Android/sdk` ⑤ Windows 之 `~/Android/Sdk`
    sdk = os.environ.get("ANDROID_HOME") or os.environ.get("ANDROID_SDK_ROOT")
    if not sdk:
        sdk = next(
            (
                p
                for p in (
                    "/usr/local/lib/android/sdk",
                    os.path.join(os.path.expanduser("~"), "Library", "Android", "sdk"),
                    os.path.join(os.path.expanduser("~"), "Android", "Sdk"),
                )
                if os.path.isdir(p)
            ),
            "",
        )
    signer = None
    bt = os.path.join(sdk, "build-tools")
    if os.path.isdir(bt):
        for v in sorted(os.listdir(bt), reverse=True):
            cand = os.path.join(bt, v, "apksigner")
            if os.path.exists(cand):
                signer = cand
                break
    if not signer:
        # ⚠ **阻断而非降为警示** —— 曩者此处为 WARN/SKIP，故 CI 未设
        # `ANDROID_HOME` 时，「安卓验签」这道阻断项**恒不执行**，
        # 遂「看似通过」。然未签名之 APK 上架即被拒（且换钥须另建条目）。
        # 故改为阻断，并明言如何补救。
        return Check(
            "apk-sign", "安卓签名", BLOCK, FAIL,
            "未找到 apksigner（ANDROID_HOME 未设？）—— 无法验签，故阻断。"
            "请设 ANDROID_HOME 指向 Android SDK，或装其 build-tools。",
        )
    for name in apks:
        code, out = _run([signer, "verify", "--verbose", os.path.join(d, name)])
        if code != 0:
            return Check("apk-sign", "安卓签名", BLOCK, FAIL, f"{name} 验签失败：{out.strip()[:200]}")
        if "Verifies" not in out:
            return Check("apk-sign", "安卓签名", BLOCK, FAIL, f"{name} 无有效签名（验签输出异常）")
    return Check("apk-sign", "安卓签名", BLOCK, PASS, f"{len(apks)} 件 APK 验签通过")


def check_ohos_signature(root: str, version: str) -> Check:
    """鸿蒙之 `.app` 内之 `.hap` 须含 CodeSignBlock（此坑已踩）。

    缺签名块者 hvigor 照样生成 `*-signed.app`，而其内 `.hap` 与未签名者
    逐字节相同 —— 上架时报 993「Profile文件非法」。
    """
    d = os.path.join(root, "dist", "sutra-ohos")
    if not os.path.isdir(d):
        return Check("ohos-sign", "鸿蒙签名", BLOCK, SKIP, "未构建鸿蒙产物")
    # `.app` 与 `.app.zip` 皆收 —— GitHub 拒收 `.app` 扩展名，
    # 故上传时改名 `.app.zip`（其内即 `.app` 之 zip 容器；
    # 见 `scripts/release.mjs` 之改名段）。
    apps = [f for f in os.listdir(d) if f.endswith(".app") or f.endswith(".app.zip")]
    if not apps:
        return Check("ohos-sign", "鸿蒙签名", BLOCK, SKIP, "无 .app 产物")
    magic = bytes.fromhex("cdfc8953c6c846e0")
    for name in apps:
        path = os.path.join(d, name)
        signed = False
        try:
            with zipfile.ZipFile(path) as zf:
                for entry in zf.namelist():
                    if not entry.endswith(".hap"):
                        continue
                    with zf.open(entry) as fh:
                        if magic in fh.read():
                            signed = True
                            break
        except (OSError, zipfile.BadZipFile) as exc:
            return Check("ohos-sign", "鸿蒙签名", BLOCK, FAIL, f"{name} 读取失败：{exc}")
        if not signed:
            return Check("ohos-sign", "鸿蒙签名", BLOCK, FAIL,
                         f"{name} 之内 .hap 无 CodeSignBlock —— 缺证书与私钥，"
                         "hvigor 虽出 signed.app 而实未签名，上架必报 993")
    return Check("ohos-sign", "鸿蒙签名", BLOCK, PASS, f"{len(apps)} 件 .app 含 CodeSignBlock")


def check_corpus_license(root: str) -> Check:
    """语料授权范围：**全库皆须适用 CC BY-NC-SA 4.0**。

    CBETA「类别 B」四部（印顺／吕澂／太虚／演培，102 篇）**不适用** CC
    条款，权利各归其著作权人 —— 阅藏**已于 v1.0.1 整体移除**，不收录、
    不分发。

    故本项由「检出即警示」改为**检出即阻断** —— 语料既已移除，若复现
    类别 B，即是**授权缺失之内容将随包分发**，不得放行。

    **判定以抬头之「藏经」栏为权威**（简繁两版皆查）—— 繁体版之抬头作
    「藏經」且藏经名亦为繁体（如「印順法師佛學著作集」），故繁简各用
    己名匹配（此坑已踩：只匹配简体名者，繁体全库 0 篇命中）。
    """
    roots = [
        ("简体", os.path.join(root, "sutra_md_zh", "sutra_md")),
        ("繁体", os.path.join(root, "sutra_md_tw", "sutra_md")),
    ]
    names = {name for name in CATEGORY_B}
    total_all = 0
    hit_all: dict[str, int] = {}
    for label, md_root in roots:
        if not os.path.isdir(md_root):
            continue
        for dirpath, _dirs, files in os.walk(md_root):
            for fn in files:
                if not fn.endswith(".md"):
                    continue
                total_all += 1
                head = _read(os.path.join(dirpath, fn))[:1200]
                # 以抬头之「藏经」栏定归属（权威）
                m = re.search(r"\*\*藏[经經]\*\*[：:]\s*([^（\n]+)", head)
                canon = m.group(1).strip() if m else ""
                for name in names:
                    if canon == name or name in canon:
                        hit_all[name] = hit_all.get(name, 0) + 1
                        break
    if not total_all:
        return Check("corpus-license", "语料授权范围", BLOCK, SKIP, "未见阅读版语料")
    if not hit_all:
        return Check("corpus-license", "语料授权范围", BLOCK, PASS,
                     f"简繁两版共 {total_all} 篇，**全库皆适用 CC BY-NC-SA 4.0**，"
                     "无 CBETA 类别 B 之遗留")
    detail = "；".join(f"{k}（{CATEGORY_B[k][0]}）{v} 篇" for k, v in hit_all.items())
    n = sum(hit_all.values())
    return Check("corpus-license", "语料授权范围", BLOCK, FAIL,
                 f"检出 CBETA「类别 B」之文献 {n} 篇（{detail}）—— "
                 "其不适用 CC 条款、权利各归其著作权人，阅藏不得收录分发。"
                 "请以 `python3 sutra_lib_tool/main.py md drop --canon Y,LC,TX,YP` 移除",
                 "https://www.cbeta.org/copyright")


#: 版权声明之「虚假许可」表述 —— 命中即阻断
#: （注释行与「勿沿用」之警语除外，故须逐行甄别）
CLAIM_PATTERNS = (
    r"佛经[：:]\s*MIT",
    r"佛经\s*MIT",
    r"语料[：:]\s*MIT",
    r"语料[^。\n]{0,10}MIT",
    r"MIT/ApacheV2",
)


def check_license_statements(root: str) -> Check:
    """版权声明须与实际授权相符（Apple 5.2／Play 知识产权审核之举证）。

    CBETA 之核心授权为 **CC BY-NC-SA 4.0**（全库适用，无一例外）——
    故「佛经：MIT／ApacheV2」之说既不属实，亦不能作为授权证明。
    """
    bad = []
    # ⚠ **勿列发布站之 `release.json`** —— 该档为 yuezang-site 仓库之生成物
    # （`sync-release.mjs` 自 GitHub Releases 生成），其内容亦仅为资产元数据
    # （平台／架构／体积／哈希），本无授权之陈述。
    targets = [
        ("packages/sutra-shared/src/config/info.ts",
         os.path.join(root, "packages/sutra-shared/src/config/info.ts")),
        ("README.md", os.path.join(root, "README.md")),
        ("CHANGELOG.md", os.path.join(root, "CHANGELOG.md")),
    ]
    # 发布站首页（独立仓库 dazangjing/yuezang-site）—— 未检出则跳过
    site_index = os.path.join(pf.site_dir(root), "index.html")
    if os.path.exists(site_index):
        targets.append(("yuezang-site/index.html", site_index))
    for rel, path in targets:
        text = _read(path)
        if not text:
            continue
        for i, line in enumerate(text.splitlines(), 1):
            stripped = line.strip()
            # 注释、警语与「谈论某一说法」之语句不作数 ——
            # 后者（如变更记录中述及先前之误述）并非在主张该说法
            if stripped.startswith(("*", "//", "#", "<!--")):
                continue
            if any(k in stripped for k in ("勿沿用", "更正", "不符", "不实", "误述")):
                continue
            if any(re.search(pat, stripped) for pat in CLAIM_PATTERNS):
                bad.append(f"{rel}:{i}")
    if bad:
        return Check("license-statement", "版权声明准确", BLOCK, FAIL,
                     "以下处仍宣称语料为 MIT／ApacheV2，与 CBETA 实际授权"
                     "（全库皆适用 CC BY-NC-SA 4.0）不符："
                     + "、".join(bad),
                     "https://www.cbeta.org/copyright")
    return Check("license-statement", "版权声明准确", BLOCK, PASS,
                 "各处声明与 CBETA 实际授权相符")


def check_policy_pages(root: str) -> Check:
    """上架必备之说明页须存在（隐私政策、许可与授权）。"""
    site_root = pf.site_dir(root)
    need = {
        os.path.join(site_root, "privacy.html"): "隐私政策",
        os.path.join(site_root, "copyright.html"): "许可与授权",
    }
    missing = [f"{label}（{p}）" for p, label in need.items()
               if not os.path.exists(p)]
    if missing:
        return Check("policy-pages", "上架说明页", BLOCK, FAIL,
                     "缺：" + "、".join(missing)
                     + "（发布站为独立仓库 dazangjing/yuezang-site，"
                       "默认检出於 ../yuezang-site，可用 SUTRA_SITE_DIR 覆写）",
                     "Google Play 与 App Store 均要求隐私政策 URL")
    return Check("policy-pages", "上架说明页", BLOCK, PASS, "隐私政策与许可授权两页俱在")


def check_disclaimer(root: str) -> Check:
    """应用内须有免责声明（不构成宗教活动指导／不提供算命占卜等）。"""
    text = _read(os.path.join(root, "packages", "sutra-shared", "src", "config", "info.ts"))
    keys = ["不构成宗教活动", "算命", "免责"]
    hit = [k for k in keys if k in text]
    if not hit:
        return Check("disclaimer", "应用内免责声明", BLOCK, FAIL,
                     "共享层 info.ts 中未见免责声明关键语（不构成宗教活动／算命／免责）—— "
                     "上架前须于「关于」页与导出页脚明示")
    return Check("disclaimer", "应用内免责声明", BLOCK, PASS, "已含：" + "、".join(hit))


def unmet_external_gates(root: str, targets: list[pf.Platform],
                         scope: str = "all") -> dict[str, list[pf.Gate]]:
    """取各目标平台**尚未具备**之外部资质（逐平台计，不全局阻断）。

    资质编号登记于 `docs/publish-gates.json`；未登记者视同未取得。
    缺某平台之资质者，该平台本轮**不予上架**，而不阻断其他平台。
    """
    path = pf.gates_state_path(root)
    state = {}
    if os.path.exists(path):
        try:
            state = json.loads(_read(path))
        except json.JSONDecodeError:
            state = {}
    out: dict[str, list[pf.Gate]] = {}
    for p in targets:
        miss = []
        for g in p.gates_for(scope):
            if not g.required or not g.external:
                continue
            got = state.get(g.key)
            if isinstance(got, dict):
                got = got.get("number") or got.get("id")
            if not got:
                miss.append(g)
        if miss:
            out[p.id] = miss
    return out


#: 许可档须含之关键语（缺则视为不合规）
LICENSE_KEYWORDS = (
    "MIT License",
    "阅藏编委会",
    "CC BY-NC-SA 4.0",
    "非营利",
    "Markdown",       # 须声明「阅藏经之 Markdown 格式」之许可
    "Apache",         # 双许可之另一半
)


def check_license_files(root: str) -> Check:
    """许可档须**齐备且合规** —— 代码许可与语料许可皆须明列。

    CBETA 再传播之规范要求「须於成品附上本说明及版本信息」，
    故语料目录内之 `LICENSE`（简体版、繁体版各一）为成品之必备；
    应用内与发布站亦须载「阅藏经」之自身版权说明。
    """
    problems = []
    checked = []

    # 一、根 LICENSE（代码与 Markdown 格式：双许可 MIT 或 Apache-2.0）
    root_license = os.path.join(root, "LICENSE")
    text = _read(root_license)
    if not text:
        problems.append("根 LICENSE 缺失")
    else:
        if "MIT License" not in text:
            problems.append("根 LICENSE 未载 MIT License")
        if "Apache" not in text:
            problems.append("根 LICENSE 未载 Apache License 2.0（双许可之另一半）")
        if "阅藏编委会" not in text:
            problems.append("根 LICENSE 未载著作权人「阅藏编委会」")
        if "Markdown" not in text:
            problems.append("根 LICENSE 未声明「阅藏经之 Markdown 格式」之许可")
        if "CC BY-NC-SA" not in text:
            problems.append("根 LICENSE 未声明语料不适用本许可（缺 CC BY-NC-SA 之指引）")
        checked.append("LICENSE")

    # 一之二、Apache-2.0 全文档
    apache = os.path.join(root, "LICENSE-APACHE")
    if not os.path.exists(apache):
        problems.append("根 LICENSE-APACHE 缺失（双许可之 Apache-2.0 一半）")
    else:
        atext = _read(apache)
        if "Apache License" not in atext or "Version 2.0" not in atext:
            problems.append("LICENSE-APACHE 非 Apache License 2.0 全文")
        else:
            checked.append("LICENSE-APACHE")

    # 二、语料目录之 LICENSE（成品所附之说明）—— 语料未构建则略过
    for rel, label in (("sutra_md_zh/LICENSE", "简体阅读版"),
                       ("sutra_md_tw/LICENSE", "繁体阅读版")):
        path = os.path.join(root, rel)
        if not os.path.exists(path):
            if os.path.isdir(os.path.dirname(path)):
                problems.append(f"{label}语料目录缺 LICENSE（{rel}）")
            continue
        body = _read(path)
        miss = [k for k in LICENSE_KEYWORDS if k not in body]
        if miss:
            problems.append(f"{label}语料 LICENSE 缺：" + "、".join(miss))
        checked.append(rel)

    # 三、应用内与发布站须载「阅藏经」之版权说明
    info = _read(os.path.join(root, "packages", "sutra-shared", "src", "config", "info.ts"))
    if "阅藏经之版权说明" not in info:
        problems.append("应用内「关于」页缺「阅藏经之版权说明」一节"
                        "（packages/sutra-shared/src/config/info.ts）")
    else:
        checked.append("应用内关于页")
    site = _read(os.path.join(pf.site_dir(root), "copyright.html"))
    if "阅藏经（软件）之版权说明" not in site:
        problems.append("发布站「许可与授权」页缺「阅藏经（软件）之版权说明」一节")
    else:
        checked.append("发布站许可页")

    if problems:
        return Check("license-files", "许可档齐备合规", BLOCK, FAIL,
                     "；".join(problems),
                     "https://www.cbeta.org/copyright")
    return Check("license-files", "许可档齐备合规", BLOCK, PASS,
                 "已核：" + "、".join(checked))


def check_material_gates(root: str, targets: list[pf.Platform]) -> Check:
    """**管线内材料**类闸门（内容分级、数据安全表、版权声明、隐私政策）须备齐。

    此等不需外部审批 —— 由本管线产出；校验其原料（站点说明页、上架文案档）
    是否在位。
    """
    need = {
        "上架文案档（内容分级／数据安全／审核备注）":
            os.path.join(os.path.dirname(__file__), "data", "listing.zh-CN.json"),
        "隐私政策页": os.path.join(pf.site_dir(root), "privacy.html"),
        "许可与授权页": os.path.join(pf.site_dir(root), "copyright.html"),
    }
    missing = [f"{label}（{os.path.relpath(p, root)}）" for label, p in need.items()
               if not os.path.exists(p)]
    if missing:
        return Check("material-gates", "管线内材料", BLOCK, FAIL,
                     "缺：" + "、".join(missing))
    return Check("material-gates", "管线内材料", BLOCK, PASS,
                 "上架文案档、隐私政策页与许可授权页俱在")


def check_privacy_url(root: str, targets: list[pf.Platform]) -> Check:
    """隐私政策之**公开 URL 须可达** —— 商店审核机须能匿名取到。

    ⚠ **只作警示，不阻断** —— 网络偶有不稳，且 CI 与本机之可达性未必同。
    然此检查曾救一坑：发布站之 EdgeOne 预览域（`*.edgeone.run`）
    恒返 **401**（Pages 部署未开放公网），若将其写入上架文案之
    `privacy_policy_url`，商店即以「政策页取不到」而拒 —— 故须核。
    """
    data = os.path.join(os.path.dirname(__file__), "data", "listing.zh-CN.json")
    url = ""
    try:
        with open(data, encoding="utf-8") as fh:
            url = json.load(fh).get("privacy_policy_url", "") or ""
    except (OSError, ValueError):
        pass
    if not url:
        return Check("privacy-url", "隐私政策 URL", WARN, FAIL,
                     "上架文案档未载 `privacy_policy_url` —— 商店须此以供审核取用")
    try:
        import urllib.request

        req = urllib.request.Request(url, headers={"User-Agent": "sutra-preflight/1.0"})
        with urllib.request.urlopen(req, timeout=20) as resp:
            code = resp.status
    except Exception as exc:  # 网络异常皆归此
        return Check("privacy-url", "隐私政策 URL", WARN, FAIL,
                     f"取不到 {url} —— {type(exc).__name__}；商店审核机亦可能取不到，"
                     f"请以可公开访问之 URL 替代（发布站正式域为 https://www.yuezangjing.com/）")
    if code != 200:
        return Check("privacy-url", "隐私政策 URL", WARN, FAIL,
                     f"{url} 返回 HTTP {code}（须 200 且匿名可达）")
    return Check("privacy-url", "隐私政策 URL", INFO, PASS,
                 f"{url} 可达（HTTP 200）")


def check_publisher(root: str, targets: list[pf.Platform]) -> Check:
    """**发布方主体档案**须齐备 —— 各商店之开发者申报皆依此。

    缺法定名称／地址／电话／邮箱者，商店后台无从填写，故阻断；
    主体类型为个人者，大陆区之应用商店**不可**（宗教许可须法人／非法人
    主体，个人不得申请），故于提示中明之。
    """
    path = pf.publisher_path(root)
    if not os.path.exists(path):
        return Check("publisher", "发布方档案", BLOCK, FAIL,
                     f"缺：{os.path.relpath(path, root)}（各商店之开发者申报所依）")
    try:
        with open(path, encoding="utf-8") as fh:
            d = json.load(fh)
    except (OSError, json.JSONDecodeError) as exc:
        return Check("publisher", "发布方档案", BLOCK, FAIL, f"不可读：{exc}")

    need = {
        "开发者名称": "displayName",
        "法定名称": "legalName",
        "主体类型": "entityType",
        "法定地址": "legalAddress",
        "联系电话": "phone",
        "电子邮箱": "email",
    }
    missing = [f"{label}（{key}）" for label, key in need.items()
               if not str(d.get(key) or "").strip()]
    if missing:
        return Check("publisher", "发布方档案", BLOCK, FAIL,
                     "缺：" + "、".join(missing))

    entity = str(d.get("entityType"))
    if entity == "organization" and not str(d.get("duns") or "").strip():
        return Check("publisher", "发布方档案", BLOCK, FAIL,
                     "主体类型为企业／组织，须填邓白氏编码（duns）—— "
                     "Google Play 与 App Store 之组织账号皆强制要求")

    detail = f"{d['legalName']}（{d['entityType']}）"
    note = ""
    if entity == "individual":
        cn = [p.name for p in targets if p.region == "cn"]
        if cn:
            note = ("；⚠ 本主体为个人（个人不得申请《互联网宗教信息服务许可证》，"
                    "大陆区之 " + "、".join(cn) + " 本轮不可发）")
    return Check("publisher", "发布方档案", BLOCK, PASS, detail + note)


def check_shell_scripts(root: str) -> Check:
    """**Shell 脚本之变量引用**须无「并入非 ASCII 字符」之隐患。

    bash 在 UTF-8 locale 下，会把变量引用紧接之非 ASCII 字符
    （全角括号、全角逗号等）**并入变量名**，致 `$code）` 被解为
    变量 `code）`，报「unbound variable」—— 此坑已踩三处
    （`fdroid/build.sh`、`fdroid/publish-snapshot.sh`、
    `release-desktop.sh`、`keys/desktop/导入证书.sh`）。

    故一律写 `${var}`。本项以 `sutra_lib_tool/scripts/check-shell-var.py`
    检之（**单一真源**，勿于他处另写一份）。
    """
    script = os.path.join(root, "sutra_lib_tool", "scripts", "check-shell-var.py")
    if not os.path.exists(script):
        return Check("shell-vars", "Shell 脚本变量引用", BLOCK, FAIL,
                     f"缺检查脚本：{os.path.relpath(script, root)}")
    import subprocess

    proc = subprocess.run(
        [sys.executable, script, root],
        capture_output=True, text=True,
    )
    if proc.returncode != 0:
        detail = (proc.stdout or proc.stderr).strip().splitlines()
        return Check("shell-vars", "Shell 脚本变量引用", BLOCK, FAIL,
                     "有隐患（bash 会把非 ASCII 字符并入变量名）："
                     + "；".join(detail[:4]))
    return Check("shell-vars", "Shell 脚本变量引用", BLOCK, PASS,
                 "全仓 shell 脚本皆无「变量名并入非 ASCII 字符」之隐患")


def check_fdroid_materials(root: str) -> Check:
    """**F-Droid 收录材料**须齐备 —— 提交之合并请求缺一件即被打回。

    所需者：
      · `f-droid/metadata/com.yuezangjing.read.yml` —— 元数据；
      · `f-droid/build.sh` —— 构建机所执行之脚本；
      · `fastlane/metadata/android/{en-US,zh-CN}/` —— 上游 metadata
        （F-Droid 自源码仓库读取之；含 icon 与手机截图）；
      · 英文之 `short_description` 须 ≤ 80 字符且无尾点
        （Fastlane 之规范，F-Droid 亦循之）。

    ⚠ **语料快照之 SHA-256 尚未填实者，本项仍过** —— 只提醒，
    不阻断（快照尚未发布，故其哈希无处可填）。
    """
    base = os.path.join(root, "f-droid")
    need = {
        "F-Droid 元数据": os.path.join(base, "metadata", "com.yuezangjing.read.yml"),
        "F-Droid 构建脚本": os.path.join(base, "build.sh"),
        "上游 metadata（en-US）": os.path.join(
            root, "fastlane", "metadata", "android", "en-US", "short_description.txt"),
        "上游 metadata（zh-CN）": os.path.join(
            root, "fastlane", "metadata", "android", "zh-CN", "short_description.txt"),
        "应用图标（en-US）": os.path.join(
            root, "fastlane", "metadata", "android", "en-US", "images", "icon.png"),
    }
    missing = [f"{label}（{os.path.relpath(p, root)}）" for label, p in need.items()
               if not os.path.exists(p)]
    if missing:
        return Check("fdroid-materials", "F-Droid 收录材料", BLOCK, FAIL,
                     "缺：" + "、".join(missing))

    # 英文短描述之规范：≤ 80 字符、无尾点
    with open(need["上游 metadata（en-US）"], encoding="utf-8") as fh:
        short = fh.read().strip()
    if len(short) > 80 or short.endswith("."):
        return Check("fdroid-materials", "F-Droid 收录材料", BLOCK, FAIL,
                     f"英文 short_description 违 Fastlane 之规范"
                     f"（长度 {len(short)}，须 ≤ 80；尾点：{short.endswith('.')}）")

    # 手机截图（至少一张）
    shots = os.path.join(root, "fastlane", "metadata", "android", "en-US",
                         "images", "phoneScreenshots")
    n = len([f for f in os.listdir(shots) if f.endswith(".png")]) if os.path.isdir(shots) else 0
    if n < 1:
        return Check("fdroid-materials", "F-Droid 收录材料", BLOCK, FAIL,
                     "缺手机截图（fastlane/.../images/phoneScreenshots/）")

    # 快照之哈希是否已填实（占位者提醒）
    detail = f"元数据、构建脚本、上游 metadata（含图标与 {n} 张截图）俱在"
    yml = need["F-Droid 元数据"]
    with open(yml, encoding="utf-8") as fh:
        text = fh.read()
    if "SUTRA_FDROID_CORPUS_SHA256=0000" in text or "commit: 0000" in text:
        detail += "；⚠ 语料快照之 SHA-256 与 commit 哈希尚为占位 —— 提交前须填实"
    return Check("fdroid-materials", "F-Droid 收录材料", BLOCK, PASS, detail)


def check_secret_permissions(root: str) -> Check:
    """**私钥类材料不得为世界可读**（`keys/` 之下）。

    ⚠ **为何须此** —— `keys/` 虽在 `.gitignore` 之内（不入库），
    然**同机之任何账号皆可读其文件**。实测（2026-12-11）之权限：
    `keys/github-release-token.txt`（发布语料快照专用，权限
    Contents: Read and write）与 `keys/yuezang_android.jks`（安卓上架签名库）
    皆为 `-rw-r--r--`（世界可读），而其余私钥皆 `-rw-------`。
    一旦机器被他人登录或备份外泄，即可发 Release／伪造上架签名
    （换钥则须在各商店另建条目，代价甚大）。

    故断言：私钥、密钥库、令牌之权限不得含「他人可读」之位。

    仅查权限，**不读其内容**。
    """
    base = os.path.join(root, "keys")
    if not os.path.isdir(base):
        return Check("secret-permissions", "密钥文件权限", BLOCK, SKIP, "无 keys/ 目录")

    # 私钥类之文件名特征（令牌／密钥库／私钥／证书包）
    patterns = (".p12", ".jks", ".keystore", ".key", "-token.txt", ".p8", ".pem")
    # CSR 乃公开材料（可分发之证书签名请求），故不列
    bad: list[str] = []
    checked = 0
    for dirpath, _dirnames, filenames in os.walk(base):
        for name in filenames:
            if not any(name.endswith(p) or p in name for p in patterns):
                continue
            path = os.path.join(dirpath, name)
            if os.path.islink(path) or not os.path.isfile(path):
                continue
            checked += 1
            try:
                mode = os.stat(path).st_mode & 0o777
            except OSError:
                continue
            if mode & 0o044:
                rel = os.path.relpath(path, root)
                bad.append(f"{rel}（{mode:03o}）")
    if bad:
        return Check(
            "secret-permissions", "密钥文件权限", BLOCK, FAIL,
            "私钥类材料为他人可读，请 `chmod 600`：" + "、".join(bad),
        )
    return Check("secret-permissions", "密钥文件权限", BLOCK, PASS,
                 f"{checked} 件私钥类材料皆仅本人可读")


# ── 总汇 ────────────────────────────────────────────────────────────────────

def run(root: str, version: str, targets: list[pf.Platform],
        scope: str = "all") -> tuple[list[Check], dict[str, list[pf.Gate]]]:
    """执行全部校验。

    Returns:
        `(校验结果列表, 各平台未具备之外部资质)` —— 后者供分发环节
        逐平台判定「不予上架」，而非全局阻断。
    """
    checks = [
        check_version(root, version),
        check_worktree(root),
        check_artifacts(root, version, targets),
        check_android_signature(root, version),
        check_ohos_signature(root, version),
        check_corpus_license(root),
        check_license_statements(root),
        check_license_files(root),
        check_policy_pages(root),
        check_disclaimer(root),
        check_material_gates(root, targets),
        check_privacy_url(root, targets),
        check_publisher(root, targets),
        check_fdroid_materials(root),
        check_shell_scripts(root),
        check_secret_permissions(root),
    ]
    return checks, unmet_external_gates(root, targets, scope)


def summarize(checks: list[Check]) -> str:
    """校验结果之文字小结。"""
    bad = [c for c in checks if c.blocking]
    warns = [c for c in checks if c.level == WARN and c.status == FAIL]
    lines = []
    for c in checks:
        flag = "" if c.ok else ("  ← 阻断" if c.level == BLOCK else "  ← 警示")
        lines.append(f"  {c.icon()} {c.title}：{c.detail}{flag}")
    head = f"校验 {len(checks)} 项 —— 阻断 {len(bad)} 项，警示 {len(warns)} 项"
    return head + "\n" + "\n".join(lines)
