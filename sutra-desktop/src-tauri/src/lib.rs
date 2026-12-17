//! 阅藏 · 桌面端主进程
//!
//! 职责：
//!   * 装载随包内置的语料（3,684 篇 / 1,338 幅配图）
//!   * 提供离线全文检索
//!   * 以自定义协议 `asset://` 提供配图
//!   * 书架、阅读进度、批注的本地持久化
//!   * 导出（Markdown / 纯文本）

pub mod corpus;
pub mod export;
mod lru;

use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::Arc;

use corpus::{search, snippet, Corpus, DocMeta};
use serde::{Deserialize, Serialize};
use tauri::{Emitter, Manager, State};

// ── 本地状态（书架 / 进度 / 热度 / 批注 / 纠错）────────────────

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalState {
    /// 书架：篇目 id → 加入时间（毫秒时间戳）
    #[serde(default)]
    pub shelf: HashMap<String, i64>,
    /// 阅读进度：篇目 id → 已读段落序号
    #[serde(default)]
    pub progress: HashMap<String, u32>,
    /// 热度：篇目 id → 本机阅读次数
    /// （『大家热度』之本机记录，上报通道既通后并入汇总）
    #[serde(default)]
    pub hot: HashMap<String, i64>,
    /// 批注：篇目 id → 批注列表
    #[serde(default)]
    pub annotations: HashMap<String, Vec<Annotation>>,
    /// 纠错：篇目 id → 纠错列表
    #[serde(default)]
    pub errata: HashMap<String, Vec<Errata>>,
    /// 最后所读之篇（启动默认开首页，续读经侧栏「已读」）
    #[serde(default)]
    pub last_read: Option<LastRead>,
    /// 最近阅读之篇（**最近者在前**；封顶 `RECENT_READS_MAX` 篇）
    ///
    /// 曩者唯记「最后所读之篇」（`last_read`，单一锚点）——
    /// 一锚不足陈「最近阅读」之列表，故另记此表。
    #[serde(default)]
    pub recent_reads: Vec<LastRead>,
}

/// 「最近阅读」之表之封顶（保留最近之若干篇，余者弃之）。
///
/// ⚠ **须与前端之 `RECENT_READS_MAX` 同值**
/// （`packages/sutra-shared/src/lib/recent-reads.ts`）——
/// 桌面端之列表由本侧之表而来，两端同封顶方无参差。
const RECENT_READS_MAX: usize = 50;

/// 记入「最近阅读」——**最近者在前**。
///
/// 同篇再读则**移至其首而不复记**；表满则弃其末（最旧者）。
///
/// ⚠ **两端须同此一实现** —— 移动端之 JS 侧
/// （`sutra-app/src/lib/api.ts` 之 `bumpHot`）依共享层之
/// `touchRecent`，故列表之序两端必同。
fn touch_recent(recent: &mut Vec<LastRead>, id: &str, now: i64) {
    recent.retain(|r| r.id != id);
    recent.insert(0, LastRead { id: id.to_string(), at: now });
    recent.truncate(RECENT_READS_MAX);
}

/// 纠错：读者所指出之正文讹误。
///
/// 与批注同类而异用 —— 批注为随读随记，纠错则关乎正文之正误，
/// 故顶部另设「纠错」通览之门，汇列全站之纠错以待修订。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Errata {
    /// 唯一随机标识（如「e-7f3a9c2b」），供引用与去重
    pub id: String,
    /// 篇目 id
    pub doc: String,
    /// 篇名（冗余存之，通览时不须逐篇查表）
    pub title: String,
    /// 段落序号（定位锚点）
    pub paragraph: u32,
    /// 被选中的原文
    pub quote: String,
    /// 纠错之言
    pub note: String,
    /// 创建时间（毫秒时间戳）
    pub created_at: i64,
}

