//! 语料装载与全文检索。
//!
//! 语料在构建期由 `sutra-desktop/scripts/build-corpus.py` 打包为：
//!
//! ```text
//! resources/corpus/
//!   manifest.json   篇目索引（元数据，依简体所建）
//!   index.bin       二进制倒排索引（依简体所建）
//!   sutra/zh/<id>/head.json + <n>.json   正文分块（简体）
//!   sutra/tw/<id>/head.json + <n>.json   正文分块（繁体）
//!   assets/…        配图
//! ```
//!
//! 倒排索引为自定格式（小端）：
//!
//! ```text
//! magic    4B  "YZJI"
//! version  4B  u32
//! n_terms  4B  u32
//! dict_len 4B  u32
//! ── 词典区 ──
//! 每词：term_len u8 | term_bytes | n_docs u32 | doc_ids(delta varint)
//! ```
//!
//! 文档 id 以 delta varint 编码，故相邻项多为 1，体积远小于定长。
//!
//! **词条之排序**（写入端见共享层 `scripts/binary_index.py` 之
//! `sorted(kept.keys(), key=lambda t: (-len(t), t))`）为
//! 「**码点数降序，同码点数按码点序升序**」—— 故读取端可**二分查找**；
//! 且 UTF-8 之**字节序即码点序**，故比较可径以字节为之。
//! 读取端之惰性解析见 `InvertedIndex`。

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};

use percent_encoding::{utf8_percent_encode, AsciiSet, NON_ALPHANUMERIC};
use serde::{Deserialize, Serialize};

use crate::export::strip_tags;
use crate::lru::LruCache;

/// 正文所存之语言：`sutra/zh`（简体）/ `sutra/tw`（繁体）。
/// 检索索引与 manifest 恒依简体所建，故检索与摘录恒取 `ZH`。
pub const LANGS: [&str; 2] = ["zh", "tw"];
/// 检索、摘录与导出所取之语言（与索引同源，故为简体）。
pub const LANG_ZH: &str = "zh";

/// 校验篇目 id：小写字母与数字（与构建期 `md.stem.lower()` 之产物同形），
/// 免 `..` 等非法字符逸出语料目录。
fn valid_doc_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 32 && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
}

/// 校验语言：仅限 `zh` / `tw` 二者。
fn valid_lang(lang: &str) -> bool {
    LANGS.contains(&lang)
}

/// URI 编码字符集，与 Tauri 内部所用者同（tauri::protocol::ENCODE_URI_COMPONENT）。
const ENCODE_URI_COMPONENT: &AsciiSet = &NON_ALPHANUMERIC
    .remove(b'-')
    .remove(b'_')
    .remove(b'.')
    .remove(b'!')
    .remove(b'~')
    .remove(b'*')
    .remove(b'\'')
    .remove(b'(')
    .remove(b')');

// ── 元数据 ────────────────────────────────────────────────────────

