//! 倒排索引之**惰性解析**之测试（桌面端 Rust 侧）
//!
//! 索引 `index.bin` 巨大（实测 96,742,490 字节 / 2,142,783 词条），
//! 故读取端**不可**全量解析（每词建 `String` ＋ `Vec<u32>` ——
//! 即 214 万次 × 2 次分配，常驻数百 MB，且装载须数秒）。
//! 今改为**惰性**：装载时只扫描词典区（建紧凑目录表），
//! 检索时按词二分查找、再按需解码其倒排。
//!
//! **本测试以自造之小索引夹具验之**（`fixtures/index_small.bin`，
//! 由共享层 `scripts/binary_index.py` —— **写入端** —— 所生成，
//! 故其字节与真实之 `index.bin` 同式）：
//!
//!   1. **惰性解析与全量解析结果完全一致**（词条数、每词之倒排）；
//!   2. 魔数、版本、截断**三错皆报错**；
//!   3. 二分查找之依据（码点数降序、字节序）确与写入端之排序一致。
//!
//! 夹具亦供 JS 侧交叉验证（`search-index.ts` 之 `parseIndex`）——
//! 同一夹具，两端所得之词条数与倒排须完全一致。

use std::collections::HashMap;

use yuezangjing_desktop_lib::corpus::InvertedIndex;

/// 小索引夹具（写入端所生成，**勿手改** —— 改之须两端夹具同改）。
const FIXTURE: &[u8] = include_bytes!("fixtures/index_small.bin");

/// 夹具之**金标准**（词 → 篇目下标）。
///
/// 与写入端 `binary_index.py` 之 `read_binary_index` 所读出者同。
const GOLDEN: &[(&str, &[u32])] = &[
    // 码点数降序、码点数同则按码点序（UTF-8 字节序）升序
    ("般若波羅蜜多", &[1, 2, 3]), // 6 码点
    ("svāhā", &[0, 2, 4, 6]),    // 5 码点
    ("t0235", &[11]),            // 5 码点
    ("nāmo", &[2, 5, 900]),      // 4 码点
    ("般若波", &[1, 2]),          // 3 码点
    ("āḥ", &[3, 400]),           // 2 码点（变音拉丁）
    ("般若", &[0, 1, 2, 3, 4, 5, 6, 7]), // 2 码点
    ("心", &[10, 200]),                    // 1 码点（delta 190 → 二字节 varint）
    ("𫄨", &[7, 20000]),                   // 1 码点（扩展 C；delta 19993 → 三字节 varint）
];

/// **全量解析**（参考实现）—— 逐词建 `String` ＋ `Vec<u32>`。
///
/// 此即读取端**旧法**（全量解析）之实现 —— 惰性解析之结果须与之
/// **完全一致**。此处独立实现（不复用生产代码），故其一致方为凭。
fn eager_parse(bytes: &[u8]) -> HashMap<String, Vec<u32>> {
    assert_eq!(&bytes[0..4], b"YZJI", "魔数须为 YZJI");
    let n_terms = u32::from_le_bytes(bytes[8..12].try_into().unwrap()) as usize;
    let dict_len = u32::from_le_bytes(bytes[12..16].try_into().unwrap()) as usize;
    let end = 16 + dict_len;

    let mut out = HashMap::new();
    let mut pos = 16usize;
    for _ in 0..n_terms {
        let tlen = bytes[pos] as usize;
        pos += 1;
        let term = std::str::from_utf8(&bytes[pos..pos + tlen]).unwrap().to_string();
        pos += tlen;
        let count = u32::from_le_bytes(bytes[pos..pos + 4].try_into().unwrap()) as usize;
        pos += 4;
        let mut ids = Vec::with_capacity(count);
        let mut acc: u32 = 0;
        for _ in 0..count {
            // LEB128 之全量解码
            let mut value: u32 = 0;
            let mut shift = 0u32;
            loop {
                let b = bytes[pos];
                pos += 1;
                value |= ((b & 0x7F) as u32) << shift;
                if b & 0x80 == 0 {
                    break;
                }
                shift += 7;
            }
            acc += value;
            ids.push(acc);
        }
        out.insert(term, ids);
    }
    assert_eq!(pos, end, "词典区长度须相符");
    out
}