/// 最后所读之篇。
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LastRead {
    pub id: String,
    /// 记录时间（毫秒时间戳）
    pub at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Annotation {
    /// 段落序号（定位锚点）
    pub paragraph: u32,
    /// 被选中的原文
    pub quote: String,
    /// 批注内容
    pub note: String,
    /// 颜色标记：jade / gold / violet / cinnabar
    #[serde(default = "default_color")]
    pub color: String,
    /// 是否为划线（选中之文字加横线，而不仅是批注）
    #[serde(default)]
    pub underline: bool,
    /// 创建时间
    pub created_at: i64,
}

fn default_color() -> String {
    "jade".into()
}

pub struct AppState {
    corpus: Arc<Corpus>,
    state_path: PathBuf,
    local: Mutex<LocalState>,
}

use std::sync::Mutex;

impl AppState {
    fn load_local(path: &PathBuf) -> LocalState {
        fs::read_to_string(path)
            .ok()
            .and_then(|raw| serde_json::from_str(&raw).ok())
            .unwrap_or_default()
    }

    fn save_local(&self) -> Result<(), String> {
        let local = corpus::lock(&self.local);
        let raw = serde_json::to_string_pretty(&*local).map_err(|e| e.to_string())?;
        if let Some(parent) = self.state_path.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        fs::write(&self.state_path, raw).map_err(|e| e.to_string())
    }
}

// ── 命令 ──────────────────────────────────────────────────────────

/// 合并新旧之阅读进度 —— **只增不减**。
///
/// 读者向上翻阅时，所记进度仍守其最高处，
/// 免得回翻几页便前功尽弃。故取二者之较大者。
///
/// （前端 `App.tsx` 之 `setProgress` 与 `Reader.tsx` 之进度显示
/// 皆循同一法则 —— 三处须一致。）
fn merge_progress(prev: u32, next: u32) -> u32 {
    next.max(prev)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CorpusInfo {
    pub doc_count: usize,
    pub asset_count: usize,
    pub total_chars: u64,
    pub total_juan: u64,
    pub version: u32,
    /// 资源之绝对 URL 前缀（`asset://localhost/<绝对路径>/`）。
    /// Tauri 之 `asset://` 协议以请求之 `uri.path()` 与 scope（绝对路径 glob）
    /// 比对，故前端不能自造相对路径，须以此绝对前缀拼接。
    pub asset_prefix: String,
}

/// 语料概况（启动时取一次）。
#[tauri::command]
fn corpus_info(state: State<'_, AppState>) -> CorpusInfo {
    let m = &state.corpus.manifest;
    CorpusInfo {
        doc_count: m.doc_count,
        asset_count: m.asset_count,
        total_chars: m.total_chars,
        total_juan: m.total_juan,
        version: m.version,
        asset_prefix: state.corpus.asset_prefix.clone(),
    }
}

/// 全部篇目的元数据（不含正文，供前端构建目录树）。
#[tauri::command]
fn all_docs(state: State<'_, AppState>) -> Vec<DocMeta> {
    state.corpus.manifest.docs.clone()
}

/// 语言参数之归一：仅认 `tw`（繁体），余者皆以简体（默认阅读）应之。
fn norm_lang(lang: Option<String>) -> &'static str {
    match lang.as_deref() {
        Some("tw") => "tw",
        _ => corpus::LANG_ZH,
    }
}

/// 单篇之篇首档（元数据、块数、标题目次）。
///
/// 正文分块存储（`sutra/<lang>/<id>/head.json`），故取文须先取篇首档
/// （知块数与篇目），再按需取其块 —— 无须一次载入全文。
#[tauri::command]
fn get_doc_head(
    id: String,
    lang: Option<String>,
    state: State<'_, AppState>,
) -> Result<corpus::DocHead, String> {
    let head = state.corpus.doc_head(&id, norm_lang(lang))?;
    Ok((*head).clone())
}

/// 单篇正文之某一块（`sutra/<lang>/<id>/<n>.json`）。
#[tauri::command]
fn get_doc_chunk(
    id: String,
    index: usize,
    lang: Option<String>,
    state: State<'_, AppState>,
) -> Result<Vec<corpus::Paragraph>, String> {
    let chunk = state.corpus.doc_chunk(&id, norm_lang(lang), index)?;
    Ok((*chunk).clone())
}

/// 单篇正文（全量，兼容旧调用；大篇甚重，勿常用）。
#[tauri::command]
fn get_doc(id: String, lang: Option<String>, state: State<'_, AppState>) -> Result<corpus::Doc, String> {
    let doc = state.corpus.doc_full(&id, norm_lang(lang))?;
    Ok(doc)
}

/// 离线全文检索。
#[tauri::command]
fn search_docs(
    query: String,
    limit: Option<usize>,
    state: State<'_, AppState>,
) -> Result<corpus::SearchResult, String> {
    let mut result = search(&state.corpus, &query, limit.unwrap_or(50).min(300))?;
    // 补摘录（逐块寻之，至命中乃止）
    for hit in result.hits.iter_mut() {
        hit.snippet = snippet(&state.corpus, &hit.id, &query, 40);
    }
    Ok(result)
}

/// 取某个篇目的摘录（用于「在某篇内定位」）。
#[tauri::command]
fn doc_snippet(id: String, query: String, state: State<'_, AppState>) -> Result<String, String> {
    Ok(snippet(&state.corpus, &id, &query, 60))
}

/// 取全部本地状态（书架 / 进度 / 批注）。
#[tauri::command]
fn get_local(state: State<'_, AppState>) -> LocalState {
    corpus::lock(&state.local).clone()
}

/// 整体替换本地状态。
#[tauri::command]
fn set_local(local: LocalState, state: State<'_, AppState>) -> Result<(), String> {
    {
        let mut guard = corpus::lock(&state.local);
        *guard = local;
    }
    state.save_local()
}

/// 加入 / 移出书架。
#[tauri::command]
fn toggle_shelf(id: String, state: State<'_, AppState>) -> Result<LocalState, String> {
    {
        let mut local = corpus::lock(&state.local);
        if local.shelf.contains_key(&id) {
            local.shelf.remove(&id);
        } else {
            let now = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_millis() as i64)
                .unwrap_or(0);
            local.shelf.insert(id, now);
        }
    }
    state.save_local()?;
    Ok(corpus::lock(&state.local).clone())
}

