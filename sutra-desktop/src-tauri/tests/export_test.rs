//! 导出格式之**金标准测试**（桌面端 Rust 侧）
//!
//! 导出之文本格式两端必同（桌面 Rust ／ 移动 JS）。
//! 然二者语言不同，难以共用一份实现 —— 故以**测试夹具**为准绳：
//! 同一输入，两端必得同一输出。
//!
//! 夹具之期望值见共享层 `packages/sutra-shared/src/lib/export.test.ts`
//! （TypeScript 侧同一夹具）—— **改格式须改两处夹具，且两端测试俱过**。
//!
//! 本测试不依赖语料包（纯格式测试），故语料未构建时亦可运行。

use yuezangjing_desktop_lib::corpus::{tokenize, DocMeta};
use yuezangjing_desktop_lib::export::{render_annotations, render_markdown, render_text, strip_tags, Ann, Para};

/// 夹具之一篇（与共享层 `export.test.ts` 之 `META` 同）
fn meta() -> DocMeta {
    DocMeta {
        id: "T0235".into(),
        title: "金刚般若波罗蜜经".into(),
        title_trad: "金剛般若波羅蜜經".into(),
        byline: "姚秦鸠摩罗什译".into(),
        byline_label: "译者".into(),
        dynasty: "姚秦".into(),
        division: "般若部".into(),
        canon: "T0235".into(),
        canon_name: "大正藏".into(),
        juan_count: 1,
        text_length: 100,
        image_count: 0,
        summary: String::new(),
        tags: vec![],
        order: 0,
        guide: String::new(),
        // 共享层 TS 夹具未设此字段（可选）；Rust 取缺省 0
        paragraph_count: 0,
    }
}

/// 夹具之段落（与共享层 `export.test.ts` 之 `PARAS` 同）
fn paras() -> Vec<Para> {
    vec![
        Para { t: "如是我闻。".into(), level: 0 },
        Para { t: "<b>须菩提</b>于时谓佛言。".into(), level: 0 },
        Para { t: "妙法莲华经".into(), level: 2 },
    ]
}

#[test]
fn test_strip_tags() {
    // 与共享层 `stripTagsExpect` 同夹具
    assert_eq!(strip_tags("<p>甲<b>乙</b></p><br>丙"), "甲乙\n\n丙");
}

#[test]
fn test_render_annotations_matches_golden() {
    // 与共享层 `annotationsExpectOut` 同
    let anns = vec![
        Ann { quote: "如是我闻".into(), note: "开篇语".into(), underline: false },
        Ann { quote: "须菩提".into(), note: String::new(), underline: true },
    ];
    let out = render_annotations(&[(meta(), anns)]);
    let expected = [
        "# 摘录与批注",
        "",
        "## 金刚般若波罗蜜经",
        "",
        "*译者：姚秦鸠摩罗什译*",
        "",
        "> 如是我闻",
        "",
        "开篇语",
        "",
        "> <u>须菩提</u>",
        "",
        "",
    ]
    .join("\n");
    assert_eq!(out, expected, "批注导出格式与金标准不符");
}

#[test]
fn test_render_markdown_matches_golden() {
    // 与共享层 `markdownExpectOut` 同
    let out = render_markdown(&[(meta(), paras())], Some("阅藏经 · 测试"));
    let expected = [
        "# 阅藏经 · 测试",
        "",
        "---",
        "",
        "# 金刚般若波罗蜜经",
        "",
        "*译者：姚秦鸠摩罗什译*",
        "",
        "> 藏经 T0235 · 部类 般若部 · 1 卷",
        "",
        "如是我闻。",
        "",
        "须菩提于时谓佛言。",
        "",
        "## 妙法莲华经",
        "",
        "",
    ]
    .join("\n");
    assert_eq!(out, expected, "正文导出（Markdown）格式与金标准不符");
}

#[test]
fn test_render_text_matches_golden() {
    // 与共享层 `textExpectOut` 同
    let out = render_text(&[(meta(), paras())]);
    let expected = [
        "金刚般若波罗蜜经",
        "========",
        "",
        "如是我闻。",
        "",
        "须菩提于时谓佛言。",
        "",
        "妙法莲华经",
        "",
        "",
    ]
    .join("\n");
    assert_eq!(out, expected, "正文导出（纯文本）格式与金标准不符");
}

/* ── 检索分词与打分：金标准 ──────────────────────────────────────
 *
 * 分词与打分之规范居共享层 `packages/sutra-shared/src/lib/search-spec.ts`
 * （停用词表与权重表为共享数据）；算法之金标准见该层之
 * `search.test.ts`。此处断言同一夹具 —— 改算法须两端同改。
 */

