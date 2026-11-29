import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { siteSchema } from '../src/lib/site-schema';

/** 后台把站点信息拆成模块文件，这里按 config/site.ts 的顺序合并后再校验 */
const readMergedSiteData = () => Object.assign(
  {},
  ...['site', 'chrome', 'home', 'about', 'articles', 'projects', 'discovery', 'admin']
    .map((name) => JSON.parse(readFileSync(`src/data/${name}.json`, 'utf8'))),
);

describe('内容渲染与注入边界', () => {
  it('拒绝协议相对 URL 与反斜杠写法的站内路径', () => {
    const base = readMergedSiteData() as {
      nav: { href: string; label: string }[];
      footer: { links: { href: string; label: string }[] };
      ui: { commandPalette: { pages: { href: string; label: string }[] } };
    } & Record<string, unknown>;
    const withHref = (href: string) => ({
      ...base,
      nav: base.nav.map((item, index) => (index === 0 ? { ...item, href } : item)),
      footer: { ...base.footer, links: base.footer.links.map((item, index) => (index === 0 ? { ...item, href } : item)) },
      ui: {
        ...base.ui,
        commandPalette: {
          ...base.ui.commandPalette,
          pages: base.ui.commandPalette.pages.map((item, index) => (index === 0 ? { ...item, href } : item)),
        },
      },
    });

    for (const href of ['//evil.com/x', '/\\evil.com', '//evil.com']) {
      expect(() => siteSchema.parse(withHref(href)), href).toThrow();
    }
    // 正常站内路径不受影响
    expect(siteSchema.parse(withHref('/projects/')).nav[0]?.href).toBe('/projects/');
  });

  it('产物中没有可执行标记与危险协议', () => {
    const htmlFiles: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (entry.name.endsWith('.html')) htmlFiles.push(path);
      }
    };
    walk('dist');

    const problems: string[] = [];
    for (const file of htmlFiles) {
      const html = readFileSync(file, 'utf8');
      for (const match of html.matchAll(/(?:href|src)\s*=\s*["']([^"']*)["']/gi)) {
        const value = match[1]!.trim();
        if (/^(javascript|data|vbscript|blob|file):/i.test(value)) problems.push(`${file}: ${value}`);
        if (/^\/\//.test(value)) problems.push(`${file}: ${value}`);
      }
    }
    expect(problems.slice(0, 5)).toEqual([]);
  });
});
