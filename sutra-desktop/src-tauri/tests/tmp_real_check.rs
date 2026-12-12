//! 临时：真实索引之实测（跑毕即删）。
use std::time::Instant;
use yuezangjing_desktop_lib::corpus::{search, snippet, Corpus, LANG_ZH};

fn rss_kb() -> u64 {
    let pid = std::process::id();
    let out = std::process::Command::new("ps").args(["-o", "rss=", "-p", &pid.to_string()]).output().unwrap();
    String::from_utf8_lossy(&out.stdout).trim().parse().unwrap_or(0)
}

#[test]
fn real() {
    let root = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources/corpus");
    let base = rss_kb();
    println!("装载前 RSS = {base} KB");
    let t = Instant::now();
    let corpus = Corpus::load(root).expect("装载语料失败");
    let ms = t.elapsed().as_millis();
    let after = rss_kb();
    println!("Corpus::load（含 96.7MB 索引之惰性解析）：{ms} ms，RSS {after} KB（增 {} KB）", after - base);
    println!("索引词条数 = {}", corpus.index.term_count());

    // 检索之实测
    for q in ["般若", "金刚般若波罗蜜经", "T0235", "须菩提", "oṃ", "𫄨", "nāmo"] {
        let t = Instant::now();
        let r = search(&corpus, q, 10).expect("检索失败");
        let ms = t.elapsed().as_millis();
        let top = r.hits.first().map(|h| format!("{}（{} 分）", h.title, h.score)).unwrap_or("—".into());
        println!("检索「{q}」：{ms} ms，命中 {} 篇，首位 {top}", r.total);
    }

    // 摘录之实测（长篇）
    let t = Instant::now();
    let s = snippet(&corpus, "t0235", "须菩提", 40);
    println!("摘录（t0235）：{} ms，长 {} 字", t.elapsed().as_millis(), s.chars().count());
    println!("摘录首 120 字：{}", &s.chars().take(120).collect::<String>());

    // 抽样 40 词，输出其倒排（供 JS 侧对照）
    let mut out = String::new();
    for i in (0..corpus.index.term_count()).step_by(corpus.index.term_count() / 40) {
        if let Some(term) = corpus.index.term(i) {
            if let Some(ids) = corpus.index.get(term) {
                out.push_str(&format!("TERM\t{}\t{}\n", term, ids.iter().map(|x| x.to_string()).collect::<Vec<_>>().join(",")));
            }
        }
    }
    std::fs::write("/tmp/rust_real_terms.tsv", out).unwrap();
    println!("已写出 40 词之倒排至 /tmp/rust_real_terms.tsv");
    let _ = corpus.doc_head("t0235", LANG_ZH);
}
