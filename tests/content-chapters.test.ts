import { describe, expect, it } from 'vitest';

import {
  buildArticleSections,
  dedupeChaptersBySlug,
  groupArticlesIntoSeries,
  getSeriesNeighbors,
} from '../src/lib/content';

/**
 * 章节清单是后台可编辑的列表（public/admin/config.yml 的 chapters 用 list widget，
 * 每项只约束 slug 的字符形态，不保证唯一）。重复 slug 会让同一篇文章落进两个章节。
 */
describe('章节聚合', () => {
  const article = {
    id: 'x',
    data: {
      chapter: 'intro',
      order: 1,
      publishedAt: new Date('2026-01-01T00:00:00Z'),
      project: 'demo',
      tags: [],
    },
  };

  it('重复章节 slug 不会让同一篇文章出现在两个章节', () => {
    const chapters = [
      { slug: 'intro', title: 'A', description: 'd' },
      { slug: 'intro', title: 'B', description: 'd' },
    ];

    const sections = buildArticleSections([article], chapters, '未分组');
    const ids = sections.flatMap((section) => section.articles.map((entry) => entry.id));

    expect(ids).toEqual(['x']);
    expect(sections).toHaveLength(1);
  });

  it('重复章节 slug 不会让系列翻页指向自己', () => {
    const chapters = [
      { slug: 'intro', title: 'A', description: 'd' },
      { slug: 'intro', title: 'B', description: 'd' },
    ];
    const projects = [{ id: 'demo', data: { title: 'Demo', tech: [] } }];

    const series = groupArticlesIntoSeries([article], projects, '独立', chapters, '未分组');
    const grouped = series.find((group) => group.articles.some((entry) => entry.id === 'x'));
    const neighbours = getSeriesNeighbors(grouped?.articles ?? [], 'x');

    expect(grouped?.articles.map((entry) => entry.id)).toEqual(['x']);
    expect(neighbours.next?.id).not.toBe('x');
    expect(neighbours.previous?.id).not.toBe('x');
  });

  it('正常章节清单不受影响', () => {
    const chapters = [
      { slug: 'intro', title: 'A', description: 'd' },
      { slug: 'deep', title: 'B', description: 'd' },
    ];
    const sections = buildArticleSections([article], chapters, '未分组');

    expect(sections.map((section) => section.key)).toEqual(['intro']);
    expect(sections[0]?.articles.map((entry) => entry.id)).toEqual(['x']);
  });

  it('去重后保留首次出现的写法', () => {
    const chapters = [
      { slug: 'intro', title: 'A', description: 'd' },
      { slug: 'Intro', title: 'B', description: 'd' },
      { slug: 'deep', title: 'C', description: 'd' },
    ];
    const deduped = dedupeChaptersBySlug(chapters);

    expect(deduped.map((chapter) => chapter.slug)).toEqual(['intro', 'deep']);
    expect(deduped[0]?.title).toBe('A');
  });
});
