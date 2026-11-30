import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * 全站清单加载器的行为契约：
 * - 首次拉取后写入 sessionStorage，后续命中缓存不再请求网络
 * - 缓存超过 TTL 后重新拉取
 * - 并发调用合并为一次请求
 * - 请求失败返回 null，不抛错（调用方自行降级）
 */

const store = new Map<string, string>();

const mockSessionStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => {
    store.set(key, value);
  },
  removeItem: (key: string) => {
    store.delete(key);
  },
};

const sampleIndex = {
  pages: [{ label: '首页', href: '/' }],
  articles: [{ label: '示例文章', href: '/articles/demo/' }],
  projects: [{ label: '示例项目', href: '/projects/demo/' }],
  randomTargets: ['/articles/demo/', '/projects/demo/'],
};

beforeEach(() => {
  vi.useRealTimers();
  vi.resetModules();
  store.clear();
  vi.stubGlobal('sessionStorage', mockSessionStorage);
});

const loadIndexer = async () => await import('../src/lib/site-index');

describe('site index loader', () => {
  it('fetches once and reuses the session cache afterwards', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => sampleIndex,
    });
    vi.stubGlobal('fetch', fetchMock);

    const { loadSiteIndex } = await loadIndexer();
    const first = await loadSiteIndex();
    expect(first).toEqual(sampleIndex);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const second = await loadSiteIndex();
    expect(second).toEqual(sampleIndex);
    // 第二次命中缓存，不再发请求
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('refetches after the cache expires', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => sampleIndex,
    });
    vi.stubGlobal('fetch', fetchMock);

    const { loadSiteIndex } = await loadIndexer();
    await loadSiteIndex();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // 把缓存时间戳推到 TTL 之外
    const cached = JSON.parse(store.get('site-index-cache') ?? '{}');
    store.set('site-index-cache', JSON.stringify({ ...cached, at: Date.now() - 2 * 60 * 60 * 1000 }));

    await loadSiteIndex();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('merges concurrent calls into a single request', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => sampleIndex,
    });
    vi.stubGlobal('fetch', fetchMock);

    const { loadSiteIndex } = await loadIndexer();
    const [a, b, c] = await Promise.all([
      loadSiteIndex(),
      loadSiteIndex(),
      loadSiteIndex(),
    ]);

    expect(a).toEqual(sampleIndex);
    expect(b).toEqual(sampleIndex);
    expect(c).toEqual(sampleIndex);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('returns null instead of throwing when the request fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));

    const { loadSiteIndex } = await loadIndexer();
    await expect(loadSiteIndex()).resolves.toBeNull();
  });

  it('discards a structurally invalid session cache instead of returning it', async () => {
    // 旧版本遗留或手工写入的缓存可能带着错误的 data 结构；
    // 网络响应有 isSiteIndex 校验，缓存路径必须同样校验，否则调用方 .map() 会抛错。
    store.set('site-index-cache', JSON.stringify({
      data: { unexpected: true },
      at: Date.now(),
    }));
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => sampleIndex,
    });
    vi.stubGlobal('fetch', fetchMock);

    const { loadSiteIndex } = await loadIndexer();
    await expect(loadSiteIndex()).resolves.toEqual(sampleIndex);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(store.get('site-index-cache') ?? '{}').data).toEqual(sampleIndex);
  });

  it('rejects a malformed payload without caching it', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ unexpected: true }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const { loadSiteIndex } = await loadIndexer();
    await expect(loadSiteIndex()).resolves.toBeNull();
    expect(store.get('site-index-cache')).toBeUndefined();
  });

  it('rejects entries with a broken item shape from cache and network', async () => {
    // 只有数组级校验时，null/缺字段元素会穿透到调用方：
    // 命令面板 .map((item) => item.label) 直接抛错，整块导航不可用。
    const broken = {
      pages: [null],
      articles: [{ href: '/articles/demo/' }],
      projects: [{ label: 123, href: '/projects/demo/' }],
      randomTargets: [42],
    };
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => broken,
    });
    vi.stubGlobal('fetch', fetchMock);

    const { loadSiteIndex } = await loadIndexer();
    await expect(loadSiteIndex()).resolves.toBeNull();

    // 网络层校验通过后写入缓存的合法载荷，也可能被旧版本/手工写坏成同样形状
    store.set('site-index-cache', JSON.stringify({ data: broken, at: Date.now() }));
    await expect(loadSiteIndex()).resolves.toBeNull();
    expect(store.get('site-index-cache')).toBeUndefined();
  });

  it('rejects protocol-relative and control-character paths from cache and network', async () => {
    // startsWith('/') 会放行 //evil.com 与 /\evil.com：页脚「随便看看」和命令面板
    // 把它们当站内链接交给 navigate，用户会被送到外站。缓存路径同样要挡住。
    const broken = {
      pages: [{ label: '外站', href: '//evil.com/x' }],
      articles: [{ label: '反斜杠', href: '/\\evil.com' }],
      projects: [{ label: '正常', href: '/projects/demo/' }],
      randomTargets: ['/articles/demo/', '//evil.com/x', '/\t//evil.com/x'],
    };
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => broken,
    });
    vi.stubGlobal('fetch', fetchMock);

    const { loadSiteIndex } = await loadIndexer();
    await expect(loadSiteIndex()).resolves.toBeNull();
    expect(store.get('site-index-cache')).toBeUndefined();

    store.set('site-index-cache', JSON.stringify({ data: broken, at: Date.now() }));
    await expect(loadSiteIndex()).resolves.toBeNull();
    expect(store.get('site-index-cache')).toBeUndefined();
  });

  it('aborts a stalled request after the timeout and returns null', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let aborted = false;
    vi.stubGlobal('fetch', vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => { aborted = true; reject(new Error('aborted')); });
    })));

    const { loadSiteIndex, FETCH_TIMEOUT_MS } = await loadIndexer();
    const pending = loadSiteIndex();
    // 同步推进：回调里 abort() 会 reject fetch 的 Promise，随后走 catch 返回 null
    vi.advanceTimersByTime(FETCH_TIMEOUT_MS + 1);
    await expect(pending).resolves.toBeNull();
    expect(aborted).toBe(true);
    // 超时后再次调用应重新发起请求（失败不缓存、inflight 已释放）
    const retry = loadSiteIndex();
    vi.advanceTimersByTime(FETCH_TIMEOUT_MS + 1);
    await expect(retry).resolves.toBeNull();
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it('clears the timeout timer on a successful fetch', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => sampleIndex }));

    const { loadSiteIndex } = await loadIndexer();
    await expect(loadSiteIndex()).resolves.toEqual(sampleIndex);
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
  });
});