/// 热度 +1：读者开启某篇正文时，本机阅读次数加一。
///
/// 『大家热度』之本机记录，上报通道既通后并入汇总。
#[tauri::command]
fn bump_hot(id: String, state: State<'_, AppState>) -> Result<LocalState, String> {
    {
        let mut local = corpus::lock(&state.local);
        *local.hot.entry(id.clone()).or_insert(0) += 1;
        // **开篇即记入「最近阅读」** —— 读者开启某篇正文，
        // 即其「最近阅读」也（与移动端同，见 `touch_recent`）。
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);
        touch_recent(&mut local.recent_reads, &id, now);
    }
    state.save_local()?;
    Ok(corpus::lock(&state.local).clone())
}

/// 记录阅读进度。
#[tauri::command]
fn set_progress(id: String, paragraph: u32, state: State<'_, AppState>) -> Result<(), String> {
    {
        let mut local = corpus::lock(&state.local);
        // 进度**只增不减** —— 读者向上翻阅时，所记进度仍守其最高处，
        // 免得回翻几页便前功尽弃。
        let prev = local.progress.get(&id).copied().unwrap_or(0);
        local.progress.insert(id.clone(), merge_progress(prev, paragraph));
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);
        local.last_read = Some(LastRead { id, at: now });
    }
    state.save_local()
}

/// 新增批注。
#[tauri::command]
fn add_annotation(
    id: String,
    annotation: Annotation,
    state: State<'_, AppState>,
) -> Result<LocalState, String> {
    {
        let mut local = corpus::lock(&state.local);
        local
            .annotations
            .entry(id)
            .or_default()
            .push(annotation);
    }
    state.save_local()?;
    Ok(corpus::lock(&state.local).clone())
}

/// 删除批注。
#[tauri::command]
fn remove_annotation(
    id: String,
    index: usize,
    state: State<'_, AppState>,
) -> Result<LocalState, String> {
    {
        let mut local = corpus::lock(&state.local);
        if let Some(list) = local.annotations.get_mut(&id) {
            if index < list.len() {
                list.remove(index);
            }
        }
    }
    state.save_local()?;
    Ok(corpus::lock(&state.local).clone())
}

/// 新增纠错。
///
/// `id` 为篇目 id（与批注同例），纠错之唯一随机标识则存于 `errata.id`
/// —— 前端生成，此处只校验其非空，且不录重复者。
#[tauri::command]
fn add_errata(
    id: String,
    errata: Errata,
    state: State<'_, AppState>,
) -> Result<LocalState, String> {
    if errata.id.trim().is_empty() {
        return Err("纠错须有唯一标识".into());
    }
    {
        let mut local = corpus::lock(&state.local);
        let list = local.errata.entry(id).or_default();
        // 标识重复者不录（避免同一条纠错被重复提交）
        if !list.iter().any(|e| e.id == errata.id) {
            list.push(errata);
        }
    }
    state.save_local()?;
    Ok(corpus::lock(&state.local).clone())
}

/// 删除纠错（依其唯一标识）。
#[tauri::command]
fn remove_errata(
    id: String,
    errata_id: String,
    state: State<'_, AppState>,
) -> Result<LocalState, String> {
    {
        let mut local = corpus::lock(&state.local);
        if let Some(list) = local.errata.get_mut(&id) {
            list.retain(|e| e.id != errata_id);
        }
    }
    state.save_local()?;
    Ok(corpus::lock(&state.local).clone())
}

