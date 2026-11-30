import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * 收藏写入的运行时契约：用内存版 localStorage 复刻真实的「读-改-写」时序。
 * 源码字符串断言测不出「删除最后一条后收藏复活」这类状态机缺陷，必须实际执行。
 */
class MemoryStorage {
  private store = new Map<string, string>();

  get length() { return this.store.size; }
  key(index: number) { return [...this.store.keys()][index] ?? null; }
  getItem(key: string) { return this.store.has(key) ? this.store.get(key)! : null; }
  setItem(key: string, value: string) { this.store.set(key, String(value)); }
  removeItem(key: string) { this.store.delete(key); }
  clear() { this.store.clear(); }
}

async function loadBookmarksModule() {
  // 模块顶层会注册 storage 监听，需在 import 前挂好 window
  vi.stubGlobal('window', { addEventListener: vi.fn() });
  vi.stubGlobal('localStorage', new MemoryStorage());
  vi.resetModules();
  return import('../src/lib/bookmarks');
}

describe('收藏写入状态机', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it('删除唯一一条收藏后不会从聚合键复活', async () => {
    const { readBookmarks, toggleBookmark } = await loadBookmarksModule();
    const entry = { href: '/articles/only/', title: '唯一一条', type: 'article' };

    toggleBookmark(entry);
    expect(readBookmarks()).toHaveLength(1);

    toggleBookmark(entry);
    expect(readBookmarks()).toHaveLength(0);
  });

  it('迁移中断后再次读取会补齐旧聚合键里尚未迁移的条目', async () => {
    // localStorage 配额不足时，上一轮迁移可能只写进了一部分独立 key、
    // 还没来得及落迁移标记；此时不能因为「已有独立 key」就跳过剩余条目，
    // 否则用户会永久丢掉那几条收藏。
    const storage = new MemoryStorage();
    const first = { href: '/articles/first/', title: '已迁移', type: 'article' };
    const second = { href: '/articles/second/', title: '未迁移', type: 'article' };
    storage.setItem('site-bookmarks', JSON.stringify([first, second]));
    storage.setItem(`site-bookmark:${encodeURIComponent(first.href)}`, JSON.stringify(first));
    vi.stubGlobal('window', { addEventListener: vi.fn() });
    vi.stubGlobal('localStorage', storage);
    vi.resetModules();
    const { readBookmarks } = await import('../src/lib/bookmarks');

    const entries = readBookmarks();
    expect(entries.map((entry) => entry.href).sort()).toEqual([first.href, second.href].sort());
    expect(storage.getItem('site-bookmarks-migrated')).toBe('1');
  });

  it('存储不可用时静默降级而不抛错', async () => {
    const throwingStorage = {
      get length() { throw new Error('denied'); },
      key() { throw new Error('denied'); },
      getItem() { throw new Error('denied'); },
      setItem() { throw new Error('denied'); },
      removeItem() { throw new Error('denied'); },
    };
    vi.stubGlobal('window', { addEventListener: vi.fn() });
    vi.stubGlobal('localStorage', throwingStorage);
    vi.resetModules();
    const { readBookmarks, toggleBookmark } = await import('../src/lib/bookmarks');
    expect(readBookmarks()).toEqual([]);
    expect(() => toggleBookmark({ href: '/a/', title: 'A', type: 'article' })).not.toThrow();
  });

  it('旧格式聚合键的数据只迁移一次，删除后不再灌回', async () => {
    const storage = new MemoryStorage();
    const entry = { href: '/articles/legacy/', title: '旧格式', type: 'article' };
    storage.setItem('site-bookmarks', JSON.stringify([entry]));
    vi.stubGlobal('window', { addEventListener: vi.fn() });
    vi.stubGlobal('localStorage', storage);
    vi.resetModules();
    const { readBookmarks, toggleBookmark } = await import('../src/lib/bookmarks');

    // 首次读取触发迁移
    expect(readBookmarks()).toHaveLength(1);
    // 删除后不应再从旧的聚合键复活
    toggleBookmark(entry);
    expect(readBookmarks()).toHaveLength(0);
  });
});
