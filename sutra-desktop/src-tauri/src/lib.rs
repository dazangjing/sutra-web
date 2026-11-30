//! 阅藏经 · 桌面端主进程
//!
//! 职责：
//!   * 装载随包内置的语料（3,684 篇 / 1,338 幅配图）
//!   * 提供离线全文检索
//!   * 以自定义协议 `asset://` 提供配图
//!   * 书架、阅读进度、批注的本地持久化
//!   * 导出（Markdown / 纯文本）

pub mod corpus;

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
        let local = self.local.lock().unwrap();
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
    let mut result = search(&state.corpus, &query, limit.unwrap_or(50).min(300));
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
    state.local.lock().unwrap().clone()
}

/// 整体替换本地状态。
#[tauri::command]
fn set_local(local: LocalState, state: State<'_, AppState>) -> Result<(), String> {
    {
        let mut guard = state.local.lock().unwrap();
        *guard = local;
    }
    state.save_local()
}

/// 加入 / 移出书架。
#[tauri::command]
fn toggle_shelf(id: String, state: State<'_, AppState>) -> Result<LocalState, String> {
    {
        let mut local = state.local.lock().unwrap();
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
    Ok(state.local.lock().unwrap().clone())
}

/// 热度 +1：读者开启某篇正文时，本机阅读次数加一。
///
/// 『大家热度』之本机记录，上报通道既通后并入汇总。
#[tauri::command]
fn bump_hot(id: String, state: State<'_, AppState>) -> Result<LocalState, String> {
    {
        let mut local = state.local.lock().unwrap();
        *local.hot.entry(id).or_insert(0) += 1;
    }
    state.save_local()?;
    Ok(state.local.lock().unwrap().clone())
}

/// 记录阅读进度。
#[tauri::command]
fn set_progress(id: String, paragraph: u32, state: State<'_, AppState>) -> Result<(), String> {
    {
        let mut local = state.local.lock().unwrap();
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
        let mut local = state.local.lock().unwrap();
        local
            .annotations
            .entry(id)
            .or_default()
            .push(annotation);
    }
    state.save_local()?;
    Ok(state.local.lock().unwrap().clone())
}

/// 删除批注。
#[tauri::command]
fn remove_annotation(
    id: String,
    index: usize,
    state: State<'_, AppState>,
) -> Result<LocalState, String> {
    {
        let mut local = state.local.lock().unwrap();
        if let Some(list) = local.annotations.get_mut(&id) {
            if index < list.len() {
                list.remove(index);
            }
        }
    }
    state.save_local()?;
    Ok(state.local.lock().unwrap().clone())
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
        let mut local = state.local.lock().unwrap();
        let list = local.errata.entry(id).or_default();
        // 标识重复者不录（避免同一条纠错被重复提交）
        if !list.iter().any(|e| e.id == errata.id) {
            list.push(errata);
        }
    }
    state.save_local()?;
    Ok(state.local.lock().unwrap().clone())
}