// ── 导出 ──────────────────────────────────────────────────────────

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportResult {
    pub path: String,
    pub bytes: usize,
    pub docs: usize,
}

/// 导出所选篇目为 Markdown。
#[tauri::command]
fn export_markdown(
    ids: Vec<String>,
    path: String,
    title: Option<String>,
    state: State<'_, AppState>,
) -> Result<ExportResult, String> {
    // 格式经共享层之规范（实现于 `export.rs`，金标准见
    // `packages/sutra-shared/src/lib/export.test.ts` 与
    // `tests/export_test.rs`）—— 两端必同。
    let mut docs = Vec::new();
    for id in &ids {
        let Ok(doc) = state.corpus.doc_full(id, corpus::LANG_ZH) else {
            continue;
        };
        let paras = doc
            .paragraphs
            .iter()
            .map(|p| export::Para {
                t: p.t.clone(),
                level: p.level,
            })
            .collect();
        docs.push((doc.meta.clone(), paras));
    }
    let count = docs.len();
    let out = export::render_markdown(&docs, title.as_deref());
    let bytes = out.len();
    fs::write(&path, out).map_err(|e| format!("写入失败：{e}"))?;
    Ok(ExportResult {
        path,
        bytes,
        docs: count,
    })
}

/// 导出所选篇目为纯文本。
#[tauri::command]
fn export_text(
    ids: Vec<String>,
    path: String,
    state: State<'_, AppState>,
) -> Result<ExportResult, String> {
    // 格式经共享层之规范（实现于 `export.rs`）
    let mut docs = Vec::new();
    for id in &ids {
        let Ok(doc) = state.corpus.doc_full(id, corpus::LANG_ZH) else {
            continue;
        };
        let paras = doc
            .paragraphs
            .iter()
            .map(|p| export::Para {
                t: p.t.clone(),
                level: p.level,
            })
            .collect();
        docs.push((doc.meta.clone(), paras));
    }
    let count = docs.len();
    let out = export::render_text(&docs);
    let bytes = out.len();
    fs::write(&path, out).map_err(|e| format!("写入失败：{e}"))?;
    Ok(ExportResult {
        path,
        bytes,
        docs: count,
    })
}

/// 导出摘录（批注）为 Markdown。
#[tauri::command]
fn export_annotations(
    path: String,
    state: State<'_, AppState>,
) -> Result<ExportResult, String> {
    let local = corpus::lock(&state.local);
    // 格式经共享层之规范（实现于 `export.rs`）—— 与移动端必同
    // （此前移动端缺题署行，差异即重复实现所致，已修）。
    let mut docs = Vec::new();
    let mut count = 0usize;

    // 依篇目顺序输出
    for meta in &state.corpus.manifest.docs {
        let Some(list) = local.annotations.get(&meta.id) else {
            continue;
        };
        if list.is_empty() {
            continue;
        }
        let anns = list
            .iter()
            .map(|a| export::Ann {
                quote: a.quote.clone(),
                note: a.note.clone(),
                underline: a.underline,
            })
            .collect();
        count += list.len();
        docs.push((meta.clone(), anns));
    }
    let out = export::render_annotations(&docs);
    let bytes = out.len();
    fs::write(&path, out).map_err(|e| format!("写入失败：{e}"))?;
    Ok(ExportResult {
        path,
        bytes,
        docs: count,
    })
}

/// 导出纠错为 Markdown。
///
/// ⚠ **曩者无此通路** —— 共享层 `export.ts` 之 `renderErrata` 有格式而无
/// 消费者，故读者所指出之讹误无从带走（纠错乃读者反馈之正式通道）。
/// 今接线，与 `export_annotations` 同法。
#[tauri::command]
fn export_errata(
    path: String,
    state: State<'_, AppState>,
) -> Result<ExportResult, String> {
    let local = corpus::lock(&state.local);
    let mut docs = Vec::new();
    let mut count = 0usize;

    // 依篇目顺序输出（与批注导出同法）
    for meta in &state.corpus.manifest.docs {
        let Some(list) = local.errata.get(&meta.id) else {
            continue;
        };
        if list.is_empty() {
            continue;
        }
        let errs = list
            .iter()
            .map(|e| export::Err {
                quote: e.quote.clone(),
                note: e.note.clone(),
            })
            .collect();
        count += list.len();
        docs.push((meta.clone(), errs));
    }
    let out = export::render_errata(&docs);
    let bytes = out.len();
    fs::write(&path, out).map_err(|e| format!("写入失败：{e}"))?;
    Ok(ExportResult {
        path,
        bytes,
        docs: count,
    })
}

