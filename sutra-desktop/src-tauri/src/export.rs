//! 导出格式之实现（桌面端 Rust 侧）
//!
//! 格式之**规范**居共享层 `packages/sutra-shared/src/lib/export.ts`
//! （两端共用之 TypeScript 实现），然 Rust 与 TS 语言不同，
//! 难以共用一份代码 —— 故以**金标准测试**为准绳：
//! 同一输入，两端必得同一输出。
//!
//! 夹具之期望值见共享层 `export.test.ts`；
//! 本侧之对应断言见 `tests/export_test.rs`。
//!
//! **改格式之程序**：改共享层之实现 → 改两端 → 改夹具 → 两端测试俱过。

use crate::corpus::DocMeta;

/// 一段正文（导出时所需之最少信息）
#[derive(Debug, Clone)]
pub struct Para {
    /// 段落文本（已转 HTML）
    pub t: String,
    /// 标题层级：0 = 正文，2–5 = 各级标题
    pub level: u8,
}

/// 剥除 HTML 记号，仅留文字。
///
/// 与共享层 `stripTags()` 同法（**逐字同**）：
///   * 遇标签：`br` → 换行；`p` 之结束 → 换行；其余 → 略；
///   * 标签外之文字留存；
///   * 最后还原实体。
///
/// 注：`</p><br>` 相邻时产生**两个**换行（两端同）——
/// 故夹具之期望值亦含此。改此须两端同改，且改夹具。
pub fn strip_tags(html: &str) -> String {
    let mut out = String::with_capacity(html.len());
    let mut rest = html;
    // 逐段扫：取标签名，判其语义
    while let Some(open) = rest.find('<') {
        out.push_str(&rest[..open]);
        let after = &rest[open..];
        let Some(close) = after.find('>') else {
            // 未闭合之「<」当作文字
            out.push_str(after);
            rest = "";
            break;
        };
        let tag = &after[1..close];
        let name: String = tag
            .trim_start_matches('/')
            .split(|c: char| c.is_whitespace() || c == '/')
            .next()
            .unwrap_or("")
            .to_ascii_lowercase();
        match name.as_str() {
            "br" => out.push('\n'),
            "p" => {
                // 段落之结束 → 换行
                if tag.starts_with('/') {
                    out.push('\n');
                }
            }
            _ => {}
        }
        rest = &after[close + 1..];
    }
    out.push_str(rest);
    out.replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
}

/// 正文导出为 Markdown。
///
/// 格式（与共享层 `renderMarkdown()` 逐字同）：
/// ```text
/// # <标题>
///
/// ---
///
/// # <篇名>
///
/// *题署：著者*
///
/// > 藏经 T0235 · 部类 般若部 · 1 卷
///
/// <正文段落>
/// ```text
pub fn render_markdown(docs: &[(DocMeta, Vec<Para>)], title: Option<&str>) -> String {
    let mut out = String::new();
    if let Some(t) = title {
        out.push_str(&format!("# {t}\n\n"));
    }
    for (meta, paragraphs) in docs {
        out.push_str(&format!("---\n\n# {}\n\n", meta.title));
        if !meta.byline.is_empty() {
            out.push_str(&format!("*{}：{}*\n\n", meta.byline_label, meta.byline));
        }
        let mut bits = Vec::new();
        if !meta.canon.is_empty() {
            bits.push(format!("藏经 {}", meta.canon));
        }
        if !meta.division.is_empty() {
            bits.push(format!("部类 {}", meta.division));
        }
        if meta.juan_count > 0 {
            bits.push(format!("{} 卷", meta.juan_count));
        }
        if !bits.is_empty() {
            out.push_str(&format!("> {}\n\n", bits.join(" · ")));
        }
        for para in paragraphs {
            let text = strip_tags(&para.t);
            if (2..=3).contains(&para.level) {
                out.push_str(&format!("{} {}\n\n", "#".repeat(para.level as usize), text));
            } else {
                out.push_str(&format!("{text}\n\n"));
            }
        }
    }
    out
}

/// 正文导出为纯文本。
///
/// 格式（与共享层 `renderText()` 逐字同）：
/// ```text
/// <篇名>
/// ======
///
/// <段落>
/// ```text
pub fn render_text(docs: &[(DocMeta, Vec<Para>)]) -> String {
    let mut out = String::new();
    for (meta, paragraphs) in docs {
        let title = &meta.title;
        out.push_str(title);
        out.push('\n');
        out.push_str(&"=".repeat(title.chars().count()));
        out.push_str("\n\n");
        for para in paragraphs {
            out.push_str(&strip_tags(&para.t));
            out.push_str("\n\n");
        }
    }
    out
}

/// 一条批注（导出时所需之最少信息）
#[derive(Debug, Clone)]
pub struct Ann {
    /// 选中之原文
    pub quote: String,
    /// 批注内容
    pub note: String,
    /// 是否为划线
    pub underline: bool,
}

/// 一条纠错（导出时所需之最少信息）
#[derive(Debug, Clone)]
pub struct Err {
    /// 被选中之原文
    pub quote: String,
    /// 纠错之言
    pub note: String,
}

/// 纠错导出为 Markdown。
///
/// 格式（与共享层 `renderErrata()` 逐字同）：
/// ```text
/// # 纠错
///
/// ## 篇名
///
/// *题署：著者*
///
/// > 引文
///
/// 纠错之言
/// ```
///
/// ⚠ **曩者无此通路** —— 共享层有 `renderErrata` 而无人调用，
/// 读者所指出之讹误遂无从带走（纠错乃读者反馈之正式通道）。
/// 今接线：格式归共享层，落盘两端各实现。
pub fn render_errata(docs: &[(DocMeta, Vec<Err>)]) -> String {
    let mut out = String::from("# 纠错\n\n");
    for (meta, list) in docs {
        if list.is_empty() {
            continue;
        }
        out.push_str(&format!("## {}\n\n", meta.title));
        if !meta.byline.is_empty() {
            out.push_str(&format!("*{}：{}*\n\n", meta.byline_label, meta.byline));
        }
        for e in list {
            out.push_str(&format!("> {}\n\n", e.quote));
            if !e.note.is_empty() {
                out.push_str(&format!("{}\n\n", e.note));
            }
        }
    }
    out
}

/// 批注导出为 Markdown。
///
/// 格式（与共享层 `renderAnnotations()` 逐字同 —— **含题署行**）：
/// ```text
/// # 摘录与批注
///
/// ## <篇名>
///
/// *题署：著者*
///
/// > 引文（划线者作 `> <u>引文</u>`）
///
/// 批注之言
/// ```text
pub fn render_annotations(docs: &[(DocMeta, Vec<Ann>)]) -> String {
    let mut out = String::from("# 摘录与批注\n\n");
    for (meta, list) in docs {
        if list.is_empty() {
            continue;
        }
        out.push_str(&format!("## {}\n\n", meta.title));
        if !meta.byline.is_empty() {
            out.push_str(&format!("*{}：{}*\n\n", meta.byline_label, meta.byline));
        }
        for ann in list {
            if ann.underline {
                out.push_str(&format!("> <u>{}</u>\n\n", ann.quote));
            } else {
                out.push_str(&format!("> {}\n\n", ann.quote));
            }
            if !ann.note.is_empty() {
                out.push_str(&format!("{}\n\n", ann.note));
            }
        }
    }
    out
}
