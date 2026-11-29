/**
 * 文章章节清单的保存校验：章节短名必须唯一。
 *
 * 章节清单在后台是 list widget，每项只约束短名的字符形态（CMS 的 pattern），
 * 不保证唯一。出现重复短名时，同一篇文章会落进两个章节：列表里出现两次，
 * 系列的「下一篇」会指向自己。
 *
 * 与 project-category-guard 同样的取舍：构建期已做兜底（保留首次出现），
 * 这里在保存时当场拦下，让编辑者立刻知道哪里填重了。
 *
 * 保持零依赖：既能打进 Astro 构建，也能打进浏览器端的后台 preSave 脚本。
 */
import { toTagSlug } from './slug.ts';

/** 取章节清单里重复的短名（按归一化口径比较，保留首次出现的写法作为展示名） */
export function findDuplicateChapterSlugs(chapters: readonly { slug?: unknown }[]): string[] {
  const seen = new Set<string>();
  const duplicates: string[] = [];
  for (const chapter of chapters) {
    const raw = typeof chapter.slug === 'string' ? chapter.slug.trim() : '';
    if (!raw) continue;
    const slug = toTagSlug(raw);
    if (seen.has(slug)) {
      duplicates.push(raw);
      continue;
    }
    seen.add(slug);
  }
  return duplicates;
}

/**
 * 返回需要展示给编辑者的错误文案；返回 null 表示通过。
 * - 清单为空：交给 CMS 的必填校验，这里不重复拦截
 * - 短名重复：拦下并指出重复了哪些
 */
export function getChapterSlugErrorMessage(chapters: readonly { slug?: unknown }[]): string | null {
  const duplicates = findDuplicateChapterSlugs(chapters);
  if (duplicates.length === 0) return null;

  return `章节短名重复：${duplicates.join('、')}。同一篇短名只能出现一次，否则文章会落进两个章节、系列翻页会指向自己。请改成不同的短名。`;
}