/// 「导出我的」文件之顶层：单一 JSON，按功能类别区分。
///
/// 即整个 `LocalState`（书架 / 进度 / 热度 / 批注 / 纠错 / 最后所读）
/// 加头信息（`app`、`exportedAt`），一次写毕。
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct MyExport {
    app: String,
    exported_at: String,
    shelf: HashMap<String, i64>,
    progress: HashMap<String, u32>,
    hot: HashMap<String, i64>,
    annotations: HashMap<String, Vec<Annotation>>,
    errata: HashMap<String, Vec<Errata>>,
    last_read: Option<LastRead>,
    /// 最近阅读之篇（最近者在前）—— 与前端 `renderLocalState` 同字段名
    recent_reads: Vec<LastRead>,
}

/// Unix 秒 → ISO 8601（UTC，如 `2026-11-29T14:22:33Z`）。
///
/// 不引日期库，径以 civil-from-days 算法格式之（Howard Hinnant 之法）。
fn iso_utc(secs: i64) -> String {
    let days = secs.div_euclid(86400);
    let rem = secs.rem_euclid(86400);
    let (h, m, s) = (rem / 3600, (rem % 3600) / 60, rem % 60);
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let mo = if mp < 10 { mp + 3 } else { mp - 9 };
    let yy = if mo <= 2 { y + 1 } else { y };
    format!("{yy:04}-{mo:02}-{d:02}T{h:02}:{m:02}:{s:02}Z")
}

/// Unix 秒（失败归零，不影响导出）。
fn unix_secs() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

/// 「导出我的」：五类本地记录（书架 / 进度 / 热度 / 批注 / 纠错）
/// 连同最后所读，以单一 JSON 文件写入 `path`（顶层按功能类别区分）。
#[tauri::command]
fn export_my(path: String, state: State<'_, AppState>) -> Result<ExportResult, String> {
    let local = corpus::lock(&state.local);
    let ann_count: usize = local.annotations.values().map(Vec::len).sum();
    let err_count: usize = local.errata.values().map(Vec::len).sum();
    let payload = MyExport {
        app: "阅藏".into(),
        exported_at: iso_utc(unix_secs()),
        shelf: local.shelf.clone(),
        progress: local.progress.clone(),
        hot: local.hot.clone(),
        annotations: local.annotations.clone(),
        errata: local.errata.clone(),
        last_read: local.last_read.clone(),
        recent_reads: local.recent_reads.clone(),
    };
    let out = serde_json::to_string_pretty(&payload).map_err(|e| e.to_string())?;
    let bytes = out.len();
    fs::write(&path, out).map_err(|e| format!("写入失败：{e}"))?;
    Ok(ExportResult {
        path,
        bytes,
        // 五类条目总数（last_read 为单一锚点，不计入）
        docs: local.shelf.len() + local.progress.len() + local.hot.len() + ann_count + err_count,
    })
}

/// 将 PDF 字节写入指定路径。
///
/// 导出 PDF 之落盘端：前端经 html2canvas + jsPDF 即时生成 PDF
/// （不唤起系统打印面板），于「另存为」对话框选定路径后，
/// 将字节交本命令写入 —— 与 `export_markdown` 诸命令同例。
#[tauri::command]
fn write_pdf(path: String, data: Vec<u8>) -> Result<(), String> {
    fs::write(&path, data).map_err(|e| format!("写入失败：{e}"))
}

/// 读取语料配图之字节（自 `asset://` URL）—— 导出 PDF 时入画布之用。
///
/// 桌面端之配图源为 Tauri 之 `asset://` 协议，与页面跨源：
/// 前端 `fetch` 取不到（自定义 scheme 不受 fetch 支持），
/// 且以其入画布则画布被跨源污染、`toDataURL` 抛 `SecurityError`
/// —— 导出遂失败。故由主进程读文件、取其字节，交前端转 dataURL。
///
/// 取不到者回 Ok(None)（前端将移除该图，免导出失败）。
#[tauri::command]
fn read_asset_bytes(
    src: String,
    state: State<'_, AppState>,
) -> Result<Option<String>, String> {
    let assets = corpus::assets_root(&state.corpus.root);
    match corpus::read_asset_bytes(&src, &assets) {
        Ok(bytes) => Ok(Some(corpus::base64_encode(&bytes))),
        Err(e) => {
            eprintln!("读取配图失败（{e}）—— 该图将不入 PDF");
            Ok(None)
        }
    }
}

