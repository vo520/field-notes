/*
 * 离线缓存策略（保守）：
 * - 导航请求：网络优先，成功则写入缓存；离线时回退到已缓存页面或 /offline.html。
 * - 静态资源（/_astro/*、/images/*、/og/*）：缓存优先，命中即返回，减少回源。
 * - 动态资源（/pagefind/*、/admin/*、评论、RSS）：完全交给网络，不缓存。
 * 安装时不预缓存整站（页面数量会随内容增长），只缓存离线壳，避免缓存膨胀与版本错位。
 */
const CACHE = 'field-notes-v1';
// 离线壳复用构建产物：不新增 HTML 文件，避免影响静态页计数与 OG 断言
const SHELL = ['/', '/404.html', '/favicon.svg'];
// 关键壳缺失时不能让新版本激活，否则旧缓存被清掉后离线兜底会彻底消失
const CRITICAL_SHELL = ['/', '/404.html'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      // addAll 是原子的：任一资源失败会让整个离线壳都进不了缓存。
      // 逐个写入后，即使 favicon 这类非关键资源失败，/ 与 /404.html 仍可用于离线兜底。
      .then(async (cache) => {
        const results = await Promise.allSettled(SHELL.map((url) => cache.add(url)));
        results.forEach((result, index) => {
          if (result.status === 'rejected') console.warn(`[sw] 缓存失败：${SHELL[index]}`);
        });
        const missingCritical = CRITICAL_SHELL.filter((url) => {
          const index = SHELL.indexOf(url);
          return results[index]?.status === 'rejected';
        });
        if (missingCritical.length > 0) {
          throw new Error(`离线壳关键资源缓存失败：${missingCritical.join('、')}`);
        }
      })
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(pruneCache)
      .then(() => self.clients.claim()),
  );
});

// 缓存条目上限：/_astro/* 文件名带内容 hash，新版本部署后旧条目永远不会再被命中，
// 不裁剪会无界膨胀。cache.keys() 按写入顺序返回，从头部淘汰即可（Lru 近似）。
// 离线壳（SHELL）不参与淘汰，保证离线兜底始终可用。
const MAX_ENTRIES = 180;
async function pruneCache() {
  const cache = await caches.open(CACHE);
  const keys = await cache.keys();
  if (keys.length <= MAX_ENTRIES) return;
  const stale = keys
    .slice(0, keys.length - MAX_ENTRIES)
    .filter((key) => !SHELL.includes(new URL(key.url).pathname));
  await Promise.all(stale.map((key) => cache.delete(key)));
}

const isStatic = (pathname) =>
  pathname.startsWith('/_astro/') || pathname.startsWith('/images/') || pathname.startsWith('/og/');
/**
 * 内容型静态资源：路径稳定但内容会随构建变化
 * （/og/ 由 generate-og.mjs 重新生成，/images/ 是可替换的项目封面）。
 * 它们必须走「先给缓存、后台回源更新」，否则部署新版本后
 * 回访用户会一直拿到旧图——URL 没变，SW 却认为命中就是最新。
 */
const isContentAsset = (pathname) =>
  pathname.startsWith('/images/') || pathname.startsWith('/og/');
// 全站清单随内容发布变化，交给网络优先拿最新；这里直接交给浏览器，不进 SW 缓存
const isDynamic = (pathname) =>
  pathname.startsWith('/pagefind/')
  || pathname.startsWith('/admin/')
  || pathname === '/rss.xml'
  || pathname === '/site-index.json';

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (isDynamic(url.pathname)) return;

  if (isStatic(url.pathname)) {
    const contentAsset = isContentAsset(url.pathname);
    // 回源并更新缓存。
    // cache: 'reload' 必须显式指定：默认 fetch 会命中浏览器 HTTP 缓存，
    // 拿到的还是旧内容，缓存就永远停在部署前的那一版。
    const refresh = () =>
      fetch(request, { cache: 'reload' }).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          // 用 URL 字符串作 key：Request 作 key 时若带 Vary 头会匹配不上，
          // cache.put 会抛 InvalidStateError 且异常被吞掉，缓存就永远停在旧内容。
          caches.open(CACHE)
            .then((cache) => cache.put(url.origin + url.pathname, copy))
            .then(pruneCache)
            .catch(() => undefined);
        }
        return response;
      });

    // caches.match 必须同步调用，waitUntil 也必须在事件分发期间同步挂上：
    // 放进 .then() 里调用会因 dispatch 标志已清除而抛 InvalidStateError。
    const cachedPromise = caches.match(request);

    if (contentAsset) {
      // 内容型资源（/og/、/images/）：路径稳定但内容随构建变化。
      // 命中缓存先返回给用户，后台回源把缓存换成最新；
      // 未命中则由 respondWith 里的 refresh 直接回源并写入缓存。
      event.waitUntil(
        cachedPromise
          .then(() => refresh().then(() => undefined))
          .catch(() => undefined),
      );
    }

    event.respondWith(
      cachedPromise.then((cached) => {
        if (cached) return cached;
        return refresh().catch(() => {
          // 走到这里说明缓存里没有且网络也不通：
          // 之前返回 cached 会得到 undefined（cached 必然为空），
          // event.respondWith(undefined) 会抛 TypeError，这里必须给一个合法 Response
          return Response.error();
        });
      }),
    );
    return;
  }

  // 导航与其它同源文档：网络优先，离线回退缓存
  // 导航缓存键去掉 query：/projects/?category=x 与 /projects/ 返回同一份 HTML，
  // 分开缓存既浪费配额，离线时还会因为精确匹配不到而退化成 404 页
  const cacheKey = request.mode === 'navigate'
    ? new Request(url.origin + url.pathname, { headers: request.headers })
    : request;

  event.respondWith(
    fetch(request).then((response) => {
      if (response.ok && request.mode === 'navigate') {
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(cacheKey, copy)).then(pruneCache).catch(() => undefined);
      }
      return response;
    }).catch(async () => {
      const cached = await caches.match(cacheKey);
      if (cached) return cached;
      if (request.mode === 'navigate') {
        const offline = await caches.match('/404.html');
        if (offline) return offline;
      }
      return Response.error();
    }),
  );
});
