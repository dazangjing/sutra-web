#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""校验各语言文案档之键集与占位符之一致性。

**基准为 `zh-CN`**（键之单一真源）；其余语言之档须与之：
1. 键集完全相同（无缺、无多）；
2. 各键之占位符（`{name}` 之形）完全相同。

用法：
    python3 packages/sutra-shared/scripts/check-i18n.py

退出码 0 为通过，1 为不一致。
"""

from __future__ import annotations

import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
LOCALES_DIR = os.path.join(HERE, "..", "src", "i18n", "locales")

BASE = "zh-CN"
OTHERS = ("zh-TW", "en", "ja", "ko", "th", "my", "vi", "bo")

#: 键行：`  'some.key': 'value',`
KEY_RE = re.compile(r"^\s*'([^']+)':", re.M)
#: 值行（取占位符用）：`  'some.key': 'value',`
VALUE_RE = re.compile(r"^\s*'([^']+)':\s*'((?:[^'\\]|\\.)*)'", re.M)
#: 占位符：`{name}` 之形。
#: ⚠ **勿用 `\{(\w+)\}`** —— `\w` 只认 ASCII 字母数字与下划线，
#: 而泰文／缅甸文／藏文等非拉丁文字之变量名（如 `{n}` 之侧紧接藏文）
#: 会被漏检：漏检则基准档有、该档无，遂误判「占位符不符」。
#: 故取「花括号内除花括号与逗号外之任意字符」，各语种皆一视同仁。
PLACEHOLDER_RE = re.compile(r"\{([^{},]+)\}")


def read(path: str) -> str:
    with open(path, encoding="utf-8") as fh:
        return fh.read()


def keys_of(locale: str) -> list[str]:
    return KEY_RE.findall(read(os.path.join(LOCALES_DIR, f"{locale}.ts")))


def placeholders_of(locale: str) -> dict[str, set[str]]:
    out: dict[str, set[str]] = {}
    for m in VALUE_RE.finditer(read(os.path.join(LOCALES_DIR, f"{locale}.ts"))):
        out[m.group(1)] = set(PLACEHOLDER_RE.findall(m.group(2)))
    return out


def main() -> int:
    base = keys_of(BASE)
    base_ph = placeholders_of(BASE)
    base_dup = [k for k in set(base) if base.count(k) > 1]
    print(f"基准 {BASE}：{len(base)} 键　重复：{base_dup or '无'}")
    ok = not base_dup

    for loc in OTHERS:
        keys = keys_of(loc)
        missing = [k for k in base if k not in keys]
        extra = [k for k in keys if k not in base]
        ph = placeholders_of(loc)
        bad_ph = [k for k in base_ph if base_ph[k] != ph.get(k, set())]
        dup = [k for k in set(keys) if keys.count(k) > 1]
        print(f"{loc}：{len(keys)} 键"
              f"　缺：{missing or '无'}"
              f"　多：{extra or '无'}"
              f"　占位符不符：{bad_ph or '无'}"
              f"　重复：{dup or '无'}")
        if missing or extra or bad_ph or dup:
            ok = False

    print("一致" if ok else "不一致")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
