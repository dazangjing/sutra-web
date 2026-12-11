/**
 * **分享海报**（两端共用之唯一实现）
 *
 * 读者欲把「阅藏」荐于人 —— 顶栏之「分享」分享**整个应用**（首页实景），
 * 正文页之「分享」分享**本篇首屏**（含题署与 meta）。
 * 二者皆以同一版式成图：**实景在上，二维码与网址在下**。
 *
 * **为何在共享层** —— 海报之版式、配色、取材、文案皆两端同，
 * 故只此一份（两端各写必相左）。
 *
 * **取材之法** —— 以 `html2canvas-pro` 取实景（与 PDF 导出同一依赖，
 * 免再引入第三套绘图库）；二维码则直取静态图（`images/wechat-qr.png`），
 * 不经截屏（截屏则模糊失真，扫码遂不成）。
 *
 * ⚠ **须用 pro 版而非旧 `html2canvas`** —— 旧版（1.4.1，2022 年止维护）
 * 之色彩解析器不识现代 CSS 色彩函数（`color-mix()`／`color(srgb …)` 等），
 * 而本应用之样式满布 `color-mix`（首页实景即败于此，实测
 * 「unsupported color function」）。pro 版为同 API 之维护 fork，
 * 支持现代色彩函数，故取之（PDF 导出同随之 —— 单一库，免双份捆绑）。
 */

import type { ReaderPlatform } from './reader-platform.ts';

/** 官网之地址（分享之落地处） */
export const SITE_URL = 'https://www.yuezangjing.com';

/** 公众号之搜一搜名 */
export const WECHAT_NAME = '阅藏经';

/** 海报之宽（逻辑像素）—— 与手机竖图之习见比例相称 */
const POSTER_W = 1080;

/** 海报之下部（信息区）之高（逻辑像素） */
const FOOTER_H = 620;

/** 截图之缩放倍率（2 ⇒ 1080 宽之图实为 2160 px，微信压缩后仍清晰） */
const SHOT_SCALE = 2;

/** 二维码在海报中之边长（逻辑像素） */
const QR_SIZE = 260;

/**
 * **渐变字之 normalize** —— html2canvas 系（含 pro）不能 render
 * `background-clip: text`（字色 `transparent`、渐变作背景）：截屏时
 * 该等文字**失踪**或仅作一色块（实测：首页题字「阅藏」遂不可见）。
 *
 * 故截屏前须将其暂改**实色文字**（取主题之墨色），截毕复原 ——
 * 不改应用本身之观感（渐变标题乃设计所定），唯截图一时之权宜。
 *
 * 现仅首页之题字用此法（`.home-title-char`）；然此法**泛化**
 * （遍历而验其 computed `background-clip`），日后他处用渐变字亦自动 covered。
 *
 * @returns 复原函数（截毕必呼之，免扰应用之常态）
 */
function normalizeGradientText(): () => void {
  interface Saved {
    el: HTMLElement;
    color: string;
    bgImage: string;
    clip: string;
    webkitClip: string;
  }
  const saved: Saved[] = [];
  // 主题之墨色（渐变之上色，字之主体所在）—— 实色代之，与主题相协调
  const ink =
    getComputedStyle(document.documentElement).getPropertyValue('--yzj-ink').trim() ||
    '#16202b';
  for (const el of Array.from(document.querySelectorAll<HTMLElement>('*'))) {
    const cs = getComputedStyle(el);
    const clip =
      cs.backgroundClip ||
      (cs as CSSStyleDeclaration & { webkitBackgroundClip?: string }).webkitBackgroundClip ||
      '';
    if (clip !== 'text') continue;
    saved.push({
      el,
      color: el.style.color,
      bgImage: el.style.backgroundImage,
      clip: el.style.backgroundClip,
      webkitClip:
        (el.style as CSSStyleDeclaration & { webkitBackgroundClip?: string })
          .webkitBackgroundClip ?? '',
    });
    el.style.color = ink;
    el.style.backgroundImage = 'none';
    el.style.backgroundClip = 'border-box';
    (el.style as CSSStyleDeclaration & { webkitBackgroundClip?: string }).webkitBackgroundClip =
      'border-box';
  }
  return () => {
    for (const s of saved) {
      s.el.style.color = s.color;
      s.el.style.backgroundImage = s.bgImage;
      s.el.style.backgroundClip = s.clip;
      (s.el.style as CSSStyleDeclaration & { webkitBackgroundClip?: string }).webkitBackgroundClip =
        s.webkitClip;
    }
  };
}