/// 删除纠错（依其唯一标识）。
#[tauri::command]
fn remove_errata(
    id: String,
    errata_id: String,
    state: State<'_, AppState>,
) -> Result<LocalState, String> {
    {
        let mut local = state.local.lock().unwrap();
        if let Some(list) = local.errata.get_mut(&id) {
            list.retain(|e| e.id != errata_id);
        }
    }
    state.save_local()?;
    Ok(state.local.lock().unwrap().clone())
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
    let mut out = String::new();
    if let Some(t) = &title {
        out.push_str(&format!("# {t}\n\n"));
    }
    let mut count = 0usize;
    for id in &ids {
        let Ok(doc) = state.corpus.doc_full(id, corpus::LANG_ZH) else {
            continue;
        };
        count += 1;
        out.push_str(&format!("---\n\n# {}\n\n", doc.meta.title));
        if !doc.meta.byline.is_empty() {
            out.push_str(&format!(
                "*{}：{}*\n\n",
                doc.meta.byline_label, doc.meta.byline
            ));
        }
        let mut meta = Vec::new();
        if !doc.meta.canon.is_empty() {
            meta.push(format!("藏经 {}", doc.meta.canon));
        }
        if !doc.meta.division.is_empty() {
            meta.push(format!("部类 {}", doc.meta.division));
        }
        if doc.meta.juan_count > 0 {
            meta.push(format!("{} 卷", doc.meta.juan_count));
        }
        if !meta.is_empty() {
            out.push_str(&format!("> {}\n\n", meta.join(" · ")));
        }
        for para in &doc.paragraphs {
            if para.level >= 2 && para.level <= 3 {
                out.push_str(&format!("{} {}\n\n", "#".repeat(para.level as usize), strip_tags(&para.t)));
            } else {
                out.push_str(&format!("{}\n\n", strip_tags(&para.t)));
            }
        }
    }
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
    let mut out = String::new();
    let mut count = 0usize;
    for id in &ids {
        let Ok(doc) = state.corpus.doc_full(id, corpus::LANG_ZH) else {
            continue;
        };
        count += 1;
        out.push_str(&format!("{}\n{}\n\n", doc.meta.title, "=".repeat(doc.meta.title.chars().count())));
        for para in &doc.paragraphs {
            out.push_str(&strip_tags(&para.t));
            out.push_str("\n\n");
        }
    }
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
    let local = state.local.lock().unwrap();
    let mut out = String::from("# 摘录与批注\n\n");
    let mut count = 0usize;

    // 依篇目顺序输出
    for meta in &state.corpus.manifest.docs {
        let Some(list) = local.annotations.get(&meta.id) else {
            continue;
        };
        if list.is_empty() {
            continue;
        }
        out.push_str(&format!("## {}\n\n", meta.title));
        if !meta.byline.is_empty() {
            out.push_str(&format!("*{}：{}*\n\n", meta.byline_label, meta.byline));
        }
        for ann in list {
            // 划线者以 <u> 记之（Markdown 通用下划线之记法）
            if ann.underline {
                out.push_str(&format!("> <u>{}</u>\n\n", ann.quote));
            } else {
                out.push_str(&format!("> {}\n\n", ann.quote));
            }
            if !ann.note.is_empty() {
                out.push_str(&format!("{}\n\n", ann.note));
            }
        }
        count += list.len();
    }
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
    let local = state.local.lock().unwrap();
    let ann_count: usize = local.annotations.values().map(Vec::len).sum();
    let err_count: usize = local.errata.values().map(Vec::len).sum();
    let payload = MyExport {
        app: "阅藏经".into(),
        exported_at: iso_utc(unix_secs()),
        shelf: local.shelf.clone(),
        progress: local.progress.clone(),
        hot: local.hot.clone(),
        annotations: local.annotations.clone(),
        errata: local.errata.clone(),
        last_read: local.last_read.clone(),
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
    out.replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
}

// ── 入口 ──────────────────────────────────────────────────────────

/// 应用菜单：桌面端的基本仪式感。
fn build_menu(app: &tauri::App) -> tauri::Result<()> {
    use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};

    let open = MenuItem::with_id(app, "open", "打开篇目", true, None::<&str>)?;
    let export = MenuItem::with_id(app, "export", "导出书架…", true, Some("CmdOrCtrl+E"))?;
    let search = MenuItem::with_id(app, "search", "检索…", true, Some("CmdOrCtrl+K"))?;
    let fullscreen = MenuItem::with_id(app, "fullscreen", "全屏阅读", true, Some("CmdOrCtrl+Shift+F"))?;
    let bigger = MenuItem::with_id(app, "bigger", "放大字号", true, Some("CmdOrCtrl+Plus"))?;
    let smaller = MenuItem::with_id(app, "smaller", "缩小字号", true, Some("CmdOrCtrl+Minus"))?;
    let sep = PredefinedMenuItem::separator(app)?;
    let quit = PredefinedMenuItem::quit(app, Some("退出阅藏经"))?;

    // Tauri 2.12 的 with_items(app, text, enabled, items)。
    // 各菜单项类型不同（MenuItem / PredefinedMenuItem），
    // 故统一收为 &dyn IsMenuItem 方能同列。
    let file_items: Vec<&dyn tauri::menu::IsMenuItem<_>> = vec![&open, &export, &sep, &quit];
    let file_menu = Submenu::with_items(app, "文件", true, &file_items)?;

    let view_items: Vec<&dyn tauri::menu::IsMenuItem<_>> =
        vec![&search, &fullscreen, &sep, &bigger, &smaller];
    let view_menu = Submenu::with_items(app, "阅读", true, &view_items)?;

    let menu = Menu::with_items(app, &[&file_menu, &view_menu])?;
    app.set_menu(menu)?;
    Ok(())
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
            export_my,
            write_pdf,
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
}
