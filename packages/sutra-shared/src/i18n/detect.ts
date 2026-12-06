/**
 * 界面语言之侦测
 *
 * 优先级：**用户显择**（`localStorage`）＞ **系统/浏览器语言**
 * （`navigator.languages`）＞ **设备时区**（以地推定）＞ 默认 `zh-CN`。
 *
 * 时区之映射取「中华」两地之代表时区而已 —— 余者虽在东亚（东京、首尔），
 * 其惯用语言非中文，故不据此推定为中文（宁缺勿滥）。
 *
 * @module i18n/detect
 */

/** 界面语言 */
export type Locale = 'zh-CN' | 'zh-TW' | 'en' | 'ja' | 'ko' | 'th' | 'my' | 'vi' | 'bo';

/** 用户显择之语言之存储键（与 `index.ts` 同） */
const STORAGE_KEY = 'yuezangjing.uiLocale';

const ALL: Locale[] = ['zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'th', 'my', 'vi', 'bo'];

/** 存储键之取存（隐私模式下 `localStorage` 不可用，故皆以 try 围之） */
function readStored(): Locale | null {
  try {
    const v = globalThis.localStorage?.getItem(STORAGE_KEY);
    return v && (ALL as string[]).includes(v) ? (v as Locale) : null;
  } catch {
    return null;
  }
}

/**
 * 依语言标签（`zh-TW`、`zh-Hant-HK`、`en-GB` 等）判语言。
 *
 * @returns 所判之语言；不属所支持者则 `null`。
 */
export function localeFromTag(tag: string): Locale | null {
  if (!tag) return null;
  const t = tag.toLowerCase().replace(/_/g, '-');
  if (t.startsWith('zh')) {
    // 繁体之判：地区（TW/HK/MO）或文字（Hant）
    if (/hant|(^|-)(tw|hk|mo)(-|$)/.test(t)) return 'zh-TW';
    return 'zh-CN';
  }
  if (t.startsWith('en')) return 'en';
  if (t.startsWith('ja')) return 'ja';
  if (t.startsWith('ko')) return 'ko';
  if (t.startsWith('th')) return 'th';
  if (t.startsWith('my')) return 'my';
  if (t.startsWith('vi')) return 'vi';
  if (t.startsWith('bo')) return 'bo';
  return null;
}

/** 时区 → 语言（仅列可据以推定者） */
const TZ_MAP: readonly [RegExp, Locale][] = [
  // 中国大陆（标准时）
  [/^Asia\/(Shanghai|Chongqing|Chungking|Harbin)$/i, 'zh-CN'],
  // 新疆（东六区）
  [/^Asia\/(Urumqi|Kashgar)$/i, 'zh-CN'],
  // 台湾、香港、澳门
  [/^Asia\/(Taipei|Taiwan|Hong_Kong|Macau)$/i, 'zh-TW'],
  // 越南、泰国、缅甸、日本、韩国、藏区
  [/^Asia\/(Ho_Chi_Minh|Hanoi)$/i, 'vi'],
  [/^Asia\/(Bangkok|Phnom_Penh|Vientiane)$/i, 'th'],
  [/^Asia\/(Yangon|Rangoon|Naypyidaw)$/i, 'my'],
  [/^Asia\/Tokyo$/i, 'ja'],
  [/^Asia\/Seoul$/i, 'ko'],
  [/^Asia\/(Lhasa|Urumqi_Tibet)$/i, 'bo'],
];

/**
 * 依设备时区推定语言。
 *
 * @returns 所推定之语言；无由推定则 `null`。
 */
export function localeFromTimeZone(tz?: string): Locale | null {
  let zone = tz;
  if (!zone) {
    try {
      zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch {
      return null;
    }
  }
  if (!zone) return null;
  for (const [re, loc] of TZ_MAP) {
    if (re.test(zone)) return loc;
  }
  return null;
}

/**
 * 侦测界面语言。
 *
 * @param override 强制之语言（供测试与「随附参数」用）。
 */
export function detectLocale(override?: Locale): Locale {
  if (override) return override;

  const stored = readStored();
  if (stored) return stored;

  // ① 系统/浏览器语言（其优先级数组之首选即用户所设）
  try {
    const langs = globalThis.navigator?.languages ?? [];
    if (langs?.length) {
      for (const tag of langs) {
        const loc = localeFromTag(tag);
        if (loc) return loc;
      }
    }
    const single = globalThis.navigator?.language;
    if (single) {
      const loc = localeFromTag(single);
      if (loc) return loc;
    }
  } catch {
    // 无 navigator（如 SSR）—— 往下走时区
  }

  // ② 设备时区
  const byTz = localeFromTimeZone();
  if (byTz) return byTz;

  // ③ 默认
  return 'zh-CN';
}