/**
 * **冻结动画与过渡** —— html2canvas 将文档克隆入 iframe 而 render，
 * 克隆之际 **CSS 动画自 t=0 重启**。故入场动画（如题字之 `yz-char-rise`，
 * `backwards` 填充、首帧 `opacity:0`）在克隆中方处延迟期，**要素不可见**
 * （实测：题字「阅藏」遂失踪 —— 此坑已踩，勿复）。
 *
 * 故截屏前注入 `animation:none / transition:none`（含伪元素），令一切元素
 * 归于 **base 态**（即动画毕后之常态＝读者所见之终态），截毕撤之。
 *
 * **何以安全** —— 全仓之动画无 `forwards`／`both` 填充者（皆归于 base 态），
 * 且唯一的 base `opacity:0`（compact 检索框之 input）乃故意隐藏、不在截图
 * 子树、不赖动画方显 —— 故冻结不损观感。
 *
 * @returns 撤销函数（截毕必呼之）
 */
function freezeAnimations(): () => void {
  const style = document.createElement('style');
  style.textContent = '*,*::before,*::after{animation:none!important;transition:none!important}';
  document.head.appendChild(style);
  return () => style.remove();
}

/**
 * 取元素之实景（截屏）。
 *
 * @param el 目标元素（首页之 `.home`／正文之 `.reader-paper`）
 * @param height 截取之高（自元素顶端起算；缺则取元素全高）
 * @returns 画布（PNG 像素）
 */
export async function captureElement(
  el: HTMLElement,
  height?: number,
): Promise<HTMLCanvasElement> {
  const { default: html2canvas } = await import('html2canvas-pro');
  const h = Math.min(height ?? el.scrollHeight, el.scrollHeight);
  // 截屏前二事：① 冻结动画（克隆重启之弊）；② 渐变字暂改实色
  // （html2canvas 不能 render `background-clip:text`）。截毕俱复原。
  const unfreeze = freezeAnimations();
  const restore = normalizeGradientText();
  try {
    const canvas = await html2canvas(el, {
      backgroundColor: null,
      scale: SHOT_SCALE,
      logging: false,
      useCORS: true,
      // **只取首屏** —— 长文之全页截图动辄数万像素高，
      // 生成既慢又不可读（读者亦分享不动）。
      height: h,
      windowWidth: el.clientWidth,
      windowHeight: h,
      scrollX: 0,
      scrollY: 0,
    });
    return canvas;
  } finally {
    restore();
    unfreeze();
  }
}

/** 海报之取材 */
export interface PosterSource {
  /** 实景画布（须已截取） */
  shot: HTMLCanvasElement;
  /** 海报主标题（如「阅藏经」或篇名） */
  title: string;
  /** 副题（一行小字，如「遍阅大藏 · 云水禅心」或篇之著者） */
  subtitle?: string;
}

/** 成图之选项 */
export interface PosterOptions extends PosterSource {
  /** 主题（'ink' 墨夜／'paper' 素白）—— 取当前页面之主题 */
  theme: 'ink' | 'paper';
}

/** 主题色 */
const THEME_COLORS = {
  ink: {
    bg: '#2b2f35',
    panel: '#333940',
    ink: '#e8eaed',
    ink2: '#a8b0ba',
    accent: '#4ea3a6',
  },
  paper: {
    bg: '#ffffff',
    panel: '#f7f9fb',
    ink: '#16202b',
    ink2: '#5b6875',
    accent: '#0e7490',
  },
} as const;

/**
 * 合成海报（PNG 之 Blob）。
 *
 * 版式：上为实景（等宽铺满），下为信息区 —— 二维码、公众号名、官网。
 */
export async function composePoster(opts: PosterOptions): Promise<Blob> {
  const c = THEME_COLORS[opts.theme];
  const { shot } = opts;

  // 实景之显示高（等宽缩放）
  const shotW = POSTER_W;
  const shotH = Math.round((shot.height / shot.width) * shotW);
  const totalH = shotH + FOOTER_H;

  const canvas = document.createElement('canvas');
  canvas.width = POSTER_W;
  canvas.height = totalH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('画布不可得（浏览器不支持 canvas）');

  // 底
  ctx.fillStyle = c.bg;
  ctx.fillRect(0, 0, POSTER_W, totalH);

  // 实景（顶部铺满）
  ctx.drawImage(shot, 0, 0, shotW, shotH);

  // ── 信息区 ──────────────────────────────────────────────
  const fy = shotH;

  // 品牌行：圆相标 + 主标题 + 副题
  const brandY = fy + 92;
  drawEnso(ctx, 84, brandY, 34, c.accent);

  ctx.fillStyle = c.ink;
  ctx.font = '600 52px "PingFang SC", "Songti SC", serif';
  ctx.textBaseline = 'middle';
  ctx.fillText(opts.title, 140, brandY - (opts.subtitle ? 22 : 0));

  if (opts.subtitle) {
    ctx.fillStyle = c.ink2;
    ctx.font = '400 30px "PingFang SC", sans-serif';
    ctx.fillText(opts.subtitle, 140, brandY + 26);
  }

  // 二维码（右下）与说明（左下）
  const qrX = POSTER_W - QR_SIZE - 84;
  const qrY = fy + 190;
  const qr = await loadImage(qrImageUrl());
  ctx.fillStyle = '#ffffff';
  roundRect(ctx, qrX - 14, qrY - 14, QR_SIZE + 28, QR_SIZE + 28, 18);
  ctx.fill();
  ctx.drawImage(qr, qrX, qrY, QR_SIZE, QR_SIZE);

  ctx.fillStyle = c.ink;
  ctx.font = '500 36px "PingFang SC", sans-serif';
  ctx.fillText('微信搜一搜', 84, qrY + 60);
  ctx.fillStyle = c.accent;
  ctx.font = '600 44px "PingFang SC", serif';
  ctx.fillText(WECHAT_NAME, 84, qrY + 118);

  ctx.fillStyle = c.ink2;
  ctx.font = '400 30px "PingFang SC", sans-serif';
  ctx.fillText(SITE_URL.replace(/^https?:\/\//, ''), 84, qrY + 178);

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('海报生成失败（canvas 未能输出）'));
    }, 'image/png');
  });
}

