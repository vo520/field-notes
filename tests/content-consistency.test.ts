import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { getArticleChapterIssue, toTagSlug } from '../src/lib/content';

const CONTENT = 'src/content';

const readFrontmatter = (file: string) => {
  const source = readFileSync(file, 'utf8');
  const body = /^---\r?\n([\s\S]*?)\r?\n---/.exec(source)?.[1] ?? '';
  const get = (key: string) => {
    const value = new RegExp(`^${key}:\\s*(.*)$`, 'm').exec(body)?.[1]?.trim() ?? '';
    return value.replace(/^["']|["']$/g, '');
  };
  const list = (key: string) => {
    const raw = new RegExp(`^${key}:\\s*\\[(.*)\\]$`, 'm').exec(body)?.[1];
    return raw
      ? raw.split(',').map((item) => item.trim().replace(/^["']|["']$/g, '')).filter(Boolean)
      : [];
  };
  return { get, list, raw: body };
};

const markdownFiles = (dir: string) =>
  readdirSync(dir).filter((name) => /\.mdx?$/.test(name));

describe('内容与数据一致性', () => {
  it('文章的章节短名全部命中 articles.json 的清单', () => {
    const chapters = (JSON.parse(readFileSync('src/data/articles.json', 'utf8')) as {
      articlesPage: { chapters: { slug: string }[] };
    }).articlesPage.chapters;
    const known = new Set(chapters.map((chapter) => toTagSlug(chapter.slug)));

    const orphans: string[] = [];
    for (const name of markdownFiles(join(CONTENT, 'articles'))) {
      const { get } = readFrontmatter(join(CONTENT, 'articles', name));
      const issue = getArticleChapterIssue({ data: { chapter: get('chapter') } }, known);
      if (issue) orphans.push(`${name}: ${issue}`);
    }
    expect(orphans.slice(0, 5)).toEqual([]);
  });

  it('章节清单里没有空章节', () => {
    const chapters = (JSON.parse(readFileSync('src/data/articles.json', 'utf8')) as {
      articlesPage: { chapters: { slug: string }[] };
    }).articlesPage.chapters;
    const used = new Set<string>();
    for (const name of markdownFiles(join(CONTENT, 'articles'))) {
      const { get } = readFrontmatter(join(CONTENT, 'articles', name));
      const slug = get('chapter');
      if (slug) used.add(toTagSlug(slug));
    }
    const empty = chapters.filter((chapter) => !used.has(toTagSlug(chapter.slug))).map((c) => c.slug);
    expect(empty).toEqual([]);
  });

  it('章节清单里的短名不重复', () => {
    const chapters = (JSON.parse(readFileSync('src/data/articles.json', 'utf8')) as {
      articlesPage: { chapters: { slug: string }[] };
    }).articlesPage.chapters;
    const seen = new Set<string>();
    const duplicates: string[] = [];
    for (const chapter of chapters) {
      const slug = toTagSlug(chapter.slug);
      if (seen.has(slug)) duplicates.push(chapter.slug);
      seen.add(slug);
    }
    // 重复短名会让同一篇文章落进两个章节，系列里出现两次、翻页指向自己
    expect(duplicates).toEqual([]);
  });

  it('文章关联的项目全部存在', () => {
    const projectSlugs = new Set(
      markdownFiles(join(CONTENT, 'projects')).map((name) => toTagSlug(name.replace(/\.mdx?$/, ''))),
    );
    const orphans: string[] = [];
    for (const name of markdownFiles(join(CONTENT, 'articles'))) {
      const { get } = readFrontmatter(join(CONTENT, 'articles', name));
      const project = get('project');
      if (project && !projectSlugs.has(toTagSlug(project))) {
        orphans.push(`${name} -> ${project}`);
      }
    }
    expect(orphans.slice(0, 5)).toEqual([]);
  });

  it('项目分类全部命中分类清单', () => {
    const categories = (JSON.parse(readFileSync('src/data/projects.json', 'utf8')) as {
      projectsPage: { categories: (string | { label: string })[] };
    }).projectsPage.categories;
    const known = new Set(
      categories.map((category) => toTagSlug(typeof category === 'string' ? category : category.label)),
    );
    const orphans: string[] = [];
    for (const name of markdownFiles(join(CONTENT, 'projects'))) {
      const { get } = readFrontmatter(join(CONTENT, 'projects', name));
      const category = get('category');
      if (category && !known.has(toTagSlug(category))) orphans.push(`${name} -> ${category}`);
    }
    expect(orphans.slice(0, 5)).toEqual([]);
  });

  it('所有封面与截图文件真实存在', () => {
    const missing: string[] = [];
    for (const dir of ['articles', 'projects']) {
      for (const name of markdownFiles(join(CONTENT, dir))) {
        const { get, raw } = readFrontmatter(join(CONTENT, dir, name));
        const cover = get('cover');
        if (cover && !existsSync(join('public', cover.replace(/^\//, '')))) {
          missing.push(`${dir}/${name}: ${cover}`);
        }
        for (const match of raw.matchAll(/src:\s*["']([^"']+)["']/g)) {
          const src = match[1]!;
          if (!src.startsWith('/')) continue;
          if (!existsSync(join('public', src.replace(/^\//, '')))) {
            missing.push(`${dir}/${name}: ${src}`);
          }
        }
      }
    }
    expect(missing.slice(0, 5)).toEqual([]);
  });

  it('同章节内 order 不重复', () => {
    const seen = new Map<string, string[]>();
    for (const name of markdownFiles(join(CONTENT, 'articles'))) {
      const { get } = readFrontmatter(join(CONTENT, 'articles', name));
      const order = get('order');
      if (!order) continue;
      const key = `${get('chapter') || 'none'}#${order}`;
      seen.set(key, [...(seen.get(key) ?? []), name]);
    }
    const duplicates = [...seen].filter(([, files]) => files.length > 1);
    expect(duplicates.slice(0, 5)).toEqual([]);
  });
});
