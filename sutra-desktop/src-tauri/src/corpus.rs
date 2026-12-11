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

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use percent_encoding::{utf8_percent_encode, AsciiSet, NON_ALPHANUMERIC};
use serde::{Deserialize, Serialize};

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

/// 倒排索引：词 → 篇目下标列表。
pub struct InvertedIndex {
    /// 词 → 篇目下标列表
    terms: HashMap<String, Vec<u32>>,
}

impl InvertedIndex {
    fn parse(bytes: &[u8]) -> Result<Self, String> {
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

        let mut terms: HashMap<String, Vec<u32>> = HashMap::with_capacity(n_terms);
        let mut off = 16usize;
        let end = 16 + dict_len;

        while off < end {
            let term_len = bytes[off] as usize;
            off += 1;
            if off + term_len + 4 > end {
                return Err("索引字典区截断".into());
            }
            let term = std::str::from_utf8(&bytes[off..off + term_len])
                .map_err(|_| "索引词条非 UTF-8".to_string())?
                .to_string();
            off += term_len;

            let n_docs = u32::from_le_bytes(bytes[off..off + 4].try_into().unwrap()) as usize;
            off += 4;

            let mut ids = Vec::with_capacity(n_docs);
            let mut prev: u32 = 0;
            for _ in 0..n_docs {
                let (value, consumed) = read_varint(&bytes[off..end])?;
                off += consumed;
                prev = prev.checked_add(value).ok_or("索引 delta 溢出")?;
                ids.push(prev);
            }
            terms.insert(term, ids);
        }

        Ok(Self { terms })
    }

    fn get(&self, term: &str) -> Option<&Vec<u32>> {
        self.terms.get(term)
    }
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

// ── 语料 ──────────────────────────────────────────────────────────

pub struct Corpus {
    pub root: PathBuf,
    pub manifest: Manifest,
    pub index: InvertedIndex,
    /// 篇目 id → 下标
    pub by_id: HashMap<String, usize>,
    /// 资源占位（`asset://`）→ 运行时绝对 URL 之前缀
    pub asset_prefix: String,
    /// 篇首档缓存：id → 元数据与块数
    heads_cache: Mutex<HashMap<String, Arc<DocHead>>>,
    /// 块缓存：`<id>/<n>` → 段落数组
    chunks_cache: Mutex<HashMap<String, Arc<Vec<Paragraph>>>>,
    /// 归组档缓存：`<lang>/<id>/g<k>` → 块数组（归组格式者用之）
    groups_cache: Mutex<HashMap<String, Arc<Vec<Vec<Paragraph>>>>>,
}

use std::sync::Arc;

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
        let index = InvertedIndex::parse(&index_bytes)?;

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
            heads_cache: Mutex::new(HashMap::new()),
            chunks_cache: Mutex::new(HashMap::new()),
            groups_cache: Mutex::new(HashMap::new()),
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
        if let Some(head) = self.heads_cache.lock().unwrap().get(&key) {
            return Ok(head.clone());
        }
        let path = self.root.join("sutra").join(lang).join(id).join("head.json");
        let raw =
            fs::read_to_string(&path).map_err(|e| format!("读取篇目 {id}（{lang}）失败：{e}"))?;
        let head: DocHead =
            serde_json::from_str(&raw).map_err(|e| format!("解析篇目 {id}（{lang}）失败：{e}"))?;
        let head = Arc::new(head);
        self.heads_cache
            .lock()
            .unwrap()
            .insert(key, head.clone());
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
        if let Some(chunk) = self.chunks_cache.lock().unwrap().get(&key) {
            return Ok(chunk.clone());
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
        self.chunks_cache
            .lock()
            .unwrap()
            .insert(key, chunk.clone());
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
        if let Some(group) = self.groups_cache.lock().unwrap().get(&key) {
            return Ok(group.clone());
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
        self.groups_cache
            .lock()
            .unwrap()
            .insert(key, group.clone());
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

const STOP_CHARS: &str = "的了是在和与及或而之其此则为以于乎者也矣焉哉邪耶耳而已又亦且夫盖凡若诸彼其中之者一二三四五六七八九十百千万亿零〇";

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

fn is_cjk(ch: char) -> bool {
    let cp = ch as u32;
    (0x3400..=0x4DBF).contains(&cp)
        || (0x4E00..=0x9FFF).contains(&cp)
        || (0xF900..=0xFAFF).contains(&cp)
        || (0x20000..=0x2A6DF).contains(&cp)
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
        } else if ch.is_alphanumeric() {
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
pub fn search(corpus: &Corpus, query: &str, limit: usize) -> SearchResult {
    let started = std::time::Instant::now();
    let query = query.trim();
    if query.is_empty() {
        return SearchResult {
            hits: Vec::new(),
            total: 0,
            elapsed_ms: 0,
        };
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
        for &id in ids {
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
        let meta = &corpus.manifest.docs[*id as usize];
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
    let hits: Vec<SearchHit> = ranked
        .iter()
        .take(limit)
        .map(|&(id, score)| {
            let meta = &corpus.manifest.docs[id as usize];
            SearchHit {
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
            }
        })
        .collect();

    SearchResult {
        hits,
        total,
        elapsed_ms: started.elapsed().as_millis() as u64,
    }
}

// ── 摘录 ──────────────────────────────────────────────────────────

/// 取命中词周围的正文片段，并以 <mark> 高亮。
///
/// 正文分块存储，故逐块寻之 —— 至命中乃止，不待全篇皆载。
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
            return chunk.first().map(|p| p.t.clone()).unwrap_or_default();
        }
        return String::new();
    }

    // 逐块寻之：先逐段全等，后逐词
    for ci in 0..head.chunks {
        let chunk = match corpus.doc_chunk(id, LANG_ZH, ci) {
            Ok(c) => c,
            Err(_) => continue,
        };
        for para in chunk.iter() {
            let plain = strip_tags(&para.t);
            if let Some(pos) = plain.to_lowercase().find(&lowered) {
                return highlight(&plain, pos, pos + lowered.len(), radius);
            }
        }
        for para in chunk.iter() {
            let plain = strip_tags(&para.t);
            let lower = plain.to_lowercase();
            for tok in &tokens {
                if tok.chars().count() < 2 {
                    continue;
                }
                if let Some(pos) = lower.find(tok) {
                    return highlight(&plain, pos, pos + tok.len(), radius);
                }
            }
        }
    }

    // 皆未命中：取首块之首段
    corpus
        .doc_chunk(id, LANG_ZH, 0)
        .ok()
        .and_then(|c| c.first().map(|p| strip_tags(&p.t)))
        .unwrap_or_default()
}

/// 去掉 HTML 标签，仅留文字。
fn strip_tags(html: &str) -> String {
    let mut out = String::with_capacity(html.len());
    let mut in_tag = false;
    for ch in html.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    // 还原实体
    out.replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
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
}
