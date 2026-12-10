//! 语料可读性之集成测试（**打包之关卡**，勿绕）。
//!
//! 以真实语料包为输入，验证**正文读得出**：
//!   * 篇首档（`head.json`）可读；
//!   * 正文之块可读，且**非空**。
//!
//! **验两份语料包**（存在者皆验）—— 二者之**分块档式不同**：
//!   * `sutra-desktop/src-tauri/resources/corpus` —— **按块分档**
//!     （每块一档 `<n>.json`；桌面端本地语料包）；
//!   * `sutra-app/public/corpus` —— **归组**（每 20 块并作一档 `g<k>.json`；
//!     移动端语料包，因 APK／HAP 为 zip 容器，条目上限 65535）。
//!
//! **为何须验后者**：CI 之桌面端构建复用**移动端**语料快照，
//! 桌面端若读不得归组格式，则 Windows 包安装后「所有正文皆空」
//! （此坑已踩 2026-12-10，勿复）。此测即于打包前把关：
//! 包内语料读不出正文者，构包阶段即失败，毋待读者装后始知。
//!
//! 语料包不在时跳过（`cargo test` 不应因缺语料而失败）。

use std::path::PathBuf;

use yuezangjing_desktop_lib::corpus::{Corpus, LANG_ZH};

/// 语料包之候选根目录（存在者皆验）。
///
/// * `sutra-desktop/src-tauri/resources/corpus` —— **按块分档**式
///   （桌面端本地语料包，每块一档 `<n>.json`）；
/// * `sutra-app/public/corpus` —— **归组**式（移动端语料包，每 20 块
///   并作一档 `g<k>.json`）—— **CI 之桌面端构建复用者正是此包**
///   （`release-app.yml` 之「Stage desktop corpus」以之充桌面端
///   `resources/corpus`），故必验其可读。
fn corpus_roots() -> Vec<PathBuf> {
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let candidates = vec![
        manifest_dir.join("resources/corpus"),
        // 仓库根 = src-tauri 之上级之上级
        manifest_dir.join("../../sutra-app/public/corpus"),
    ];
    candidates
        .into_iter()
        .filter(|root| root.join("manifest.json").is_file())
        .collect()
}

/// 语料包须能读出正文：前若干篇之篇首档与首块皆可读，且首块非空。
fn assert_paragraphs_readable(root: &PathBuf) {
    eprintln!("验语料包：{}", root.display());
    let corpus = Corpus::load(root.clone()).expect("装载语料失败");

    let docs: Vec<_> = corpus.manifest.docs.iter().take(20).collect();
    assert!(!docs.is_empty(), "语料包之篇目为空");

    for meta in docs {
        let head = corpus
            .doc_head(&meta.id, LANG_ZH)
            .unwrap_or_else(|e| panic!("{}：篇目 {} 之篇首档不可读：{e}", root.display(), meta.id));
        assert!(
            head.chunks > 0,
            "{}：篇目 {} 之块数为零 —— 正文将全空",
            root.display(),
            meta.id
        );

        let chunk = corpus
            .doc_chunk(&meta.id, LANG_ZH, 0)
            .unwrap_or_else(|e| panic!("{}：篇目 {} 之首块不可读：{e}", root.display(), meta.id));
        assert!(
            !chunk.is_empty(),
            "{}：篇目 {} 之首块为空 —— 正文将全空",
            root.display(),
            meta.id
        );
    }
}

/// 语料包须能读出正文（前若干篇）。
#[test]
fn test_corpus_paragraphs_are_readable() {
    let roots = corpus_roots();
    if roots.is_empty() {
        eprintln!("语料包未构建，跳过");
        return;
    }
    for root in &roots {
        assert_paragraphs_readable(root);
    }
}

/// 短篇之**全部**块皆须可读（遍历至末块，验档式之别无碍）。
#[test]
fn test_corpus_all_chunks_are_readable() {
    let roots = corpus_roots();
    if roots.is_empty() {
        eprintln!("语料包未构建，跳过");
        return;
    }
    for root in &roots {
        let corpus = Corpus::load(root.clone()).expect("装载语料失败");

        // 取块数最少之若干篇（遍历成本可控）
        let mut short: Vec<_> = corpus
            .manifest
            .docs
            .iter()
            .filter(|d| d.paragraph_count > 0)
            .collect();
        short.sort_by_key(|d| d.paragraph_count);
        let picked: Vec<_> = short.into_iter().take(5).collect();
        assert!(!picked.is_empty(), "语料包之篇目为空");

        for meta in picked {
            let head = corpus.doc_head(&meta.id, LANG_ZH).expect("篇首档不可读");
            for i in 0..head.chunks {
                let chunk = corpus
                    .doc_chunk(&meta.id, LANG_ZH, i)
                    .unwrap_or_else(|e| panic!("{}：篇目 {} 之第 {i} 块不可读：{e}", root.display(), meta.id));
                assert!(
                    !chunk.is_empty(),
                    "{}：篇目 {} 之第 {i} 块为空",
                    root.display(),
                    meta.id
                );
            }
        }
    }
}
