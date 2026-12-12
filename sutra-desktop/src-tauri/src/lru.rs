//! LRU 缓存（最近最少使用淘汰）
//!
//! 依 `HashMap` ＋ `VecDeque` 实现 —— `VecDeque` 保序，故「删而复置」
//! 即移至末（最新），首项即最久未用者。无须链表，取／置／淘汰皆 O(n)
//! （n 为条目数，皆在数十～数百间，故其代价可忽）。
//!
//! **何以需要** —— 语料正文块与检索索引皆体量巨大
//! （最长一篇 231,651 段；索引 214 万词条、6,387 万倒排项）。
//! 若缓存无上限，则读者翻阅愈久、检索愈多，内存愈涨 —— 长会话之下
//! 内存单调增长（移动端 WebView 终至 OOM 崩溃，此坑已踩）。
//! 故凡「可重取」之数据（正文块、归组档、篇首档、倒排项）皆须有界。
//!
//! 与 JS 侧之实现（共享层 `src/lib/lru.ts` 之 `LruCache`）同法同义 ——
//! 两端缓存之行为须同，否则「桌面端翻阅后仍流畅、移动端却卡顿」
//! 之类之差异无从解释。

use std::collections::{HashMap, VecDeque};
use std::hash::Hash;

/// 有界之 LRU 缓存。
///
/// 键须可克隆（淘汰时须自 `VecDeque` 取出其键以删 `HashMap` 之项）。
pub struct LruCache<K, V> {
    /// 键 → 值
    map: HashMap<K, V>,
    /// 键之序（首为最久未用，末为最近使用）
    order: VecDeque<K>,
    /// 条目上限
    max: usize,
}

// `len` 与 `capacity` 供测试与将来之诊断用（如「缓存占用」之显示），
// 生产路径未用，故此处免其 `dead_code` 之告警。
#[allow(dead_code)]
impl<K: Eq + Hash + Clone, V> LruCache<K, V> {
    /// 建一缓存（`max` 为条目上限；小于 1 者按 1 计）。
    pub fn new(max: usize) -> Self {
        Self {
            map: HashMap::new(),
            order: VecDeque::new(),
            max: max.max(1),
        }
    }

    /// 取值（命中则刷新其「最近使用」之序）。
    pub fn get(&mut self, key: &K) -> Option<&V> {
        if !self.map.contains_key(key) {
            return None;
        }
        self.touch(key);
        self.map.get(key)
    }

    /// 存值（刷新其「最近使用」之序；超出上限则淘汰最久未用者）。
    pub fn insert(&mut self, key: K, value: V) {
        if self.map.insert(key.clone(), value).is_some() {
            // 旧值已在：仅刷新其次序（无须淘汰）
            self.touch(&key);
            return;
        }
        // 新键：腾位（先淘汰，勿使瞬时超限）
        while self.order.len() >= self.max {
            if let Some(oldest) = self.order.pop_front() {
                self.map.remove(&oldest);
            } else {
                break;
            }
        }
        self.order.push_back(key);
    }

    /// 当前条目数
    pub fn len(&self) -> usize {
        self.map.len()
    }

    /// 条目上限
    pub fn capacity(&self) -> usize {
        self.max
    }

    /// 刷新某键之「最近使用」之序（删而复置即移至末）。
    fn touch(&mut self, key: &K) {
        if let Some(pos) = self.order.iter().position(|k| k == key) {
            self.order.remove(pos);
        }
        self.order.push_back(key.clone());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 命中者刷新次序，淘汰者乃最久未用者。
    #[test]
    fn test_evicts_least_recently_used() {
        let mut c: LruCache<String, u32> = LruCache::new(2);
        c.insert("a".into(), 1);
        c.insert("b".into(), 2);
        // 触及「a」⇒ 其次序移至末，「b」成为最久未用者
        assert_eq!(c.get(&"a".to_string()), Some(&1));
        c.insert("c".into(), 3);
        assert!(c.get(&"b".to_string()).is_none(), "最久未用者应被淘汰");
        assert_eq!(c.get(&"a".to_string()), Some(&1));
        assert_eq!(c.get(&"c".to_string()), Some(&3));
        assert_eq!(c.len(), 2);
        assert_eq!(c.capacity(), 2);
    }

    /// 重复存同一键不增条目数（且其值取新者）。
    #[test]
    fn test_reinsert_keeps_single_entry() {
        let mut c: LruCache<String, u32> = LruCache::new(2);
        c.insert("a".into(), 1);
        c.insert("a".into(), 9);
        assert_eq!(c.len(), 1);
        assert_eq!(c.get(&"a".to_string()), Some(&9));
    }

    /// 未命中者不改变次序（仅查询，非使用）。
    #[test]
    fn test_miss_does_not_touch() {
        let mut c: LruCache<String, u32> = LruCache::new(2);
        c.insert("a".into(), 1);
        c.insert("b".into(), 2);
        assert!(c.get(&"z".to_string()).is_none());
        c.insert("c".into(), 3);
        // 未命中不刷新次序 ⇒「a」仍为最久未用者，故先被淘汰
        assert!(c.get(&"a".to_string()).is_none());
        assert_eq!(c.get(&"b".to_string()), Some(&2));
        assert_eq!(c.get(&"c".to_string()), Some(&3));
    }
}
