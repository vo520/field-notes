import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

/**
 * 线上巡检脚本（scripts/check-site.mjs）的判定口径契约。
 *
 * 巡检脚本按 sitemap 抓全站页面，任何误报都会掩盖真实故障：
 * 上线前必须先能区分「应有 canonical 的收录页」与「刻意 noindex 的页面」。
 */
const read = (path: string) => readFileSync(path, 'utf8');

describe('线上巡检脚本', () => {
  it('noindex 页面不要求 canonical，其余页面仍强制', () => {
    const script = read('scripts/check-site.mjs');

    // 页面是否 noindex 的判定必须存在
    expect(script).toMatch(/noindex/);
    // canonical 检查必须受 noindex 条件保护，不能对所有页面一律要求
    expect(script).toMatch(/isNoindex[\s\S]{0,400}canonical|canonical[\s\S]{0,400}isNoindex/);
    // 不能整体跳过 canonical 检查
    expect(script).not.toMatch(/canonical'\s*,\s*\/\/[^\n]*\]\s*;?\s*\n\s*\}/);
  });

  it('巡检覆盖 sitemap 之外的可达页面与订阅产物', () => {
    const script = read('scripts/check-site.mjs');
    expect(script).toContain('/search/');
    expect(script).toContain('/404.html');
    expect(script).toContain('/bookmarks/');
    expect(script).toContain('/admin/');
    // 后台有第二个页面（评论审核）：同样 noindex、不进 sitemap，
    // 只写 '/admin/' 断言无法区分它是否被覆盖，必须单独断言完整路径。
    expect(script).toContain('/admin/review/');
    expect(script).toContain('checkRss');
    expect(script).toContain('checkRobots');
  });

  it('巡检覆盖所有 noindex 页面，不让后台子页悄悄脱管', () => {
    // 本用例只读源码，不碰 dist：npm test 必须能在无构建产物的干净检出下通过。
    // 产物级的对照断言放在 tests/build-smoke.test.ts（先构建后运行）。
    const script = read('scripts/check-site.mjs');

    // 从 extraPages 数组本身取值：只看脚本全文里「提到过」某个路径
    // 是假阳性——路径出现在别处（注释、其它数组）同样会通过。
    const extraBlock = /const extraPages\s*=\s*\[([\s\S]*?)\]/.exec(script)?.[1] ?? '';
    expect(extraBlock, '巡检脚本里找不到 extraPages 列表').not.toBe('');
    const extraPaths = [...extraBlock.matchAll(/\$\{base\}([^'"`]+)|'(\/[^']+)'/g)].map((match) => match[1] ?? match[2]);

    expect(extraPaths.length, 'extraPages 应至少包含若干页面').toBeGreaterThan(0);
    // 后台有第二个页面（评论审核）：只写 '/admin/' 断言无法区分它是否被覆盖
    expect(extraPaths.some((path) => path === '/admin/review/')).toBe(true);

    // 源码里声明为 noindex 的页面必须都在 extraPages 里。
    // 页面清单从源码推导：<BaseLayout ... noindex> 的路由。
    const noindexRoutes = new Set<string>();
    const routeFiles = [
      'src/pages/search.astro',
      'src/pages/bookmarks.astro',
      'src/pages/admin/index.astro',
      'src/pages/admin/review.astro',
    ];
    for (const file of routeFiles) {
      const source = read(file);
      if (/\bnoindex\b/.test(source)) {
        const route = file
          .replace(/^src\/pages\//, '')
          .replace(/\.astro$/, '')
          .replace(/index$/, '');
        noindexRoutes.add(route === '' ? '/' : `/${route}`);
      }
    }
    expect(noindexRoutes.size, '应至少存在一个 noindex 路由').toBeGreaterThan(0);

    for (const route of noindexRoutes) {
      const needle = route === '/' ? '/' : `${route}/`;
      expect(
        extraPaths.some((path) => path === needle || path === needle.replace(/\/$/, '')),
        `巡检未覆盖 noindex 页面 ${route}（extraPages: ${extraPaths.join(', ')}）`,
      ).toBe(true);
    }
  });

  it('CMS 后台页按后台壳层单独判定，不套用内容页标准', () => {
    const script = read('scripts/check-site.mjs');
    // 后台页必须走独立分支，否则它「没有 h1/description/JSON-LD」会被判成故障
    expect(script).toMatch(/endsWith\('\/admin\/'\)/);
    expect(script).toContain('checkAdminPage');
    // 后台页真正要保证的是：保持 noindex、CMS 脚本可达、仓库配置已注入
    expect(script).toContain('data-cms-repo');
    expect(script).toContain('data-cms-branch');
    expect(script).toContain('sveltia-cms');
  });

  it('目标地址非法时给出明确错误，而不是 URL 解析异常', () => {
    const script = read('scripts/check-site.mjs');
    // SITE_URL 为空串时 base 会变成空，所有 URL 拼成 /xxx，fetch 抛 "Failed to parse URL"
    // 这种堆栈对使用者毫无指向性，必须在入口就校验并说明。
    expect(script).toMatch(/SITE_URL/);
    expect(script).toMatch(/new URL\(base\)|URL\(base\)/);
    expect(script).toMatch(/必须是|无效|不合法/);
  });

  it('HTTPS 跳转检查只在 https 目标下进行', () => {
    const script = read('scripts/check-site.mjs');
    // base 不是 https 时（如本地 http 调试），replace(/^https:/,'http:') 得到的就是 base 本身，
    // 会把本地调试站点误判成「未跳转 HTTPS」。
    expect(script).toMatch(/base\.startsWith\('https:\/\/'\)/);
  });

  it('数值配置非法时提前退出，不产生零 worker 的静默全通过', () => {
    const script = read('scripts/check-site.mjs');
    // CONCURRENCY=4x → NaN → Array.from({length: NaN}) 生成 0 个 worker，
    // 一张页面都不请求却输出「失败 0 项」exit 0。入口必须校验为正整数。
    expect(script).toMatch(/Number\.isSafeInteger\(value\)/);
    expect(script).toMatch(/SITE_CHECK_CONCURRENCY/);
    expect(script).toMatch(/SITE_CHECK_MAX_PAGES/);
    expect(script).toMatch(/SITE_CHECK_TIMEOUT_MS/);
    expect(script).toMatch(/value < 1/);
  });

  it('附加检查的异常只记入失败清单，不吞掉 worker 阶段的失败项', () => {
    const script = read('scripts/check-site.mjs');
    // checkRss/checkRobots 内部无 try/catch，裸 Promise.all 会整体 reject，
    // 让 main().catch 只打印堆栈，worker 已积累的 failures 全部丢失。
    expect(script).toMatch(/checkRss\(\),[\s\S]*?checkHttpsRedirect\(\),/);
    expect(script).toMatch(/\.map\(\(task, index\) => task\.catch\(/);
    expect(script).toContain('failures.push');
    // 三项检查都要挂 catch，不能只靠 checkHttpsRedirect 自带的 try/catch
    expect(script).toMatch(/\['RSS', 'robots\.txt', 'HTTPS 跳转'\]/);
  });
});
