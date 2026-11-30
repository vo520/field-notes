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
/** 一次性迁移标记：区分「从未用过新格式」（需从聚合键迁移）与「曾迁移过、只是当前收藏已删空」 */
const MIGRATED_KEY = 'site-bookmarks-migrated';

const entryKey = (href: string) => `${ENTRY_PREFIX}${encodeURIComponent(href)}`;

/** 从独立 key 读出全部收藏；首次使用旧格式时自动迁移 */
function loadEntries(): BookmarkEntry[] {
  const entries: BookmarkEntry[] = [];
  try {
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (!key?.startsWith(ENTRY_PREFIX)) continue;
      try {
        const value = JSON.parse(localStorage.getItem(key) ?? 'null') as BookmarkEntry | null;
        if (value && typeof value.href === 'string') entries.push(value);
      } catch { /* 单条损坏不影响其它条目 */ }
    }
  } catch { /* 存储不可用时返回空 */ }

  // 旧格式迁移必须只做一次。删除最后一条收藏后同样没有独立 key，若无标记会把
  // 聚合键里尚未刷新的旧数组重新灌回，导致「删不掉」；标记把这两种状态区分开。
  // 存储不可用时按「已迁移」处理，避免在此处抛错（原遍历循环已有同样的容错）。
  const migrated = (() => {
    try { return localStorage.getItem(MIGRATED_KEY) !== null; } catch { return true; }
  })();
  if (!migrated) {
    // 旧格式迁移：聚合键仍是唯一必须读取的来源。
    // 不能因为「已经有独立 key」就跳过——上一次迁移可能因配额不足只写了一半，
    // 此时跳过会让剩下的旧收藏永久消失。
    try {
      const raw = JSON.parse(localStorage.getItem(BOOKMARK_KEY) ?? '[]');
      if (Array.isArray(raw)) {
        const seen = new Set(entries.map((entry) => entry.href));
        for (const value of raw) {
          if (value && typeof value.href === 'string' && !seen.has(value.href)) {
            seen.add(value.href);
            entries.push(value);
            try { localStorage.setItem(entryKey(value.href), JSON.stringify(value)); } catch { /* ignore */ }
          }
        }
      }
    } catch { /* ignore */ }
    // 无论聚合键有没有数据，都标记迁移已完成：空聚合键的新用户下次收藏走新格式写入，
    // 之后删空也不会被当成「从未迁移」而重新读聚合键。
    try { localStorage.setItem(MIGRATED_KEY, '1'); } catch { /* ignore */ }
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
  // 任何一次写操作都意味着已进入新格式体系：先落迁移标记，
  // 这样随后删空时 loadEntries 不会把尚未刷新的聚合键当成「待迁移旧数据」灌回。
  try { localStorage.setItem(MIGRATED_KEY, '1'); } catch { /* ignore */ }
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