/// 惰性解析与全量解析**结果完全一致**。
#[test]
fn test_lazy_parse_matches_eager_parse() {
    let index = InvertedIndex::parse(FIXTURE.to_vec()).expect("惰性解析失败");
    let eager = eager_parse(FIXTURE);

    // 词条数须一致
    assert_eq!(
        index.term_count(),
        eager.len(),
        "惰性解析之词条数与全量解析相左"
    );
    assert_eq!(index.term_count(), GOLDEN.len(), "词条数与金标准相左");

    // 逐词比对：词条之序（即二分查找之序）与倒排皆须一致
    for (i, (term, ids)) in GOLDEN.iter().enumerate() {
        let got_term = index.term(i).unwrap_or_else(|| panic!("第 {i} 词条缺失"));
        assert_eq!(got_term, *term, "第 {i} 词条与金标准相左");

        let got = index
            .get(term)
            .unwrap_or_else(|| panic!("词 {term:?} 查无倒排"));
        assert_eq!(got.as_slice(), *ids, "词 {term:?} 之倒排与金标准相左");

        // 与全量解析所得亦须一致
        let eager_ids = eager
            .get(*term)
            .unwrap_or_else(|| panic!("全量解析中无词 {term:?}"));
        assert_eq!(got.as_slice(), eager_ids.as_slice(), "惰性与全量之倒排相左");
    }

    // 金标准之外之词皆查无
    for (term, _) in eager.iter() {
        assert!(
            index.get(term).is_some(),
            "全量解析有词 {term:?} 而惰性解析查无"
        );
    }
}

/// 不在索引中之词，查无倒排（且**不得** panic）。
#[test]
fn test_missing_term_returns_none() {
    let index = InvertedIndex::parse(FIXTURE.to_vec()).expect("惰性解析失败");
    for term in ["", "无此词", "般若波羅蜜多x", "a", "𫄨𫄨"] {
        assert!(
            index.get(term).is_none(),
            "词 {term:?} 不在索引中，却查得倒排"
        );
    }
}

/// 三错皆报错：**魔数**、**版本**、**截断**。
#[test]
fn test_malformed_index_is_rejected() {
    // 魔数不符
    let mut bad_magic = FIXTURE.to_vec();
    bad_magic[0] = b'X';
    let err = InvertedIndex::parse(bad_magic).expect_err("魔数不符者须报错");
    assert!(err.contains("魔数"), "错误信息须明言「魔数」，实得：{err}");

    // 版本不符
    let mut bad_version = FIXTURE.to_vec();
    bad_version[4..8].copy_from_slice(&2u32.to_le_bytes());
    let err = InvertedIndex::parse(bad_version).expect_err("版本不符者须报错");
    assert!(err.contains("版本"), "错误信息须明言「版本」，实得：{err}");

    // 截断（词典区之长度超出实际字节）
    let mut truncated = FIXTURE.to_vec();
    truncated.truncate(truncated.len() - 3);
    let err = InvertedIndex::parse(truncated).expect_err("截断者须报错");
    assert!(
        err.contains("长度不符") || err.contains("截断"),
        "错误信息须明言「截断」或「长度不符」，实得：{err}"
    );

    // 过短（不足 16 字节之头部）
    let err = InvertedIndex::parse(vec![0u8; 8]).expect_err("过短者须报错");
    assert!(err.contains("过短"), "错误信息须明言「过短」，实得：{err}");
}

/// 词条数与声明不符者，须报错（而非静默错位）。
#[test]
fn test_term_count_mismatch_is_rejected() {
    // 声明之词条数多于实际
    let mut bad = FIXTURE.to_vec();
    bad[8..12].copy_from_slice(&99u32.to_le_bytes());
    let err = InvertedIndex::parse(bad).expect_err("词条数不符者须报错");
    assert!(
        err.contains("词条数"),
        "错误信息须明言「词条数」，实得：{err}"
    );
}

/// 二分查找之依据：**码点数降序，同码点数按码点序升序**。
///
/// 此即写入端 `sorted(kept.keys(), key=lambda t: (-len(t), t))` 之序 ——
/// 若两端之序相左，则二分查找必寻不着词（检索遂全空）。
#[test]
fn test_terms_are_sorted_by_codepoint_count_then_bytes() {
    let index = InvertedIndex::parse(FIXTURE.to_vec()).expect("惰性解析失败");
    let terms: Vec<&str> = (0..index.term_count())
        .map(|i| index.term(i).unwrap())
        .collect();
    for w in terms.windows(2) {
        let (a, b) = (w[0], w[1]);
        let (a_cp, b_cp) = (a.chars().count(), b.chars().count());
        assert!(
            a_cp > b_cp || (a_cp == b_cp && a.as_bytes() < b.as_bytes()),
            "词条之序有误：{a:?}（{a_cp} 码点）先于 {b:?}（{b_cp} 码点）？"
        );
    }
}

/// 倒排按需解码而**缓存** —— 同词复检所得须同（且解码之结果不变）。
#[test]
fn test_postings_cache_returns_same_result() {
    let index = InvertedIndex::parse(FIXTURE.to_vec()).expect("惰性解析失败");
    let first = index.get("般若").expect("应查得倒排");
    let second = index.get("般若").expect("应查得倒排");
    assert_eq!(first.as_slice(), second.as_slice(), "两次之倒排相左");
    assert_eq!(
        first.as_slice(),
        &[0u32, 1, 2, 3, 4, 5, 6, 7],
        "倒排内容与金标准相左"
    );
}
