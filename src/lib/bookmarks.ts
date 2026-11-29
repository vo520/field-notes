/**
 * 收藏（稍后读）的跨标签页存储。
 *
 * localStorage 的「读整个数组 → 改 → 写回」不是原子的：两个标签页同时收藏
 * 不同文章时，后写者会用旧快照覆盖先写者，丢掉一条。写入前重读也救不了
 * 完全并行的时序；Web Locks 在部分环境（如无头浏览器）并不保证互斥。
 *
 * 这里把每条收藏存成独立的 key，写入时只碰自己那一条，从根上消除覆写竞态。
 * site-bookmarks 作为聚合视图保留：每次变更后从所有独立 key 重新聚合并写入，
 * 供现有读取方使用，也兼容只认识旧 key 的代码。
 */

export interface BookmarkEntry {
  href: string;
  title: string;
  type: string;
}

export const BOOKMARK_KEY = 'site-bookmarks';
const ENTRY_PREFIX = 'site-bookmark:';

const entryKey = (href: string) => `${ENTRY_PREFIX}${encodeURIComponent(href)}`;

/** 从独立 key 读出全部收藏；首次使用旧格式时自动迁移 */
function loadEntries(): BookmarkEntry[] {
  const entries: BookmarkEntry[] = [];
  let found = false;
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (!key?.startsWith(ENTRY_PREFIX)) continue;
      found = true;
      try {
        const value = JSON.parse(localStorage.getItem(key) ?? 'null') as BookmarkEntry | null;
        if (value && typeof value.href === 'string') entries.push(value);
      } catch { /* 单条损坏不影响其它条目 */ }
    }
  } catch { /* 存储不可用时返回空 */ }

  if (!found) {
    // 旧格式迁移：仍只有 site-bookmarks 一份数组
    try {
      const raw = JSON.parse(localStorage.getItem(BOOKMARK_KEY) ?? '[]');
      if (Array.isArray(raw)) {
        for (const value of raw) {
          if (value && typeof value.href === 'string') {
            entries.push(value);
            try { localStorage.setItem(entryKey(value.href), JSON.stringify(value)); } catch { /* ignore */ }
          }
        }
      }
    } catch { /* ignore */ }
  }
  return entries;
}

/** 从独立 key 重新聚合，写回 site-bookmarks（兼容旧读取方） */
function syncAggregate(): void {
  try {
    const next = JSON.stringify(loadEntries());
    // 值没变就不写：否则 storage 事件会再次触发本函数，形成无限循环
    if (localStorage.getItem(BOOKMARK_KEY) === next) return;
    localStorage.setItem(BOOKMARK_KEY, next);
  } catch { /* ignore */ }
}

export function readBookmarks(): BookmarkEntry[] {
  return loadEntries();
}

/**
 * 任何标签页写入独立键后，其它标签页都要重建聚合视图。
 *
 * 只在自己的 toggleBookmark 里重建不够：并发时两个标签页各自扫描到的
 * localStorage 快照可能都缺对方刚写的那条，后写聚合就覆盖掉先写的。
 * storage 事件在所有标签页（含写入方以外的）触发，收到后重新扫描即可收敛。
 */
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key?.startsWith(ENTRY_PREFIX) || event.key === BOOKMARK_KEY) syncAggregate();
  });
}

/**
 * 切换一条收藏，返回是否被移除。
 *
 * 写操作只增删自己那一个独立 key，两个标签页即使完全同时写入也不会互相覆盖；
 * 聚合视图随后从所有独立 key 重建，因此并发写入后两条都在。
 */
export function toggleBookmark(entry: BookmarkEntry): boolean {
  const exists = (() => {
    try { return localStorage.getItem(entryKey(entry.href)) !== null; } catch { return false; }
  })();

  try {
    if (exists) localStorage.removeItem(entryKey(entry.href));
    else localStorage.setItem(entryKey(entry.href), JSON.stringify(entry));
  } catch { /* 存储不可用（隐私模式、配额满）时静默降级 */ }

  syncAggregate();
  return exists;
}
