import rss from '@astrojs/rss';
import { getCollection } from 'astro:content';

import { siteConfig } from '../config/site';
import { isVisibleEntry, sortByPublishedAt } from '../lib/content';

/**
 * 订阅器没有主题切换，Shiki 双主题高对比度方案里内联的暗色变量
 * （--shiki-dark / --shiki-dark-bg）在 RSS 里是纯冗余，
 * 却占掉全文输出的近两成体积，统一剥掉。
 */
const stripDarkTokens = (html: string): string =>
  html
    .replace(/--shiki-dark:[^;"']+;?/g, '')
    .replace(/--shiki-dark-bg:[^;"']+;?/g, '');

/**
 * 全文输出的条数上限。
 *
 * 全部文章都输出全文时，单个 rss.xml 会膨胀到 2MB，
 * 订阅端每次刷新都要整份拉下来——对阅读器是实打实的负担。
 * 保留全部条目（不丢订阅列表与文章可达性），
 * 只给最近的若干篇输出全文，其余回退到摘要。
 */
const FULL_TEXT_LIMIT = 10;

export async function GET(context: { site?: URL }) {
  const articles = sortByPublishedAt(
    (await getCollection('articles')).filter((entry) => isVisibleEntry(entry, import.meta.env.PROD)),
  );

  const site = context.site;
  // 域名只在 astro.config.mjs（site / SITE_URL）维护，这里不再写死兜底值
  if (!site) throw new Error('缺少 site 配置：astro.config.mjs 必须设置 site 才能生成 RSS 绝对链接');
  const lastBuildDate = articles
    .flatMap((article) => [article.data.publishedAt, article.data.updatedAt])
    .filter((date): date is Date => date instanceof Date)
    .reduce<Date | undefined>((latest, date) => (!latest || date > latest ? date : latest), undefined);

  return rss({
    title: siteConfig.rssTitleTemplate.replace('{name}', siteConfig.name),
    description: siteConfig.description,
    site,
    customData: [
      '<language>zh-CN</language>',
      // 声明自身地址：部分阅读器据此识别订阅源，避免把每条 item 当成独立源。
      // @astrojs/rss 不会自动补 xmlns:atom，必须自己声明，否则 XML 解析器会报错。
      `<atom:link xmlns:atom="http://www.w3.org/2005/Atom" href="${site.origin}/rss.xml" rel="self" type="application/rss+xml" />`,
      lastBuildDate ? `<lastBuildDate>${lastBuildDate.toUTCString()}</lastBuildDate>` : '',
    ].join(''),
    items: articles.map((article, index) => ({
      title: article.data.title,
      description: article.data.description,
      pubDate: article.data.publishedAt,
      link: `/articles/${article.id}/`,
      // 作者来自后台「站点信息 → 作者」，改完姓名后订阅侧也要同步
      author: siteConfig.author.name,
      categories: article.data.tags,
      // 全文输出：glob loader 构建期已把 markdown 编译成 HTML（entry.rendered.html），
      // 经 content:encoded 进入订阅器；个别条目渲染缺失时回退摘要，不出空标签。
      // 只给最近 FULL_TEXT_LIMIT 篇输出全文，更早的用摘要，控制订阅端拉取体积。
      ...(index < FULL_TEXT_LIMIT && article.rendered?.html
        ? { content: stripDarkTokens(article.rendered.html) }
        : {}),
    })),
  });
}