/// 将图片字节（分享海报之 PNG）写入指定路径。
///
/// 分享海报之落盘端：前端经 html2canvas 合成 PNG，
/// 于「另存为」对话框选定路径后，将字节交本命令写入
/// （与 `write_pdf` 同例，惟所写为图片而非 PDF）。
#[tauri::command]
fn write_image(path: String, data: Vec<u8>) -> Result<(), String> {
    fs::write(&path, data).map_err(|e| format!("写入失败：{e}"))
}

// ── 入口 ──────────────────────────────────────────────────────────

/// 应用菜单：桌面端的基本仪式感。
fn build_menu(app: &tauri::App) -> tauri::Result<()> {
    let menu = make_menu(app.handle())?;
    app.set_menu(menu)?;
    Ok(())
}

/// 菜单项之类别。
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum ItemKind {
    /// 普通项：id、标题、加速键
    Plain { id: &'static str, text: &'static str, accel: Option<&'static str> },
    /// 分割线
    Separator,
    /// 系统标准编辑动作（剪切／复制／粘贴／全选）
    Predefined(PredefinedAction),
}

/// 系统标准编辑动作。
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum PredefinedAction {
    Cut,
    Copy,
    Paste,
    SelectAll,
    Quit,
}

/// 一栏菜单。
struct SubmenuSpec {
    title: &'static str,
    items: &'static [ItemKind],
}

/// 菜单之规格 —— **与平台无关之纯数据**，故可于单元测试中直接断言。
///
/// 平台无关者，故不受 muda「平台菜单项只许主线程创建」之限；
/// 且 `make_menu` 依此规格构造，二者不会相左。
///
/// ⚠ **「编辑」栏不可缺** —— macOS 之 ⌘X/⌘C/⌘V/⌘A 乃由**系统标准编辑菜单项**
/// （`copy:`／`paste:` 等 responder 动作）承载者，非 WebView 自理。
/// 一旦以自建菜单 `set_menu` 覆写系统菜单而无「编辑」栏，
/// 则 ⌘C 无对应菜单项可派发，WebView 收不到 `copy:` 动作 ——
/// **正文选中文字后按 ⌘C/Ctrl+C 便毫无反应**（此坑已踩，勿复）。
const MENU_SPEC: &[SubmenuSpec] = &[
    SubmenuSpec {
        title: "文件",
        items: &[
            ItemKind::Plain { id: "open", text: "打开篇目", accel: None },
            ItemKind::Plain { id: "export", text: "导出书架…", accel: Some("CmdOrCtrl+E") },
            ItemKind::Separator,
            ItemKind::Predefined(PredefinedAction::Quit),
        ],
    },
    SubmenuSpec {
        title: "编辑",
        items: &[
            ItemKind::Predefined(PredefinedAction::Cut),
            ItemKind::Predefined(PredefinedAction::Copy),
            ItemKind::Predefined(PredefinedAction::Paste),
            ItemKind::Predefined(PredefinedAction::SelectAll),
        ],
    },
    SubmenuSpec {
        title: "阅读",
        items: &[
            ItemKind::Plain { id: "search", text: "检索…", accel: Some("CmdOrCtrl+K") },
            ItemKind::Plain { id: "fullscreen", text: "全屏阅读", accel: Some("CmdOrCtrl+Shift+F") },
            ItemKind::Separator,
            ItemKind::Plain { id: "bigger", text: "放大字号", accel: Some("CmdOrCtrl+Plus") },
            ItemKind::Plain { id: "smaller", text: "缩小字号", accel: Some("CmdOrCtrl+Minus") },
        ],
    },
];

/// 构造应用菜单（依 `MENU_SPEC`）。
///
/// 泛型化之故：单元测试须用 `tauri::test::MockRuntime`（无真实窗口），
/// 故此处不写死 `Wry`。
fn make_menu<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> tauri::Result<tauri::menu::Menu<R>> {
    use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};

    /// 预定义项之标题（中文）—— 与规格一一对应。
    fn predefined_text(action: PredefinedAction) -> Option<&'static str> {
        match action {
            PredefinedAction::Cut => Some("剪切"),
            PredefinedAction::Copy => Some("复制"),
            PredefinedAction::Paste => Some("粘贴"),
            PredefinedAction::SelectAll => Some("全选"),
            PredefinedAction::Quit => Some("退出阅藏"),
        }
    }

    let mut submenus: Vec<Submenu<R>> = Vec::new();
    for spec in MENU_SPEC {
        // Tauri 2.12 的 with_items(app, text, enabled, items)。
        // 各菜单项类型不同（MenuItem / PredefinedMenuItem），
        // 故统一收为 &dyn IsMenuItem 方能同列。
        let mut items: Vec<Box<dyn tauri::menu::IsMenuItem<R>>> = Vec::new();
        for item in spec.items {
            match item {
                ItemKind::Plain { id, text, accel } => {
                    items.push(Box::new(MenuItem::with_id(app, id, text, true, *accel)?));
                }
                ItemKind::Separator => {
                    items.push(Box::new(PredefinedMenuItem::separator(app)?));
                }
                ItemKind::Predefined(action) => {
                    let text = predefined_text(*action);
                    let it = match action {
                        PredefinedAction::Cut => PredefinedMenuItem::cut(app, text)?,
                        PredefinedAction::Copy => PredefinedMenuItem::copy(app, text)?,
                        PredefinedAction::Paste => PredefinedMenuItem::paste(app, text)?,
                        PredefinedAction::SelectAll => PredefinedMenuItem::select_all(app, text)?,
                        PredefinedAction::Quit => PredefinedMenuItem::quit(app, text)?,
                    };
                    items.push(Box::new(it));
                }
            }
        }
        let refs: Vec<&dyn tauri::menu::IsMenuItem<R>> =
            items.iter().map(|b| b.as_ref()).collect();
        submenus.push(Submenu::with_items(app, spec.title, true, &refs)?);
    }

    let refs: Vec<&dyn tauri::menu::IsMenuItem<R>> = submenus.iter().map(|s| s as _).collect();
    Menu::with_items(app, &refs)
}

