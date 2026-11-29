/**
 * 前台路由与后台校验共用的 slug 归一规则。
 * 保持无依赖：既能打进 Astro 构建，也能打进浏览器端的后台 preSave 脚本。
 * 修改本文件即同时改变标签页、分类页、文章关联项目与分类保存校验的口径。
 */
export function toTagSlug(tag: string): string {
  // 全站 20+ 处调用这个函数，其中若干处直接吃原始 JSON/frontmatter 值。
  // 非字符串（数字、布尔、null）会让 .normalize() 抛错并打挂整站构建，
  // 这里统一按「无有效标签」处理，与归一化后为空时的回落保持一致。
  const raw = typeof tag === 'string' ? tag : '';
  const slug = raw
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/[\\/?#%&+]+/g, ' ')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');

  // 纯标点 tag 归一化后为空，回落到固定 slug，避免生成 /tags// 这类无效路径
  return slug || 'tag';
}
