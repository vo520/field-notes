import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { siteConfig } from '../src/config/site';
import { siteSchema } from '../src/lib/site-schema';

const readText = (path: string) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');

/** 后台把站点信息拆成模块文件，这里按 config/site.ts 的顺序合并后再校验 */
const readMergedSiteData = () => Object.assign(
  {},
  ...['site', 'chrome', 'home', 'about', 'articles', 'projects', 'discovery', 'admin']
    .map((name) => JSON.parse(readText(`src/data/${name}.json`))),
);

const collectStyleSourcePaths = (directory: string): string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name).replaceAll('\\', '/');
    if (entry.isDirectory()) return collectStyleSourcePaths(path);
    return /\.(?:astro|css)$/.test(entry.name) ? [path] : [];
  });

const styleSourcePaths = collectStyleSourcePaths('src').sort();

const findStyleViolations = (pattern: RegExp) =>
  styleSourcePaths.flatMap((path) =>
    [...readText(path).matchAll(pattern)].map((match) => `${path}: ${match[0]}`),
  );

// 五段式测试框架：
// 1. 用户要完成什么：站点身份明确（Nice / 全站开发），社交入口真实可达。
// 2. 页面要怎么走：二维码走站内路径，主题切换 localStorage，路由进首页工作室视图。
// 3. 空和失败怎么处理：非法二维码路径被 schema 拒绝，二维码留空也合法。
// 4. 界面为什么这样排版：亮色优先单色、系统字体栈、明暗令牌齐全、移动端标题封顶 44px。
// 5. 最后代码怎么落地：全量样式源统一字体排版，工作室灰块无装饰轨道。