/** 二维码图之址（两端各有 `public/images/` 副本，故径取相对路） */
function qrImageUrl(): string {
  return 'images/wechat-qr.png';
}

/** 载入图片（跨域之图须 CORS，故用同一相对路） */
function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`图片载入失败：${src}`));
    img.src = src;
  });
}

/** 圆相（阅藏之标识） */
function drawEnso(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  color: string,
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(3, r * 0.18);
  ctx.lineCap = 'round';
  ctx.beginPath();
  // 略开口之圆 —— 摹「圆相」之意（非正圆）
  ctx.arc(cx, cy, r, Math.PI * 0.28, Math.PI * 1.82);
  ctx.stroke();
  ctx.restore();
}

/** 圆角矩形 */
function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** 当前页面之主题 */
export function currentTheme(): 'ink' | 'paper' {
  const t = document.documentElement.dataset.theme;
  return t === 'paper' ? 'paper' : 'ink';
}

/**
 * 寻元素之**滚动祖先**（可滚者：overflow-y 为 auto/scroll 且内容逾其高）。
 *
 * 截图须自元素之顶起 —— 若其滚动祖先已滚至中途，元素顶端在视口之外，
 * html2canvas 所截者遂非「第一屏」。故截图前须令其归顶（截毕复原，
 * 免扰读者之阅读位置）。
 */
function findScroller(el: HTMLElement): HTMLElement | null {
  let node: HTMLElement | null = el.parentElement;
  while (node) {
    const oy = getComputedStyle(node).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && node.scrollHeight > node.clientHeight + 1) {
      return node;
    }
    node = node.parentElement;
  }
  return null;
}

/** 待一帧（令 scrollTop 之变生效于渲染） */
function nextFrame(): Promise<void> {
  return new Promise((r) => requestAnimationFrame(() => r()));
}

/**
 * 于**元素之顶**截取一屏。
 *
 * 先令其滚动祖先归顶（记其原 scrollTop，截毕复原），再截取。
 */
async function captureFromTop(el: HTMLElement, height: number): Promise<HTMLCanvasElement> {
  const scroller = findScroller(el);
  const saved = scroller?.scrollTop ?? 0;
  if (scroller && scroller.scrollTop !== 0) {
    scroller.scrollTop = 0;
    await nextFrame();
  }
  try {
    return await captureElement(el, height);
  } finally {
    if (scroller && scroller.scrollTop !== saved) scroller.scrollTop = saved;
  }
}

/**
 * 分享**整个应用**（首页实景 + 二维码）。
 *
 * @param platform 平台适配器（落盘与分享两端不同）
 */
export async function shareApp(platform: ReaderPlatform): Promise<string | null> {
  const home = document.querySelector<HTMLElement>('.home');
  if (!home) throw new Error('首页不在当前页面 —— 须先回到首页再分享');
  const shot = await captureFromTop(home, window.innerHeight);
  const blob = await composePoster({
    shot,
    title: '阅藏经',
    subtitle: '遍阅大藏 · 云水禅心',
    theme: currentTheme(),
  });
  return await platform.shareImage('阅藏经.png', new Uint8Array(await blob.arrayBuffer()));
}

/**
 * 分享**本篇**（正文第一屏 + 二维码）。
 *
 * 所截者乃 `.reader-paper` 之顶 —— 含篇首之题署与 meta
 * （藏经／部类／卷数等），下接正文第一屏。
 *
 * @param platform 平台适配器
 * @param title 篇名
 * @param subtitle 著者·译者（可空）
 */
export async function shareDoc(
  platform: ReaderPlatform,
  title: string,
  subtitle?: string,
): Promise<string | null> {
  const paper = document.querySelector<HTMLElement>('.reader-paper');
  if (!paper) throw new Error('正文不在当前页面');
  const shot = await captureFromTop(paper, window.innerHeight);
  const blob = await composePoster({
    shot,
    title,
    subtitle,
    theme: currentTheme(),
  });
  return await platform.shareImage(`阅藏-${title}.png`, new Uint8Array(await blob.arrayBuffer()));
}
