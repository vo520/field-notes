import { beforeEach, describe, expect, it, vi } from 'vitest';

class MockTarget {
  private listeners = new Map<string, Set<(event?: unknown) => void>>();

  addEventListener(name: string, listener: (event?: unknown) => void) {
    const set = this.listeners.get(name) ?? new Set();
    set.add(listener);
    this.listeners.set(name, set);
  }

  removeEventListener(name: string, listener: (event?: unknown) => void) {
    this.listeners.get(name)?.delete(listener);
  }

  dispatch(name: string) {
    [...(this.listeners.get(name) ?? [])].forEach((listener) => listener());
  }
}

let mockDocument: MockTarget & { readyState: string; body: HTMLElement };
let mockWindow: MockTarget & { __pageLifecycleAttached?: boolean };

beforeEach(() => {
  vi.resetModules();
  // body 身份是「是否换了一页」的判定依据，必须随 swap 变化
  mockDocument = Object.assign(new MockTarget(), { readyState: 'loading', body: {} as HTMLElement });
  mockWindow = new MockTarget();
  vi.stubGlobal('document', mockDocument);
  vi.stubGlobal('window', mockWindow);
});

const loadLifecycle = async () => await import('../src/lib/page-lifecycle');

describe('page lifecycle', () => {
  it('runs an init exactly once on the first page load', async () => {
    const { registerPageInit } = await loadLifecycle();
    const init = vi.fn();
    registerPageInit(init);

    // 浏览器解析完成后先触发 DOMContentLoaded，Astro 路由器随后在 window.load 派发 astro:page-load
    mockDocument.readyState = 'interactive';
    mockDocument.dispatch('DOMContentLoaded');
    mockDocument.dispatch('astro:page-load');

    expect(init).toHaveBeenCalledTimes(1);
  });

  it('runs the init again after a swap but not on the initial load twice', async () => {
    const { registerPageInit } = await loadLifecycle();
    const init = vi.fn();
    registerPageInit(init);

    mockDocument.dispatch('DOMContentLoaded');
    mockDocument.dispatch('astro:page-load');
    expect(init).toHaveBeenCalledTimes(1);

    mockDocument.dispatch('astro:before-swap');
    mockDocument.dispatch('astro:page-load');
    expect(init).toHaveBeenCalledTimes(2);
  });

  it('cleans up exactly once per page generation', async () => {
    const { registerPageInit } = await loadLifecycle();
    const cleanup = vi.fn();
    registerPageInit(() => cleanup);

    mockDocument.dispatch('DOMContentLoaded');
    mockDocument.dispatch('astro:page-load');
    mockDocument.dispatch('astro:before-swap');

    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it('discards a cleanup that resolves after the page was swapped', async () => {
    const { registerPageInit } = await loadLifecycle();
    const cleanup = vi.fn();
    let resolveInit: (value: () => void) => void = () => {};
    registerPageInit(() => new Promise<() => void>((resolve) => { resolveInit = resolve; }));

    mockDocument.dispatch('DOMContentLoaded');
    mockDocument.dispatch('astro:page-load');
    mockDocument.dispatch('astro:before-swap');
    resolveInit(cleanup);
    await vi.waitFor(() => expect(cleanup).toHaveBeenCalledTimes(1));

    // 后代际的页面不应再执行上一页遗留的清理
    mockDocument.dispatch('astro:page-load');
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it('runs a late-resolving cleanup immediately when another page-load interleaved', async () => {
    const { registerPageInit } = await loadLifecycle();
    const cleanupA = vi.fn();
    const resolvers: Array<(value: () => void) => void> = [];
    registerPageInit(() => new Promise<() => void>((resolve) => { resolvers.push(resolve); }));

    // Page A：异步 init 开始但尚未 resolve
    mockDocument.dispatch('DOMContentLoaded');
    mockDocument.dispatch('astro:page-load');
    expect(resolvers).toHaveLength(1);

    // 导航到 Page B：代际递增、body 更换，page-load 触发第二个异步 init
    mockDocument.dispatch('astro:before-swap');
    mockDocument.body = {} as HTMLElement;
    mockDocument.dispatch('astro:page-load');
    expect(resolvers).toHaveLength(2);

    // Page A 的 init 此时才 resolve：它属于旧页面，清理必须立即执行，
    // 不能被登记进当前页面、拖到下一次 swap 才跑（旧 matchMedia 监听会一直泄漏）
    resolvers[0]!(cleanupA);
    await vi.waitFor(() => expect(cleanupA).toHaveBeenCalledTimes(1));

    // Page B 的 cleanup 属于当前代，应先登记、到下一次 swap 才执行；
    // 且 Page A 的 cleanup 不能被错误登记后在 swap 时二次执行
    const cleanupB = vi.fn();
    resolvers[1]!(cleanupB);
    await vi.waitFor(() => expect(cleanupB).toHaveBeenCalledTimes(0));
    mockDocument.dispatch('astro:before-swap');
    expect(cleanupB).toHaveBeenCalledTimes(1);
    expect(cleanupA).toHaveBeenCalledTimes(1);
  });

  it('runs once when View Transitions are unavailable', async () => {
    const { registerPageInit } = await loadLifecycle();
    const init = vi.fn();
    registerPageInit(init);

    mockDocument.dispatch('DOMContentLoaded');
    expect(init).toHaveBeenCalledTimes(1);
  });

  it('does not skip initialization when page-load events interleave with swaps', async () => {
    const { registerPageInit } = await loadLifecycle();
    const init = vi.fn();
    registerPageInit(init);

    mockDocument.dispatch('DOMContentLoaded');
    expect(init).toHaveBeenCalledTimes(1);

    // 快速连续导航：上一次导航的 page-load 迟到，
    // 与下一次 swap 的 before-swap / page-load 交错派发。
    mockDocument.dispatch('astro:before-swap');
    mockDocument.body = {} as HTMLElement;
    mockDocument.dispatch('astro:page-load'); // 迟到的那一次
    mockDocument.dispatch('astro:before-swap');
    mockDocument.body = {} as HTMLElement;
    mockDocument.dispatch('astro:page-load');

    // 每一代新 DOM 都必须初始化一次：漏跑会让主题按钮、移动菜单、命令面板变成死按钮
    expect(init).toHaveBeenCalledTimes(3);
  });

  it('does not re-run initialization for the same DOM', async () => {
    const { registerPageInit } = await loadLifecycle();
    const init = vi.fn();
    registerPageInit(init);

    mockDocument.dispatch('DOMContentLoaded');
    // 同一代 DOM 上重复派发 page-load（Astro 在 window.load 会再派发一次）
    mockDocument.dispatch('astro:page-load');
    mockDocument.dispatch('astro:page-load');

    expect(init).toHaveBeenCalledTimes(1);
  });
});
