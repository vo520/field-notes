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
    expect(script).toContain('checkRss');
    expect(script).toContain('checkRobots');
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
});
