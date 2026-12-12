import type { DocMeta } from './types';

/**
 * 语料统计（部类）
 *
 * 皆自 CBETA 语料实算，不预存于配置 —— 语料一改，数字随之而变，
 * 无须另行同步。
 */

/** 部类 → 归类（经 / 律 / 论 / 注疏与史料 / 近代撰述与其他） */
export const DIVISION_GROUP: Record<string, string> = {
  阿含部: '经',
  本缘部: '经',
  般若部: '经',
  法华部: '经',
  华严部: '经',
  宝积部: '经',
  涅盘部: '经',
  大集部: '经',
  经集部: '经',
  密教部: '经',
  律部: '律',
  释经论部: '论',
  毗昙部: '论',
  中观部: '论',
  瑜伽部: '论',
  论集部: '论',
  经疏部: '注疏与史料',
  律疏部: '注疏与史料',
  论疏部: '注疏与史料',
  诸宗部: '注疏与史料',
  史传部: '注疏与史料',
  事汇部: '注疏与史料',
  外教部: '注疏与史料',
  目录部: '注疏与史料',
  古逸部: '注疏与史料',
  疑似部: '注疏与史料',
  近代撰述: '近代撰述与其他',
};

/**
 * 归类 → **稳定标识**（sutra / vinaya / treatise / commentary / modern）。
 *
 * **为何另立此表** —— `DIVISION_GROUP` 之值为**中文**（经／律／论…），
 * 而界面文案取自 i18n（英文档为 Scripture／Vinaya／…）。
 * 若以译文与中文比对，则**非中文档下永不相配** ——
 * 部类页签之归类次序遂退化为「语料首见序」，与中文档不一致
 * （此坑已踩 —— 切语言而页签次序自变）。
 * 故排序之判据须为**与语言无关之标识**，非译文。
 *
 * 标识与 i18n 键 `doclist.group.*` 一一对应（见 `DocList.tsx`）。
 */
export const DIVISION_GROUP_ID: Record<string, string> = {
  阿含部: 'sutra',
  本缘部: 'sutra',
  般若部: 'sutra',
  法华部: 'sutra',
  华严部: 'sutra',
  宝积部: 'sutra',
  涅盘部: 'sutra',
  大集部: 'sutra',
  经集部: 'sutra',
  密教部: 'sutra',
  律部: 'vinaya',
  释经论部: 'treatise',
  毗昙部: 'treatise',
  中观部: 'treatise',
  瑜伽部: 'treatise',
  论集部: 'treatise',
  经疏部: 'commentary',
  律疏部: 'commentary',
  论疏部: 'commentary',
  诸宗部: 'commentary',
  史传部: 'commentary',
  事汇部: 'commentary',
  外教部: 'commentary',
  目录部: 'commentary',
  古逸部: 'commentary',
  疑似部: 'commentary',
  近代撰述: 'modern',
};

/**
 * 归类（中文名）→ **i18n 键**。
 *
 * 归类之名（经／律／论／注疏与史料／近代撰述与其他）在 `DIVISION_GROUP`
 * 中为中文，而界面须显示译文 —— 故由此表取其 i18n 键。
 * 键名与 `DIVISION_GROUP_ID` 之标识一一对应（`doclist.group.*`）。
 *
 * ⚠ 归类之**名**（如「经」）既是分类之名（专名），亦为界面之单位；
 * 本表之存在令界面得以译之，而**语料之部类名**（如「阿含部」）仍不译
 * （专名，见根 `AGENTS.md`）。
 */
export const GROUP_I18N_KEY: Record<string, string> = {
  经: 'doclist.group.sutra',
  律: 'doclist.group.vinaya',
  论: 'doclist.group.treatise',
  注疏与史料: 'doclist.group.commentary',
  近代撰述与其他: 'doclist.group.modern',
  // ⚠ **「其他」亦须入表** —— 曩者漏之，故 `computeDivisionRows` 归类时
  // 落于 `?? '其他'`，而 `groupLabel()` 查表不得，遂**回落原文「其他」**
  // —— 英文界面首页之归类图例与部类徽标遂显汉字（中英混显，
  // 违反「非中日档之译文须零汉字」）。键 `doclist.group.rest` 九档皆有。
  其他: 'doclist.group.rest',
};

export interface DivisionRow {
  /** 部类名 */
  name: string;
  /** 归类（经 / 律 / 论 / …） */
  group: string;
  works: number;
  juan: number;
  chars: number;
}

/** 按部类实算统计（依字数降序）。 */
export function computeDivisionRows(docs: DocMeta[]): DivisionRow[] {
  const map = new Map<string, DivisionRow>();
  for (const d of docs) {
    const name = d.division || '未分部类';
    let row = map.get(name);
    if (!row) {
      row = {
        name,
        group: DIVISION_GROUP[name] ?? '其他',
        works: 0,
        juan: 0,
        chars: 0,
      };
      map.set(name, row);
    }
    row.works += 1;
    row.juan += d.juanCount;
    row.chars += d.textLength;
  }
  return [...map.values()].sort((a, b) => b.chars - a.chars);
}

/** 部类之归类分布（供环图用）。 */
export interface GroupStat {
  name: string;
  key: 'sutra' | 'vinaya' | 'shastra' | 'commentary' | 'misc';
  value: number;
  desc: string;
}

const GROUP_KEY: Record<string, GroupStat['key']> = {
  经: 'sutra',
  律: 'vinaya',
  论: 'shastra',
  注疏与史料: 'commentary',
  近代撰述与其他: 'misc',
};

export function computeGroupStats(rows: DivisionRow[]): GroupStat[] {
  const map = new Map<string, GroupStat>();
  for (const r of rows) {
    const key = GROUP_KEY[r.group] ?? 'misc';
    let g = map.get(r.group);
    if (!g) {
      g = { name: r.group, key, value: 0, desc: '' };
      map.set(r.group, g);
    }
    g.value += r.works;
  }
  // 部类名相接为释（各组下辖部类相衔）
  for (const r of rows) {
    const g = map.get(r.group);
    if (!g) continue;
    g.desc = g.desc ? `${g.desc}、${r.name}` : r.name;
  }
  return [...map.values()];
}
