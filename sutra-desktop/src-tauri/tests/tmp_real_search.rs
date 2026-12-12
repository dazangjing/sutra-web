//! 临时：真实语料之检索结果导出（供 JS 侧对照，跑毕即删）。
use yuezangjing_desktop_lib::corpus::{search, Corpus};

#[test]
fn dump() {
    let root = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources/corpus");
    let corpus = Corpus::load(root).expect("装载语料失败");
    let mut out = String::new();
    for q in ["般若", "金刚般若波罗蜜经", "T0235", "须菩提", "oṃ", "𫄨", "禅", "地藏"] {
        let r = search(&corpus, q, 50).expect("检索失败");
        // 分数同者以 id 序排（免 HashMap 迭代序之随机致并列次序相左）
        let mut v: Vec<(u32, f64)> = r.hits.iter().map(|h| {
            let id = corpus.manifest.docs.iter().position(|d| d.id == h.id).unwrap() as u32;
            (id, h.score)
        }).collect();
        v.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap().then(a.0.cmp(&b.0)));
        out.push_str(&format!("QUERY\t{}\t{}\n", q, r.total));
        for (id, score) in v.iter().take(20) {
            out.push_str(&format!("HIT\t{}\t{}\t{:.6}\n", q, id, score));
        }
    }
    let n = out.lines().count();
    std::fs::write("/tmp/rust_search.tsv", out).unwrap();
    println!("已写出 {n} 行");
}
