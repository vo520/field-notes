#!/usr/bin/env node
// 线上巡检：按 sitemap 抓取所有页面，检查状态码与关键结构。
// 不启动浏览器，纯 HTTP 请求。

const rawBase = (process.env.SITE_URL ?? 'https://blog.ytn520.top').trim();
const base = rawBase.replace(/\/$/, '');
const MAX_PAGES = Number(process.env.SITE_CHECK_MAX_PAGES ?? 260);
const CONCURRENCY = Number(process.env.SITE_CHECK_CONCURRENCY ?? 4);
const REQUEST_TIMEOUT_MS = Number(process.env.SITE_CHECK_TIMEOUT_MS ?? 15_000);
const failures = [];

// 数值配置写错（如 CONCURRENCY=4x → NaN）会让 Array.from({length: NaN}) 生成 0 个 worker，
// 一张页面都不请求却输出「失败 0 项」并 exit 0，静默掩盖线上故障。
// MAX_PAGES NaN 则让上限比较恒为 false，同样失效。入口统一校验为正整数。
for (const [name, value] of [
  ['SITE_CHECK_MAX_PAGES', MAX_PAGES],
  ['SITE_CHECK_CONCURRENCY', CONCURRENCY],
  ['SITE_CHECK_TIMEOUT_MS', REQUEST_TIMEOUT_MS],
]) {
  if (!Number.isSafeInteger(value) || value < 1) {
    console.error(`${name} 必须是正整数，当前为「${process.env[name] ?? value}」`);
    process.exit(2);
  }
}

// SITE_URL 为空串或漏了协议时，base 会是空串或裸域名，拼出来的 URL 无法解析，
// fetch 抛出的 "Failed to parse URL" 对使用者毫无指向性。这里提前拦下来并说清楚。
if (!base) {
  console.error('SITE_URL 不能为空：请设置要巡检的站点地址，如 SITE_URL=https://blog.ytn520.top');
  process.exit(2);
}
try {
  new URL(base);
} catch {
  console.error(`SITE_URL 不合法：「${rawBase}」不是有效地址，请包含协议，如 https://blog.ytn520.top`);
  process.exit(2);
}

async function fetchText(url) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    headers: { 'user-agent': 'field-notes-site-check' },
  });
  return { response, text: await response.text() };
}

function matches(text, pattern) {
  const regex = pattern instanceof RegExp
    ? (pattern.global ? pattern : new RegExp(pattern.source, pattern.flags + 'g'))
    : new RegExp(pattern, 'g');
  return [...text.matchAll(regex)].map((match) => match[1]);
}

async function collectPages() {
  const indexUrl = `${base}/sitemap-index.xml`;
  const { response, text } = await fetchText(indexUrl);

  if (!response.ok) {
    throw new Error(`${indexUrl} 返回 ${response.status}`);
  }

  const sitemaps = matches(text, /<loc>([^<]+)<\/loc>/g);

  // 并发抓取子 sitemap，失败的记进 failures
  const results = await Promise.all(sitemaps.map(async (url) => {
    const child = await fetchText(url);
    if (!child.response.ok) {
      failures.push(`${url} 返回 ${child.response.status}`);
      return [];
    }
    return matches(child.text, /<loc>([^<]+)<\/loc>/g);
  }));

  const pages = new Set();
  for (const url of results.flat()) {
    try {
      pages.add(decodeURIComponent(url));
    } catch {
      pages.add(url);
    }
  }

  return [...pages];
}

/** CMS 后台壳层的专属判定：结构与内容页不同，只校验它真正承载的能力。 */
function checkAdminPage(url, text) {
  if (!/<meta\s+name="robots"\s+content="[^"]*noindex/i.test(text)) {
    failures.push(`${url} 后台页缺少 noindex`);
  }
  if (!/sveltia-cms\.js/i.test(text)) {
    failures.push(`${url} 缺少 CMS 后台脚本`);
  }
  // repo/branch 由服务端注入到 body：缺失会让分类保存校验静默失效
  const repo = text.match(/data-cms-repo="([^"]*)"/)?.[1];
  const branch = text.match(/data-cms-branch="([^"]*)"/)?.[1];
  if (!repo || !branch) {
    failures.push(`${url} 缺少仓库配置注入（data-cms-repo / data-cms-branch）`);
  }
}

