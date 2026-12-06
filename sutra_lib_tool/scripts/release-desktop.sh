#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'USAGE'
用法：
  bash sutra_lib_tool/scripts/release-desktop.sh <release-tag> [选项]

选项：
  --windows-only <macos-run-id>  复用已成功 macOS 构建中的安装包，仅重跑 Windows
  --dry-run                      执行全部前置校验，但不触发工作流
  -h, --help                     显示本说明

脚本只触发 GitHub Actions；构建、上传安装包、发布 Release 与部署 Pages
仍由仓库工作流执行。脚本不会创建／移动标签，也不会直接发布 Release。
USAGE
}

release_tag=""
build_macos=true
macos_run_id=""
dry_run=false

while (($#)); do
  case "$1" in
    --windows-only)
      [[ $# -ge 2 ]] || { echo "缺少 --windows-only 的 macOS workflow run ID" >&2; exit 2; }
      build_macos=false
      macos_run_id="$2"
      shift 2
      ;;
    --dry-run)
      dry_run=true
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    -*)
      echo "未知选项：$1" >&2
      usage >&2
      exit 2
      ;;
    *)
      if [[ -n "$release_tag" ]]; then
        echo "只能指定一个 release tag" >&2
        usage >&2
        exit 2
      fi
      release_tag="$1"
      shift
      ;;
  esac
done

if [[ -z "$release_tag" ]]; then
  usage >&2
  exit 2
fi

if [[ "$release_tag" =~ ^v([0-9]+)\.([0-9]+)$ ]]; then
  release_version="${BASH_REMATCH[1]}.${BASH_REMATCH[2]}.0"
elif [[ "$release_tag" =~ ^v([0-9]+\.[0-9]+\.[0-9]+)$ ]]; then
  release_version="${BASH_REMATCH[1]}"
else
  echo "Release tag 须为 v主.次 或 v主.次.修订：$release_tag" >&2
  exit 2
fi

if [[ "$build_macos" == false && ! "$macos_run_id" =~ ^[0-9]+$ ]]; then
  echo "--windows-only 需要有效的 macOS workflow run ID" >&2
  exit 2
fi

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
repo_root="$(git -C "$script_dir/../.." rev-parse --show-toplevel)"
cd "$repo_root"

command -v gh >/dev/null || { echo "需要安装 GitHub CLI（gh）" >&2; exit 1; }
command -v node >/dev/null || { echo "需要安装 Node.js" >&2; exit 1; }
gh auth status --hostname github.com

repository="$(gh repo view --json nameWithOwner --jq .nameWithOwner)"
branch="$(git branch --show-current)"
if [[ "$branch" != main ]]; then
  echo "请切换到 main 分支后再发起发布（当前：${branch}）" >&2
  exit 1
fi

local_main="$(git rev-parse HEAD)"
remote_main="$(gh api "repos/$repository/commits/main" --jq .sha)"
if [[ -z "$remote_main" || "$local_main" != "$remote_main" ]]; then
  echo "本地 HEAD 尚未与 GitHub main 对齐；请先审阅并推送预期提交" >&2
  exit 1
fi

configured_version="$(node -p "require('./sutra-desktop/src-tauri/tauri.conf.json').version")"
if [[ "$configured_version" != "$release_version" ]]; then
  echo "标签 $release_tag 对应版本 ${release_version}，但 Tauri 配置版本为 $configured_version" >&2
  exit 1
fi

gh api "repos/$repository/git/ref/tags/$release_tag" >/dev/null

release_json="$(gh release view "$release_tag" --repo "$repository" --json tagName,isDraft)"
node -e '
  const release = JSON.parse(process.argv[1]);
  if (release.tagName !== process.argv[2] || !release.isDraft) {
    throw new Error(`目标 Release 必须是指向 ${process.argv[2]} 的草稿`);
  }
' "$release_json" "$release_tag"

corpus_tag="corpus-v$release_version"
corpus_json="$(gh release view "$corpus_tag" --repo "$repository" --json tagName,assets)"
node -e '
  const release = JSON.parse(process.argv[1]);
  const tag = process.argv[2];
  if (release.tagName !== tag) throw new Error(`语料 Release 标签不匹配：${tag}`);
  const names = new Set((release.assets || []).map((asset) => asset.name));
  const prefix = `sutra-${tag}.part-`;
  const parts = [...names].filter((name) => name.startsWith(prefix)).sort();
  if (!parts.length || !names.has(`sutra-${tag}.sha256`)) {
    throw new Error(`语料 Release 缺少分片或 SHA-256 校验文件：${tag}`);
  }
  for (let index = 0; index < parts.length; index += 1) {
    const suffix = String.fromCharCode(97 + Math.floor(index / 26), 97 + (index % 26));
    if (parts[index] !== `${prefix}${suffix}`) {
      throw new Error(`语料分片不连续；缺少 ${prefix}${suffix}`);
    }
  }
' "$corpus_json" "$corpus_tag"

if [[ "$build_macos" == false ]]; then
  run_json="$(gh run view "$macos_run_id" --repo "$repository" --json jobs)"
  node -e '
    const run = JSON.parse(process.argv[1]);
    const macosJob = (run.jobs || []).find((job) => job.name === "Build macOS installer");
    if (!macosJob || macosJob.status !== "completed" || macosJob.conclusion !== "success") {
      throw new Error("指定的 workflow run 中 macOS 构建未成功完成");
    }
  ' "$run_json"
  artifact_count="$(gh api "repos/$repository/actions/runs/$macos_run_id/artifacts" \
    --jq '[.artifacts[] | select(.name == "sutra-macos-installer" and .expired == false)] | length')"
  if [[ "$artifact_count" -lt 1 ]]; then
    echo "指定的 workflow run 没有可复用的 sutra-macos-installer artifact" >&2
    exit 1
  fi
fi

echo "前置校验通过：${release_tag}（阅藏 ${release_version}），语料源 ${corpus_tag}"
if [[ "$dry_run" == true ]]; then
  echo "Dry run：未触发 GitHub Actions。"
  exit 0
fi

gh workflow run release-app.yml \
  --repo "$repository" \
  --ref main \
  -f "release_tag=$release_tag" \
  -f "build_macos=$build_macos" \
  -f "macos_run_id=$macos_run_id"
echo "已触发桌面端发布工作流；完成后该工作流会发布 Release 并触发 Pages 部署。"