fn default_byline_label() -> String {
    "著者·译者".into()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocMeta {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub title_trad: String,
    #[serde(default)]
    pub byline: String,
    /// 著者·译者题署的标签（"著者·译者" 或 "著者"）
    #[serde(default = "default_byline_label")]
    pub byline_label: String,
    #[serde(default)]
    pub dynasty: String,
    #[serde(default)]
    pub division: String,
    #[serde(default)]
    pub canon: String,
    #[serde(default)]
    pub canon_name: String,
    /// 藏之第几册（如「第 8 册」）—— **具体目录**之一
    #[serde(default)]
    pub book: String,
    #[serde(default)]
    pub juan_count: u32,
    #[serde(default)]
    pub text_length: u32,
    #[serde(default)]
    pub image_count: u32,
    #[serde(default)]
    pub summary: String,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub order: u32,
    /// 导读（共享层 `content/guide/` 之手写导读并入正文后之题名；首页「精选导读」用之）
    #[serde(default)]
    pub guide: String,
    /// 全篇之段数（非已载之段）—— 阅读进度百分之分母。
    ///
    /// 正文分块装载，读者所见之 `paragraphs.length` 仅为**已载**之段，
    /// 故进度分母不可取之（会随装载而变）—— 故自篇首档取此全篇之数。
    #[serde(default)]
    pub paragraph_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
    pub version: u32,
    pub doc_count: usize,
    pub asset_count: usize,
    pub total_chars: u64,
    pub total_juan: u64,
    pub docs: Vec<DocMeta>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Paragraph {
    pub t: String,
    pub level: u8,
    /// 独占一行之图（渲染时居中）
    #[serde(default)]
    pub img: bool,
    /// 无序列表项（渲染时作 <li>）
    #[serde(default)]
    pub li: bool,
    /// 引用块（渲染时作 <blockquote>）
    #[serde(default)]
    pub quote: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Doc {
    #[serde(flatten)]
    pub meta: DocMeta,
    pub paragraphs: Vec<Paragraph>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocHead {
    /// 篇目 id
    pub id: String,
    /// 题名
    pub title: String,
    /// 底本繁体题名
    #[serde(default)]
    pub title_trad: String,
    /// 著者·译者
    #[serde(default)]
    pub byline: String,
    /// 著者·译者题署之标签
    #[serde(default = "default_byline_label")]
    pub byline_label: String,
    /// 时代
    #[serde(default)]
    pub dynasty: String,
    /// 部类
    #[serde(default)]
    pub division: String,
    /// 藏经编号
    #[serde(default)]
    pub canon: String,
    /// 藏名
    #[serde(default)]
    pub canon_name: String,
    /// 藏之第几册（如「第 8 册」）—— 具体目录之一
    #[serde(default)]
    pub book: String,
    /// 册次
    #[serde(default)]
    pub volume: String,
    /// 卷数
    #[serde(default)]
    pub juan_count: u32,
    /// 字数
    #[serde(default)]
    pub text_length: u32,
    /// 配图幅数
    #[serde(default)]
    pub image_count: u32,
    /// 提要
    #[serde(default)]
    pub summary: String,
    /// 标签
    #[serde(default)]
    pub tags: Vec<String>,
    /// 阅读次序
    #[serde(default)]
    pub order: u32,
    /// 导读
    #[serde(default)]
    pub guide: String,
    /// 块数
    pub chunks: usize,
    /// 全篇之段数（非已载之段）—— 阅读进度百分之分母（见 DocMeta 注）
    #[serde(default)]
    pub paragraph_count: usize,
    /// 标题目次（深度、文本）
    #[serde(default)]
    pub toc: Vec<TocItem>,
    /// **章节目录**（依古制章节法；较 `toc` 更细，且逐项锚定段落）
    ///
    /// 自 CBETA XML 直抽（工具链 `md chapters`），故含古制之章节名类：
    /// 序文／品／分（流通分、序分……）／章／节／卷／跋。
    ///
    /// 缺者（`Vec::new()`）则读者于下拉目录中只见卷／品两级 ——
    /// 故旧语料包无此，不为病。
    #[serde(default)]
    pub chapters: Vec<ChapterItem>,
    /// 每档所含之块数 —— **归组格式**者有之，缺则每档一块
    ///
    /// 正文分块之档有二式，**其别随包自述**（即此字段）：
    ///
    /// * **按块分档**（桌面端本地语料）—— 每块一档 `<n>.json`，内容为段落数组；
    ///   桌面端为裸目录，无 zip 条目上限，故不归组。
    /// * **归组**（移动端语料）—— 每 `chunksPerFile` 块并作一档 `g<k>.json`，
    ///   内容为**块数组**（`Vec<Vec<Paragraph>>`）；因 APK／HAP 为 zip 容器，
    ///   单档条目上限 65,535，按块分档则简繁两版合计逾 12 万条，
    ///   `gradlew` 遂报「Too many zip entries」而归组之。
    ///
    /// ⚠ **两端语料包格式并非全同**（此坑已踩，勿复）—— CI 之桌面端构建
    /// 复用移动端语料快照，故桌面端**须能读归组格式**，
    /// 否则 Windows 包安装后「所有正文皆空」（读 `<n>.json` 而包中只有 `g<k>.json`）。
    /// 归组粒度取自共享层 `corpus-constants.ts` 之 `CHUNKS_PER_FILE`，
    /// 随包自述于 head.json，故桌面端无须硬编码其值。
    #[serde(default)]
    pub chunks_per_file: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TocItem {
    /// 标题深度（2 或 3）
    pub level: u8,
    /// 标题文字
    pub text: String,
}

/// **章节目录之一项**（依古制章节法）
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChapterItem {
    /// 层级（1 序文／跋；2 卷；3 分；4 品／章；5 节／科判）
    pub level: u8,
    /// 章节之类目（序文／品／分／章／节／卷／跋／经／论／科判……）
    #[serde(default)]
    pub kind: String,
    /// 题文
    pub text: String,
    /// 所锚之正文段落序号（-1 为锚定不着 —— 点击不移）
    #[serde(default = "default_no_para")]
    pub para: i64,
}

fn default_no_para() -> i64 {
    -1
}

// ── 检索结果 ──────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub id: String,
    pub title: String,
    pub byline: String,
    pub canon: String,
    pub canon_name: String,
    pub division: String,
    pub summary: String,
    pub image_count: u32,
    pub score: f64,
    /// 命中片段（正文摘录，含 <mark> 高亮）
    pub snippet: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResult {
    pub hits: Vec<SearchHit>,
    pub total: usize,
    pub elapsed_ms: u64,
}

// ── 倒排索引 ──────────────────────────────────────────────────────

/// 已解码之倒排之缓存上限（条）—— 防长词之倒排占满内存。
///
/// 与 JS 侧 `search-index.ts` 之 `POSTINGS_CACHE_MAX` 同（256）。
const POSTINGS_CACHE_MAX: usize = 256;

/// 倒排索引（**惰性**）：词 → 篇目下标列表。
///
/// ## 为何惰性（内存与启动之要）
///
/// 全量解析（每词建 `String` ＋ `Vec<u32>`）之代价：214 万词条、
/// 6,387 万倒排项 —— 即 **214 万次 × 2 次分配**，常驻数百 MB，
/// 且装载须数秒（`Corpus::load` 于 Tauri `setup()` 中同步完成，
/// 故启动即阻塞数秒）。
///
/// JS 侧早已改惰性（见共享层 `search-index.ts` 之注：全量解析实测占
/// **681 MB** JS 堆）。今 Rust 侧同之：
///
/// 1. 装载时仅**扫描**词典区，建两张紧凑表 —— `term_start`（u32，词
///    字节之偏移）与 `term_len`（u8，词之字节数）。倒排项**不解码**，
///    仅跳过（读续位即知其长）。
/// 2. 检索时按词**二分查找**得词条序号，再**按需**解码其倒排
///    （解码结果入 LRU 缓存，故同词复检不重复解码）。
///
/// 内存：97 MB 原始缓冲 ＋ 约 11 MB 目录表（214 万 × (4+1) 字节）
/// ≈ **108 MB**，较全量解析减八成有余。
pub struct InvertedIndex {
    /// 索引原文（倒排按需自其中解码，故须保留）
    bytes: Vec<u8>,
    /// 词条总数
    n_terms: usize,
    /// 词典区之末（文件内偏移；越界之判准）
    dict_end: usize,
    /// 第 i 词之字节偏移（于 `bytes` 中；指向词之首字节）
    term_start: Vec<u32>,
    /// 第 i 词之字节数
    term_len: Vec<u8>,
    /// 已解码之倒排（LRU，有上限）
    postings: Mutex<LruCache<String, Arc<Vec<u32>>>>,
}

impl InvertedIndex {
    /// 解析索引（**惰性**：只扫描词典区，倒排项不解码、仅跳过）。
    ///
    /// 校验魔数、版本、词典区长度、词条数 —— 与 JS 侧
    /// `search-index.ts` 之 `parseIndex` **同法同严**（格式升版时
    /// 须显式失败，勿静默错位）。
    pub fn parse(bytes: Vec<u8>) -> Result<Self, String> {
        if bytes.len() < 16 {
            return Err("索引文件过短".into());
        }
        if &bytes[0..4] != b"YZJI" {
            return Err("索引魔数不符".into());
        }
        let version = u32::from_le_bytes(bytes[4..8].try_into().unwrap());
        if version != 1 {
            return Err(format!("不支持的索引版本 {version}"));
        }
        let n_terms = u32::from_le_bytes(bytes[8..12].try_into().unwrap()) as usize;
        let dict_len = u32::from_le_bytes(bytes[12..16].try_into().unwrap()) as usize;

        if bytes.len() < 16 + dict_len {
            return Err("索引长度不符".into());
        }
        let end = 16 + dict_len;

        // 词条数之**上界**校验 —— 每词至少占 5 字节（词长 1 ＋ 篇数 4），
        // 故声明之词条数逾词典区之容量者，必为坏索引。
        // 不校则 `Vec::with_capacity(n_terms)` 或 alloc 巨量内存（乃至 OOM），
        // 而坏索引之症状（读者所见）只是「启动即崩」，无从知其故。
        if n_terms > dict_len / 5 {
            return Err(format!(
                "索引词条数不符（声明 {n_terms}，词典区仅 {dict_len} 字节）"
            ));
        }
        // 词条之偏移以 u32 记之，故索引不可逾 4 GB
        if end > u32::MAX as usize {
            return Err("索引过大（词条偏移以 u32 记之）".into());
        }

        // ── 扫描词典区：建词条目录（倒排不解码，仅跳过）──────────
        let mut term_start: Vec<u32> = Vec::with_capacity(n_terms);
        let mut term_len: Vec<u8> = Vec::with_capacity(n_terms);
        let mut off = 16usize;

        while off < end {
            if term_start.len() >= n_terms {
                return Err("索引词条数超出声明".into());
            }
            let t_len = bytes[off] as usize;
            off += 1;
            if off + t_len + 4 > end {
                return Err("索引字典区截断".into());
            }
            term_start.push(off as u32);
            term_len.push(t_len as u8);
            off += t_len;

            let n_docs = u32::from_le_bytes(bytes[off..off + 4].try_into().unwrap()) as usize;
            off += 4;

            // 跳过 n_docs 个 varint —— 只需知其字节长（读续位即得），
            // 无须解其值。此即「惰性」之要点。
            for _ in 0..n_docs {
                let mut shift = 0u32;
                loop {
                    if off >= end {
                        return Err("索引倒排区截断".into());
                    }
                    let byte = bytes[off];
                    off += 1;
                    if byte & 0x80 == 0 {
                        break;
                    }
                    shift += 7;
                    if shift >= 32 {
                        return Err("varint 过长".into());
                    }
                }
            }
        }

        // 词条数之校验（与写入端 `n_terms` 相符，且须恰好扫至词典区之末）
        if term_start.len() != n_terms {
            return Err(format!(
                "索引词条数不符（声明 {n_terms}，实得 {}）",
                term_start.len()
            ));
        }
        if off != end {
            return Err("索引词典区长度不符".into());
        }

        Ok(Self {
            bytes,
            n_terms,
            dict_end: end,
            term_start,
            term_len,
            postings: Mutex::new(LruCache::new(POSTINGS_CACHE_MAX)),
        })
    }

    /// 词条总数
    pub fn term_count(&self) -> usize {
        self.n_terms
    }

    /// 第 `idx` 词条之文本（供核对；越界者 `None`）。
    pub fn term(&self, idx: usize) -> Option<&str> {
        let s = *self.term_start.get(idx)? as usize;
        let l = *self.term_len.get(idx)? as usize;
        std::str::from_utf8(&self.bytes[s..s + l]).ok()
    }

    /// 取某词之倒排（篇目下标，升序）；无此词则 `None`。
    ///
    /// 倒排**按需解码**并缓存（有上限，见 `POSTINGS_CACHE_MAX`），
    /// 故同词复检不重复解码。
    pub fn get(&self, term: &str) -> Option<Arc<Vec<u32>>> {
        // 缓存命中？（命中则刷新其 LRU 次序）
        let cached = {
            let mut cache = lock(&self.postings);
            cache.get(&term.to_string()).cloned()
        };
        if let Some(hit) = cached {
            return Some(hit);
        }

        let idx = self.find(term)?;
        let ids = Arc::new(self.decode_postings(idx).ok()?);
        let mut cache = lock(&self.postings);
        cache.insert(term.to_string(), ids.clone());
        Some(ids)
    }

    /// 二分查找：得词条之序号；无则 `None`。
    ///
    /// **比较之键**为「(-码点数, 码点序)」—— 与写入端之排序同：
    /// 码点数多者在前；码点数同则按 UTF-8 字节序（**即码点序**）
    /// 升序。字节比较无须解码为字符串，免去每次比较之字符串分配。
    fn find(&self, term: &str) -> Option<usize> {
        let q = term.as_bytes();
        let q_cp = count_code_points(q);
        let mut lo = 0usize;
        let mut hi = self.n_terms;
        while lo < hi {
            let mid = lo + (hi - lo) / 2;
            let s = self.term_start[mid] as usize;
            let l = self.term_len[mid] as usize;
            let t = &self.bytes[s..s + l];
            let ord = {
                let t_cp = count_code_points(t);
                if q_cp != t_cp {
                    // 码点数降序：多者在前
                    if q_cp > t_cp {
                        std::cmp::Ordering::Less
                    } else {
                        std::cmp::Ordering::Greater
                    }
                } else {
                    // 码点数同则字节数必同，故径比字节。
                    // ⚠ 比较之向须与上同 —— 皆以「查询词相对词条」为序
                    // （`q.cmp(t)`），否则两段之语义相左，二分即寻不着。
                    q.cmp(t)
                }
            };
            match ord {
                std::cmp::Ordering::Equal => return Some(mid),
                std::cmp::Ordering::Less => hi = mid,
                std::cmp::Ordering::Greater => lo = mid + 1,
            }
        }
        None
    }

    /// 解码第 `idx` 词条之倒排（按需；解码失败即报错）。
    fn decode_postings(&self, idx: usize) -> Result<Vec<u32>, String> {
        let s = self.term_start[idx] as usize;
        let l = self.term_len[idx] as usize;
        let mut off = s + l;
        if off + 4 > self.dict_end {
            return Err("索引倒排区截断".into());
        }
        let n_docs = u32::from_le_bytes(self.bytes[off..off + 4].try_into().unwrap()) as usize;
        off += 4;

        let mut ids = Vec::with_capacity(n_docs);
        let mut prev: u32 = 0;
        for _ in 0..n_docs {
            let (value, consumed) = read_varint(&self.bytes[off..self.dict_end])?;
            off += consumed;
            prev = prev.checked_add(value).ok_or("索引 delta 溢出")?;
            ids.push(prev);
        }
        Ok(ids)
    }
}

impl std::fmt::Debug for InvertedIndex {
    /// **只印其概貌** —— 索引原文动辄 97 MB，印之则日志淹没。
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("InvertedIndex")
            .field("n_terms", &self.n_terms)
            .field("bytes", &self.bytes.len())
            .field("dict_end", &self.dict_end)
            .finish()
    }
}

/// 某段 UTF-8 字节之码点数 —— 非续位字节（`0b10xxxxxx`）之个数即码点数。
///
/// 免解码：装载时之词条扫描与检索时之二分查找皆用之。
fn count_code_points(bytes: &[u8]) -> usize {
    bytes.iter().filter(|b| (*b & 0xC0) != 0x80).count()
}

/// 读取 LEB128 变长整数，返回 (值, 消耗字节数)。
fn read_varint(bytes: &[u8]) -> Result<(u32, usize), String> {
    let mut value: u32 = 0;
    let mut shift = 0u32;
    for (i, &byte) in bytes.iter().enumerate() {
        value |= ((byte & 0x7F) as u32) << shift;
        if byte & 0x80 == 0 {
            return Ok((value, i + 1));
        }
        shift += 7;
        if shift >= 32 {
            return Err("varint 过长".into());
        }
    }
    Err("varint 截断".into())
}

/// 取锁 —— **锁中毒则取其内部值**。
///
/// **为何不用 `.lock().unwrap()`** —— 锁中毒（即持锁线程 panic）时
/// `unwrap()` 即 panic，且「一次 panic 之后余皆 panic」——
/// 故一处偶发之 panic 即令应用整体不可用。
/// 取其内部值则至多缓存内容稍损（可重取），不至于致命。
pub(crate) fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

// ── 语料 ──────────────────────────────────────────────────────────

/// 篇首档缓存之条目上限（篇）。
///
/// 篇首档含元数据、块数、标题目次与章节目录，每份数百字节至数 KB。
/// 若无上限，则读者翻阅愈多，缓存愈涨 —— 故亦有界。
const HEAD_CACHE_MAX: usize = 64;

/// 块缓存之条目上限（块）。
///
/// 正文分块装载，读者一路下滚即一路取块；若无上限，则长会话之下
/// 内存单调增长（此坑已踩：JS 侧 `GROUP_CACHE_MAX` 即为此而设）。
/// JS 侧缓存的是「组」（每组 20 块）而限 50 组；桌面端缓存的是**块**
/// （每块一档），故取 200 块（≈ JS 侧之 10 组），既够读者回看
/// 数十段，又不致无界。
const CHUNK_CACHE_MAX: usize = 200;

/// 归组档缓存之条目上限（组）—— **与 JS 侧 `GROUP_CACHE_MAX` 同**。
///
/// 归组格式（移动端语料）每组含 `CHUNKS_PER_FILE`（20）块。
const GROUP_CACHE_MAX: usize = 50;

pub struct Corpus {
    pub root: PathBuf,
    pub manifest: Manifest,
    pub index: InvertedIndex,
    /// 篇目 id → 下标
    pub by_id: HashMap<String, usize>,
    /// 资源占位（`asset://`）→ 运行时绝对 URL 之前缀
    pub asset_prefix: String,
    /// 篇首档缓存：`<lang>/<id>` → 元数据与块数（**有界**，见 `HEAD_CACHE_MAX`）
    heads_cache: Mutex<LruCache<String, Arc<DocHead>>>,
    /// 块缓存：`<lang>/<id>/<n>` → 段落数组（**有界**，见 `CHUNK_CACHE_MAX`）
    chunks_cache: Mutex<LruCache<String, Arc<Vec<Paragraph>>>>,
    /// 归组档缓存：`<lang>/<id>/g<k>` → 块数组（归组格式者用之；**有界**）
    groups_cache: Mutex<LruCache<String, Arc<Vec<Vec<Paragraph>>>>>,
}

impl Corpus {
    pub fn load(root: PathBuf) -> Result<Self, String> {
        let manifest_path = root.join("manifest.json");
        let raw = fs::read_to_string(&manifest_path)
            .map_err(|e| format!("读取 manifest 失败：{e}"))?;
        let manifest: Manifest =
            serde_json::from_str(&raw).map_err(|e| format!("解析 manifest 失败：{e}"))?;

        let index_path = root.join("index.bin");
        let index_bytes =
            fs::read(&index_path).map_err(|e| format!("读取索引失败：{e}"))?;
        // 惰性解析：只扫描词典区（建紧凑目录表），倒排不解码。
        // 故索引原文**移入**索引（倒排按需自其中解码），不另留副本。
        let index = InvertedIndex::parse(index_bytes)?;

        let by_id = manifest
            .docs
            .iter()
            .enumerate()
            .map(|(i, d)| (d.id.clone(), i))
            .collect();

        // 资源 URL 前缀：Tauri 之 asset 协议以请求之绝对路径匹配 scope，
        // 故须于运行时以实际资源目录拼出绝对 URL —— 安装位置各异，
        // 语料中只存相对占位（`asset://figures/…`），此处补全。
        let asset_prefix = asset_url_prefix(&assets_root(&root));

        let corpus = Self {
            root,
            manifest,
            index,
            by_id,
            asset_prefix,
            heads_cache: Mutex::new(LruCache::new(HEAD_CACHE_MAX)),
            chunks_cache: Mutex::new(LruCache::new(CHUNK_CACHE_MAX)),
            groups_cache: Mutex::new(LruCache::new(GROUP_CACHE_MAX)),
        };
        corpus.self_check()?;
        Ok(corpus)
    }

    /// 装载后自检：读首篇之篇首档与首块，读不出即报错。
    ///
    /// **为何须自检** —— 语料之**档式**与读法若相左，则正文尽空
    /// （此坑已踩 2026-12-10：CI 复用移动端语料快照，而两端分块档式不同，
    /// 桌面端读不得归组格式，遂致安装后「所有正文皆空」）。
    /// 宁**启动即明言「语料不可读」**（并附其因），
    /// 勿令读者只见一片空白正文而不知其故。
    fn self_check(&self) -> Result<(), String> {
        let Some(meta) = self.manifest.docs.first() else {
            return Ok(()); // 空语料包（测试夹具）不阻
        };
        let head = self
            .doc_head(&meta.id, LANG_ZH)
            .map_err(|e| format!("语料不可读（{e}）"))?;
        if head.chunks == 0 {
            return Err(format!("语料不可读：篇目 {} 之块数为零", meta.id));
        }
        let chunk = self
            .doc_chunk(&meta.id, LANG_ZH, 0)
            .map_err(|e| format!("语料不可读（{e}）"))?;
        if chunk.is_empty() {
            return Err(format!("语料不可读：篇目 {} 之首块为空", meta.id));
        }
        Ok(())
    }

    /// 读取单篇之篇首档（元数据、块数、标题目次）。
    ///
    /// `lang` 为正文语言（`zh` 简体 / `tw` 繁体），路径为
    /// `sutra/<lang>/<id>/head.json`。
    pub fn doc_head(&self, id: &str, lang: &str) -> Result<Arc<DocHead>, String> {
        if !valid_doc_id(id) || !valid_lang(lang) {
            return Err(format!("非法篇目：{id}（{lang}）"));
        }
        let key = format!("{lang}/{id}");
        let cached = {
            let mut cache = lock(&self.heads_cache);
            cache.get(&key).cloned()
        };
        if let Some(head) = cached {
            return Ok(head);
        }
        let path = self.root.join("sutra").join(lang).join(id).join("head.json");
        let raw =
            fs::read_to_string(&path).map_err(|e| format!("读取篇目 {id}（{lang}）失败：{e}"))?;
        let head: DocHead =
            serde_json::from_str(&raw).map_err(|e| format!("解析篇目 {id}（{lang}）失败：{e}"))?;
        let head = Arc::new(head);
        lock(&self.heads_cache).insert(key, head.clone());
        Ok(head)
    }

    /// 读取单篇正文之某一块（带缓存）。
    ///
    /// 正文分块存储（`sutra/<lang>/<id>/<n>.json`），故读者可按需取用，
    /// 无须一次载入全文（《大智度论》二十三千余段，全载则内存与解析皆重）。
    ///
    /// **分块之档有二式，其别随包自述**（`head.json` 之 `chunksPerFile`）：
    ///
    /// * **按块分档**（无 `chunksPerFile`）—— 档为 `<n>.json`，内容为段落数组；
    /// * **归组**（有 `chunksPerFile`）—— 档为 `g<k>.json`，内容为**块数组**。
    ///
    /// ⚠ **两端语料包格式并非全同** —— CI 之桌面端构建复用移动端语料快照
    /// （移动端为归组格式），故此处须两式皆可读；
    /// 否则 Windows 包安装后「所有正文皆空」（此坑已踩，勿复）。
    pub fn doc_chunk(
        &self,
        id: &str,
        lang: &str,
        index: usize,
    ) -> Result<Arc<Vec<Paragraph>>, String> {
        if !valid_doc_id(id) || !valid_lang(lang) {
            return Err(format!("非法篇目：{id}（{lang}）"));
        }
        let key = format!("{lang}/{id}/{index}");
        let cached = {
            let mut cache = lock(&self.chunks_cache);
            cache.get(&key).cloned()
        };
        if let Some(chunk) = cached {
            return Ok(chunk);
        }

        // 档式随包自述（head.json 之 `chunksPerFile`）——
        // **有其字段即归组格式**（纵其值为 1），缺则按块分档。
        let per_file = self.doc_head(id, lang)?.chunks_per_file;
        let mut chunk: Vec<Paragraph> = if let Some(per_file) = per_file {
            // 归组格式：块 `index` 在第 `index / per_file` 档之第 `index % per_file` 位
            let per_file = per_file.max(1);
            let group = self.doc_group(id, lang, index / per_file)?;
            group
                .get(index % per_file)
                .cloned()
                .ok_or_else(|| {
                    format!(
                        "读取块 {key} 失败：归组档 g{} 仅含 {} 块",
                        index / per_file,
                        group.len()
                    )
                })?
        } else {
            let path = self
                .root
                .join("sutra")
                .join(lang)
                .join(id)
                .join(format!("{index}.json"));
            let raw = fs::read_to_string(&path).map_err(|e| format!("读取块 {key} 失败：{e}"))?;
            serde_json::from_str(&raw).map_err(|e| format!("解析块 {key} 失败：{e}"))?
        };
        // 资源占位 → 绝对 URL（缓存前替换，检索摘录亦得此图）
        if self.asset_prefix != "asset://" {
            for para in &mut chunk {
                if para.t.contains("asset://") {
                    para.t = para.t.replace("asset://", &self.asset_prefix);
                }
            }
        }
        let chunk = Arc::new(chunk);
        lock(&self.chunks_cache).insert(key, chunk.clone());
        Ok(chunk)
    }

    /// 读取归组格式之一档（`sutra/<lang>/<id>/g<k>.json`，内容为块数组）。
    ///
    /// 仅移动端语料（归组格式）用之；桌面端本地语料为按块分档，不经此途。
    fn doc_group(
        &self,
        id: &str,
        lang: &str,
        group_index: usize,
    ) -> Result<Arc<Vec<Vec<Paragraph>>>, String> {
        let key = format!("{lang}/{id}/g{group_index}");
        let cached = {
            let mut cache = lock(&self.groups_cache);
            cache.get(&key).cloned()
        };
        if let Some(group) = cached {
            return Ok(group);
        }
        let path = self
            .root
            .join("sutra")
            .join(lang)
            .join(id)
            .join(format!("g{group_index}.json"));
        let raw = fs::read_to_string(&path).map_err(|e| format!("读取归组档 {key} 失败：{e}"))?;
        let group: Vec<Vec<Paragraph>> =
            serde_json::from_str(&raw).map_err(|e| format!("解析归组档 {key} 失败：{e}"))?;
        let group = Arc::new(group);
        lock(&self.groups_cache).insert(key, group.clone());
        Ok(group)
    }

    /// 读取单篇正文之全量（各块合并；导出等需全文者用之）。
    pub fn doc_full(&self, id: &str, lang: &str) -> Result<Doc, String> {
        let head = self.doc_head(id, lang)?;
        let mut paragraphs: Vec<Paragraph> = Vec::with_capacity(256);
        for i in 0..head.chunks {
            let chunk = self.doc_chunk(id, lang, i)?;
            paragraphs.extend(chunk.iter().cloned());
        }
        Ok(Doc {
            meta: DocMeta {
                id: head.id.clone(),
                title: head.title.clone(),
                title_trad: head.title_trad.clone(),
                byline: head.byline.clone(),
                byline_label: head.byline_label.clone(),
                dynasty: head.dynasty.clone(),
                division: head.division.clone(),
                canon: head.canon.clone(),
                canon_name: head.canon_name.clone(),
                book: head.book.clone(),
                juan_count: head.juan_count,
                text_length: head.text_length,
                image_count: head.image_count,
                summary: head.summary.clone(),
                tags: head.tags.clone(),
                order: head.order,
                guide: head.guide.clone(),
                paragraph_count: head.paragraph_count,
            },
            paragraphs,
        })
    }

    pub fn meta(&self, id: &str) -> Option<&DocMeta> {
        self.by_id.get(id).map(|&i| &self.manifest.docs[i])
    }
}

// ── 分词（与 Python 侧一致）──────────────────────────────────────
//
// **分词之规范（唯一真源）居共享层 `packages/sutra-shared/src/lib/search-spec.ts`**
// —— 「何为西文字符」与「CJK 区间」二者定于此，Python（写索引）、
// Rust（桌面检索）、JS（移动检索）三端皆从此读，勿于别处另立一份。
// 本节之实现与该规范**逐条对应**，改一处须三端同改。

/// 停用词表 —— **与共享层夹具 `search-golden.json` 之 `stopChars` 同**
/// （JS 与 Python 侧亦读之；三端共读一串，杜绝「改一处漏两处」）。
/// 公开者供金标准测试断言之（三端之表恒同）。
pub const STOP_CHARS: &str = "的了是在和与及或而之其此则为以于乎者也矣焉哉邪耶耳而已又亦且夫盖凡若诸彼其中之者一二三四五六七八九十百千万亿零〇";

/// 该单字是否为停用字。
fn is_stop_char(ch: char) -> bool {
    STOP_CHARS.contains(ch)
}

/// 该二元组是否为停用词。
///
/// 停用表所收皆为单字，故二元组整体比对，几乎皆非停用词 ——
/// 此与 Python 侧 `bg not in STOP_CHARS` 语义相同，
/// 不可改为一字一字判，否则「般若」等词会被误弃。
///
/// **须为「全等」比对，不可为「包含」**：
/// `str::contains` 为子串匹配，故「的了」「在在」「者之」等
/// （恰为两字停用字之相邻组合）皆会被误判为停用词而遭弃 ——
/// 与 Python／JS 侧之全等语义相左，两端之索引遂有别。
/// 此坑已踩（两端分词不一致之实例），故此处逐一比对。
fn is_stop_bigram(bg: &str) -> bool {
    bg.chars().count() == 1 && STOP_CHARS.contains(bg)
}

/// 该码位是否为 CJK（汉字及其扩展区）。
///
/// **规范**（三端唯一真源，见共享层 `search-spec.ts` 之 `CJK_RANGES`）：
///
/// | 区间 | 内容 |
/// | --- | --- |
/// | U+3400–U+4DBF | 扩展 A |
/// | U+4E00–U+9FFF | 基本区 |
/// | U+F900–U+FAFF | 兼容汉字 |
/// | U+20000–U+2FA1F | 扩展 B–F ＋ 兼容补充 |
/// | U+30000–U+323AF | 扩展 G、H |
///
/// ⚠ **旧版止于扩展 B（U+2A6DF）** —— 故扩展 C+ 之生僻字
/// （如 U+2B128「𫄨」，语料中 2,124 次；U+2F835，303 次）
/// 不入 CJK 区，反被当作「西文字符」而与 JS 侧之 ASCII 限定相左，
/// 三端分词遂不一致（实测：`tokenize('12𫄨')` 三端各异）。
/// 今扩至扩展 G、H。
fn is_cjk(ch: char) -> bool {
    let cp = ch as u32;
    (0x3400..=0x4DBF).contains(&cp)
        || (0x4E00..=0x9FFF).contains(&cp)
        || (0xF900..=0xFAFF).contains(&cp)
        || (0x20000..=0x2FA1F).contains(&cp)
        || (0x30000..=0x323AF).contains(&cp)
}

/// 该字符是否为「西文（字母或数字）」——**规范**见共享层
/// `search-spec.ts`（三端唯一真源）。
///
/// **规范**：Unicode **字母类（L\*）或数字类（N\*）**。
///   * JS：`/[\p{L}\p{N}]/u`
///   * Python：`str.isalnum()`（其语义恰为 L ∪ N）
///   * Rust：`char::is_alphabetic() || char::is_numeric()`
///
/// ⚠ **旧版之缺陷** —— Python 与 Rust 用 `isalnum()`／`is_alphanumeric()`
/// （含变音字母，如 `āḥ`、`oṃ`），而 JS 用 `/[a-zA-Z0-9]/`（**纯 ASCII**）：
/// 故 `tokenize('āḥ')` 得 `['āḥ']`（Python／Rust）对 `[]`（JS），
/// `tokenize('nāmo')` 得 `['nāmo']` 对 `['mo']` —— 三端分词相左，
/// 检索结果亦相左（读者于两端所见之命中不同）。
/// 语料前 1,500 篇含 8,832 个不同的变音拉丁词（`oṃ` 786 次、
/// `hūṃ` 412 次、`svāhā` 379 次、`namaḥsamantabuddhānāṃ` 140 次），
/// 故此缺陷非小事。
///
/// ⚠ Rust 无原生 regex（无 `\p{L}` 之支持），故以 `char` 属性判定：
/// `is_alphabetic()` 为 Unicode 之 **Alphabetic** 属性
/// （L ∪ Nl ∪ Other_Alphabetic），`is_numeric()` 为 **Numeric**（N\*）——
/// 与 JS 之 `\p{L}` 相差者仅 Other_Alphabetic 之组合记号
/// （如 U+0345、U+200C ZWNJ），于本语料不出现，故三端一致。
fn is_word_char(ch: char) -> bool {
    ch.is_alphabetic() || ch.is_numeric()
}

/// 与 `build-corpus.py` 的 `tokenize()` 对齐。
pub fn tokenize(text: &str) -> Vec<String> {
    let mut tokens = Vec::new();
    let mut cjk = String::new();
    let mut latin = String::new();

    let flush_latin = |latin: &mut String, tokens: &mut Vec<String>| {
        if !latin.is_empty() {
            let word = latin.to_lowercase();
            if word.chars().count() >= 2 {
                tokens.push(word);
            }
            latin.clear();
        }
    };

    let flush_cjk = |cjk: &mut String, tokens: &mut Vec<String>| {
        if cjk.is_empty() {
            return;
        }
        let chars: Vec<char> = cjk.chars().collect();
        for (i, &ch) in chars.iter().enumerate() {
            if !is_stop_char(ch) {
                tokens.push(ch.to_string());
            }
            if i + 1 < chars.len() {
                // 二元组整体判定，与 Python 侧 `bg not in STOP_CHARS` 对齐：
                // 停用表收的是单字，故二元组几乎皆非停用词。
                // 若改为一字一字判，则「般若」这类词会因含「若」而被弃，
                // 检索遂失「般若」这一高频要词。
                let mut bg = String::new();
                bg.push(ch);
                bg.push(chars[i + 1]);
                if !is_stop_bigram(&bg) {
                    tokens.push(bg);
                }
            }
        }
        cjk.clear();
    };

    for ch in text.chars() {
        if is_cjk(ch) {
            flush_latin(&mut latin, &mut tokens);
            cjk.push(ch);
        } else if is_word_char(ch) {
            flush_cjk(&mut cjk, &mut tokens);
            latin.push(ch);
        } else {
            flush_cjk(&mut cjk, &mut tokens);
            flush_latin(&mut latin, &mut tokens);
        }
    }
    flush_cjk(&mut cjk, &mut tokens);
    flush_latin(&mut latin, &mut tokens);
    tokens
}

// ── 检索 ──────────────────────────────────────────────────────────

/// 检索：返回按相关度排序的命中列表。
///
/// **打分要旨**
///
/// 1. **长词优先**：二元组以上之词（乃至整串）远较单字具体，
///    故以长词为主、单字为辅。单字权重须压得极低，
///    否则「不存在的词xyzzy」此类查询会因「不」「存」「在」等字
///    而命中数千篇。
/// 2. **字段加权**：题名命中 > 繁体题名 > 藏经编号 > 提要 > 正文。
/// 3. **整串优先**：查询串若为某篇题名之完整包含，则该篇必居首 ——
///    检「金刚般若波罗蜜经」，首当为《金刚般若波罗蜜经》，
///    而非《金刚般若波罗蜜经破取著不坏假名论》。
/// 4. **长词主导**：若查询含长词而某篇未命中之，则该篇大幅降权，
///    使「须菩提」只出含此词之篇，不与仅含「须」「菩」「提」者混同。
///
/// **返回 `Result`** —— 索引与 manifest 不配（如语料包新旧不一）时，
/// 篇目下标可能越界；旧法以 `docs[*id as usize]` 直取，遂 panic
/// （应用崩，且读者只见「程序已崩溃」而无从知其故）。
/// 今改为**返回错误**（「索引越界」），令上层得以明言其故。
pub fn search(corpus: &Corpus, query: &str, limit: usize) -> Result<SearchResult, String> {
    let started = std::time::Instant::now();
    let query = query.trim();
    if query.is_empty() {
        return Ok(SearchResult {
            hits: Vec::new(),
            total: 0,
            elapsed_ms: 0,
        });
    }

    let lowered = query.to_lowercase();
    let tokens = tokenize(&lowered);

    // 以词长分组：长词（≥2 字）为主，单字为辅
    let mut long_scores: HashMap<u32, f64> = HashMap::new();
    let mut short_scores: HashMap<u32, f64> = HashMap::new();
    let mut hit_long_terms: HashMap<u32, usize> = HashMap::new();
    let mut n_long = 0usize;

    for tok in &tokens {
        let Some(ids) = corpus.index.get(tok) else {
            continue;
        };
        let len = tok.chars().count();
        let weight = match len {
            1 => 0.05,   // 单字极轻：几乎只作兜底
            2 => 4.0,
            3 => 6.0,
            _ => 8.0,
        };
        if len >= 2 {
            n_long += 1;
        }
        for &id in ids.iter() {
            if len >= 2 {
                *long_scores.entry(id).or_insert(0.0) += weight;
                *hit_long_terms.entry(id).or_insert(0) += 1;
            } else {
                *short_scores.entry(id).or_insert(0.0) += weight;
            }
        }
    }

    // 若查询无长词（如单字「禅」），则退以单字计；
    // 有长词时，单字分数**不引入新候选** —— 否则「不存在的词xyzzy」会因
    // 「不」「存」「在」「之」「词」等字而命中数千篇。
    // 单字仅用于长词命中者之辅证。
    let long_total = n_long;
    let mut scores = long_scores;
    if long_total == 0 {
        scores = short_scores;
    } else {
        // 单字分数仅为已命中长词之篇加一分，不新增候选
        for (id, s) in short_scores {
            if let Some(v) = scores.get_mut(&id) {
                *v += s;
            }
        }
    }

    // 长词覆盖率：命中长词数 / 查询长词数
    let mut ranked: Vec<(u32, f64)> = scores.into_iter().collect();
    for (id, score) in ranked.iter_mut() {
        // 索引与 manifest 不配时，下标可能越界 —— 旧法直取 `docs[*id]`
        // 即 panic（应用崩）。今返回错误，令上层得以明言其故。
        let meta = doc_meta(corpus, *id)?;
        let title = meta.title.to_lowercase();
        let trad = meta.title_trad.to_lowercase();
        let canon = meta.canon.to_lowercase();

        // 字段加权
        let mut factor = 1.0;
        if title == lowered {
            // 题名全同：最相关，必居首
            factor *= 40.0;
        } else if title.contains(&lowered) {
            factor *= 8.0;
        } else if trad == lowered {
            factor *= 12.0;
        } else if trad.contains(&lowered) {
            factor *= 6.0;
        } else if canon == lowered {
            factor *= 10.0;
        } else if canon.contains(&lowered) {
            factor *= 5.0;
        } else if meta.summary.to_lowercase().contains(&lowered) {
            factor *= 2.5;
        } else if title.contains(&tokens.iter().find(|t| t.chars().count() >= 2).map(|s| s.as_str()).unwrap_or(&lowered)) {
            factor *= 1.8;
        }
        *score *= factor;

        // 标题长度归一：题名愈短愈切题。
        // 「般若」之命中，《般若波罗蜜多心经》（8 字）当先于
        // 《圣八千颂般若波罗蜜多一百八名真实圆义陀罗尼经》（23 字）。
        let title_len = meta.title.chars().count().max(1) as f64;
        *score *= (12.0 / title_len).min(3.0);

        // 覆盖率：命中长词越多者越前
        if long_total > 0 {
            let covered = hit_long_terms.get(id).copied().unwrap_or(0);
            *score *= 1.0 + (covered as f64 / long_total as f64) * 2.0;
        }
    }
    ranked.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));

    let total = ranked.len();
    let mut hits: Vec<SearchHit> = Vec::with_capacity(total.min(limit));
    for &(id, score) in ranked.iter().take(limit) {
        let meta = doc_meta(corpus, id)?;
        hits.push(SearchHit {
            id: meta.id.clone(),
            title: meta.title.clone(),
            byline: meta.byline.clone(),
            canon: meta.canon.clone(),
            canon_name: meta.canon_name.clone(),
            division: meta.division.clone(),
            summary: meta.summary.clone(),
            image_count: meta.image_count,
            score,
            snippet: String::new(),
        });
    }

    Ok(SearchResult {
        hits,
        total,
        elapsed_ms: started.elapsed().as_millis() as u64,
    })
}

/// 取篇目之元数据（按下标）—— 越界者**返回错误**而非 panic。
///
/// **为何** —— 索引与 manifest 不配（如语料包新旧不一、或索引损坏）时，
/// 倒排中之篇目下标可能超出 manifest 之篇数。旧法以
/// `docs[*id as usize]` 直取，遂 panic —— 应用崩，且读者只见
/// 「程序已崩溃」而无从知其故。今改为返回错误（「索引越界」），
/// 令上层得以明言其故。
fn doc_meta(corpus: &Corpus, id: u32) -> Result<&DocMeta, String> {
    corpus.manifest.docs.get(id as usize).ok_or_else(|| {
        format!(
            "索引越界：篇目下标 {id} 超出 manifest 之篇数 {}",
            corpus.manifest.docs.len()
        )
    })
}

// ── 摘录 ──────────────────────────────────────────────────────────

/// 取命中词周围的正文片段，并以 <mark> 高亮。
///
/// **与共享层 `snippet.ts` 之 `buildSnippet` 同序**（两端之摘录须同，
/// 否则同一次检索，桌面端与移动端所见之摘录相左 —— 读者疑其坏）：
///
/// 1. **全篇**先寻**整串**（查询串全等）—— 命中即取；
/// 2. 无整串命中，则**按词序**（长词优先，单字跳过）**全篇**寻之；
/// 3. 皆无命中，取首段；
/// 4. 命中处以 `<mark>` 高亮，前后各留 `radius` 字，两端截断加「…」。
///
/// ⚠ **旧版之序相左** —— 旧法「逐块扫（每块先整串、后逐词）」，
/// 故整串命中于第 5 块而某词命中于第 1 块时，桌面端取后者、
/// 移动端取前者，同一次检索两端摘录相左。今改为全篇统一之序。
///
/// 正文分块存储，故逐块取之 —— 至命中乃止，不待全篇皆载。
pub fn snippet(corpus: &Corpus, id: &str, query: &str, radius: usize) -> String {
    let lowered = query.to_lowercase();
    let tokens = tokenize(&lowered);
    // 索引恒依简体所建，故摘录亦取简体
    let head = match corpus.doc_head(id, LANG_ZH) {
        Ok(h) => h,
        Err(_) => return String::new(),
    };
    if tokens.is_empty() {
        // 无词：取首块之首段
        if let Ok(chunk) = corpus.doc_chunk(id, LANG_ZH, 0) {
            return chunk.first().map(|p| strip_tags(&p.t)).unwrap_or_default();
        }
        return String::new();
    }

    // 1. 全篇先寻整串
    for ci in 0..head.chunks {
        let chunk = match corpus.doc_chunk(id, LANG_ZH, ci) {
            Ok(c) => c,
            Err(_) => continue,
        };
        for para in chunk.iter() {
            let plain = strip_tags(&para.t);
            if let Some(hit) = find_hit(&plain, &lowered, radius) {
                return hit;
            }
        }
    }

    // 2. 再按词序全篇寻词（长词优先，单字跳过）
    //
    // **词序优先于块序** —— 故此处**一遍扫全篇**，记「词序最前」之命中
    // （词序相同则块序最前者胜）。
    // 若按「逐词各扫一遍全篇」则剥除（`strip_tags`）之代价倍于词数 ——
    // 而摘录于每条命中皆算（一次检索至多 50 条），故不可如此。
    let mut best: Option<(usize, String)> = None;
    for ci in 0..head.chunks {
        let chunk = match corpus.doc_chunk(id, LANG_ZH, ci) {
            Ok(c) => c,
            Err(_) => continue,
        };
        for para in chunk.iter() {
            let plain = strip_tags(&para.t);
            for (ti, tok) in tokens.iter().enumerate() {
                if tok.chars().count() < 2 {
                    continue;
                }
                if let Some(hit) = find_hit(&plain, tok, radius) {
                    // 词序更前者胜；同词序则先得者胜（块序在前）
                    // （不用 `Option::is_none_or` —— 其 Rust 1.82 才稳定，
                    //  而本工程之 MSRV 为 1.77）
                    let better = match &best {
                        None => true,
                        Some((bi, _)) => ti < *bi,
                    };
                    if better {
                        best = Some((ti, hit));
                    }
                    // 本段之内，词序最前之命中已定 —— 后之词序更后，无须再寻
                    break;
                }
            }
        }
    }
    if let Some((_, hit)) = best {
        return hit;
    }

    // 3. 皆未命中：取首块之首段
    corpus
        .doc_chunk(id, LANG_ZH, 0)
        .ok()
        .and_then(|c| c.first().map(|p| strip_tags(&p.t)))
        .unwrap_or_default()
}

/// 于 `plain` 中寻 `needle`（小写者），命中则返回高亮后之片段。
///
/// **为何须转字节偏移为码点序号** —— `str::find` 返回**字节**偏移，
/// 而 `highlight` 以**码点**计；旧法径以字节偏移代入，遂致
/// 中文命中处之截取与高亮皆错位（如「菩萨」之字节偏移 9 被当作
/// 第 9 个码点）。JS 侧以 `[...text]` 计码点，故此处亦然，
/// 两端之摘录乃同。
fn find_hit(plain: &str, needle: &str, radius: usize) -> Option<String> {
    let lower = plain.to_lowercase();
    let pos = lower.find(needle)?;
    // 字节偏移 → 码点序号
    let start = plain[..pos].chars().count();
    let end = start + needle.chars().count();
    Some(highlight(plain, start, end, radius))
}

/// 在 [start, end) 处插入 <mark> 高亮，并截取前后各 radius 字。
fn highlight(text: &str, start: usize, end: usize, radius: usize) -> String {
    let chars: Vec<char> = text.chars().collect();
    let s = start.min(chars.len());
    let e = end.min(chars.len());

    let head_start = s.saturating_sub(radius);
    let tail_end = (e + radius).min(chars.len());

    let mut out = String::new();
    if head_start > 0 {
        out.push('…');
    }
    out.extend(chars[head_start..s].iter());
    out.push_str("<mark>");
    out.extend(chars[s..e].iter());
    out.push_str("</mark>");
    out.extend(chars[e..tail_end].iter());
    if tail_end < chars.len() {
        out.push('…');
    }
    out
}

/// 资源目录（供 asset:// 协议解析）。
pub fn assets_root(corpus_root: &Path) -> PathBuf {
    corpus_root.join("assets")
}

/// 字节 → base64 字符串（标准字母表，含 `=` 补位）。
///
/// **何以用 base64 而非 `Vec<u8>`** —— 经 Tauri 之 IPC 传字节，
/// `Vec<u8>` 序列为 JSON 数组（每个字节 1–3 字符加逗号），
/// 体积约四倍于原文件；配图动辄数百 KB，故用 base64（约 1.33 倍）。
///
/// （不另加 base64 依赖 —— 仅为二十行编码，手写即可。）
pub fn base64_encode(data: &[u8]) -> String {
    const T: &[u8; 64] =
        b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity((data.len() + 2) / 3 * 4);
    for chunk in data.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = *chunk.get(1).unwrap_or(&0) as u32;
        let b2 = *chunk.get(2).unwrap_or(&0) as u32;
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(T[(n >> 18) as usize & 63] as char);
        out.push(T[(n >> 12) as usize & 63] as char);
        out.push(if chunk.len() > 1 {
            T[(n >> 6) as usize & 63] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            T[n as usize & 63] as char
        } else {
            '='
        });
    }
    out
}

/// 读取语料配图之字节（自其 `asset://` URL）。
///
/// **何以须经主进程** —— 桌面端之配图源为 Tauri 之 `asset://` 协议，
/// 与页面**跨源**，故：
///   ① `fetch('asset://…')` **不被支持**（Chromium 之 fetch 不受理
///      自定义 scheme）→ 前端取不到字节；
///   ② 若仍以其 src 入画布，则画布**被跨源图污染**，
///      `canvas.toDataURL()` 抛 `SecurityError` —— 导出 PDF 遂失败。
/// 故由主进程读文件、取其字节，交前端转 dataURL（同源，不污染）。
///
/// **路径须在资源目录之内** —— `asset://localhost/` 之后为百分号
/// 编码之绝对路径；解码后须确在资源根之下，否则拒绝
/// （防路径穿越：恶意 URL 可指向包外任意文件）。
///
/// @param src      完整之 `asset://localhost/…` URL
/// @param assets   资源目录（语料包之 `assets/`）
/// @returns 字节；URL 非法、路径越界或文件不存在则回 Err
pub fn read_asset_bytes(src: &str, assets: &Path) -> Result<Vec<u8>, String> {
    const PREFIX: &str = "asset://localhost/";
    let rest = src
        .strip_prefix(PREFIX)
        .ok_or_else(|| format!("非 asset:// 之 URL：{src}"))?;
    let decoded = percent_encoding::percent_decode_str(rest).decode_utf8_lossy();
    let path = PathBuf::from(decoded.as_ref());
    // 须在资源目录之内（比较规范化之后之路径，防 `..` 穿越）
    let assets_canon = assets
        .canonicalize()
        .map_err(|e| format!("资源目录不可达：{e}"))?;
    let file_canon = path
        .canonicalize()
        .map_err(|e| format!("资源不存在：{e}"))?;
    if !file_canon.starts_with(&assets_canon) {
        return Err("资源路径越出语料资源目录，拒绝读取".into());
    }
    fs::read(&file_canon).map_err(|e| format!("读取资源失败：{e}"))
}

/// 资源目录 → `asset://` 绝对 URL 之前缀。
///
/// Tauri 之 asset 协议取请求之 `uri.path()` 与 scope（绝对路径 glob）比对，
/// 故 URL 须含绝对路径：`asset://localhost/<绝对路径>/…`。
/// 编码字符集与 Tauri 内部一致，中文等非 ASCII 字节原样保留（由 URL 解析还原）。
fn asset_url_prefix(assets: &Path) -> String {
    let path = assets.to_string_lossy();
    let encoded = utf8_percent_encode(&path, ENCODE_URI_COMPONENT).to_string();
    format!("asset://localhost/{encoded}/")
}

// ── 测试 ──────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    // ── 分块档式之测试夹具 ────────────────────────────────────────
    //
    // 正文分块之档有二式（见 `DocHead::chunks_per_file` 之注）：
    //   * **按块分档**（桌面端本地语料）：每块一档 `<n>.json`，内容为段落数组；
    //   * **归组**（移动端语料）：每 `per_file` 块并作一档 `g<k>.json`，
    //     内容为块数组。
    // CI 之桌面端构建复用**移动端**语料快照，故桌面端须两式皆可读 ——
    // 否则 Windows 包安装后「所有正文皆空」（此坑已踩，勿复）。

    /// 计数器（供临时目录之唯一命名）
    static SEQ: AtomicUsize = AtomicUsize::new(0);

    /// 建一临时语料包根目录（唯一，不与并行测试相撞）
    fn tmp_root(tag: &str) -> PathBuf {
        let n = SEQ.fetch_add(1, Ordering::SeqCst);
        let dir = std::env::temp_dir().join(format!(
            "yzj-corpus-{tag}-{}-{}",
            std::process::id(),
            n
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// 写最小之 manifest.json 与 index.bin（使 `Corpus::load` 可成）
    fn write_skeleton(root: &Path) {
        fs::write(
            root.join("manifest.json"),
            r#"{"version":1,"docCount":1,"assetCount":0,"totalChars":0,"totalJuan":0,"docs":[{"id":"t0001","title":"测试篇"}]}"#,
        )
        .unwrap();
        // 索引：magic "YZJI" + 版本 1 + 词条数 0 + 词典区长度 0
        let mut index = b"YZJI".to_vec();
        index.extend_from_slice(&1u32.to_le_bytes());
        index.extend_from_slice(&0u32.to_le_bytes());
        index.extend_from_slice(&0u32.to_le_bytes());
        fs::write(root.join("index.bin"), index).unwrap();
    }

    /// 一段之 JSON（与 `Paragraph` 之字段相应）
    fn para(text: &str) -> serde_json::Value {
        serde_json::json!({ "t": text, "level": 0 })
    }

    /// 建「按块分档」之语料包：`sutra/zh/t0001/<n>.json` ＋ head.json
    fn build_per_chunk_layout(root: &Path, chunks: &[Vec<&str>]) {
        let doc_dir = root.join("sutra/zh/t0001");
        fs::create_dir_all(&doc_dir).unwrap();
        for (i, chunk) in chunks.iter().enumerate() {
            let paras: Vec<serde_json::Value> = chunk.iter().map(|t| para(t)).collect();
            fs::write(
                doc_dir.join(format!("{i}.json")),
                serde_json::to_string(&paras).unwrap(),
            )
            .unwrap();
        }
        let head = serde_json::json!({
            "id": "t0001",
            "title": "测试篇",
            "chunks": chunks.len(),
            "paragraphCount": chunks.iter().map(|c| c.len()).sum::<usize>(),
        });
        fs::write(
            doc_dir.join("head.json"),
            serde_json::to_string(&head).unwrap(),
        )
        .unwrap();
    }

    /// 建「归组」之语料包：`sutra/zh/t0001/g<k>.json` ＋ head.json（记 `chunksPerFile`）
    fn build_grouped_layout(root: &Path, chunks: &[Vec<&str>], per_file: usize) {
        let doc_dir = root.join("sutra/zh/t0001");
        fs::create_dir_all(&doc_dir).unwrap();
        for (k, part) in chunks.chunks(per_file).enumerate() {
            let group: Vec<Vec<serde_json::Value>> = part
                .iter()
                .map(|chunk| chunk.iter().map(|t| para(t)).collect())
                .collect();
            fs::write(
                doc_dir.join(format!("g{k}.json")),
                serde_json::to_string(&group).unwrap(),
            )
            .unwrap();
        }
        let head = serde_json::json!({
            "id": "t0001",
            "title": "测试篇",
            "chunks": chunks.len(),
            "paragraphCount": chunks.iter().map(|c| c.len()).sum::<usize>(),
            "chunksPerFile": per_file,
        });
        fs::write(
            doc_dir.join("head.json"),
            serde_json::to_string(&head).unwrap(),
        )
        .unwrap();
    }

    /// 按块分档之包：块皆可读。
    #[test]
    fn test_doc_chunk_reads_per_chunk_layout() {
        let root = tmp_root("per");
        write_skeleton(&root);
        build_per_chunk_layout(&root, &[vec!["第一段", "第二段"], vec!["第三段"]]);
        let corpus = Corpus::load(root.clone()).unwrap();

        let head = corpus.doc_head("t0001", LANG_ZH).unwrap();
        assert_eq!(head.chunks, 2);
        assert_eq!(head.chunks_per_file, None, "按块分档之包不应记归组粒度");

        let c0 = corpus.doc_chunk("t0001", LANG_ZH, 0).unwrap();
        assert_eq!(c0.len(), 2);
        assert_eq!(c0[0].t, "第一段");
        let c1 = corpus.doc_chunk("t0001", LANG_ZH, 1).unwrap();
        assert_eq!(c1.len(), 1);
        assert_eq!(c1[0].t, "第三段");

        fs::remove_dir_all(&root).unwrap();
    }

    /// 归组之包：块皆可读（**CI 桌面端所用者正是此式**）。
    #[test]
    fn test_doc_chunk_reads_grouped_layout() {
        let root = tmp_root("grp");
        write_skeleton(&root);
        // 5 块、每档 2 块 → g0（2 块）、g1（2 块）、g2（1 块）
        let chunks = vec![
            vec!["第一段"],
            vec!["第二段"],
            vec!["第三段"],
            vec!["第四段"],
            vec!["第五段"],
        ];
        build_grouped_layout(&root, &chunks, 2);
        let corpus = Corpus::load(root.clone()).unwrap();

        let head = corpus.doc_head("t0001", LANG_ZH).unwrap();
        assert_eq!(head.chunks, 5);
        assert_eq!(head.chunks_per_file, Some(2));

        for (i, expect) in ["第一段", "第二段", "第三段", "第四段", "第五段"]
            .iter()
            .enumerate()
        {
            let c = corpus.doc_chunk("t0001", LANG_ZH, i).unwrap();
            assert_eq!(c.len(), 1, "第 {i} 块之段数有误");
            assert_eq!(&c[0].t, expect, "第 {i} 块之文字有误");
        }

        // 越界之块（末档已尽）须报错而非静默返回空
        assert!(corpus.doc_chunk("t0001", LANG_ZH, 5).is_err());

        fs::remove_dir_all(&root).unwrap();
    }

    /// 两式所读之块**内容必同** —— 归组只是并档，非改内容。
    #[test]
    fn test_both_layouts_yield_same_paragraphs() {
        let chunks = vec![vec!["甲", "乙"], vec!["丙"], vec!["丁", "戊", "己"]];
        let root_a = tmp_root("cmp-a");
        let root_b = tmp_root("cmp-b");
        write_skeleton(&root_a);
        write_skeleton(&root_b);
        build_per_chunk_layout(&root_a, &chunks);
        build_grouped_layout(&root_b, &chunks, 2);

        let a = Corpus::load(root_a.clone()).unwrap();
        let b = Corpus::load(root_b.clone()).unwrap();
        for i in 0..chunks.len() {
            let ca = a.doc_chunk("t0001", LANG_ZH, i).unwrap();
            let cb = b.doc_chunk("t0001", LANG_ZH, i).unwrap();
            let ta: Vec<&str> = ca.iter().map(|p| p.t.as_str()).collect();
            let tb: Vec<&str> = cb.iter().map(|p| p.t.as_str()).collect();
            assert_eq!(ta, tb, "第 {i} 块两式之内容相左");
        }

        fs::remove_dir_all(&root_a).unwrap();
        fs::remove_dir_all(&root_b).unwrap();
    }

    /// 全量合并（导出用）亦须两式皆可。
    #[test]
    fn test_doc_full_reads_grouped_layout() {
        let root = tmp_root("full");
        write_skeleton(&root);
        build_grouped_layout(&root, &[vec!["甲", "乙"], vec!["丙"]], 1);
        let corpus = Corpus::load(root.clone()).unwrap();
        let doc = corpus.doc_full("t0001", LANG_ZH).unwrap();
        let texts: Vec<&str> = doc.paragraphs.iter().map(|p| p.t.as_str()).collect();
        assert_eq!(texts, vec!["甲", "乙", "丙"]);
        fs::remove_dir_all(&root).unwrap();
    }

    /// 档式与读法相左时，**装载即报错** —— 宁启动即明言，
    /// 勿令读者见一片空白正文而不知其故（此坑已踩 2026-12-10，勿复）。
    ///
    /// 所造之坏包：内容实为归组档式（只有 `g0.json`），
    /// 然 `head.json` 未记 `chunksPerFile` —— 读法无从得知其为归组，
    /// 遂按块分档寻 `0.json` 而不得。此即「修复前」之情形。
    #[test]
    fn test_load_reports_unreadable_corpus() {
        let root = tmp_root("mismatch");
        write_skeleton(&root);
        let doc_dir = root.join("sutra/zh/t0001");
        fs::create_dir_all(&doc_dir).unwrap();
        // 只有归组档，无按块分档之 `0.json`
        fs::write(
            doc_dir.join("g0.json"),
            serde_json::to_string(&vec![vec![para("第一段")]]).unwrap(),
        )
        .unwrap();
        let head = serde_json::json!({
            "id": "t0001",
            "title": "测试篇",
            "chunks": 1,
            "paragraphCount": 1,
        });
        fs::write(
            doc_dir.join("head.json"),
            serde_json::to_string(&head).unwrap(),
        )
        .unwrap();

        let err = match Corpus::load(root.clone()) {
            Ok(_) => panic!("坏包应报错，而非静默空正文"),
            Err(err) => err,
        };
        assert!(
            err.contains("语料不可读"),
            "错误信息须明言「语料不可读」，实得：{err}"
        );

        fs::remove_dir_all(&root).unwrap();
    }

    /// 资源 URL 前缀须为绝对路径形态 —— asset 协议据此匹配 scope，
    /// 若为相对路径则无论 URL 写成何样皆不得其图。
    #[test]
    fn test_asset_url_prefix_is_absolute() {
        let prefix = asset_url_prefix(Path::new(
            "/Applications/阅藏.app/Contents/Resources/corpus/assets",
        ));
        assert!(
            prefix.starts_with("asset://localhost/"),
            "前缀形态有误：{prefix}"
        );
        assert!(prefix.ends_with('/'), "前缀须以斜杠收尾：{prefix}");

        // 斜杠等经百分号编码发出，asset 协议解码后取其路径，故解码后须为绝对路径
        let decoded = percent_encoding::percent_decode_str(&prefix["asset://localhost/".len()..])
            .decode_utf8_lossy();
        assert!(decoded.starts_with('/'), "解码后非绝对路径：{decoded}");
        assert!(decoded.contains("阅藏.app"), "路径有误：{decoded}");
    }

    /// 读资源字节：合法 URL 得字节；越出资源目录者拒绝。
    #[test]
    fn test_read_asset_bytes_rejects_path_escape() {
        let assets = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources/corpus/assets");
        if !assets.is_dir() {
            return; // 语料未构建，跳过
        }
        // 目录内之一**文件**（资源之下两层：`<类>/<子>/<名>.gif`）
        let mut file: Option<std::path::PathBuf> = None;
        'outer: for a in std::fs::read_dir(&assets).ok().into_iter().flatten() {
            let a = match a {
                Ok(e) => e.path(),
                Err(_) => continue,
            };
            if !a.is_dir() {
                continue;
            }
            for b in std::fs::read_dir(&a).ok().into_iter().flatten() {
                let b = match b {
                    Ok(e) => e.path(),
                    Err(_) => continue,
                };
                if b.is_file() {
                    file = Some(b);
                    break 'outer;
                }
                if b.is_dir() {
                    for c in std::fs::read_dir(&b).ok().into_iter().flatten() {
                        let c = match c {
                            Ok(e) => e.path(),
                            Err(_) => continue,
                        };
                        if c.is_file() {
                            file = Some(c);
                            break 'outer;
                        }
                    }
                }
            }
        }
        let Some(file) = file else {
            return; // 资源目录空，跳过
        };
        let encoded = percent_encoding::utf8_percent_encode(
            file.to_string_lossy().as_ref(),
            percent_encoding::NON_ALPHANUMERIC,
        )
        .to_string();
        let url = format!("asset://localhost/{encoded}");
        let bytes = read_asset_bytes(&url, &assets).expect("应读得到");
        assert!(!bytes.is_empty(), "字节不应为空");

        // 越界者（指向资源目录之外）须被拒
        let outside = std::env::temp_dir().join("yzj-outside.bin");
        let enc2 = percent_encoding::utf8_percent_encode(
            outside.to_string_lossy().as_ref(),
            percent_encoding::NON_ALPHANUMERIC,
        )
        .to_string();
        let bad = format!("asset://localhost/{enc2}");
        assert!(
            read_asset_bytes(&bad, &assets).is_err(),
            "越出资源目录者当被拒绝"
        );
    }

    /// 取文时资源占位须换成绝对 URL，且该 URL 所指之文件确实在包内。
    #[test]
    fn test_doc_assets_point_to_real_files() {
        let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources/corpus");
        if !root.join("manifest.json").exists() {
            return; // 语料未构建，跳过
        }
        let corpus = Corpus::load(root).unwrap();
        let head = corpus.doc_head("b0071", LANG_ZH).unwrap();
        let mut html = String::new();
        for i in 0..head.chunks {
            let chunk = corpus.doc_chunk("b0071", LANG_ZH, i).unwrap();
            for p in chunk.iter() {
                html.push_str(&p.t);
            }
        }

        let Some(pos) = html.find("asset://localhost/") else {
            panic!("正文配图未换成绝对 URL");
        };
        let url = &html[pos..];
        let end = url.find('"').unwrap();
        let url = &url[..end];
        let path = url.trim_start_matches("asset://localhost/");
        let path = percent_encoding::percent_decode_str(path).decode_utf8_lossy();
        assert!(Path::new(&*path).exists(), "资源不存在于包内：{path}");
    }

    // ── 分词之规范（与共享层 `search-spec.ts` 同）─────────────────

    /// 变音拉丁字母（梵文音译与咒音）皆为「西文字符」。
    ///
    /// **旧版 JS 侧限 ASCII**（`/[a-zA-Z0-9]/`），故 `āḥ`、`nāmo`
    /// 于 JS 无词而于 Python／Rust 有词 —— 三端检索结果相左。
    /// 语料前 1,500 篇含 8,832 个不同的变音拉丁词
    /// （`oṃ` 786 次、`hūṃ` 412 次、`svāhā` 379 次），故此非小事。
    #[test]
    fn test_tokenize_keeps_diacritic_latin() {
        assert_eq!(tokenize("āḥ"), vec!["āḥ"]);
        assert_eq!(tokenize("nāmo"), vec!["nāmo"]);
        assert_eq!(tokenize("oṃ hūṃ svāhā"), vec!["oṃ", "hūṃ", "svāhā"]);
    }

    /// 扩展区汉字（U+2B128 扩展 C、U+30000 扩展 G、U+32350 扩展 H）
    /// **属 CJK**，故取单字 —— 而非「西文词」。
    ///
    /// 旧版 CJK 区间止于扩展 B（U+2A6DF），故 U+2B128「𫄨」
    /// （语料中 2,124 次）被当作西文字符，与 JS 侧相左。
    #[test]
    fn test_tokenize_treats_ext_cjk_as_cjk() {
        assert_eq!(tokenize("12𫄨"), vec!["12", "𫄨"]);
        assert_eq!(tokenize("𰀀"), vec!["𰀀"]);
        assert_eq!(tokenize("𲍐"), vec!["𲍐"]);
    }

    /// 数字亦为「西文字符」（`\p{N}`）。
    #[test]
    fn test_tokenize_keeps_digits() {
        assert_eq!(tokenize("12 345"), vec!["12", "345"]);
    }

    // ── 摘录之序（与共享层 `snippet.ts` 同）──────────────────────

    /// 摘录之序须与 JS 侧 `buildSnippet` 同：**全篇先整串、再按词序全篇找词**。
    ///
    /// 旧法「逐块扫（每块先整串、后逐词）」，故整串命中于第 2 块而
    /// 某词命中于第 1 块时，桌面端取后者、移动端取前者 ——
    /// 同一次检索两端摘录相左。
    #[test]
    fn test_snippet_prefers_whole_query_over_earlier_token() {
        let root = tmp_root("snip");
        write_skeleton(&root);
        // 第 1 块含词「须菩提」；第 2 块含**整串**「须菩提摩诃」
        build_per_chunk_layout(
            &root,
            &[
                vec!["尔时须菩提白佛言"],
                vec!["是时须菩提摩诃萨问于佛"],
            ],
        );
        let corpus = Corpus::load(root.clone()).unwrap();

        let s = snippet(&corpus, "t0001", "须菩提摩诃", 40);
        assert!(
            s.contains("<mark>须菩提摩诃</mark>"),
            "整串命中（在第 2 块）当优先于词命中（在第 1 块），实得：{s}"
        );
        assert!(
            !s.contains("白佛言"),
            "不应取第 1 块之词命中，实得：{s}"
        );
        fs::remove_dir_all(&root).unwrap();
    }

    /// 整串不命中时，按**词序**全篇找词（长词优先，单字跳过）。
    ///
    /// **词为主、篇为辅** —— 即：先依词序取**首个**长词，
    /// 再于**全篇**寻之（JS 侧 `buildSnippet` 之第 2 步同）。
    /// 故「首个词」命中于第 2 块而「次个词」命中于第 1 块时，
    /// 取**前者** —— 旧法「逐块扫」则取后者，两端之摘录相左。
    #[test]
    fn test_snippet_falls_back_to_token_in_query_order() {
        let root = tmp_root("snip2");
        write_skeleton(&root);
        // 第 1 块含**次个**词「摩诃」；第 2 块含**首个**词「须菩」
        build_per_chunk_layout(
            &root,
            &[vec!["摩诃萨问于佛"], vec!["尔时须菩提白佛言"]],
        );
        let corpus = Corpus::load(root.clone()).unwrap();

        // 查询「须菩提 摩诃萨」：整串不命中；
        // 词序（tokenize 之序）之首个长词为「须菩」（单字「须」跳过），
        // 命中于第 2 块 —— 故取第 2 块，非第 1 块之「摩诃」
        let s = snippet(&corpus, "t0001", "须菩提 摩诃萨", 40);
        assert!(
            s.contains("<mark>须菩</mark>"),
            "摘录应高亮首个长词「须菩」，实得：{s}"
        );
        assert!(
            !s.contains("问于佛"),
            "不应取次个词之命中（第 1 块），实得：{s}"
        );
        fs::remove_dir_all(&root).unwrap();
    }

    /// 摘录之正文剥除须用 **`export::strip_tags`**（与导出、移动端同）。
    ///
    /// 旧法 `corpus.rs` 另存一份（不换行、不还原 `&#39;`），
    /// 故同一段经文在「导出／桌面检索」四种形态互异。
    #[test]
    fn test_snippet_uses_export_strip_tags() {
        let root = tmp_root("snip3");
        write_skeleton(&root);
        build_per_chunk_layout(&root, &[vec!["<p>甲乙</p>丙"]]);
        let corpus = Corpus::load(root.clone()).unwrap();

        // 无词可切 ⇒ 取首段；其剥除结果须为导出之语义（`</p>` → 换行）。
        // 旧法（`corpus.rs` 私有之 `strip_tags`）不换行，故得「甲乙丙」——
        // 与导出、移动端相左。今二者同。
        let s = snippet(&corpus, "t0001", "!!", 40);
        assert_eq!(
            s, "甲乙\n丙",
            "摘录之剥除须与导出同（`</p>` → 换行），实得：{s:?}"
        );
        fs::remove_dir_all(&root).unwrap();
    }

    /// 高亮之处须以**码点**计 —— 旧法以字节偏移代入，
    /// 中文命中处之截取与高亮皆错位。
    #[test]
    fn test_snippet_highlight_uses_codepoint_offsets() {
        let root = tmp_root("snip4");
        write_skeleton(&root);
        build_per_chunk_layout(&root, &[vec!["观自在菩萨行深般若波罗蜜多时"]]);
        let corpus = Corpus::load(root.clone()).unwrap();

        let s = snippet(&corpus, "t0001", "菩萨", 40);
        assert!(
            s.contains("<mark>菩萨</mark>"),
            "高亮须落在「菩萨」二字上，实得：{s}"
        );
        fs::remove_dir_all(&root).unwrap();
    }

    // ── 缓存之有界（LRU）─────────────────────────────────────────

    /// 块缓存须有界 —— 否则长会话内存单调增长。
    #[test]
    fn test_chunk_cache_is_bounded() {
        let root = tmp_root("lru");
        write_skeleton(&root);
        // 造 CHUNK_CACHE_MAX + 20 块
        let n = CHUNK_CACHE_MAX + 20;
        let chunks: Vec<Vec<&str>> = (0..n).map(|_| vec!["第段"]).collect();
        build_per_chunk_layout(&root, &chunks);
        let corpus = Corpus::load(root.clone()).unwrap();

        for i in 0..n {
            corpus.doc_chunk("t0001", LANG_ZH, i).unwrap();
        }
        let cached = lock(&corpus.chunks_cache).len();
        assert!(
            cached <= CHUNK_CACHE_MAX,
            "块缓存须有界（上限 {CHUNK_CACHE_MAX}），实得 {cached} 项"
        );
        fs::remove_dir_all(&root).unwrap();
    }

    /// 归组档缓存须有界（与 JS 侧 `GROUP_CACHE_MAX` 同）。
    #[test]
    fn test_group_cache_is_bounded() {
        let root = tmp_root("lru2");
        write_skeleton(&root);
        let n = GROUP_CACHE_MAX + 5;
        let chunks: Vec<Vec<&str>> = (0..n).map(|_| vec!["第段"]).collect();
        build_grouped_layout(&root, &chunks, 1);
        let corpus = Corpus::load(root.clone()).unwrap();

        for i in 0..n {
            corpus.doc_chunk("t0001", LANG_ZH, i).unwrap();
        }
        let cached = lock(&corpus.groups_cache).len();
        assert!(
            cached <= GROUP_CACHE_MAX,
            "归组档缓存须有界（上限 {GROUP_CACHE_MAX}），实得 {cached} 项"
        );
        fs::remove_dir_all(&root).unwrap();
    }

    // ── 检索之端到端（惰性索引 → 命中）──────────────────────────

    /// 写一份 `index.bin`（**与写入端 `binary_index.py` 同式**）：
    /// 词条按「码点数降序、同码点数按码点序升序」排，
    /// 倒排以 delta varint 编码。
    fn write_index(path: &Path, terms: &[(&str, &[u32])]) {
        // 依写入端之序排（`-码点数, 码点序`）
        let mut sorted: Vec<(&str, &[u32])> = terms.to_vec();
        sorted.sort_by(|a, b| {
            let (ac, bc) = (a.0.chars().count(), b.0.chars().count());
            bc.cmp(&ac).then_with(|| a.0.as_bytes().cmp(b.0.as_bytes()))
        });

        let mut dict: Vec<u8> = Vec::new();
        for (term, ids) in &sorted {
            let tb = term.as_bytes();
            dict.push(tb.len() as u8);
            dict.extend_from_slice(tb);
            dict.extend_from_slice(&(ids.len() as u32).to_le_bytes());
            let mut prev = 0u32;
            for id in *ids {
                let d = id - prev;
                prev = *id;
                // LEB128
                let mut v = d;
                loop {
                    let byte = (v & 0x7F) as u8;
                    v >>= 7;
                    if v != 0 {
                        dict.push(byte | 0x80);
                    } else {
                        dict.push(byte);
                        break;
                    }
                }
            }
        }

        let mut out: Vec<u8> = b"YZJI".to_vec();
        out.extend_from_slice(&1u32.to_le_bytes());
        out.extend_from_slice(&(sorted.len() as u32).to_le_bytes());
        out.extend_from_slice(&(dict.len() as u32).to_le_bytes());
        out.extend_from_slice(&dict);
        fs::write(path, out).unwrap();
    }

    /// 检索之端到端：惰性索引 → 命中 → 排序。
    ///
    /// 以手写之小索引验之 —— 故不依赖语料包（语料未构建时亦可跑）。
    #[test]
    fn test_search_over_lazy_index() {
        let root = tmp_root("search");
        // 两篇：t0001（金刚般若波罗蜜经）、t0002（心经）
        fs::write(
            root.join("manifest.json"),
            r#"{"version":1,"docCount":2,"assetCount":0,"totalChars":0,"totalJuan":0,"docs":[
                {"id":"t0001","title":"金刚般若波罗蜜经","canon":"T0235"},
                {"id":"t0002","title":"般若波罗蜜多心经","canon":"T0251"}]}"#,
        )
        .unwrap();
        write_index(
            &root.join("index.bin"),
            &[
                ("般若", &[0, 1]),
                ("般若波", &[0]),
                ("金刚般若波罗蜜经", &[0]),
                ("心经", &[1]),
                ("般若波罗蜜多心经", &[1]),
                // 标识类词（藏经编号）—— 写入端网开一面，故单篇命中亦在索引中
                ("t0235", &[0]),
            ],
        );
        for (id, title) in [("t0001", "金刚般若波罗蜜经"), ("t0002", "般若波罗蜜多心经")] {
            let doc_dir = root.join("sutra/zh").join(id);
            fs::create_dir_all(&doc_dir).unwrap();
            fs::write(
                doc_dir.join("0.json"),
                serde_json::to_string(&vec![para(title)]).unwrap(),
            )
            .unwrap();
            fs::write(
                doc_dir.join("head.json"),
                serde_json::to_string(&serde_json::json!({
                    "id": id, "title": title, "chunks": 1, "paragraphCount": 1
                }))
                .unwrap(),
            )
            .unwrap();
        }

        let corpus = Corpus::load(root.clone()).unwrap();
        assert_eq!(corpus.index.term_count(), 6, "索引之词条数有误");

        // 检「般若」：两篇皆命中
        let r = search(&corpus, "般若", 10).expect("检索失败");
        assert_eq!(r.total, 2, "「般若」应命中二篇");
        assert!(r.hits.iter().any(|h| h.id == "t0001"));
        assert!(r.hits.iter().any(|h| h.id == "t0002"));

        // 检题名全同者当居首
        let r = search(&corpus, "金刚般若波罗蜜经", 10).expect("检索失败");
        assert!(!r.hits.is_empty());
        assert_eq!(r.hits[0].id, "t0001", "题名全同者当居首");

        // 检编号（标识类词，单篇命中亦须可检）
        let r = search(&corpus, "T0235", 10).expect("检索失败");
        assert!(r.hits.iter().any(|h| h.canon == "T0235"), "编号须可检");

        // 摘录：命中处当有高亮
        let s = snippet(&corpus, "t0001", "般若", 40);
        assert!(s.contains("<mark>般若</mark>"), "摘录须含高亮，实得：{s}");

        fs::remove_dir_all(&root).unwrap();
    }
}