describe('personal brand configuration', () => {
  describe('1. 用户要完成什么：身份与联系方式明确', () => {
    it('uses the Nice identity and full-site positioning', () => {
      expect(siteConfig.name).toBe('Nice 个人博客');
      expect(siteConfig.brand).toBe('NICE / FULL-SITE DEVELOPER');
      expect(siteConfig.brandMark).toBe('N');
      expect(siteConfig.author).toMatchObject({
        name: 'Nice',
        role: '全站开发',
      });
    });

    it('publishes the authenticated GitHub, Gitee, email and WeChat contacts', () => {
      expect(siteConfig.social.github).toBe('https://github.com/vo520');
      expect(siteConfig.social.gitee).toBe('https://gitee.com/vo520');
      expect(siteConfig.social.email).toBe('854022828@qq.com');
      expect(siteConfig.social.wechat).toBe('15014002756');
      expect(
        siteConfig.social.wechatQr === '' || siteConfig.social.wechatQr.startsWith('/images/'),
        '微信二维码应为空或 /images 下的站内路径',
      ).toBe(true);
    });
  });

  describe('2. 页面要怎么走：主题与入口接线', () => {
    it('uses the light-first monochrome visual contract with a system font stack', () => {
      const packageJson = JSON.parse(readText('package.json')) as {
        dependencies?: Record<string, string>;
      };
      const globalStyles = readText('src/styles/global.css');
      const layout = readText('src/layouts/BaseLayout.astro');
      const header = readText('src/components/Header.astro');
      const footer = readText('src/components/Footer.astro');

      expect(packageJson.dependencies ?? {}).not.toHaveProperty('@fontsource-variable/inter');
      expect(packageJson.dependencies ?? {}).not.toHaveProperty('@fontsource-variable/noto-sans-sc');
      expect(layout).not.toContain('@fontsource');
      expect(globalStyles).toContain('--font-sans: -apple-system, BlinkMacSystemFont,');
      expect(globalStyles).toContain('--font-mono: ui-monospace, SFMono-Regular,');
      expect(globalStyles).toContain(':focus-visible {\n  outline: 2px solid var(--focus-ring);');
      expect(globalStyles).toContain('.skip-link:focus-visible {');
      expect(globalStyles).not.toContain('.skip-link:focus {');
      expect(layout).toContain("localStorage.getItem('site-theme')");
      expect(layout).not.toContain('observatory');
      expect(layout).not.toContain('Cosmic');
      expect(header).toContain('<ThemeToggle />');
      expect(header).toContain('var(--header-glass)');
      expect(header).toContain('backdrop-filter: blur(');
      expect(footer).toContain('background: var(--surface-soft);');
      expect(footer).not.toContain('backdrop-filter');
    });
  });

  describe('3. 空和失败怎么处理：二维码路径受控', () => {
    it('accepts only site-local image paths for the WeChat QR code', () => {
      const base = siteSchema.parse(readMergedSiteData());
      const withQr = (wechatQr: unknown) => ({ ...base, social: { ...base.social, wechatQr } });

      expect(siteSchema.parse(withQr('/images/uploads/wechat-qr.png')).social.wechatQr)
        .toBe('/images/uploads/wechat-qr.png');
      expect(siteSchema.parse(withQr('')).social.wechatQr).toBe('');
      expect(siteSchema.parse(withQr(null)).social.wechatQr).toBe('');

      for (const invalid of [
        'https://example.com/qr.png',
        'images/qr.png',
        '/images/../qr.png',
        '/images/QR.png',
        '/images/qr_code.png',
        '/images/qr.gif',
      ]) {
        expect(() => siteSchema.parse(withQr(invalid)), invalid).toThrow();
      }
    });

    it('tolerates blank rows the CMS list widget may save', () => {
      // 后台 list 控件加了一行却没填内容时会留下 ""，剔除后不应让整站构建失败
      const base = readMergedSiteData();
      const parsed = siteSchema.parse({
        ...base,
        admin: {
          ...base.admin,
          review: { ...base.admin.review, guideItems: ['', '  保留这一条', ''] },
        },
        guestbook: {
          ...base.guestbook,
          titleLines: ['', '留下消息。'],
        },
        archive: {
          ...base.archive,
          months: ['', ' 二月 ', ...base.archive.months.slice(2)],
        },
      });

      expect(parsed.admin.review.guideItems).toEqual(['保留这一条']);
      expect(parsed.guestbook.titleLines).toEqual(['留下消息。']);
      expect(parsed.archive.months).toHaveLength(12);
      // 空行按索引回落到默认月份名，后面的月份不会整体前移
      expect(parsed.archive.months[0]).toBe('一月');
      expect(parsed.archive.months[1]).toBe('二月');
    });

    it('rejects copy lists that end up empty instead of rendering blank blocks', () => {
      const base = readMergedSiteData();

      // 留言规则被清空：页面会出现只剩间距的空区块，构建必须拦下
      expect(() => siteSchema.parse({
        ...base,
        guestbook: { ...base.guestbook, rules: ['   ', ''] },
      })).toThrow();

      // 标题行被清空：会渲染出空 h1（既是 SEO 也是无障碍问题）
      expect(() => siteSchema.parse({
        ...base,
        guestbook: { ...base.guestbook, titleLines: [] },
      })).toThrow();

      // 处理步骤被清空
      expect(() => siteSchema.parse({
        ...base,
        admin: { ...base.admin, review: { ...base.admin.review, guideItems: [] } },
      })).toThrow();
    });

    it('rejects list widgets that save objects instead of plain strings', () => {
      const base = readMergedSiteData();
      // CMS 的 widget: list 若声明了子字段，保存下来的是对象数组。
      // 静默丢弃会让「处理步骤」列表被清空且构建照样通过，必须报错。
      expect(() => siteSchema.parse({
        ...base,
        admin: {
          ...base.admin,
          review: {
            ...base.admin.review,
            guideItems: base.admin.review.guideItems.map((text: string) => ({ text })),
          },
        },
      })).toThrow();
    });

    it('rejects copy that is only whitespace', () => {
      const base = readMergedSiteData();

      // 复制粘贴带空格就能渲染出空按钮、空 aria-label、空导航项
      expect(() => siteSchema.parse({
        ...base,
        ui: { ...base.ui, skipLink: '   ' },
      })).toThrow();

      expect(() => siteSchema.parse({
        ...base,
        header: { ...base.header, navAriaLabel: ' ' },
      })).toThrow();
    });

    it('rejects command palette targets that are not site-local paths', () => {
      const base = readMergedSiteData();
      const withHref = (href: string) => ({
        ...base,
        ui: {
          ...base.ui,
          commandPalette: {
            ...base.ui.commandPalette,
            pages: [{ ...base.ui.commandPalette.pages[0]!, href }],
          },
        },
      });

      expect(() => siteSchema.parse(withHref('javascript:alert(1)'))).toThrow();
      expect(() => siteSchema.parse(withHref('https://evil.example.com/'))).toThrow();
      expect(siteSchema.parse(withHref('/projects/')).ui.commandPalette.pages[0]?.href).toBe('/projects/');
    });

    it('rejects protocol-relative paths that browsers resolve to external sites', () => {
      const base = readMergedSiteData() as {
        nav: { href: string; label: string }[];
        footer: { links: { href: string; label: string }[] };
        ui: { commandPalette: { pages: { href: string; label: string }[] } };
      } & Record<string, unknown>;

      // startsWith('/') 会放行 //evil.com 与 /\evil.com，
      // 浏览器把它们解析成外站（new URL('//evil.com/x', site) === 'https://evil.com/x'），
      // 于是「站内导航」实际变成任意外部跳转。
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

      for (const href of ['//evil.com/x', '/\\evil.com']) {
        expect(() => siteSchema.parse(withHref(href)), href).toThrow();
      }

      // 正常站内路径不受影响
      expect(siteSchema.parse(withHref('/projects/')).nav[0]?.href).toBe('/projects/');
    });

    it('rejects templates with misspelled placeholders', () => {
      const base = readMergedSiteData();

      // {yearr} 拼错会在页面上原样残留花括号，且 CMS 与构建都不报错
      expect(() => siteSchema.parse({
        ...base,
        footer: { ...base.footer, copyrightTemplate: '© {year} {name} {yearr}' },
      })).toThrow();

      expect(siteSchema.parse(base).footer.copyrightTemplate).toContain('{year}');
    });
  });

  describe('4. 界面为什么这样排版：亮色优先与明暗令牌', () => {
    it('defines light and dark token blocks on the root element', () => {
      const globalStyles = readText('src/styles/global.css');
      const themeTokens = (theme: string) =>
        globalStyles.match(new RegExp(`:root\\[data-theme='${theme}'\\]\\s*\\{([^}]*)\\}`))?.[1] ?? '';

      expect.soft(globalStyles).toContain(":root,\n:root[data-theme='light'] {");
      expect.soft(globalStyles).not.toMatch(/^\[data-theme=/m);
      expect.soft(themeTokens('light')).toContain('--canvas: #ffffff');
      expect.soft(themeTokens('light')).toContain('--surface-soft: #f1f2f4');
      expect.soft(themeTokens('light')).toContain('--ink: #282828');
      expect.soft(themeTokens('light')).toContain('--accent: #000000');
      expect.soft(themeTokens('light')).toContain('--border: rgba(0, 0, 0, 0.08)');
      expect.soft(themeTokens('dark')).toContain('--canvas: #141414');
      expect.soft(themeTokens('dark')).toContain('--ink: #f2f2f2');
      expect.soft(themeTokens('dark')).toContain('--accent: #ffffff');
    });

    it('presents the home page as a light project studio', () => {
      const home = readText('src/pages/index.astro');
      const card = readText('src/components/ProjectCard.astro');

      expect.soft(home).toContain('class="hero-studio"');
      expect.soft(siteConfig.home.heroTitle).toBe('把复杂业务，做成可运行的产品。');
      expect.soft(home).toContain('{siteConfig.home.heroTitle}');
      expect.soft(home).toContain('class="hero-studio__stats"');
      expect.soft(siteConfig.home.stats.delivery.value).toBe('全栈交付');
      expect.soft(home).toContain('{siteConfig.home.stats.delivery.value}');
      expect.soft(home).toContain('siteConfig.ui.projectCountAriaTemplate');
      expect.soft(home).toContain('data-project-count={projects.length}');
      expect.soft(siteConfig.home.stats.interaction.value).toBe('站内互动');
      expect.soft(home).toContain('{siteConfig.home.stats.interaction.value}');
      expect.soft(home).toContain('data-free-open-source');
      expect.soft(home).not.toContain('data-cosmic-hero');
      expect.soft(card).not.toContain('data-cosmic-card');
    });

    it('keeps the desktop hero title break at natural word boundaries', () => {
      const home = readText('src/styles/home.css');
      const heroRule = home.match(/\.hero-studio h1 \{([^}]*)\}/)?.[1] ?? '';

      // 820px 会把「业务」「运行」拆成两行；640px 实测断成「把复杂业务，/做成可运行/的产品。」
      expect.soft(heroRule).toContain('max-width: 640px;');
      expect.soft(heroRule).not.toContain('max-width: 820px;');
    });

    it('caps the mobile hero title at the 44px design maximum', () => {
      const home = readText('src/styles/home.css');
      const mobileHeroRule = home.match(
        /@media \(max-width: 768px\) \{[\s\S]*?\.hero-studio h1 \{([^}]*)\}/,
      )?.[1] ?? '';

      expect.soft(mobileHeroRule).toContain('font-size: clamp(2.5rem, 10vw, 2.75rem);');
      expect.soft(mobileHeroRule).not.toContain('3.5rem');
    });
  });

  describe('5. 最后代码怎么落地：样式源统一，无装饰残留', () => {
    it('normalizes typography across every Astro and CSS style source', () => {
      const globalStyles = readText('src/styles/global.css');

      expect.soft(globalStyles).toContain('font-family: var(--font-sans);');
      expect.soft(findStyleViolations(/\bGeist(?: Mono)?\b/g)).toEqual([]);
      expect.soft(
        findStyleViolations(/font-weight:\s*(?!(?:300|400|500|600|700)\b)\d+\b/g),
      ).toEqual([]);
      expect.soft(findStyleViolations(/letter-spacing:\s*-[^;]+/g)).toEqual([]);
      expect.soft(findStyleViolations(/letter-spacing:[^;]*!important/g)).toEqual([]);
    });

    it('keeps the hero on the neutral gray block without decorative orbits', () => {
      const home = readText('src/styles/home.css');
      const heroRule = home.match(/\.hero-studio\s*\{([^}]*)\}/)?.[1] ?? '';

      expect.soft(heroRule).toContain('background: var(--surface-soft);');
      expect.soft(home).not.toContain('.hero-studio::before');
      expect.soft(home).not.toContain('.hero-studio::after');
    });
  });
});
