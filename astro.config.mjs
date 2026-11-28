import fs from 'node:fs';
import path from 'node:path';

import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import { defineConfig } from 'astro/config';

/**
 * 收集内容条目的「最后更新时间」，用于 sitemap 的 lastmod。
 *
 * 这里直接读 Markdown frontmatter 而不是用 getCollection：
 * 配置文件在内容集合初始化之前加载，astro:content 虚拟模块此时不可用。
 */
function loadContentDates() {
  // 注意：这是 .mjs，不支持 TS 语法（泛型、类型标注都会解析失败）
  const dates = new Map();
  const dirs = ['articles', 'projects'];

  for (const dir of dirs) {
    const base = path.resolve(process.cwd(), 'src/content', dir);
    if (!fs.existsSync(base)) continue;

    for (const file of fs.readdirSync(base)) {
      if (!/\.mdx?$/.test(file)) continue;
      const slug = file.replace(/\.mdx?$/, '');
      const source = fs.readFileSync(path.join(base, file), 'utf8');
      const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(source)?.[1] ?? '';

      const readDate = (key) => {
        const raw = new RegExp(`^${key}:\\s*["']?([^"'\n]+)`, 'm').exec(frontmatter)?.[1]?.trim();
        if (!raw) return undefined;
        const parsed = new Date(raw);
        return Number.isNaN(parsed.getTime()) ? undefined : parsed;
      };

      const published = readDate('publishedAt');
      const updated = readDate('updatedAt');
      const latest = updated && published && updated > published ? updated : (updated ?? published);
      if (latest) dates.set(slug, latest);
    }
  }

  return dates;
}

export default defineConfig({
  site: process.env.SITE_URL ?? 'https://blog.ytn520.top',
  output: 'static',
  trailingSlash: 'always',
  // 悬停预取：鼠标停留即预载目标页，配合 View Transitions 让站内导航近乎瞬时。
  // hover 策略只在用户有明确跳转意图时才消耗带宽，不预载整站。
  prefetch: { prefetchAll: true, defaultStrategy: 'hover' },
  markdown: {
    shikiConfig: {
      // 高对比度主题：默认的 github-light / one-dark-pro 里橙、绿、红等 token
      // 只有 3.2:1~4.4:1，达不到 WCAG AA 小字 4.5:1；换成官方 HC 版本。
      themes: { light: 'github-light-high-contrast', dark: 'github-dark-high-contrast' },
      wrap: true,
    },
    // 注：新 Markdown 处理器下 rehypePlugins 需额外安装 @astrojs/markdown-remark，
    // 为避免新增依赖，外链加固改为客户端实现（ProseEnhancements）
  },
  integrations: [
    mdx(),
    sitemap({
      filter: (page) => {
        const { pathname } = new URL(page);
        // 与页面自身的 robots meta 保持一致：
        // noindex 的页面不能同时出现在 sitemap 里，否则是自相矛盾的抓取信号。
        // /bookmarks/ 内容来自本地收藏夹，对所有访客都是空页，同样不该收录。
        return !pathname.startsWith('/search/')
          && !pathname.startsWith('/admin/')
          && !pathname.startsWith('/bookmarks/')
          // 全站清单是运行时数据源，不是可索引页面
          && pathname !== '/site-index.json';
      },
      serialize: (item) => {
        const { pathname } = new URL(item.url);
        const slug = pathname.replace(/^\/articles\//, '').replace(/^\/projects\//, '')
          .replace(/\/$/, '');
        const isContent = pathname.startsWith('/articles/') || pathname.startsWith('/projects/');
        if (!isContent) return item;

        const lastmod = loadContentDates().get(slug);
        return lastmod ? { ...item, lastmod } : item;
      },
    }),
  ],
});