/// 前端与 Rust 之间的菜单事件桥接：
/// 前端监听 `menu-<id>` 事件，按 id 执行相应动作。
fn on_menu_event(app: &tauri::AppHandle, event: tauri::menu::MenuEvent) {
    let action = event.id().0.as_str();
    let name = match action {
        "open" => "menu-open",
        "search" => "menu-search",
        "fullscreen" => "menu-fullscreen",
        "bigger" => "menu-bigger",
        "smaller" => "menu-smaller",
        "export" => "menu-export",
        _ => return,
    };
    let _ = app.emit(name, ());
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            corpus_info,
            all_docs,
            get_doc,
            get_doc_head,
            get_doc_chunk,
            search_docs,
            doc_snippet,
            get_local,
            set_local,
            toggle_shelf,
            bump_hot,
            set_progress,
            add_annotation,
            remove_annotation,
            add_errata,
            remove_errata,
            export_markdown,
            export_text,
            export_annotations,
            export_errata,
            export_my,
            write_pdf,
            read_asset_bytes,
            write_image,
        ])
        .on_menu_event(|app, event| on_menu_event(app, event))
        .setup(|app| {
            // 语料根目录：打包后位于 resources 下
            let resource_dir = app
                .path()
                .resource_dir()
                .map_err(|e| format!("无法定位资源目录：{e}"))?;
            let corpus_root = resource_dir.join("corpus");

            let corpus = Corpus::load(corpus_root.clone()).map_err(|e| {
                format!("装载语料失败：{e}\n（开发时请先运行 `npm run corpus`）")
            })?;

            // asset 协议之 scope：仅放行语料配图目录（figures / gaiji-CB / site）。
            // 协议以请求之绝对路径与 scope 比对，scope 为空则一切 403 ——
            // 语料 JSON 中只存相对占位（`asset://figures/…`），URL 由
            // `corpus.rs` 补全为 `asset://localhost/<绝对路径>/…`，此处须与
            // 其上之前缀同源（`corpus_root/assets`），两端一致。
            app.asset_protocol_scope()
                .allow_directory(corpus_root.join("assets"), true)
                .map_err(|e| format!("设置 asset 协议 scope 失败：{e}"))?;

            // 本地状态：存于应用数据目录
            let state_path = app
                .path()
                .app_data_dir()
                .map_err(|e| format!("无法定位应用数据目录：{e}"))?
                .join("library.json");

            let local = AppState::load_local(&state_path);
            app.manage(AppState {
                corpus: Arc::new(corpus),
                state_path,
                local: Mutex::new(local),
            });

            build_menu(app)?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("启动失败");
}

// ── 测试 ──────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;

    /// ISO 时间戳格式（Unix 秒 → `YYYY-MM-DDTHH:MM:SSZ`）。
    #[test]
    fn test_iso_utc_known_values() {
        // 历元
        assert_eq!(iso_utc(0), "1970-01-01T00:00:00Z");
        // 跨日进位
        assert_eq!(iso_utc(86399), "1970-01-01T23:59:59Z");
        assert_eq!(iso_utc(86400), "1970-01-02T00:00:00Z");
        // 闰年 2 月（2024-02-29T00:00:00Z）
        assert_eq!(iso_utc(1_709_164_800), "2024-02-29T00:00:00Z");
        // 平年止于 2 月 28 日（2023-03-01T00:00:00Z）
        assert_eq!(iso_utc(1_677_628_800), "2023-03-01T00:00:00Z");
    }

    /// 进度**只增不减** —— 向上翻阅不得令进度后退。
    #[test]
    fn test_merge_progress_never_decreases() {
        // 向下翻阅：递增
        assert_eq!(merge_progress(0, 10), 10);
        assert_eq!(merge_progress(10, 20), 20);
        // 向上翻阅：守其最高处，不减
        assert_eq!(merge_progress(20, 5), 20);
        assert_eq!(merge_progress(20, 0), 20);
        // 同值：不变
        assert_eq!(merge_progress(7, 7), 7);
    }

    /// 菜单须含「编辑」栏，且其中有复制项 —— 否则 ⌘C/Ctrl+C 无从派发。
    ///
    /// **此乃正文复制之根本**：macOS 之 ⌘C 由系统标准编辑菜单项
    /// （`copy:` responder 动作）承载，非 WebView 自理；自建菜单若无
    /// 「编辑」栏，则选中文本后按 ⌘C 毫无反应（此坑已踩，勿复）。
    ///
    /// 故此断言锁之：菜单结构一改而删去「编辑」栏，测试即红。
    ///
    /// 断言于**规格**（`MENU_SPEC`，纯数据）而非实际构建之菜单 ——
    /// 后者须于主线程创建平台菜单项（muda 之限），而测试运行于子线程。
    /// 规格与实建同源（`make_menu` 依规格构造），故断言规格即等效。
    #[test]
    fn test_menu_spec_has_edit_submenu_with_copy() {
        let edit = MENU_SPEC
            .iter()
            .find(|s| s.title == "编辑")
            .expect("菜单规格缺「编辑」栏 —— ⌘C/Ctrl+C 将无从派发");

        assert!(
            edit.items
                .iter()
                .any(|it| matches!(it, ItemKind::Predefined(PredefinedAction::Copy))),
            "「编辑」栏缺「复制」项 —— ⌘C/Ctrl+C 将无从派发：{:?}",
            edit.items
        );

        // 剪切／复制／粘贴／全选四者俱全（macOS 标准编辑菜单）
        for action in [
            PredefinedAction::Cut,
            PredefinedAction::Copy,
            PredefinedAction::Paste,
            PredefinedAction::SelectAll,
        ] {
            assert!(
                edit.items
                    .iter()
                    .any(|it| matches!(it, ItemKind::Predefined(a) if *a == action)),
                "「编辑」栏缺 {action:?} 项"
            );
        }
    }

    /// 菜单规格之顶层三栏：文件／编辑／阅读。
    #[test]
    fn test_menu_spec_top_level_submenus() {
        let titles: Vec<&str> = MENU_SPEC.iter().map(|s| s.title).collect();
        assert_eq!(titles, vec!["文件", "编辑", "阅读"]);
    }

    /// 菜单项之 id 皆唯一 —— 否则 Rust 侧事件桥接将歧义。
    #[test]
    fn test_menu_spec_ids_are_unique() {
        let mut ids: Vec<&str> = Vec::new();
        for spec in MENU_SPEC {
            for item in spec.items {
                if let ItemKind::Plain { id, .. } = item {
                    ids.push(id);
                }
            }
        }
        let mut sorted = ids.clone();
        sorted.sort_unstable();
        sorted.dedup();
        assert_eq!(sorted.len(), ids.len(), "菜单项 id 有重复：{ids:?}");
        // 皆为前端所监听者
        for id in &ids {
            assert!(
                ["open", "export", "search", "fullscreen", "bigger", "smaller"].contains(id),
                "未知菜单项 id：{id}"
            );
        }
    }
}