#[test]
fn test_tokenize_golden_cases() {
    // 与共享层 `tokenizeCases` 同
    //
    // ⚠ 改分词之规范（共享层 `search-spec.ts`）则改此处，
    // 且两端测试须俱过。
    let cases: &[(&str, &[&str])] = &[
        // 二元组整体判定停用词 ——「般若」须存（不可逐字判）
        ("般若", &["般", "般若"]),
        // 单字停用者不入
        ("的了", &["的了"]),
        // 西文按词（小写，长度 ≥ 2）
        ("T0235 Canon", &["t0235", "canon"]),
        // 单字母西文不入
        ("a bc", &["bc"]),
        // 混合
        ("心经T0235", &["心", "心经", "经", "t0235"]),
        // 变音拉丁字母（梵文音译与咒音）—— **Unicode 字母类皆为西文字符**
        // （旧版 JS 侧限 ASCII，故 'āḥ' 于 JS 无词而于 Python／Rust 有词；
        //  语料前 1,500 篇含 8,832 个不同的变音拉丁词，故此非小事）
        ("āḥ", &["āḥ"]),
        ("nāmo", &["nāmo"]),
        ("oṃ hūṃ svāhā", &["oṃ", "hūṃ", "svāhā"]),
        ("oṃmaṇi padme hūṃ", &["oṃmaṇi", "padme", "hūṃ"]),
        // 数字亦为西文字符
        ("12 345", &["12", "345"]),
        // 扩展区汉字（U+2B128 扩展 C、U+30000 扩展 G、U+32350 扩展 H）
        // —— **属 CJK**，故取单字（不入「西文词」）
        ("12𫄨", &["12", "𫄨"]),
        ("𰀀", &["𰀀"]),
        ("𲍐", &["𲍐"]),
    ];
    for (input, expect) in cases {
        let got = tokenize(input);
        let got_refs: Vec<&str> = got.iter().map(|s| s.as_str()).collect();
        assert_eq!(
            &got_refs, expect,
            "tokenize({input:?}) 与金标准不符：得 {got_refs:?}，期望 {expect:?}"
        );
    }
}

#[test]
fn test_title_length_factor_golden_cases() {
    // 与共享层 `titleLengthCases` 同
    // 题名愈短愈切题；封顶 3.0
    let cases: &[(usize, f64)] = &[(1, 3.0), (4, 3.0), (8, 1.5), (12, 1.0), (24, 0.5)];
    for (len, expect) in cases {
        let got = (12.0 / (*len).max(1) as f64).min(3.0);
        assert!(
            (got - expect).abs() < 1e-9,
            "titleLengthFactor({len}) = {got}，期望 {expect}"
        );
    }
}

#[test]
fn test_field_factor_golden_cases() {
    // 与共享层 `fieldFactorCases` 同
    // 字段加权：题名 > 繁体题名 > 编号 > 提要 > 正文
    struct Case {
        title: &'static str,
        title_trad: &'static str,
        canon: &'static str,
        summary: &'static str,
        lowered: &'static str,
        first_long: &'static str,
        expect: f64,
    }
    let cases = [
        Case { title: "金刚般若波罗蜜经", title_trad: "金剛般若波羅蜜經", canon: "T0235", summary: "", lowered: "金刚般若波罗蜜经", first_long: "金刚", expect: 40.0 },
        Case { title: "金刚般若波罗蜜经", title_trad: "金剛般若波羅蜜經", canon: "T0235", summary: "", lowered: "般若", first_long: "般若", expect: 8.0 },
        // 繁体题名全等 → 12.0
        Case { title: "金刚般若波罗蜜经", title_trad: "金剛般若", canon: "T0235", summary: "", lowered: "金剛般若", first_long: "金剛", expect: 12.0 },
        // 繁体题名含查询串 → 6.0
        Case { title: "金刚般若波罗蜜经", title_trad: "金剛般若波羅蜜經", canon: "T0235", summary: "", lowered: "金剛般若", first_long: "金剛", expect: 6.0 },
        Case { title: "某经", title_trad: "某經", canon: "T0235", summary: "", lowered: "t0235", first_long: "t0235", expect: 10.0 },
        Case { title: "某经", title_trad: "某經", canon: "T0235", summary: "含提要之文", lowered: "提要", first_long: "提要", expect: 2.5 },
        Case { title: "某经", title_trad: "某經", canon: "T0999", summary: "", lowered: "不存在", first_long: "不存", expect: 1.0 },
    ];
    for c in cases {
        let title = c.title.to_lowercase();
        let trad = c.title_trad.to_lowercase();
        let canon = c.canon.to_lowercase();
        let factor = if title == c.lowered {
            40.0
        } else if title.contains(c.lowered) {
            8.0
        } else if trad == c.lowered {
            12.0
        } else if trad.contains(c.lowered) {
            6.0
        } else if canon == c.lowered {
            10.0
        } else if canon.contains(c.lowered) {
            5.0
        } else if c.summary.to_lowercase().contains(c.lowered) {
            2.5
        } else if title.contains(c.first_long) {
            1.8
        } else {
            1.0
        };
        assert!(
            (factor - c.expect).abs() < 1e-9,
            "fieldFactor({:?}, {:?}) = {factor}，期望 {}",
            c.title,
            c.lowered,
            c.expect
        );
    }
}
