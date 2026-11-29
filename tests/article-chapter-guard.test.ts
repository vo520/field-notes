import { describe, expect, it } from 'vitest';

import {
  findDuplicateChapterSlugs,
  getChapterSlugErrorMessage,
} from '../src/lib/article-chapter-guard';

describe('章节短名唯一性校验', () => {
  it('正常清单没有重复', () => {
    const chapters = [{ slug: 'foundation' }, { slug: 'components' }, { slug: 'notes' }];
    expect(findDuplicateChapterSlugs(chapters)).toEqual([]);
    expect(getChapterSlugErrorMessage(chapters)).toBeNull();
  });

  it('识别完全相同的重复短名', () => {
    const chapters = [{ slug: 'intro' }, { slug: 'intro' }];
    expect(findDuplicateChapterSlugs(chapters)).toEqual(['intro']);
    expect(getChapterSlugErrorMessage(chapters)).toContain('intro');
  });

  it('大小写与首尾空格差异也算重复（与前台 toTagSlug 口径一致）', () => {
    const chapters = [{ slug: 'intro' }, { slug: ' Intro ' }];
    expect(findDuplicateChapterSlugs(chapters)).toEqual(['Intro']);
  });

  it('忽略空短名（交给 CMS 的必填校验）', () => {
    const chapters = [{ slug: 'intro' }, { slug: '' }, { slug: '   ' }];
    expect(findDuplicateChapterSlugs(chapters)).toEqual([]);
    expect(getChapterSlugErrorMessage(chapters)).toBeNull();
  });

  it('空清单不拦', () => {
    expect(getChapterSlugErrorMessage([])).toBeNull();
  });
});