async function checkPage(url) {
  const { response, text } = await fetchText(url);
  if (response.status !== 200) {
    failures.push(`${url} 返回 ${response.status}`);
    return;
  }

  if (!/text\/html/.test(response.headers.get('content-type') ?? '')) {
    failures.push(`${url} content-type 不是 text/html`);
  }

  // CMS 后台壳层不套用整站布局：没有 h1/description/JSON-LD 是刻意设计，
  // 只校验它真正承载的东西——后台脚本可达、仓库配置已注入、且必须保持 noindex。
  if (url.endsWith('/admin/')) {
    checkAdminPage(url, text);
    return;
  }

  const h1Count = matches(text, /<h1\b/g).length;
  if (h1Count !== 1) {
    failures.push(`${url} 的 h1 数量为 ${h1Count}`);
  }

  // 收录页必须自指 canonical；noindex 页面刻意不带（带上等于向搜索引擎声明该地址是规范地址），
  // 对它们一律要求 canonical 会让巡检长期误报，掩盖真实故障。
  const isNoindex = /<meta\s+name="robots"\s+content="[^"]*noindex/i.test(text);

  for (const [label, pattern] of [
    ['title', /<title>[^<]+<\/title>/],
    ['description', /<meta name="description" content="[^"]+"/],
  ]) {
    if (!pattern.test(text)) failures.push(`${url} 缺少 ${label}`);
  }
  if (!isNoindex && !/<link rel="canonical" href="[^"]+"/.test(text)) {
    failures.push(`${url} 缺少 canonical`);
  }

  // JSON-LD：每个页面都注入结构化数据，缺失或非法会让富摘要静默失效
  const jsonLdBlocks = matches(text, /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g);
  if (jsonLdBlocks.length === 0) {
    failures.push(`${url} 缺少 JSON-LD 结构化数据`);
    return;
  }
  for (const block of jsonLdBlocks) {
    try {
      const parsed = JSON.parse(block);
      if (!parsed['@context'] || !parsed['@graph']) {
        failures.push(`${url} 的 JSON-LD 缺少 @context/@graph`);
      }
    } catch (error) {
      failures.push(`${url} 的 JSON-LD 解析失败：${error instanceof Error ? error.message : error}`);
    }
  }
}

async function checkRss() {
  const { response, text } = await fetchText(`${base}/rss.xml`);
  if (!response.ok) {
    failures.push(`/rss.xml 返回 ${response.status}`);
    return;
  }
  if (matches(text, /<item>/g).length === 0) {
    failures.push('/rss.xml 没有条目');
  }
}

async function checkRobots() {
  const { response, text } = await fetchText(`${base}/robots.txt`);
  if (!response.ok) {
    failures.push(`/robots.txt 返回 ${response.status}`);
    return;
  }
  if (!/Sitemap:\s*https?:\/\//i.test(text)) {
    failures.push('/robots.txt 缺少 Sitemap 地址');
  }
}

/**
 * HTTP → HTTPS 跳转检查。
 *
 * 跳转由 Cloudflare 的 zone 级开关「Always Use HTTPS」负责，
 * Cloudflare Workers Static Assets 的 _redirects 不支持协议级规则（已实测：规则能被解析但不生效）。
 * 这项检查的价值在于：开关被关掉或被改动时能立刻发现，而不是等到浏览器报「不安全」。
 */
async function checkHttpsRedirect() {
  // 只有 https 目标才有「HTTP 应该跳 HTTPS」这回事：
  // 本地 http 调试站点被判定成未跳转是误报。
  if (!base.startsWith('https://')) return;

  const httpUrl = base.replace(/^https:/, 'http:');
  let response;
  try {
    response = await fetch(httpUrl, {
      redirect: 'manual',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: { 'user-agent': 'field-notes-site-check' },
    });
  } catch (error) {
    failures.push(`HTTP 入口不可达：${error instanceof Error ? error.message : error}`);
    return;
  }

  const location = response.headers.get('location') ?? '';
  // 期望 301/302/307/308 且 Location 指向 https
  if (![301, 302, 307, 308].includes(response.status) || !location.startsWith('https://')) {
    failures.push(
      `HTTP 未跳转到 HTTPS（状态 ${response.status}）——请在 Cloudflare 开启「Always Use HTTPS」`,
    );
  }
}

async function main() {
  const pages = await collectPages();
  if (pages.length === 0) throw new Error('sitemap 中没有页面');
  if (pages.length > MAX_PAGES) throw new Error(`页面数 ${pages.length} 超过上限 ${MAX_PAGES}`);

  // sitemap 排除但用户可达的页面（搜索页、收藏页、404 页、后台）也要巡检。
  // /admin/review/ 是后台的第二个页面（评论审核），同样 noindex、不进 sitemap，
  // 漏掉它就等于该页的任何故障都不会被发现。
  const extraPages = [
    `${base}/search/`,
    `${base}/bookmarks/`,
    `${base}/404.html`,
    `${base}/admin/`,
    `${base}/admin/review/`,
  ];
  const queue = [...pages, ...extraPages];
  const totalPages = queue.length;

  // 单页网络异常只记入失败清单，不能让 Promise.all 整体 reject 导致剩余页面全部漏检
  async function worker() {
    while (queue.length > 0) {
      const url = queue.shift();
      try {
        await checkPage(url);
      } catch (error) {
        failures.push(`${url} 请求异常：${error instanceof Error ? error.message : error}`);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));

  // 与 worker 同样：单项附加检查的网络异常只记入失败清单，
  // 不能让 Promise.all 整体 reject 吞掉 worker 阶段已积累的失败项。
  await Promise.all([
    checkRss(),
    checkRobots(),
    checkHttpsRedirect(),
  ].map((task, index) => task.catch((error) => {
    const label = ['RSS', 'robots.txt', 'HTTPS 跳转'][index];
    failures.push(`${label} 检查异常：${error instanceof Error ? error.message : error}`);
  })));

  console.log(`检查了 ${totalPages} 个页面，失败 ${failures.length} 项`);
  if (failures.length > 0) {
    failures.forEach((failure) => console.error(`- ${failure}`));
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
