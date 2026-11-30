import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

interface Props {
  theme: 'ink' | 'paper';
  onToggleTheme: () => void;
  corpus: { docCount: number; assetCount: number; totalChars: number } | null;
  /** 检索词（顶栏直接输入，全库实时检索） */
  query: string;
  onQueryChange: (q: string) => void;
  onFocusSearch: () => void;
  onOpenShelf: () => void;
  /** 开启「已读」通览 */
  onOpenRead: () => void;
  /** 开启「大家热读」通览 */
  onOpenHot: () => void;
  onOpenNotes: () => void;
  /** 开启纠错通览 */
  onOpenErrata: () => void;
  /** 「导出我的」（设置下拉菜单项；可为异步） */
  onExportMy: () => void | Promise<void>;
  shelfCount: number;
  /** 已读之篇数 */
  readCount: number;
  notesCount: number;
  /** 纠错总数 */
  errataCount: number;
  /** 检索输入框（供 ⌘K 聚焦） */
  inputRef: RefObject<HTMLInputElement>;
}

export default function TitleBar({
  theme,
  onToggleTheme,
  corpus,
  query,
  onQueryChange,
  onFocusSearch,
  onOpenShelf,
  onOpenRead,
  onOpenHot,
  onOpenNotes,
  onOpenErrata,
  onExportMy,
  shelfCount,
  readCount,
  notesCount,
  errataCount,
  inputRef,
}: Props) {
  // ── 设置（齿轮）下拉 ──────────────────────────────────────
  const [menuOpen, setMenuOpen] = useState(false);
  /** 导出进行中禁用导出项（防重复触发） */
  const [exporting, setExporting] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  /** 点外部或按 Escape 时收起 */
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const runExport = async () => {
    if (exporting) return;
    setMenuOpen(false);
    setExporting(true);
    try {
      await onExportMy();
    } finally {
      setExporting(false);
    }
  };

  /** 设置菜单项（可扩展之列表；现仅「导出我的」一项） */
  const menuItems: {
    key: string;
    label: string;
    desc?: string;
    disabled?: boolean;
    onClick: () => void;
  }[] = [
    {
      key: 'export-my',
      label: '导出我的',
      desc: '书架、已读、大家热度、批注、纠错，导出为一个文件',
      disabled: exporting,
      onClick: runExport,
    },
  ];

  return (
    <header className="titlebar" data-tauri-drag-region>
      <div className="titlebar-brand">
        <span className="titlebar-seal" aria-hidden="true">
          <svg viewBox="0 0 44 44" width="100%" height="100%">
            <circle
              className="enso-path"
              cx="22"
              cy="22"
              r="18"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.3"
              strokeLinecap="round"
              pathLength="100"
              strokeDasharray="100 0"
            />
            <circle
              cx="22"
              cy="22"
              r="14.6"
              fill="none"
              stroke="currentColor"
              strokeWidth="0.9"
              opacity="0.5"
            />
          </svg>
        </span>
        <span className="titlebar-name">阅藏经</span>
        <span className="titlebar-tag">遍阅大藏 · 云水禅心</span>
      </div>

      {/* 检索：全库实时检索，入于顶栏 */}
      <div
        className="titlebar-search"
        data-tauri-drag-region="false"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true">
          <circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <path d="M12.8 12.8 L17 17" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          onFocus={onFocusSearch}
          placeholder="检索全库（篇名 / 译者 / 藏经编号 / 正文）"
          aria-label="检索全库"
        />
        {query ? (
          <button
            type="button"
            className="tool-text"
            onClick={() => onQueryChange('')}
            title="清空"
          >
            清空
          </button>
        ) : (
          <span className="search-kbd">⌘K</span>
        )}
      </div>

      {/* 书架、已读、大家热读、批注与纠错 */}
      <div className="titlebar-tools">
        <button type="button" className="titlebar-tool" onClick={onOpenShelf} title="书架">
          <span className="serif">书架</span>
          {shelfCount > 0 && <span className="titlebar-tool-count">{shelfCount}</span>}
        </button>
        <button
          type="button"
          className="titlebar-tool"
          onClick={onOpenRead}
          title="已读 —— 所读过之篇目，依阅读进度排序"
        >
          <span className="serif">已读</span>
          {readCount > 0 && <span className="titlebar-tool-count">{readCount}</span>}
        </button>
        <button
          type="button"
          className="titlebar-tool"
          onClick={onOpenHot}
          title="大家热读 —— 众人共读之篇，依阅读量排序"
        >
          <span className="serif">大家热读</span>
        </button>
        <button type="button" className="titlebar-tool" onClick={onOpenNotes} title="批注">
          <span className="serif">批注</span>
          {notesCount > 0 && <span className="titlebar-tool-count">{notesCount}</span>}
        </button>
        <button type="button" className="titlebar-tool" onClick={onOpenErrata} title="纠错">
          <span className="serif">纠错</span>
          {errataCount > 0 && <span className="titlebar-tool-count">{errataCount}</span>}
        </button>
      </div>

      {corpus && (
        <div className="titlebar-stats">
          <span>
            <b>{corpus.docCount.toLocaleString('en-US')}</b> 篇
          </span>
          <span>
            <b>{corpus.assetCount.toLocaleString('en-US')}</b> 幅配图
          </span>
          <span>
            <b>{(corpus.totalChars / 10000).toFixed(0)}</b> 万字
          </span>
        </div>
      )}

      {/* 设置（齿轮）+ 下拉菜单：贴按钮下缘、右对齐（菜单结构可扩展） */}
      <div
        ref={menuRef}
        className="titlebar-settings"
        data-tauri-drag-region="false"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="titlebar-btn"
          onClick={() => setMenuOpen((v) => !v)}
          title="设置"
          aria-label="设置"
          aria-expanded={menuOpen}
        >
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" aria-hidden="true">
            <g stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </g>
          </svg>
        </button>
        {menuOpen && (
          <div className="titlebar-settings-menu" role="menu">
            {menuItems.map((it) => (
              <button
                key={it.key}
                type="button"
                role="menuitem"
                className="settings-menu-item"
                disabled={it.disabled}
                onClick={it.onClick}
              >
                <span className="settings-menu-label">{it.label}</span>
                {it.desc && <span className="settings-menu-desc">{it.desc}</span>}
              </button>
            ))}
          </div>
        )}
      </div>

      <button
        type="button"
        className="titlebar-btn"
        onClick={onToggleTheme}
        title={theme === 'ink' ? '切换至素白' : '切换至墨夜'}
        aria-label="切换主题"
      >
        {theme === 'ink' ? (
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <circle cx="8" cy="8" r="3.2" fill="currentColor" />
            <g stroke="currentColor" strokeWidth="1.3" strokeLinecap="round">
              <path d="M8 1v1.8M8 13.2V15M1 8h1.8M13.2 8H15M3.1 3.1l1.3 1.3M11.6 11.6l1.3 1.3M12.9 3.1l-1.3 1.3M4.4 11.6l-1.3 1.3" />
            </g>
          </svg>
        ) : (
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <path
              d="M13.2 9.6A5.6 5.6 0 0 1 6.4 2.8 5.6 5.6 0 1 0 13.2 9.6Z"
              fill="currentColor"
            />
          </svg>
        )}
      </button>
    </header>
  );
}
