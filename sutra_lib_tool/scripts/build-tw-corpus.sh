#!/usr/bin/env bash
#
# 生成繁体语料库（`sutra_md_tw/`）
#
# 繁体底本者，CBETA 整理本之原貌（逐字未改）也。简体版由繁体经
# 繁简转换（唯一對應才轉換）而来，故繁体版须自底本重建 —— 不能由
# 简体版反推。
#
# **流程**（各步皆用工具链自身之命令）：
#
#   1. `lib meta` / `lib meta-jsonl` —— 自统一 JSON 库抽取逐档著录
#      （前者单 JSON，供 `classify`；后者 JSONL，供 `md build` 抬头）
#   2. `lib classify`     —— 依规则表分类（部别轴 + 撰述轴）
#   3. `lib index`        —— 建各分类目录之索引与硬链接
#   4. `lib migrate`      —— 正文自源藏经目录迁入分类目录
#   5. `lib extract-txt`  —— 自 JSON 档案抽出纯文本（繁体底本）
#      **输出目录以 `--out` 指**（默认为 `<资料库根>/txt`）——
#      资料库（JSON）只读而输出须另置者（如今之繁体库重建）须指之。
#   6. `scripts/merge-tw-parts.py` —— 合并分卷为合并档
#   7. `scripts/build-tw-index.py` —— 生成 `index.json`
#   8. `scripts/reflow-tw-parts.py` —— 合并档之硬换行回流（段落化，
#      与简体版经 `lib reflow` 后之排版一致）
#   9. `md build --no-t2s`         —— 转结构化 Markdown 阅读版
#  10. `md assets --root <繁体根>` —— 繁体正文之图片改指
#      （此前繁体版全无图片 —— CBETA 原标记【图：…】未改指）
#
# 用法：
#   bash scripts/build-tw-corpus.sh
#
# 变数：
#   SUTRA_JSON   统一 JSON 资料库根（默认 ../sutra_json）
#   SUTRA_TW     繁体语料库根（默认 ../sutra_md_tw）

set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
repo="$(cd "$here/.." && pwd)"

JSON_ROOT="${SUTRA_JSON:-$repo/../sutra_json}"
TW_ROOT="${SUTRA_TW:-$repo/sutra_md_tw}"
ZH_INDEX="$repo/sutra_md_zh/sutra_md/index.json"

echo "═══ 繁体语料库生成 ═══"
echo "  统一 JSON 库：$JSON_ROOT"
echo "  繁体语料库：  $TW_ROOT"
echo

if [ ! -d "$JSON_ROOT" ]; then
  echo "✗ 未找到统一 JSON 资料库：$JSON_ROOT" >&2
  echo "  请先运行：python3 main.py convert" >&2
  exit 1
fi

if [ ! -f "$ZH_INDEX" ]; then
  echo "✗ 未找到简体版 index.json：$ZH_INDEX" >&2
  echo "  其为著录之准（部别归属与档号映射皆取自之）" >&2
  exit 1
fi

# ── 1–5：资料库建置 ──────────────────────────────────────────────
export SUTRA_LIB_ROOT="$JSON_ROOT"
cd "$here"

echo "── 1/5 逐档著录 ──"
python3 main.py lib meta --out "$TW_ROOT/sutra_meta.json"
python3 main.py lib meta-jsonl --out "$TW_ROOT/sutra_meta.jsonl"

echo "── 2/5 分类 ──"
python3 main.py lib classify \
  --meta "$TW_ROOT/sutra_meta.json" \
  --out "$JSON_ROOT/classified.json"

echo "── 3/5 建索引与硬链接 ──"
python3 main.py lib index

echo "── 4/5 正文归位 ──"
python3 main.py lib migrate

echo "── 5/5 抽出纯文本 ──"
# 输出于繁体库内之临时目录（`$TW_ROOT/_txt_raw`）——
# 资料库（JSON）之 `txt/` 或只读，故输出另置（`--out`），
# 合并（步骤 6）后再删。
TXT_RAW="$TW_ROOT/_txt_raw"
rm -rf "$TXT_RAW"
python3 main.py lib extract-txt --ext .txt --out "$TXT_RAW"

# ── 6–7：合并分卷与建索引 ────────────────────────────────────────
echo "── 合并分卷为合并档 ──"
python3 scripts/build-tw-index.py \
  --txt "$TXT_RAW" \
  --from-index "$ZH_INDEX" \
  --out "$TW_ROOT/sutra_txt/index.json"

python3 scripts/merge-tw-parts.py \
  --txt "$TXT_RAW" \
  --index "$TW_ROOT/sutra_txt/index.json" \
  --src-index "$ZH_INDEX" \
  --out "$TW_ROOT/sutra_txt"

# 合并已毕，原始分卷之抽取文本可弃
rm -rf "$TXT_RAW"

echo "── 合并档硬换行回流（段落化）──"
python3 scripts/reflow-tw-parts.py \
  --json "$JSON_ROOT" \
  --index "$TW_ROOT/sutra_txt/index.json" \
  --src-index "$ZH_INDEX" \
  --out "$TW_ROOT/sutra_txt"

# ── 9：转 Markdown ────────────────────────────────────────────────
echo "── 转结构化 Markdown ──"
SUTRA_MD_ROOT="$TW_ROOT" \
SUTRA_TXT_ROOT="$TW_ROOT/sutra_txt" \
python3 main.py md build --all --no-t2s --force --outdir "$TW_ROOT/sutra_md"

# 资源（配图、生僻字字形图）与简体版同源，故链接之
# 资源已迁至仓库根之 `sutra_assets/`
if [ ! -e "$TW_ROOT/assets" ]; then
  ln -sfn ../sutra_assets "$TW_ROOT/assets"
fi

# 繁体正文之图片改指 —— 繁体正文之 CBETA 原标记【图：…】
# 交此步改指为 Markdown 图片链接（路径与简体版同式：
# `../../assets/figures/<藏经码>/<文件名>`）。
# （繁体底本逐字未改，故图片标记仍存，与简体版同源可寻。）
# **注**：标记须先经步骤 5（抽取）与步骤 8（回流）留存 ——
# 回流曾尽弃之（`reflow.py` 之 `emit()` 不识 `figure` 节点），
# 见 `sutra_lib_tool/AGENTS.md` 缺陷 #14。
echo "── 繁体正文之图片改指 ──"
python3 main.py md assets --root "$TW_ROOT/sutra_md"

echo
echo "═══ 完成 ═══"
echo "  繁体语料库：$TW_ROOT"
echo "  篇数：$(find "$TW_ROOT/sutra_md" -name '*.md' | wc -l | tr -d ' ')"
echo "  体量：$(du -sh "$TW_ROOT" | cut -f1)"
