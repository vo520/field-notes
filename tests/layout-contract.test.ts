import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';

import { resumeSchema } from '../src/lib/resume-schema';
import { siteSchema } from '../src/lib/site-schema';

const read = (path: string) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');

/** 对象的叶子路径集合；数组用 [] 归一，便于与后台字段路径比对 */
function leafPaths(value: unknown, prefix = ''): Set<string> {
  const out = new Set<string>();
  if (Array.isArray(value)) {
    for (const item of value) for (const path of leafPaths(item, `${prefix}[]`)) out.add(path);
    return out;
  }
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      for (const path of leafPaths(child, prefix ? `${prefix}.${key}` : key)) out.add(path);
    }
    return out;
  }
  out.add(prefix);
  return out;
}

/** 后台字段路径集合；list 的子项同样用 [] 归一 */
function cmsFieldPaths(fields: unknown, prefix = ''): Set<string> {
  const out = new Set<string>();
  if (!Array.isArray(fields)) return out;
  for (const field of fields as Record<string, unknown>[]) {
    const name = field.name as string;
    const path = prefix ? `${prefix}.${name}` : name;
    if (Array.isArray(field.fields)) {
      // fields: 复数——列表项/对象是带命名字段的结构
      const childPrefix = field.widget === 'list' ? `${path}[]` : path;
      for (const child of cmsFieldPaths(field.fields, childPrefix)) out.add(child);
    } else if (field.field) {
      // field: 单数——Sveltia 列表项直接存值，没有子字段路径
      out.add(`${path}[]`);
    } else {
      // 没有子字段定义的 list（如 guestbook.rules）存的是字符串数组，同样归一到 []
      out.add(field.widget === 'list' ? `${path}[]` : path);
    }
  }
  return out;
}

function readStyleSources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return readStyleSources(entryPath);
    return /\.(astro|css)$/.test(entry.name) ? [entryPath] : [];
  });
}

describe('后台到前端的数据契约', () => {
  it('图片加载失败时有兜底占位，且不会误伤未设置 src 的图片', () => {
    const baseLayout = read('src/layouts/BaseLayout.astro');
    const fallback = read('src/components/ImageFallback.astro');

    // 全局挂载
    expect(baseLayout).toContain('<ImageFallback />');

    // 失败图替换成占位块；装饰图（alt 为空）直接隐藏
    expect(fallback).toContain("holder.dataset.imageFallback = '1'");
    expect(fallback).toContain('image.replaceWith(holder)');
    expect(fallback).toContain("image.style.display = 'none'");
    // 占位块用 role=img + aria-label，读屏仍能读到原图语义
    expect(fallback).toContain("holder.setAttribute('role', 'img')");
    expect(fallback).toContain("holder.setAttribute('aria-label', alt)");

    // 空 src 不算加载失败：灯箱容器里的 <img> 初始就是空的
    expect(fallback).toContain("if (!image.getAttribute('src')) return;");
    // 无 alt 的装饰图隐藏时也要记账：灯箱 <img> 初始 alt 为空，换图写入新 src 后
    // 由 load 触发 restore；若不记录 state，display:none 永不还原，灯箱一直空白。
    expect(fallback).toMatch(/if \(!alt\) \{[\s\S]{0,220}?failed\.set\(image, \{ src, holder: null/);

    // 运行时改 src 的图不再触发 MutationObserver：error/load 走捕获阶段兜住
    expect(fallback).toContain("window.addEventListener('error', onError, true)");
    expect(fallback).toContain("window.addEventListener('load', onLoad, true)");
    expect(fallback).toContain("image.dataset.imageFallbackKeep === '1'");
    expect(fallback).toContain('image.after(holder)');
    const lightbox = read('src/components/Lightbox.astro');
    const screenshots = read('src/components/ProjectScreenshots.astro');
    expect(lightbox).toContain('data-image-fallback-keep');
    expect(screenshots).toContain('data-image-fallback-keep');

    // 占位块是运行时创建的 DOM，没有 scoped 属性，样式必须用 :global
    expect(fallback).toMatch(/:global\(\.image-fallback\)/);
    expect(fallback).not.toMatch(/\n  \.image-fallback \{/);
  });

  it('后台可编辑的每个字段都能被 schema 接受，所有站点模块与简历数据都没有漏配', () => {
    const config = parseYaml(read('public/admin/config.yml')) as {
      collections: { name: string; files: { file: string; fields: unknown }[] }[];
    };
    const settings = config.collections.find((collection) => collection.name === 'settings');
    expect(settings, '后台缺少 settings 集合').toBeDefined();

    // 站点信息按模块拆成多份后台文件；新增模块必须同时补进这里，否则测试直接失败
    const siteModules = [
      'site', 'chrome', 'home', 'about', 'articles', 'projects', 'discovery', 'admin',
    ] as const;
    const siteFiles = siteModules.map((name) => `src/data/${name}.json`);

    // 新增 settings 文件必须同时补上契约，否则后台能改但前端不认的字段会漏网
    expect(settings!.files.map((entry) => entry.file).sort()).toEqual(
      [...siteFiles, 'src/data/resume.json'].sort(),
    );

    for (const file of siteFiles) {
      const entry = settings!.files.find((item) => item.file === file);
      expect(entry, `后台缺少 ${file} 的配置`).toBeDefined();
      const cmsFields = cmsFieldPaths(entry!.fields);
      const actualFields = leafPaths(JSON.parse(read(file)) as unknown);
      expect([...cmsFields].sort(), `${file} 后台字段与数据不一致`).toEqual([...actualFields].sort());
    }

    const resumeEntry = settings!.files.find((item) => item.file === 'src/data/resume.json');
    const resumeRaw = JSON.parse(read('src/data/resume.json')) as unknown;
    expect([...cmsFieldPaths(resumeEntry!.fields)].sort()).toEqual([...leafPaths(resumeRaw)].sort());
    expect([...leafPaths(resumeSchema.parse(resumeRaw))].sort()).toEqual([...leafPaths(resumeRaw)].sort());

    // 单份模块不含完整 schema 所需的字段；合并后仍必须通过整站 schema，叶路径不能漂移
    const moduleData = siteFiles.map((file) => JSON.parse(read(file))) as Record<string, unknown>[];
    const topLevelKeys = moduleData.flatMap((data) => Object.keys(data));
    // 合并顺序由 site.ts 写死；顶层 key 重复会让后台某份文件的修改被静默覆盖
    expect(new Set(topLevelKeys).size, '站点模块之间不能有重复顶层字段').toBe(topLevelKeys.length);
    const merged = Object.assign({}, ...moduleData) as unknown;
    expect([...leafPaths(siteSchema.parse(merged))].sort()).toEqual([...leafPaths(merged)].sort());
  });

  it('分类清单的读取与保存校验都指向项目配置模块', () => {
    expect(read('src/lib/projects.ts')).toContain('../data/projects.json');
    const admin = read('src/pages/admin/index.astro');
    expect(admin).toContain('contents/src/data/projects.json');
    expect(admin).not.toContain('contents/src/data/site.json');
  });

  it('文章关联项目的后台校验与构建闸门口径一致', () => {
    const admin = read('src/pages/admin/index.astro');
    // 与 content.config.ts 的 loader 保持一致，不能漏掉 .mdx 项目
    expect(admin).toContain("/\\.mdx?$/.test(node.path)");
    // 草稿或未过发布红线的项目不算有效 slug，否则保存通过却静默丢失归属
    expect(admin).toContain("import { isPublishableProject } from '../../lib/publishing-rules'");
    expect(admin).toContain('project.published !== false');
    // 分类变化也会影响发布状态，失败重试必须同时作废两份缓存
    const guard = admin.slice(admin.indexOf('async function guardArticleProject'));
    expect(guard).toContain('siteCategoriesCache = null;');
    expect(guard).toContain('projectUsageCache = null;');
  });

  it('章节短名重复时后台当场拦下，构建期也有兜底', () => {
    const admin = read('src/pages/admin/index.astro');
    // 后台保存钩子：章节清单短名重复会让文章落进两个章节、系列翻页指向自己
    expect(admin).toContain("import { getChapterSlugErrorMessage } from '../../lib/article-chapter-guard'");
    expect(admin).toContain('function guardChapterSlugs');
    expect(admin).toContain("cms.registerEventListener({ name: 'preSave', handler: guardChapterSlugs })");
    // 构建期兜底：即使绕过后台，重复短名也只保留首次出现的一项
    const content = read('src/lib/content.ts');
    expect(content).toContain('export function dedupeChaptersBySlug');
    expect(content).toContain('const uniqueChapters = dedupeChaptersBySlug(chapters);');
    expect(content).toContain('if (seen.has(slug)) return false;');
    // 文章列表页的路径卡片与筛选按钮复用同一份去重结果，口径一致
    const articlesPage = read('src/pages/articles/index.astro');
    expect(articlesPage).toContain('dedupeChaptersBySlug(copy.chapters)');
    // 筛选按钮直接消费 pathCards（已去重），不能再遍历原始清单
    expect(articlesPage).toContain('{pathCards.map((chapter) => (');
    expect(articlesPage).not.toContain('copy.chapters\n            .filter((chapter) => pathCards.some');
  });

  it('warns when a resume project slug no longer exists', () => {
    // 项目改名后 resume.json 里指向它的条目会整条消失：
    // 不给告警的话简历里少一段经历却毫无提示。
    const resume = read('src/pages/resume.astro');

    expect(resume).toContain('console.warn(`[resume]');
    expect(resume).toContain('allProjectIds.has(slug)');
  });

  it('后台可改但条件不满足就不显示的字段，都有明确提示', () => {
    // 这些字段填了才渲染对应区块；不提示的话编辑者改完文案却看不到任何变化
    const config = parseYaml(read('public/admin/config.yml')) as {
      collections: { name: string; fields?: unknown; files?: { fields: unknown }[] }[];
    };
    const projects = config.collections.find((collection) => collection.name === 'projects');
    const fields = projects!.fields as Record<string, unknown>[];

    const hintOf = (name: string): string => {
      const field = fields.find((item) => item.name === name);
      return String(field?.hint ?? '');
    };

    for (const name of ['modules', 'roles', 'workflow', 'metrics', 'integrations', 'repositories']) {
      expect(hintOf(name), `${name} 应提示不填则不显示`).toMatch(/不显示|留空/);
    }
  });

  it('文章章节从后台清单贯通到列表、详情与项目目录', () => {
    const config = parseYaml(read('public/admin/config.yml')) as {
      collections: { name: string; fields?: unknown }[];
    };
    const articleCollection = config.collections.find((collection) => collection.name === 'articles');
    const articleFields = (articleCollection!.fields as { name: string }[]).map((field) => field.name);

    for (const field of ['chapter', 'order', 'level']) {
      expect(articleFields, `文章后台缺少 ${field} 字段`).toContain(field);
    }

    const index = read('src/pages/articles/index.astro');
    expect(index).toContain('copy.chapters');
    expect(index).toContain('copy.uncategorizedChapterTitle');
    expect(index).toContain('section.articles.map');

    const detail = read('src/pages/articles/[id].astro');
    expect(detail).toContain('siteConfig.articlesPage.chapters');
    expect(detail).toContain('ownSection');

    const layout = read('src/layouts/ArticleLayout.astro');
    expect(layout).toContain('section?.title');
    expect(layout).toContain('article.data.order');

    // 项目页系列目录与列表页必须共用同一套章节排序，不能各排各的
    expect(read('src/layouts/ProjectLayout.astro')).toContain('buildArticleSections');
  });

  it('详情页章节目录把当前篇标出来并接上后台文案', () => {
    const layout = read('src/layouts/ArticleLayout.astro');
    expect(layout).toContain('class="container chapter-roadmap"');
    expect(layout).toContain("entry.id === article.id ? 'page' : undefined");
    expect(layout).toContain('chapterNavCountTemplate');
    expect(layout).toContain('data.cover');

    const copy = JSON.parse(read('src/data/articles.json')) as {
      articlePage: { chapterNavEyebrow: string; chapterNavCountTemplate: string };
    };
    expect(copy.articlePage.chapterNavEyebrow).toBeTruthy();
    expect(copy.articlePage.chapterNavCountTemplate).toContain('{count}');
  });

  it('文章列表的阅读路径、筛选与标签分层都接到后台文案', () => {
    const copy = JSON.parse(read('src/data/articles.json')) as {
      articlesPage: { pathTitle: string; filterAriaLabel: string; filterStatusTemplate: string; filterEmptyText: string };
      tagsPage: { primaryTitle: string; otherTitle: string; primaryMinCount: number };
    };
    expect(copy.articlesPage.pathTitle).toBeTruthy();
    expect(copy.articlesPage.filterStatusTemplate).toContain('{count}');
    expect(copy.articlesPage.filterEmptyText.length).toBeGreaterThan(0);
    expect(copy.tagsPage.primaryMinCount).toBeGreaterThan(0);

    const index = read('src/pages/articles/index.astro');
    for (const anchor of [
      'data-chapter-jump',
      'data-article-filters',
      'data-filter-item',
      'data-filter-status',
      '<details class="chapter-block"',
      'smoothScroll.halt()',
    ]) {
      expect(index, `文章列表缺少 ${anchor}`).toContain(anchor);
    }

    // 阅读路径锚点必须能越过任意筛选状态；只复位 chapter 会让 level/duration/tag
    // 隐藏掉目标章节，点击后看似无反应。
    const resetStart = index.indexOf('const resetFilters = () => {');
    expect(resetStart).toBeGreaterThan(-1);
    const reset = index.slice(resetStart, index.indexOf('\n    };', resetStart));
    for (const kind of ['chapter', 'level', 'duration', 'tag']) {
      expect(reset, `阅读路径跳转未复位 ${kind}`).toContain(`'${kind}'`);
    }
    expect(reset).toContain("select.value = 'all'");

    // 多维筛选能筛出 0 条（如 tag=表单 + chapter=foundation），此时章节全隐藏、
    // 状态栏显示「显示 0 / N 篇」，必须给出空态提示，否则页面只剩一片空白。
    expect(index).toContain('data-filter-empty');
    expect(index, '空态显隐必须跟随可见数，而不是筛选状态').toContain('empty.hidden = visible > 0');
    expect(index).toContain('copy.filterEmptyText');
    expect(read('public/admin/config.yml'), 'CMS 缺少空态文案字段').toContain('name: filterEmptyText');

    const tags = read('src/pages/tags/index.astro');
    expect(tags).toContain('copy.primaryMinCount');
    expect(tags).toContain('copy.otherTitle');
    expect(tags).toContain('<details open={group.open}>');
  });

  it('后台勾选的文章精选在列表与首页都能改变卡片样式', () => {
    // featured 是文章后台的布尔开关，卡片组件已支持样式态；调用方不传就永远不生效，
    // 编辑者勾选后看不到任何变化。两处文章卡片入口都必须把字段接到组件。
    for (const page of ['src/pages/articles/index.astro', 'src/pages/index.astro']) {
      expect(read(page), `${page} 未接文章 featured`).toContain('featured={article.data.featured}');
    }
  });

  it('项目更新日期同时进入页面元信息与结构化数据', () => {
    // 项目的 updatedAt 与文章一样可在后台填写；只存不显示会让人以为保存失败，
    // 搜索引擎也拿不到 dateModified。
    const layout = read('src/layouts/ProjectLayout.astro');

    expect(layout).toContain('dateModified: data.updatedAt.toISOString()');
    expect(layout).toContain('{data.updatedAt &&');
    expect(layout).toContain('siteConfig.articlePage.updatedPrefix');
  });

  it('文章封面既进 JSON-LD 也在页面上渲染，不会出现上传白费', () => {
    const articleLayout = read('src/layouts/ArticleLayout.astro');
    const siteData = JSON.parse(read('src/data/articles.json')) as {
      articlePage: { coverAltTemplate: string };
    };

    expect(articleLayout).toContain('class="article-cover"');
    expect(articleLayout).toContain('data.cover');
    expect(articleLayout).toContain('siteConfig.articlePage.coverAltTemplate');
    expect(siteData.articlePage.coverAltTemplate).toContain('{title}');
  });

  it('后台保存校验的仓库定位来自 config.yml，不出现第二份硬编码', () => {
    const config = parseYaml(read('public/admin/config.yml')) as {
      backend: { repo: string; branch: string };
    };
    const adminPage = read('src/pages/admin/index.astro');

    expect(adminPage).toContain('data-cms-repo={cmsRepo}');
    expect(adminPage).toContain('data-cms-branch={cmsBranch}');
    expect(adminPage).toContain("cmsConfig.backend?.repo");
    // 仓库名与分支只允许出现在 config.yml，后台页面不能再抄一份常量
    expect(adminPage).not.toContain(`'${config.backend.repo}'`);
    expect(adminPage).not.toContain(`'${config.backend.branch}'`);
    // 树响应截断时必须放弃校验，不能拿不完整项目清单去做删除分类的反向判断
    expect(adminPage).toContain('tree.truncated');
  });

  it('同会话刚保存的分类/项目不会因 60 秒旧缓存被误拦', () => {
    // Sveltia 是 SPA，保存后不刷新页面。分类缓存与项目缓存只缓存 60 秒，
    // 刚新增分类就给项目引用、刚建项目就让文章关联时，旧快照会把合法值判成非法。
    // 校验失败必须作废缓存直读一次，且直读请求不能吃浏览器 CDN 旧响应。
    const adminPage = read('src/pages/admin/index.astro');

    // 两个校验各有一条「失败后清缓存重试」路径
    expect(adminPage).toContain('siteCategoriesCache = null;');
    expect(adminPage).toContain('projectUsageCache = null;');
    expect(adminPage).toContain('const fresh = await loadCategories()');
    expect(adminPage).toContain('const fresh = await loadProjectCategories()');
    // 失败重试若命中 CDN 旧缓存仍会误拦，直读必须禁用 HTTP 缓存
    expect(adminPage).toContain("cache: 'no-store'");
  });

  it('读取 GitHub 响应的 body 也在超时窗口内，避免 preSave 卡死', () => {
    const adminPage = read('src/pages/admin/index.astro');
    // fetch() 在响应头到达时就 resolve；若只读头就清 timer，服务端返回头后挂起 body
    // 会让 await response.json()/text() 永久 pending，保存操作卡死。
    const fn = adminPage.match(/async function fetchWithTimeout\([\s\S]*?\n      \}/)?.[0] ?? '';
    // body 的 text() 必须在清 timer 之前完成（即与 fetch 共用同一 controller）
    expect(fn).toMatch(/const body = await response\.text\(\)/);
    expect(fn.indexOf('response.text()')).toBeLessThan(fn.indexOf('window.clearTimeout'));
    // 三个调用点都改为消费已读完的 body，不再各自 await response.json()/file.text()
    expect(adminPage).not.toMatch(/await response\.json\(\)/);
    expect(adminPage).not.toMatch(/await file\.text\(\)/);
  });
});

describe('light monochrome layout', () => {
  it('keeps the article/project association wired through both detail layouts', () => {
    const articleLayout = read('src/layouts/ArticleLayout.astro');
    const projectLayout = read('src/layouts/ProjectLayout.astro');
    const articlePage = read('src/pages/articles/[id].astro');
    const projectPage = read('src/pages/projects/[id].astro');

    expect(articleLayout).toContain('ProjectCard');
    expect(articleLayout).toContain('project.id');
    expect(projectLayout).toContain('relatedArticles');
    expect(projectLayout).toContain('/articles/${entry.id}/');
    expect(projectLayout).toContain('seriesArticles');
    expect(articlePage).toContain('findArticleProject');
    expect(articlePage).toContain('getArticleProjectIssue');
    expect(articlePage).toContain('groupArticlesIntoSeries');
    expect(articlePage).toContain('getArticlePager');
    expect(articlePage).toContain('getSeriesAwareRelated');
    expect(projectPage).toContain('getArticlesForProject');
  });

  it('keeps the search result count in sync with the active type filter', () => {
    const search = read('src/components/SearchPanel.astro');
    expect(search).toContain('resultStatus(renderResults(data), query)');
    expect(search).toContain('resultStatus(renderResults(currentItems), input?.value.trim() ?? \'\')');
    expect(search).not.toContain("copy('msgResult').replace('{count}', String(matches.length))");

    // 筛选把有结果的查询过滤成 0 条时，空态文案要区分于「完全无结果」
    expect(search).toContain('filteredEmpty = activeType !== \'all\' && items.length > 0 && matched.length === 0;');
    expect(search).toContain("copy('msgFilteredEmpty')");
    const discovery = read('src/data/discovery.json');
    expect(discovery).toContain('"filteredEmptyTemplate"');
    const schema = read('src/lib/site-schema.ts');
    expect(schema).toContain("filteredEmptyTemplate: template('{query}', '{count}')");
    const cms = read('public/admin/config.yml');
    expect(cms).toContain('name: filteredEmptyTemplate');

    // 索引不可用要与「搜不到」区分：Pagefind 拉不到分块时不抛异常，只返回 0 条
    expect(search).toContain('const isIndexReachable = async (): Promise<boolean> => {');
    expect(search).toContain('if (data.length === 0 && !(await isIndexReachable())) {');
    // 索引探测包含一次网络请求：等待期间用户可能已输入新查询。
    // 旧请求恢复后必须再校验一次请求序号，否则会用过期结果覆盖新结果。
    expect(search).toContain(
      'if (data.length === 0 && !(await isIndexReachable())) {\n          if (currentRequest !== requestId) return;',
    );
    expect(search).toContain("copy('msgOfflineError')");
    // 面向访客的错误文案不该含构建指引，开发提示单独走 devError
    expect(search).toContain('const errorCopy = import.meta.env.PROD ? copy.error : copy.devError;');
    expect(discovery).toContain('"offlineError"');
    expect(discovery).toContain('"devError"');
  });

  it('wires the new interaction batch end to end', () => {
    const baseLayout = read('src/layouts/BaseLayout.astro');
    const lightbox = read('src/components/Lightbox.astro');
    const palette = read('src/components/CommandPalette.astro');
    const reading = read('src/components/ReadingProgress.astro');
    const prose = read('src/components/ProseEnhancements.astro');
    const shortcuts = read('src/components/KeyboardShortcuts.astro');
    const search = read('src/components/SearchPanel.astro');
    const heatmap = read('src/components/WritingHeatmap.astro');

    // 灯箱与命令面板全局挂载
    expect(baseLayout).toContain('<Lightbox />');
    expect(baseLayout).toContain('<CommandPalette />');
    expect(lightbox).toContain('[data-lightbox]');
    expect(lightbox).toContain("querySelectorAll('img')");

    // 命令面板：清单由 /site-index.json 按需拉取（只收已发布条目）+ Cmd/Ctrl+K 打开
    expect(palette).toContain('loadSiteIndex');
    expect(palette).toContain("event.key.toLowerCase() === 'k'");

    // 阅读位置记忆与恢复
    expect(reading).toContain('readReadingPositions()');
    expect(reading).toContain('smoothScroll.halt()');

    // 代码行号/折叠、搜索高亮、Web Share
    expect(prose).toContain('has-line-numbers');
    expect(prose).toContain('is-collapsed');
    expect(prose).toContain('mark.search-hit');
    expect(prose).toContain('navigator.share');
    // 宽表格只在真正溢出时补 tabindex，避免非宽表多一个无效 Tab 停靠点
    expect(prose).toContain("querySelectorAll<HTMLTableElement>('.prose table')");
    expect(prose).toContain('table.scrollWidth > table.clientWidth + 2');
    expect(search).toContain("sessionStorage.setItem('search-highlight'");

    // g 前缀序列
    expect(shortcuts).toContain('pendingGoto');

    // 站点统计与年度对比
    expect(heatmap).toContain('writing-heatmap__stats');
    expect(heatmap).toContain('writing-heatmap__years');
    expect(heatmap).toContain('class="writing-heatmap__scroll" role="region" aria-label={copy.title} tabindex="0"');

    // 热力图窗口自适应：文章集中时硬画 365 天会得到一张几乎全空的图
    expect(heatmap).toContain('const rawDays = Math.min(365, Math.max(28, spanDays));');
    expect(heatmap).toContain('const targetDays = Math.ceil(rawDays / 7) * 7;');
    // 起点必须落在周日，否则首列错位
    expect(heatmap).toContain('start.setDate(start.getDate() - start.getDay());');
    // 描述文案跟随实际窗口天数
    expect(heatmap).toContain("copy.descriptionTemplate.replace('{days}', String(windowDays))");
    expect(read('src/data/about.json')).toContain('"descriptionTemplate"');
    expect(read('src/lib/site-schema.ts')).toContain("descriptionTemplate: template('{days}')");

    // prefetch 悬停预取
    const config = read('astro.config.mjs');
    expect(config).toContain("prefetch: { prefetchAll: true, defaultStrategy: 'hover' }");
  });

  it('maps j/k shortcuts to explicit previous and next links', () => {
    const shortcuts = read('src/components/KeyboardShortcuts.astro');
    expect(shortcuts).toContain(".article-nav a.next");
    expect(shortcuts).toContain(".article-nav a:not(.next)");
    expect(shortcuts).not.toContain('links[links.length - 1]');
    // 快捷键在任何模态（灯箱/命令面板/帮助面板）打开时必须让位
    expect(shortcuts).toContain("document.querySelector('dialog[open]')");
  });

  it('aborts a pending g-sequence when an unrelated shortcut fires', () => {
    const shortcuts = read('src/components/KeyboardShortcuts.astro');
    // t 是独立动作：按 g 后按 t 若不清零，1.5s 内再按 h/a/p/s 会误跳转
    const themeBranch = shortcuts.match(/if \(key === 't' \|\| key === 'T'\) \{[^}]*\}/)?.[0] ?? '';
    expect(themeBranch).toContain('pendingGoto = 0');
  });

  it('renders shortcut keys with kbd semantics and monospace keycaps', () => {
    const shortcuts = read('src/components/KeyboardShortcuts.astro');

    // 键位是物理按键，用 <kbd> 承载语义（读屏播报更准），并配等宽字体
    expect(shortcuts).toContain('<kbd>⌘K</kbd>');
    expect(shortcuts).toContain('<kbd>Esc</kbd>');
    expect(shortcuts).toMatch(/\.shortcuts-dialog kbd \{[\s\S]*?font-family: var\(--font-mono\);/);

    // dt 不再自带边框底色，避免与键帽形成"框中框"
    expect(shortcuts).not.toMatch(/\.shortcuts-dialog dt \{[^}]*border:/);

    // 组合键的箭头只是分隔符，不是按键本身
    expect(shortcuts).toContain('<span aria-hidden="true">→</span>');
  });

  it('routes programmatic navigation through the client router with compositor-driven progress', () => {
    const shortcuts = read('src/components/KeyboardShortcuts.astro');
    const palette = read('src/components/CommandPalette.astro');
    const header = read('src/components/Header.astro');
    const reading = read('src/components/ReadingProgress.astro');
    const search = read('src/components/SearchPanel.astro');

    // 快捷键跳页 / 命令面板回车 / "/" 键兜底都必须走 ClientRouter：
    // 整页 location.href 会丢 View Transitions 过渡，也吃不到悬停预取
    expect(shortcuts).toContain("import { navigate } from 'astro:transitions/client'");
    expect(shortcuts).toContain('navigate(href)');
    expect(shortcuts).toContain('target.click()');
    expect(shortcuts).not.toContain('window.location.href = target.href');
    expect(palette).toContain("import { navigate } from 'astro:transitions/client'");
    expect(palette).toContain('navigate(item.href)');
    expect(header).toContain("navigate('/search/')");
    // Shift+/ 在部分键盘布局下 key 仍是 '/'，必须让给帮助键，不能被搜索抢先导航
    expect(header).toMatch(/event\.key !== '\/' \|\| event\.shiftKey/);
    // 页脚「随便看看」与命令面板的搜索动作同样不能整页刷新
    const footer = read('src/components/Footer.astro');
    expect(footer).toContain("import { navigate } from 'astro:transitions/client'");
    expect(footer).not.toContain('window.location.href = candidates');
    expect(palette).toContain("navigate('/search/')");

    // 进度条用 scaleX 合成器动画，不再逐帧改 width 触发 layout
    expect(reading).toContain('scaleX(');
    expect(reading).toMatch(/transition:\s*transform/);
    expect(reading).not.toMatch(/transition:\s*width/);

    // 搜索页空闲预热 pagefind，首次搜索不等待索引下载
    expect(search).toContain('requestIdleCallback');
  });

  it('routes every scroll-driven consumer through the shared frame ticker', () => {
    const ticker = read('src/lib/scroll-ticker.ts');
    const reading = read('src/components/ReadingProgress.astro');
    const backToTop = read('src/components/BackToTop.astro');
    const toc = read('src/components/TableOfContents.astro');
    const header = read('src/components/Header.astro');
    const effects = read('src/lib/scroll-effects.ts');
    const stage = read('src/lib/stage-progress.ts');

    // 调度器必须提供读/写两阶段，且读阶段先于写阶段执行
    expect(ticker).toContain('read?: () => void');
    expect(ticker).toContain('write?: () => void');
    expect(ticker).toContain('onScrollFrame');

    // 各滚动消费者不再自带 scroll 监听与 rAF，全部走共享调度器
    for (const consumer of [reading, backToTop, toc, header]) {
      expect(consumer).toContain("from '../lib/scroll-ticker'");
    }
    // lib 内部的两个模块用相对同目录导入
    expect(effects).toContain("from './scroll-ticker'");
    expect(stage).toContain("from './scroll-ticker'");
    expect(reading).not.toContain("addEventListener('scroll', onScroll");
    expect(backToTop).not.toContain("addEventListener('scroll', onScroll");
    expect(toc).not.toContain("addEventListener('scroll', onScroll");
    expect(header).not.toContain("addEventListener('scroll', onScroll");
    expect(effects).not.toContain("addEventListener('scroll', onScroll");
    expect(stage).not.toContain("addEventListener('scroll', schedule");

    // 全站只剩必要的 scroll 监听：位置落盘 + 惯性同步 + 调度器本身
    expect(reading).toContain("addEventListener('scroll', saveOnIdle");
  });

  it('keeps modal focus and scroll locking intact', () => {    const lightbox = read('src/components/Lightbox.astro');
    const palette = read('src/components/CommandPalette.astro');
    const prose = read('src/components/ProseEnhancements.astro');

    // 灯箱/截图弹窗打开时锁滚动，桌面端不能因滚动条消失而横向跳动
    expect(lightbox).toContain('scrollbar-gutter: stable');
    expect(lightbox).toContain('overflow: hidden');

    // 模态关闭后把焦点还给触发元素，键盘用户不会掉回 body
    expect(lightbox).toContain('lastTrigger');
    expect(lightbox).toContain("dialog.addEventListener('close'");
    expect(palette).toContain('lastTrigger');
    expect(palette).toContain("dialog.addEventListener('close'");

    // 灯箱归还焦点要晚一帧：原生 dialog 在 close 事件之后才做自己的焦点归位，
    // 同步 focus 会被覆盖；tabindex 也不能移除，否则焦点立刻掉回 body
    expect(lightbox).toMatch(/const onClose = \(\) => \{[\s\S]*?requestAnimationFrame\(\(\) => \{[\s\S]*?setAttribute\('tabindex', '-1'\)/);
    expect(lightbox).not.toMatch(/trigger\.removeAttribute\('tabindex'\)/);

    // 搜索高亮跳转前先停惯性滚轮，否则会被衰减中的 instant 写入覆盖
    // （helper 提出来后，halt 位于 scrollToHit 内，jumpToHit 调用它）
    expect(prose).toMatch(/const scrollToHit = \(index: number, behavior: ScrollBehavior\) => \{[\s\S]*?smoothScroll\.halt\(\)/);
    expect(prose).toContain('scrollToHit(hitIndex, \'smooth\')');
  });

  it('serves the site navigation index as a fetched asset instead of inline json', () => {
    const palette = read('src/components/CommandPalette.astro');
    const footer = read('src/components/Footer.astro');
    const loader = read('src/lib/site-index.ts');
    const route = read('src/pages/site-index.json.ts');
    const sw = read('public/sw.js');
    const config = read('astro.config.mjs');

    // 清单不再内联进每个页面的 HTML（98 页各背约 9KB）
    expect(palette).not.toContain('data-command-payload');
    expect(palette).not.toContain('JSON.stringify({ pages: copy.pages');
    expect(footer).not.toContain('data-random-links={JSON.stringify');
    expect(footer).not.toContain('JSON.parse(button.dataset.randomLinks');

    // 改为构建期生成静态 JSON，客户端按需拉取并缓存
    expect(route).toContain('export const GET');
    expect(route).toContain('randomTargets');
    expect(loader).toContain("const ENDPOINT = '/site-index.json'");
    expect(loader).toContain('sessionStorage');
    expect(palette).toContain('loadSiteIndex');
    expect(footer).toContain('loadSiteIndex');

    // 清单走网络优先（随内容发布变化），sitemap 不收录
    expect(sw).toContain("pathname === '/site-index.json'");
    expect(config).toContain("pathname !== '/site-index.json'");
    // 离线壳逐项写入：单个非关键资源失败不能让整个壳（含 /404.html）一起丢失
    expect(sw).not.toContain('cache.addAll(SHELL)');
    expect(sw).toContain('Promise.allSettled(SHELL.map');
  });

  it('keys sitemap lastmod by content directory so same-named entries do not collide', () => {
    const config = read('astro.config.mjs');

    // 键必须带目录前缀：文章与项目可能同名，只用文件名会让后写入的覆盖先写入的
    expect(config).toContain('dates.set(`${dir}/${slug}`, latest)');
    expect(config).toContain("contentDates().get(`${isArticle ? 'articles' : 'projects'}/${slug}`)");
    // 内容文件构建期不变，缓存一次即可：serialize 会对每个页面调用一次
    expect(config).toContain('function contentDates()');
    expect(config).toContain('contentDatesCache = loadContentDates()');
    // serialize 必须走缓存入口，不能每次直接重读全部内容文件
    expect(config).toContain('contentDates().get(');
    expect(config).not.toContain('loadContentDates().get(');
    // 列表页与分类页没有 frontmatter，不参与内容日期匹配
    expect(config).toContain("if (!slug || slug.startsWith('categories/')) return item;");
  });

  it('omits canonical on noindex pages instead of pointing it at a 404 URL', () => {
    const base = read('src/layouts/BaseLayout.astro');

    expect(base).toContain('const canonical = noindex ? undefined');
    expect(base).toContain('{canonical && <link rel="canonical"');
    expect(base).toContain("const ogUrl = canonical?.href ?? new URL('/', Astro.site).href");
    expect(base).toContain('content={ogUrl}');
  });

  it('locks the background and yields shortcuts while the mobile nav is open', () => {
    const menu = read('src/components/MobileMenu.astro');
    const shortcuts = read('src/components/KeyboardShortcuts.astro');
    const header = read('src/components/Header.astro');
    const palette = read('src/components/CommandPalette.astro');

    // 移动端菜单展开时锁住背景滚动，避免正文跟着漂走
    expect(menu).toContain('lockScroll');
    expect(menu).toContain("document.body.style.overflow = locked ? 'hidden' : ''");
    // 菜单在 DOM 里排在按钮前面，展开后必须把焦点送进导航，否则 Tab 会跳过整个菜单
    expect(menu).toContain("navigation?.querySelector<HTMLAnchorElement>('a')?.focus()");
    // 页面切换（View Transitions swap）后必须解锁，否则新页面滚不动
    expect(menu).toContain('lockScroll(false);');
    expect(menu).toMatch(/return \(\) => \{[\s\S]*?lockScroll\(false\);[\s\S]*?\};/);
    // 展开后跨到桌面宽度时导航层会被 CSS 隐藏，必须主动收起消除滚动锁
    expect(menu).toContain("window.matchMedia('(min-width: 769px)')");
    expect(menu).toContain('desktopQuery.addEventListener(\'change\', onDesktopChange)');
    expect(menu).toContain('desktopQuery.removeEventListener(\'change\', onDesktopChange)');

    // 菜单展开时快捷键与命令面板都要让位，不叠加第二个浮层
    expect(shortcuts).toContain(".site-nav.is-open");
    expect(header).toContain(".site-nav.is-open");
    expect(palette).toContain(".site-nav.is-open");
  });

  it('keeps every mobile nav link reachable in a short viewport', () => {
    const header = read('src/components/Header.astro');
    const openRule = header.match(/\.site-nav\.is-open \{[^}]*\}/)?.[0] ?? '';
    // 背景被锁滚动，短视口下底部链接会落在可视区外；导航层必须自己限高并可滚
    expect(openRule).toContain('overflow-y: auto');
    expect(openRule).toContain('max-height: calc(100dvh');
    expect(openRule).toContain('var(--header-height)');
    // 阻止滚动穿透到被锁的背景
    expect(openRule).toContain('overscroll-behavior: contain');
  });

  it('keeps modals mutually exclusive and exposes search results to assistive tech', () => {
    const palette = read('src/components/CommandPalette.astro');
    const lightbox = read('src/components/Lightbox.astro');
    const screenshots = read('src/components/ProjectScreenshots.astro');
    const search = read('src/components/SearchPanel.astro');

    // 任一模态打开时，其它模态不再叠加（原生 dialog 允许多开，会遮罩套遮罩）
    expect(palette).toContain("document.querySelector('dialog[open]')");
    expect(lightbox).toContain("document.querySelector('dialog[open]')");
    expect(screenshots).toContain("document.querySelector('dialog[open]')");

    // 四个浮层关闭后都要把焦点还给触发元素，否则键盘用户会掉回 body
    for (const source of [palette, lightbox, screenshots, read('src/components/KeyboardShortcuts.astro')]) {
      expect(source).toContain('lastTrigger');
      expect(source).toContain("addEventListener('close'");
    }
    // 焦点归还要晚一帧：原生 dialog 在 close 事件之后才做自己的焦点归位
    expect(screenshots).toMatch(/addEventListener\('close',[\s\S]*?requestAnimationFrame\(/);
    // 合成点击时 activeElement 可能还是 body，要回退到打开按钮
    expect(screenshots).toContain('active !== document.body');

    // 搜索结果是 combobox + listbox，方向键高亮项需对读屏可见
    expect(search).toContain('role="combobox"');
    expect(search).toContain('role="listbox"');
    expect(search).toContain("'role', 'option'");
    expect(search).toContain('aria-activedescendant');
    expect(search).toContain('aria-selected');
    expect(search).toContain('aria-expanded');
    // 索引不可用/搜索异常时没有结果列表，combobox 必须同步关闭语义
    expect(search).toMatch(/aria-expanded', 'false'[\s\S]*?msgError/);
    expect(search).toMatch(/aria-expanded', 'false'[\s\S]*?msgOfflineError/);

    // 命令面板结果同样暴露 listbox/option 语义与 activedescendant
    expect(palette).toContain('role="combobox"');
    expect(palette).toContain('role="listbox"');
    expect(palette).toContain("'role', 'option'");
    expect(palette).toContain('aria-activedescendant');

    // 随机漫游清单拉取失败给临时反馈，不做无声无息的死按钮
    const footer = read('src/components/Footer.astro');
    expect(footer).toContain('random.unavailable');
    // 失败（含超时）自动重试一次，且 swap 时唤醒等待、销毁悬挂流程
    expect(footer).toContain('loadSiteIndex()');
    expect(footer).toMatch(/if \(!index[\s\S]*?waitBeforeRetry\(\)[\s\S]*?loadSiteIndex\(\)/);
    expect(footer).toContain('retryWake?.()');
    const siteIndex = read('src/lib/site-index.ts');
    expect(siteIndex).toContain('AbortController');
    expect(siteIndex).toContain('FETCH_TIMEOUT_MS');
    expect(siteIndex).toContain('clearTimeout(timeout)');
  });

  it('routes project tech tags to stack pages and keeps the TOC label editable', () => {
    const card = read('src/components/ProjectCard.astro');
    const layout = read('src/layouts/ProjectLayout.astro');
    const tagList = read('src/components/TagList.astro');

    // 专题页的入口不止图谱页：项目卡片与详情页技术标签都直达 /stacks/{slug}/
    expect(card).toContain('linked hrefTemplate="/stacks/{slug}/"');
    expect(layout).toContain('hrefTemplate="/stacks/{slug}/"');
    expect(tagList).toContain("hrefTemplate ? hrefTemplate.replace('{slug}', slug)");

    // 章节导航的「项目复盘」不再写死，后台可改
    expect(layout).toContain("id: 'project-notes', label: siteConfig.projectPage.notesLabel");
    expect(layout).not.toContain("label: '项目复盘'");
  });

  it('keeps stack cards free of the redundant self tag chip', () => {
    // 卡片标题已是 stack.label，正文再渲染一个同名纯展示 chip 属于重复信息
    const stacks = read('src/pages/stacks.astro');
    expect(stacks).not.toContain('<TagList');
    expect(stacks).not.toContain("import TagList");
  });

  it('gives palette and help triggers real click handlers and restores focus on close', () => {
    const palette = read('src/components/CommandPalette.astro');
    const help = read('src/components/KeyboardShortcuts.astro');

    // ⌘K 悬浮按钮必须有点击绑定：键盘快捷键与点击共用同一个 open 逻辑，
    // 否则只有键盘能打开，鼠标点击是死按钮
    expect(palette).toContain("'[data-command-open]'");
    expect(palette).toMatch(/addEventListener\('click', openPalette\)/);
    expect(palette).toMatch(/onGlobalKeydown[\s\S]*?openPalette\(\)/);

    // combobox 展开状态随 dialog 生命周期同步，不能永久写死 true
    expect(palette).toContain('aria-expanded="false"');
    expect(palette).toMatch(/dialog\.addEventListener\('close'[\s\S]*?aria-expanded', 'false'/);

    // 三个模态都归还焦点；帮助面板的 ? 快捷键与点击走同一个 openHelp
    expect(palette).toContain('trigger.focus({ preventScroll: true })');
    expect(help).toMatch(/addEventListener\('click', openHelp\)/);
    expect(help).toMatch(/openHelp\(\)/);
    expect(help).toContain("dialog.addEventListener('close'");
    expect(help).toContain('trigger.focus({ preventScroll: true })');
  });

  it('keeps search highlighting and floating bars from colliding or mis-marking', () => {
    const prose = read('src/components/ProseEnhancements.astro');
    const reading = read('src/components/ReadingProgress.astro');
    // /g 正则的 test() 前必须重置 lastIndex，否则高亮会漏标
    expect(prose).toContain('pattern.lastIndex = 0;');
    // 内嵌目录是标题的重复文本：不能被高亮，也不能进 Pagefind 索引
    expect(prose).toContain(".inline-toc'");
    // 内嵌目录锚点点击要先停惯性滚轮，与侧栏 TOC 行为一致
    expect(prose).toContain(".inline-toc a[href^=\"#\"]");
    expect(prose).toContain('smoothScroll.halt()');
    const layout = read('src/layouts/ArticleLayout.astro');
    expect(layout).toContain('<details class="inline-toc" data-pagefind-ignore>');
    // 搜索高亮条与阅读恢复条不能共用 bottom: 24px 居中位置；安全区底部同步抬高
    expect(prose).toMatch(/\.search-hit-bar\s*\{[^}]*bottom:\s*calc\(84px \+ var\(--sab, 0px\)\)/s);
    // 「从头开始」后不再回写阅读位置
    expect(reading).toContain('resumeDismissed');
    expect(reading).toContain('if (!resumeDismissed)');
    // 恢复条不能一路遮到文末：用户自己滚出 120px 就收起，且不把加载时的自动恢复算作用户滚动
    expect(reading).toContain('resumeAnchorY');
    expect(reading).toMatch(/Math\.abs\(y - resumeAnchorY\) > 120\);?/);
    expect(reading).toContain("window.removeEventListener('scroll', hideResumeOnScroll)");
  });

  it('ships the seo, offline and shared-element batch safely', () => {
    const articleLayout = read('src/layouts/ArticleLayout.astro');
    const card = read('src/components/ContentCard.astro');
    const sw = read('public/sw.js');
    const bookmarks = read('src/pages/bookmarks.astro');
    const searchPanel = read('src/components/SearchPanel.astro');
    const rss = read('src/pages/rss.xml.ts');
    const prose = read('src/components/ProseEnhancements.astro');
    const baseLayout = read('src/layouts/BaseLayout.astro');
    const globalCss = read('src/styles/global.css');

    // 文章级 JSON-LD 带 wordCount；正文 meta 展示字数
    expect(articleLayout).toContain('wordCount');
    expect(articleLayout).toContain('estimateWordCount');

    // RSS 全文经 rendered.html 进 content:encoded
    expect(rss).toContain('rendered?.html');

    // 外链加固在客户端统一 target=_blank + rel
    expect(prose).toContain("anchor.target = '_blank'");
    expect(prose).toContain("rel.add('noopener')");

    // 卡片阅读进度与位置记忆同一数据源
    expect(card).toContain('data-card-progress');
    expect(card).toContain('readReadingPositions()');

    // Service worker 缓存裁剪：上限 + 离线壳保护
    expect(sw).toContain('MAX_ENTRIES');
    expect(sw).toContain('pruneCache');

    // 静态资源离线且未缓存时必须返回合法 Response：
    // 之前的 catch(() => cached) 里 cached 必然为 undefined，respondWith(undefined) 会抛错
    expect(sw).not.toContain('.catch(() => cached)');
    expect(sw).toContain('return Response.error();');

    // 导航缓存键去掉 query：分类页的 ?category=x 与裸路径返回同一份 HTML
    expect(sw).toContain('const cacheKey = request.mode');
    expect(sw).toContain('url.origin + url.pathname');

    // 收藏页空态按实际渲染数判定
    expect(bookmarks).toContain('empty.hidden = rendered > 0');
    // 收藏页只响应收藏键的跨标签变化，其它存储事件不重渲染（避免销毁焦点）
    expect(bookmarks).toContain("event.key !== BOOKMARK_KEY && event.key !== null");
    // 搜索单条结果损坏不拖垮整次搜索
    expect(searchPanel).toContain('Promise.allSettled');

    // 命名过渡：列表卡片与详情标题同名（article-{id}）
    expect(articleLayout).toContain('transition:name={`article-${article.id}`}');
    expect(card).toContain("'transition:name': transitionName");

    // 夜间自动主题只在未手动选择时生效（首屏 + 运行中两处）
    expect(baseLayout).toContain('scheduledTheme');
    expect(read('src/components/ThemeToggle.astro')).toContain('manualChoiceStored');
    // ClientRouter 导航后 head 内联脚本不再执行，主题必须挂 astro:page-load 重刷
    expect(baseLayout).toContain("document.addEventListener('astro:page-load', apply)");
    // 系统偏好切换也要遵守夜间自动，不能只在首屏/定时周期判定
    const themeToggle = read('src/components/ThemeToggle.astro');
    expect(themeToggle).toContain('hour >= 22 || hour < 7 ? \'dark\' : (event.matches');

    // 打印样式隐藏全部浮层装饰
    expect(globalCss).toContain('@media print');
    expect(globalCss).toContain('.back-to-top');

    // 窄屏上返回顶部固定在右下角，正文会从下方滚过：
    // 实心背景会整块盖住表格内容，必须用磨砂半透明
    const backToTop = read('src/components/BackToTop.astro');
    expect(backToTop).toMatch(/@media \(max-width: 768px\) \{[\s\S]*?\.back-to-top \{[\s\S]*?background: color-mix\(in srgb, var\(--surface\) 82%, transparent\);/);
    expect(backToTop).toContain('backdrop-filter: blur(8px);');
    // 窄屏正文几乎占满视口，按钮滚到文末时应收起让开底部密集区
    expect(backToTop).toContain("const narrowScreen = window.matchMedia('(max-width: 768px)');");
    expect(backToTop).toContain('!(narrowScreen.matches && nearEnd)');
  });

  it('keeps secondary text above the AA contrast floor in both themes and drops unused tokens', () => {
    const globalCss = read('src/styles/global.css');
    // 深色：--muted-weak 用在 #232323 的软背景上；#808080 约 4:1，小字不达标。
    expect(globalCss).toContain('--muted-weak: #9a9a9a');
    expect(globalCss).not.toContain('--muted-weak: #808080');
    // 浅色：#6f6f6f 在白底上只有 4.49:1，差 0.01 达不到小字 4.5:1。
    expect(globalCss).toContain('--muted-weak: #6b6b6b');
    expect(globalCss).not.toContain('--muted-weak: #6f6f6f');
    // Shiki 默认的 github-light / one-dark-pro 里橙绿红 token 只有 3.2:1~4.4:1；
    // 代码块必须用官方 high-contrast 主题才能让所有 token 达到 AA。
    const config = read('astro.config.mjs');
    expect(config).toContain("light: 'github-light-high-contrast'");
    expect(config).toContain("dark: 'github-dark-high-contrast'");
    expect(config).not.toContain("'one-dark-pro'");
    // 全站没有 var(--space-*) / var(--glow) 引用，两套主题各留一份只会增加噪音。
    expect(globalCss).not.toContain('--space-0');
    expect(globalCss).not.toContain('--glow');
  });

  it('keeps every static project rail anchor clear of the sticky header', () => {
    const layout = read('src/layouts/ProjectLayout.astro');
    const panel = read('src/components/ProjectCapabilityPanel.astro');
    const expected = 'scroll-margin-top: var(--header-offset)';
    const cssBlock = (source: string, selector: string) => {
      const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return source.match(new RegExp(`${escaped} \\{[^}]*\\}`))?.[0] ?? '';
    };

    const anchors = [
      ['project-overview', '.project-hero'],
      ['product-panorama-title', '.project-panorama__heading h2'],
      ['project-notes', '.project-body-grid'],
      ['project-series', '.series-directory'],
    ] as const;

    for (const [id, selector] of anchors) {
      expect(layout, id).toContain(`id="${id}"`);
      expect(cssBlock(layout, selector), id).toContain(expected);
    }
    expect(cssBlock(panel, '.project-capabilities h2')).toContain(expected);
  });

  it('offsets every anchor by the sticky header plus the notch safe area', () => {
    // 刘海机的 header 有 --sat 顶 padding；任何硬编码偏移都会让锚点标题被胶囊压住
    const styles = readStyleSources('src').flatMap((file) =>
      [...read(file).matchAll(/scroll-margin-top:\s*([^;]+);/g)].map((match) => ({ file, value: (match[1] ?? '').trim() })),
    );

    expect(styles.length).toBeGreaterThan(0);
    for (const { file, value } of styles) {
      expect(value, `${file} 的锚点偏移没有计入安全区`).toBe('var(--header-offset)');
    }
  });

  it('renders article series groups and the in-series badge', () => {
    const articlesIndex = read('src/pages/articles/index.astro');
    const articleLayout = read('src/layouts/ArticleLayout.astro');

    expect(articlesIndex).toContain('groupArticlesIntoSeries');
    expect(articlesIndex).toContain('seriesTitleTemplate');
    expect(articlesIndex).toContain('seriesPositionTemplate');
    expect(articleLayout).toContain('seriesTemplate');
    expect(articleLayout).toContain('class="article-series"');
  });

  it('defines the global rhythm, container widths, and typography contract', () => {
    const globalStyles = read('src/styles/global.css');
    const header = read('src/components/Header.astro');

    expect(globalStyles).toContain('--content: 1280px;');
    expect(globalStyles).toContain('--content-narrow: 960px;');
    expect(globalStyles).toContain('--prose: 760px;');
    expect(globalStyles).toContain('--header-height: 64px;');
    expect(globalStyles).toContain('--header-offset: calc(var(--header-height) + 32px + var(--sat, 0px));');
    expect(globalStyles).toContain('--radius-pill: 999px;');
    expect(globalStyles).toContain('text-wrap: balance;');
    expect(globalStyles).toContain('overflow-wrap: anywhere;');
    expect(globalStyles).toContain('width: min(calc(100% - 48px), var(--content));');
    // 命令/帮助已移进头部，搜索命中条出现时不能再把它们整块隐藏
    expect(globalStyles).not.toContain('html:has(.search-hit-bar:not([hidden])) .shortcuts-trigger');
    expect(header).toContain('min-height: 44px;');
  });

  it('keeps the header as a floating glass pill', () => {
    const header = read('src/components/Header.astro');

    expect(header).toContain('class="header-pill"');
    expect(header).toContain('width: min(calc(100% - 32px), var(--content));');
    expect(header).toContain('border-radius: var(--radius-sm);');
    expect(header).toContain('background: var(--header-glass);');
    expect(header).toContain('backdrop-filter: blur(18px) saturate(140%);');
    // 头部收起时 Tab 进入其中必须即时展开，不能只依赖下一次滚动帧
    expect(header).toContain("header.addEventListener('focusin', onFocusIn)");
    expect(header).toContain("header.removeEventListener('focusin', onFocusIn)");
  });

  it('lays the home hero out as a gray studio block with a stats column', () => {
    const home = read('src/styles/home.css');
    const heroRule = home.match(/\.hero-studio\s*\{([^}]*)\}/)?.[1] ?? '';

    expect(heroRule).toContain('padding-block: clamp(72px, 9vw, 128px);');
    expect(heroRule).toContain('background: var(--surface-soft);');
    expect(home).toContain('grid-template-columns: minmax(0, 7fr) minmax(300px, 5fr);');
    expect(home).toContain('font-size: clamp(3.5rem, 7vw, 6rem);');
    expect(home).toMatch(/\.hero-studio__stats li \{[^}]*border-top: 1px solid var\(--border-strong\);/);
  });

  it('releases the hero stats into one column on narrow screens', () => {
    const home = read('src/styles/home.css');
    const mobile = home.slice(home.indexOf('@media (max-width: 768px) {'));

    expect.soft(mobile).toContain('font-size: clamp(2.5rem, 10vw, 2.75rem);');
    expect.soft(mobile).toMatch(/\.hero-studio__stats \{[^}]*grid-template-columns: 1fr;/);
  });

  it('uses white cards with a hairline border and scale-only image hover', () => {
    const card = read('src/components/ProjectCard.astro');
    const contentCard = read('src/components/ContentCard.astro');

    expect(card).toContain('border: 1px solid var(--border);');
    expect(card).toContain('border-radius: var(--radius-md);');
    expect(card).toContain('background: var(--surface);');
    expect(card).toContain('transform: scale(1.04);');
    expect(card).toContain('border-radius: var(--radius-pill);');
    expect(card).not.toContain('box-shadow');
    expect(contentCard).toContain('background: var(--surface);');
    expect(contentCard).toContain('background: var(--surface-soft);');
  });

  it('keeps project directory cards in one shared two-column grid', () => {
    const page = read('src/pages/projects/index.astro');
    const gallery = read('src/components/ProjectGallery.astro');

    expect(page).toContain('grid-template-columns: minmax(0, 1fr) auto;');
    expect(gallery).toContain('grid-template-columns: repeat(2, minmax(0, 1fr));');
  });

  it('uses a restrained split project hero and prose-aligned comments', () => {
    const layout = read('src/layouts/ProjectLayout.astro');

    expect(layout).toContain('grid-template-columns: minmax(0, 8fr) minmax(280px, 4fr);');
    expect(layout).toContain('font-size: clamp(2.5rem, 5vw, 3.6rem);');
    expect(layout).toContain('max-width: var(--prose);');
    expect(layout).toContain('<GiscusComments mapping="pathname" />');
    expect(layout).not.toContain('data-reveal');
  });

  it('keeps a project chapter index when the floating rail is hidden', () => {
    const layout = read('src/layouts/ProjectLayout.astro');
    // rail 在 ≤1024px 与触屏上 display:none；正文里的折叠目录是唯一替代入口。
    expect(layout).toContain('class="inline-toc"');
    expect(layout).toContain('projectSections.map');
    expect(layout).toContain('@media (max-width: 1024px), (pointer: coarse)');
    expect(layout).toContain('.inline-toc { display: block; }');
  });

  it('caps the project detail title at 44px on narrow screens', () => {
    const layout = read('src/layouts/ProjectLayout.astro');
    const mobile = layout.slice(layout.indexOf('@media (max-width: 768px) {'));

    expect(mobile).toContain('font-size: clamp(2.5rem, 10vw, 2.75rem);');
  });

  it('keeps screenshot galleries readable with a light device frame', () => {
    const gallery = read('src/components/ProjectScreenshots.astro');
    const mobile = gallery.slice(gallery.indexOf('@media (max-width: 768px) {'));

    expect(gallery).toContain('grid-template-columns: minmax(220px, 4fr) minmax(0, 8fr);');
    expect(gallery).toContain('max-width: 380px;');
    expect(gallery).toContain('grid-template-columns: repeat(auto-fit, minmax(108px, 1fr));');
    expect(gallery).toContain('aspect-ratio: var(--screenshot-ratio, 16 / 10);');
    expect(gallery).toContain('border: 1px solid var(--border-strong);');
    expect(gallery).toContain('border-radius: 22px;');
    expect(gallery).not.toContain('#101d32');
    expect(gallery).not.toContain('data-reveal');
    expect(mobile).toMatch(/\.project-screenshots \{[^}]*grid-template-columns: 1fr;/);
    expect(mobile).toMatch(/\.project-screenshots__thumbnails \{[^}]*grid-auto-flow: column;/);
    expect(mobile).toMatch(/\.project-screenshots__thumbnails \{[^}]*grid-auto-columns: minmax\(132px, 44vw\);/);
    expect(mobile).toMatch(/\.project-screenshots__thumbnails \{[^}]*max-width: 100%;/);
    expect(mobile).toMatch(/\.project-screenshots__thumbnails \{[^}]*overflow-x: auto;/);
    expect(mobile).toMatch(/\.project-screenshots__thumbnails \{[^}]*scroll-snap-type: x proximity;/);
    expect(mobile).toMatch(/\.project-screenshots__thumbnail \{[^}]*scroll-snap-align: start;/);
  });

  it('integrates the guestbook explanation and GitHub discussion in one split layout', () => {
    const guestbook = read('src/pages/guestbook.astro');
    const comments = read('src/components/GiscusComments.astro');

    expect(guestbook).toContain('grid-template-columns: minmax(240px, 4fr) minmax(0, 8fr);');
    expect(guestbook).toContain('font-size: clamp(2.4rem, 4.6vw, 3.2rem);');
    expect(guestbook).toContain('mapping="specific" term="global-guestbook"');
    expect(comments).toContain('siteConfig.ui.comments');
    expect(read('src/data/chrome.json')).toContain('登录 GitHub 后即可参与');
  });

  it('caps the guestbook title at 44px on narrow screens', () => {
    const guestbook = read('src/pages/guestbook.astro');
    const mobile = guestbook.slice(guestbook.indexOf('@media (max-width: 768px) {'));

    expect(mobile).toContain('font-size: clamp(2.5rem, 10vw, 2.75rem);');
  });

  it('filters search candidates before capping results and keeps card tags clickable', () => {
    const search = read('src/components/SearchPanel.astro');
    // 先 slice 再 filter 会让「前 20 条没有文章」误报 0 条；候选池放大后按类型筛再截断
    expect(search).toContain('response.results.slice(0, 100)');
    expect(search).toContain(".filter((item) => activeType === 'all' || itemType(item) === activeType)");
    expect(search).toContain('.slice(0, 20)');

    const card = read('src/components/ContentCard.astro');
    // 静态标签层压在整卡链接上会形成点击死区；播报改为卡片自带
    expect(card).not.toContain('.content-card :global(.tag-list)');
    expect(card).toContain('data-bookmark-announcer');

    // 卡片标题层级可配：标签页 H1 后直接跟卡片，默认 h3 会跳级
    expect(card).toContain('headingLevel?: 2 | 3;');
    expect(card).toContain('headingLevel = 3');
    expect(card).toContain(':where(h2, h3)');
    const tagPage = read('src/pages/tags/[tag].astro');
    expect(tagPage).toContain('headingLevel={2}');
  });

  it('keeps dialogs, touch targets and reduced motion consistent across the site', () => {
    const palette = read('src/components/CommandPalette.astro');
    const shortcuts = read('src/components/KeyboardShortcuts.astro');
    const progress = read('src/components/ReadingProgress.astro');
    const article = read('src/layouts/ArticleLayout.astro');
    const prose = read('src/components/ProseEnhancements.astro');
    const admin = read('src/pages/admin/index.astro');

    expect(palette).toContain(':global(html:has(.command-dialog[open]))');
    // type=search 有内容时原生 Esc 只清空输入，必须显式关闭面板，与帮助/灯箱一致
    expect(palette).toContain("if (event.key === 'Escape')");
    expect(shortcuts).toContain(':global(html:has(.shortcuts-dialog[open]))');
    // 从命令面板进入帮助时，不能把已关闭面板里的输入框记成返回焦点
    expect(shortcuts).toContain("active.closest('dialog:not([open])')");
    expect(progress).toContain('data-resume-message role="status" aria-live="polite"');
    expect(progress).toContain('@media (pointer: coarse)');
    expect(article).toContain('.article-outline a,\n    .inline-toc li a');
    expect(prose).toContain("behavior: reduceMotion.matches ? 'instant' : behavior");
    // 高亮首处定位与后续跳转共用同一个滚动助手，惯性滚轮必须先停
    expect(prose).toContain('const scrollToHit = (index: number, behavior: ScrollBehavior) => {');
    expect(prose).toContain('scrollToHit(0, \'auto\')');
    expect(admin).toContain('--shadow-float');
  });

  it('keeps one chapter index per breakpoint and puts the project cover right under the title', () => {
    const article = read('src/layouts/ArticleLayout.astro');
    const toc = read('src/components/TableOfContents.astro');
    const project = read('src/layouts/ProjectLayout.astro');

    // 桌面侧栏 toc 带滚动高亮，胶囊目录只在侧栏隐藏的窄屏/触屏出现
    expect(article).toContain('@media (min-width: 1025px) and (pointer: fine)');
    expect(article).toContain('.article-outline { display: none; }');
    expect(toc).toContain('@media (max-width: 1024px), (pointer: coarse)');

    // 封面属于首屏视觉主体，排在模块亮点之前
    expect(project.indexOf('class="project-showcase"')).toBeLessThan(
      project.indexOf('class="project-highlights"'),
    );

    // hero 上留白收紧到 80px 上限
    expect(article).toContain('padding-block: clamp(64px, 7vw, 80px) 48px;');
    expect(project).toContain('padding-block: clamp(64px, 7vw, 80px) 56px;');
  });

  it('prints scroll stages as static content instead of viewport-sized blanks', () => {
    const gallery = read('src/components/ProjectScrollGallery.astro');
    const screenshots = read('src/components/ProjectScreenshots.astro');

    expect(gallery).toContain('@media print');
    expect(gallery).toContain("[data-scroll-gallery][data-active='1'] { height: auto; }");
    expect(screenshots).toContain('@media print');
    expect(screenshots).toContain(".screenshot-scroll-stage[data-active='1'] { height: auto; }");
  });

  it('announces repeated results and keeps accessible names in sync with visible labels', () => {
    const footer = read('src/components/Footer.astro');
    const prose = read('src/components/ProseEnhancements.astro');
    const bookmarks = read('src/pages/bookmarks.astro');

    // aria-label 覆盖 textContent：失败文案必须同时写进两个属性，并走 live region
    expect(footer).toContain('data-random-announcer role="status" aria-live="polite"');
    expect(footer).toContain('failed ? siteConfig.ui.random.unavailable : originalLabel');
    expect(footer).toContain("announcer.textContent = '';");
    // 随机漫游成功路径也要防连点，否则双击会连续触发两次 ClientRouter swap
    expect(footer).toContain('let busy = false;');
    expect(footer).toContain('if (busy || retrying || disposed) return;');
    expect(footer).toContain('busy = false;');
    // 分享按钮的可见文案与可访问名共用 setLabel，避免「分享 / 复制本页链接」互相矛盾
    expect(prose).toContain('const setLabel = (text: string | null) => {');
    expect(prose).toContain('setLabel(shareLabels.shareLabel)');
    expect(prose).toContain('setLabel(shareLabels.copied)');
    expect(prose).toContain('setLabel(labelFor())');
    // 代码块复制按钮同样要让可访问名跟随「已复制/复制失败」变化
    expect(prose).toContain('const setCodeLabel = (text: string) => {');
    expect(prose).toContain('setCodeLabel(labels.copied)');
    expect(prose).toContain('setCodeLabel(labels.failed)');
    expect(prose).toContain("announcer.textContent = '';");
    // navigator.share 在部分桌面 Chrome 会挂起不返回，必须超时回退剪贴板，否则点了永久没反馈
    expect(prose).toContain("later(() => resolve('unavailable'), 2500)");
    expect(prose).toContain("if (outcome === 'shared')");
    expect(prose).toContain("if (outcome === 'cancelled') return;");
    expect(bookmarks).toContain('announceRemoval()');
    expect(bookmarks).toContain('<noscript>');
  });

  it('keeps focus rings, print colors and capability numbers correct in edge contexts', () => {
    const lightbox = read('src/components/Lightbox.astro');
    const resume = read('src/pages/resume.astro');
    const capabilities = read('src/components/ProjectCapabilityPanel.astro');
    const scrollGallery = read('src/components/ProjectScrollGallery.astro');
    const commandPalette = read('src/components/CommandPalette.astro');
    const heatmap = read('src/components/WritingHeatmap.astro');
    const articles = read('src/pages/articles/index.astro');

    // 灯箱恒为深底，浅色主题的黑色全局焦点环必须局部改成白色
    expect(lightbox).toContain('.lightbox-dialog :focus-visible { outline-color: #ffffff; }');
    // 深色主题打印：打印令牌选择器必须压过 :root[data-theme='dark'] 的特异性
    expect(resume).toContain(":global(:root[data-theme='dark'])");
    // 打印时英文小标（SUMMARY/EXPERIENCE）不能被窄列拆成两行
    expect(resume).toMatch(/\.resume-section \.eyebrow \{[^}]*white-space: nowrap;/);
    expect(resume).toMatch(/@media print[\s\S]*?\.resume-section \{[^}]*grid-template-columns: 148px/);
    // 打印时给页面留一点内边距，否则左栏小标顶在纸边
    expect(resume).toMatch(/@media print[\s\S]*?\.resume-page \{[^}]*padding: 0 4mm;/);
    // 全站打印同样要覆盖深色变量，否则文章/项目页白纸打印是浅字看不清
    const globalCss = read('src/styles/global.css');
    const printBlock = globalCss.slice(globalCss.indexOf('@media print'));
    expect(printBlock).toContain(":root[data-theme='dark']");
    expect(printBlock).toContain('--ink: #1a1a1a');
    // 屏幕上的宽表用 block + overflow-x:auto，打印时必须恢复 table 否则右侧列被裁掉
    expect(printBlock).toContain('body .prose table {');
    expect(printBlock).toContain('display: table !important;');
    expect(printBlock).toContain('overflow: visible !important;');
    // 窄屏下 display:block 的表格会把列压到 ~58px，文字竖排成十几行；
    // 屏幕态给单元格最小宽度触发横向滚动，打印态必须归零否则宽表溢出纸张。
    const articleLayout = read('src/layouts/ArticleLayout.astro');
    expect(articleLayout, '表格单元格缺少最小宽度').toMatch(/\.prose :global\(th\),\s*\n\s*\.prose :global\(td\) \{[^}]*min-width: 96px;/);
    expect(printBlock, '打印态未重置表格单元格最小宽度').toContain('min-width: 0 !important;');
    // 后台外链与全站统一 rel 口径
    expect(read('src/pages/admin/review.astro')).not.toContain('rel="noreferrer"');
    // 能力区编号按实际渲染区块递增，避免 metrics 缺失时出现 01/02/04
    expect(capabilities).toContain('const sectionNumber = () => String(++sectionIndex).padStart(2, \'0\');');
    expect(capabilities).not.toContain('<span>04</span>');
    // 打印时复位 JS 推近动画，命令面板键盘焦点保留可见环
    expect(scrollGallery).toContain('transform: none !important;');
    // 钉屏只显示当前面板，键盘用户需要一份聚焦时显形的等价项目入口
    expect(scrollGallery).toContain('class="scroll-gallery__keyboard"');
    expect(scrollGallery).toContain('.scroll-gallery__keyboard:focus-within');
    // configure() 清空全部 dot 的 active 后必须恢复首个：apply() 在 index===current
    // 时提前返回，页顶首帧 progress=0 会让当前面板对应的圆点永远不亮
    const configureRule = scrollGallery.match(/const configure = \(\) => \{[\s\S]*?\n    \};/)?.[0] ?? '';
    expect(configureRule).toContain("dots[0]?.classList.add('active')");
    expect(commandPalette).toContain('.command-dialog input:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: -2px; }');
    // 命令面板要有可见关闭入口；列表不占 Tab 位，输入框与关闭按钮形成完整焦点循环
    expect(commandPalette).toContain('data-command-close');
    expect(commandPalette).toContain('role="listbox" aria-label={copy.title} tabindex="-1"');
    expect(commandPalette).toContain('const onCloseClick = () => dialog.close();');
    // 关闭按钮用 absolute 定位时，dialog 自身必须保持模态 fixed 居中，否则打开会把页面滚到顶部
    expect(commandPalette).toMatch(/\.command-dialog \{\s*\/\*[\s\S]*?\*\/\s*position: fixed;\s*inset: 0;/);
    expect(commandPalette).toContain('const onDialogKeydown = (event: KeyboardEvent) => {');
    expect(commandPalette).toContain("dialog.removeEventListener('keydown', onDialogKeydown)");
    // 索引异步重绘时不能 scrollIntoView：它会把整个 document 滚走，只剩列表自己滚
    expect(commandPalette).not.toMatch(/\.scrollIntoView\(/);
    expect(commandPalette).toContain('list.scrollTop += nodeRect.bottom - listRect.bottom + 8;');
    // 重开面板必须把列表滚回顶部：dialog 未打开时是 display:none，
    // 此时给 scrollTop 赋值不生效，重开会还原上次的滚动位置。
    expect(commandPalette).toMatch(/dialog\.showModal\(\);[\s\S]*?list\.scrollTop = 0;/);
    expect(commandPalette).not.toMatch(/render\(\);[\s\S]{0,40}list\.scrollTop = 0;[\s\S]*?dialog\.showModal\(\)/);
    // skip link 的锚点必须可聚焦，否则 Chrome 只滚到 main、焦点仍留在 body
    expect(read('src/layouts/BaseLayout.astro')).toContain('<main id="main-content" class="site-main" tabindex="-1">');
    // 标签数与标签页同口径归一化
    expect(heatmap).toContain('(article.data.tags ?? []).map(toTagSlug)');
    // 触屏章节折叠头补齐 44px 命中区
    expect(articles).toContain('.chapter-head { min-height: 44px; }');
  });

  it('keeps comments and empty pages usable without JavaScript or with forced colors', () => {
    const comments = read('src/components/GiscusComments.astro');
    const base = read('src/layouts/BaseLayout.astro');
    const archive = read('src/pages/archive/index.astro');
    const globalCss = read('src/styles/global.css');

    expect(comments).toContain('data-giscus-status role="status"');
    expect(comments).toContain('<noscript>');
    expect(comments).toContain('https://github.com/${config.repo}/discussions');
    expect(comments).toContain("message.setAttribute('role', 'alert');");
    expect(base).toContain('<meta name="twitter:title"');
    expect(base).toContain('<meta name="twitter:description"');
    expect(archive).toContain('years.length === 0');
    expect((JSON.parse(read('src/data/articles.json')) as { archive: { empty: string } }).archive.empty.length)
      .toBeGreaterThan(0);
    expect(globalCss).toContain('@media (forced-colors: active)');
    expect(globalCss).toContain('button { border: 1px solid ButtonText !important; }');
    expect(globalCss).toContain('outline-color: Highlight !important;');
  });

  it('keeps no-JS fallbacks, live motion preferences and error recovery explicit', () => {
    const base = read('src/layouts/BaseLayout.astro');
    const header = read('src/components/Header.astro');
    const smooth = read('src/lib/smooth-scroll.ts');
    const giscus = read('src/components/GiscusComments.astro');
    const gallery = read('src/components/ProjectGallery.astro');

    // 无 JS 时移动端导航直接展开，纯 JS 控件不再假装可点
    expect(base).toContain('<noscript>');
    expect(base).toContain('#site-nav { display: grid !important; }');
    expect(base).toContain('[data-menu-toggle],');
    expect(base).toContain('[data-project-filter-bar],');
    expect(base).toContain('[data-article-filters]');

    // 偏好在会话中改变时 JS 动效要跟随 CSS，而不是等下次刷新
    expect(header).toContain("const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')");
    expect(header).toContain("motionQuery.addEventListener('change', onMotionPreferenceChange)");
    expect(header).toContain("motionQuery.removeEventListener('change', onMotionPreferenceChange)");
    expect(smooth).toContain("const reduceQuery = query('(prefers-reduced-motion: reduce)')");
    expect(smooth).toContain("reduceQuery.addEventListener('change'");
    expect(smooth).toContain('if (reduceQuery.matches) stop();');

    // client.js 成功但没有 iframe 时也要给出错误与重试
    expect(giscus).toContain('window.setTimeout(() => {');
    expect(giscus).toContain("if (!mount.querySelector('iframe.giscus-frame')) showLoadError(host, mount)");
    expect(giscus).toContain('loadTimers.forEach((timer) => window.clearTimeout(timer));');

    // 计数语义放到按钮上，span 只负责视觉数字
    expect(gallery).toContain('aria-label={`${label}，${siteConfig.ui.projectCountAriaTemplate.replace(\'{count}\', String(count))}`}');
    expect(gallery).toContain('class="project-filter__count" aria-hidden="true"');
  });

  it('keeps screenshot buttons and their data aligned when one entry is malformed', () => {
    const screenshots = read('src/components/ProjectScreenshots.astro');

    // 裸的 JSON.parse 一旦抛错会让整个 registerPageInit 中断，整页截图组件全废
    expect(screenshots).toContain('try {');
    expect(screenshots).toContain("JSON.parse(button.dataset.screenshot ?? '')");
    expect(screenshots).not.toMatch(/const screenshots = thumbnailButtons\.map\([^)]*JSON\.parse/);
    // 按钮与数据必须成对收集：只丢数据会让索引错位，点第 3 个缩略图显示第 2 张
    expect(screenshots).toContain('const thumbnailEntries = Array.from(');
    expect(screenshots).toContain('const thumbnailButtons = thumbnailEntries.map((entry) => entry.button);');
    expect(screenshots).toContain('const screenshots = thumbnailEntries.map((entry) => entry.data);');
  });

  it('resets scroll effects and sticky stages when motion preference changes', () => {
    const effects = read('src/lib/scroll-effects.ts');
    const screenshots = read('src/components/ProjectScreenshots.astro');
    const gallery = read('src/components/ProjectScrollGallery.astro');
    const globalCss = read('src/styles/global.css');

    expect(effects).toContain("query.addEventListener('change', onMotionChange)");
    expect(effects).toContain("query.removeEventListener('change', onMotionChange)");
    expect(effects).toContain('node.textContent = value');
    expect(effects).toContain("node.classList.remove('is-reveal-pending')");
    expect(screenshots).toContain("window.matchMedia('(prefers-reduced-motion: reduce)')");
    expect(screenshots).toContain("motionQuery.addEventListener('change', onMotionChange)");
    expect(screenshots).toContain('delete scrollStage.dataset.active');
    expect(gallery).toContain("motionQuery.addEventListener('change', onMotionChange)");
    expect(gallery).toContain('delete root.dataset.active');
    expect(globalCss).toContain('[data-reveal].is-reveal-pending:focus-within');
    expect(globalCss).toMatch(/@media print[\s\S]*?\.project-filter-bar,/);
    expect(globalCss).toMatch(/@media print[\s\S]*?opacity: 1 !important/);
  });

  it('keeps admin validation recoverable and offline upgrades safe', () => {
    const admin = read('src/pages/admin/index.astro');
    const sw = read('public/sw.js');

    expect(admin).toContain('function hideCategoryError()');
    expect(admin).not.toContain('12_000');
    expect(admin).toContain("close.textContent = '关闭'");
    expect(admin).toContain('border-color: Highlight !important');
    expect(sw).toContain("const CRITICAL_SHELL = ['/', '/404.html']");
    expect(sw).toMatch(/install[\s\S]*?missingCritical\.length > 0[\s\S]*?skipWaiting/);

    // /og/ 与 /images/ 路径稳定但内容随构建变化，必须 stale-while-revalidate：
    // 否则部署新版本后回访用户长期拿到旧图（URL 没变，SW 却认为命中即最新）
    expect(sw).toContain("pathname.startsWith('/images/') || pathname.startsWith('/og/')");
    expect(sw).toMatch(/isContentAsset[\s\S]*?event\.waitUntil\([\s\S]*?refresh\(\)/);
    // 回源必须绕过浏览器 HTTP 缓存，否则拿到的还是旧内容
    expect(sw).toContain("fetch(request, { cache: 'reload' })");
    // 缓存 key 用 URL 字符串：Request 作 key 遇到 Vary 头会匹配不上
    expect(sw).toContain('cache.put(url.origin + url.pathname, copy)');
    // /_astro/* 文件名带内容 hash，命中即最新，仍是纯 cache-first
    expect(sw).toMatch(/if \(cached\) return cached;/);

    // 内容型资源缓存未命中时，后台刷新与 respondWith 回源必须共用同一个请求；
    // 各调一次 refresh() 会让首访每张图/OG 图发两遍网络请求并并发写缓存。
    expect(sw).toContain('const refreshPromise = contentAsset ? refresh() : null;');
    expect(sw).toContain('(refreshPromise ?? refresh()).then(() => undefined).catch(() => undefined)');
    expect(sw).toContain('return (refreshPromise ?? refresh()).catch(() => Response.error());');
  });

  it('keeps client-side navigation state from leaking across pages', () => {
    const search = read('src/components/SearchPanel.astro');
    const gallery = read('src/components/ProjectGallery.astro');
    const theme = read('src/components/ThemeToggle.astro');
    const prose = read('src/components/ProseEnhancements.astro');
    const base = read('src/layouts/BaseLayout.astro');
    const lifecycle = read('src/lib/page-lifecycle.ts');

    // replaceState 必须保留原 state：Astro 路由器把 { index, scrollX, scrollY } 存进去，
    // 置成 null 会让 onPopState 直接 return，前进时地址栏变了但 DOM 不换页
    expect(search).toContain("window.history.replaceState(window.history.state ?? {}, '', url)");
    expect(search).not.toContain("window.history.replaceState(null");
    expect(gallery).toContain("window.history.replaceState(window.history.state ?? {}, ''");
    expect(gallery).not.toContain("window.history.replaceState({}, ''");

    // 搜索防抖定时器必须随页面卸载清理，否则会把旧查询写进新页面的 URL
    expect(search).toContain('let disposed = false;');
    expect(search).toContain('window.clearTimeout(timer);');
    expect(search).toContain('window.clearTimeout(warmUpTimer);');
    expect(search).toContain('if (disposed) return;');

    // ThemeToggle 内联脚本不能靠 previousElementSibling：播报节点排在按钮之后，
    // 取到的是没有 data-aria-* 的 span，setAttribute 会写入字符串 "undefined"
    expect(theme).toContain("document.querySelector('[data-theme-toggle]')");
    expect(theme).not.toMatch(/const toggle = document\.currentScript\?\.previousElementSibling/);

    // swapRootAttributes 会先删掉 <html> 的全部属性，主题必须在快照前写回
    expect(base).toContain("document.addEventListener('astro:after-swap', apply)");

    // 定时器统一登记并在 cleanup 里清空：残留定时器会写已卸载的 DOM 与旧地址
    expect(prose).toContain('const timers = new Set<number>();');
    expect(prose).toContain('timers.forEach((id) => window.clearTimeout(id));');

    // 生命周期去重要看 DOM 身份，不能只看代际计数：
    // page-load 与 before-swap 不保证一一对应，快速连续导航会整页跳过初始化
    expect(lifecycle).toContain('if (lastBody === body && lastGeneration === generation) return;');

    // 搜索高亮状态必须绑定目标路径，否则点过「页面」类结果后进任何文章都会被误高亮
    expect(search).toContain('href');
    expect(prose).toContain('parsed.href === window.location.pathname');
  });

  it('restores scroll position and focus after client-side navigation', () => {
    const layout = read('src/layouts/BaseLayout.astro');

    // Astro 的路由器在恢复滚动前会先 scrollTo(0,0)，触发 scrollend，
    // 而它的 onScrollEnd 又把当时的滚动位置写回 history.state，
    // 于是「要恢复的位置」被自己覆盖。站点自己按 pathname 记录位置。
    expect(layout).toContain("const SCROLL_KEY = 'site-scroll-positions'");
    expect(layout).toContain("window.addEventListener('popstate'");
    expect(layout).toMatch(/astro:after-swap[\s\S]{0,400}?restoreScroll\(\)/);

    // 导航后焦点掉回 body：键盘用户按 Tab 会从页头重新开始，位置全丢。
    // 移到新页面的主标题，读屏会顺带读出标题。
    expect(layout).toMatch(/astro:after-swap[\s\S]{0,600}?main h1, main h2/);
    expect(layout).toContain("heading.focus({ preventScroll: true })");

    // 这些监听器必须跨导航存活：
    // 放进 registerPageInit 的话，cleanup 会在 before-swap 时移除它们，
    // 导航之后反而收不到事件。after-swap 的注册处不应落在 registerPageInit 块内。
    // 用「与 registerPageInit 同缩进的闭合括号」定位块尾，避免匹配到嵌套的 })。
    const lines = layout.split('\n');
    const startLine = lines.findIndex((line) => line.includes('registerPageInit(() => {'));
    const indent = lines[startLine]!.search(/\S/);
    const endLine = lines.findIndex((line, index) =>
      index > startLine && line.search(/\S/) === indent && line.trim() === '});');
    // body 脚本里的两处（滚动恢复与焦点移动）必须在 registerPageInit 块之外
    const afterSwapLines = lines
      .map((line, index) => (line.includes("document.addEventListener('astro:after-swap'") ? index : -1))
      .filter((index) => index > startLine);
    expect(afterSwapLines.length).toBeGreaterThanOrEqual(2);
    for (const line of afterSwapLines) {
      expect(line).toBeGreaterThan(endLine);
    }
  });

  it('keeps bookmark state consistent across tabs and concurrent writes', () => {
    const card = read('src/components/ContentCard.astro');
    const bookmarks = read('src/pages/bookmarks.astro');
    const store = read('src/lib/bookmarks.ts');

    // 两条写入路径都走共享模块，不在组件里各自 read-modify-write
    expect(card).toContain("import { BOOKMARK_KEY, readBookmarks, toggleBookmark } from '../lib/bookmarks';");
    expect(bookmarks).toContain("import { BOOKMARK_KEY, readBookmarks, toggleBookmark } from '../lib/bookmarks';");
    expect(card).toMatch(/const onClick = async \(\) => \{[\s\S]{0,200}?await toggleBookmark\(/);
    expect(bookmarks).toMatch(/addEventListener\('click', async \(\) => \{[\s\S]{0,200}?await toggleBookmark\(/);

    // 每条收藏独立 key：从根上消除并发覆写；聚合视图变更后重建
    expect(store).toContain("const ENTRY_PREFIX = 'site-bookmark:'");
    expect(store).toContain('localStorage.setItem(entryKey(entry.href)');
    expect(store).toContain('localStorage.removeItem(entryKey(entry.href))');
    expect(store).toContain('if (localStorage.getItem(BOOKMARK_KEY) === next) return;');
    // 跨标签页收到独立键变化后重建聚合，避免两个标签页各自扫描的快照互相覆盖
    expect(store).toContain("event.key?.startsWith(ENTRY_PREFIX)");

    // 其它标签页收藏后同步按钮状态，否则用户看到的是过期收藏态
    expect(card).toContain("window.addEventListener('storage', onStorage)");
    expect(card).toContain("window.removeEventListener('storage', onStorage)");
    expect(card).toContain("if (event.key !== BOOKMARK_KEY) return;");
    expect(bookmarks).toContain("window.addEventListener('storage', onStorage)");
    expect(bookmarks).toContain('event.key !== BOOKMARK_KEY');
  });

  it('shares one freshness rule between article resume and card progress', () => {
    const card = read('src/components/ContentCard.astro');
    const reading = read('src/components/ReadingProgress.astro');
    const helper = read('src/lib/reading-positions.ts');
    const importLine = "from '../lib/reading-positions'";

    // 两个消费方必须共用同一份键、TTL 与新鲜度判定；卡片只看 ratio 时，
    // 已被文章页判为过期的位置仍会在列表里显示「已读 80%」。
    expect(card).toContain(importLine);
    expect(reading).toContain(importLine);
    expect(card).toContain('readReadingPositions()');
    expect(reading).toContain('readReadingPositions()');
    expect(card).toContain('isFreshReadingPosition');
    expect(reading).toContain('isFreshReadingPosition');
    expect(card).not.toContain("JSON.parse(localStorage.getItem('site-reading-positions')");
    expect(reading).not.toContain("JSON.parse(localStorage.getItem('site-reading-positions')");
    expect(helper).toContain('READING_POSITIONS_TTL = 30 * 24 * 60 * 60 * 1000');
  });

  it('restores focus after bookmark list re-render (cross-tab and self-delete)', () => {
    const bookmarks = read('src/pages/bookmarks.astro');
    // replaceChildren 会销毁当前聚焦的移除按钮；跨标签 storage 同步时若不在渲染前记下它，
    // 焦点会掉回 body，键盘用户丢失位置。
    expect(bookmarks).toMatch(/const active = document\.activeElement;[\s\S]{0,160}?focusedHref/);
    // 渲染后：该按钮仍存在（别的卡片被删）就还原到原位；自己被删了则交给下一张卡片或空态
    expect(bookmarks).toMatch(/find\(\(button\) => button\.dataset\.bookmarkRemove === focusedHref\)/);
    expect(bookmarks).toContain("grid.querySelector<HTMLAnchorElement>('.card-link')");
    expect(bookmarks).toContain('empty?.focus({ preventScroll: true })');
  });

  it('keeps dangerous protocols and untrusted markup out of the DOM', () => {
    const prose = read('src/components/ProseEnhancements.astro');
    const search = read('src/components/SearchPanel.astro');
    const sitePath = read('src/lib/site-path.ts');

    // 站内路径约束必须挡住协议相对 URL（//evil.com）与反斜杠写法
    expect(sitePath).toContain('/^\\/(?![/\\\\])/');
    expect(read('src/lib/site-schema.ts')).not.toContain("z.string().startsWith('/')");
    expect(read('src/lib/project-schema.ts')).not.toContain("z.string().startsWith('/')");
    expect(read('src/content.config.ts')).toContain('cover: omitEmpty(sitePath().optional())');

    // 外链加固不能只处理 http(s)：危险协议必须主动清除
    expect(prose).toContain('DANGEROUS_PROTOCOL');
    expect(prose).toMatch(/DANGEROUS_PROTOCOL\.test\(url\.protocol\)[\s\S]*?anchor\.removeAttribute\('href'\)/);

    // Pagefind 摘要不能直接 innerHTML：只放行 <mark>，其余降级为文本
    expect(search).not.toContain('excerpt.innerHTML = item.excerpt');
    expect(search).toContain('renderExcerpt(excerpt, item.excerpt)');
    expect(search).toContain("tag === 'mark'");
  });

  it('keeps focus inside dialogs that have too few controls to trap it', () => {
    const shortcuts = read('src/components/KeyboardShortcuts.astro');

    // 帮助面板内只有一个可聚焦元素（关闭按钮）：
    // 原生 dialog 的焦点循环在这种情况下会把焦点放到 body，键盘用户直接丢失位置。
    expect(shortcuts).toContain("dialog.querySelector<HTMLElement>('[data-shortcuts-close]')?.focus({ preventScroll: true })");
    // 用 focusout 同步拦截：focusin 是异步的，焦点已落到 body 才补救，中间那帧用户看到的就是焦点丢失
    expect(shortcuts).toContain("dialog.addEventListener('focusout', onFocusOut)");
    expect(shortcuts).toContain("dialog.removeEventListener('focusout', onFocusOut)");
    expect(shortcuts).not.toContain('onFocusIn');
  });

  it('keeps meta descriptions within the length search results can show', () => {
    const layout = read('src/layouts/BaseLayout.astro');

    // meta description 只用于搜索结果摘要，超过 ~200 字符会被截断；
    // 正文展示的完整描述不受影响。
    expect(layout).toContain('const META_DESCRIPTION_MAX = 200;');
    expect(layout).toContain('const metaDescription =');
    expect(layout).toContain('<meta name="description" content={metaDescription} />');
    expect(layout).toContain('<meta property="og:description" content={metaDescription} />');
    expect(layout).toContain('<meta name="twitter:description" content={metaDescription} />');
  });

  it('keeps an article outline reachable on narrow screens', () => {
    const layout = read('src/layouts/ArticleLayout.astro');
    const toc = read('src/components/TableOfContents.astro');

    // 窄屏下 .toc 被整体隐藏（侧栏与悬浮轨都不可用），
    // 内嵌目录就成了唯一章节入口，不能再按标题数量把它一起隐藏掉。
    expect(toc).toMatch(/@media \(max-width: 1024px\), \(pointer: coarse\)[\s\S]*?\.toc \{ display: none; \}/);
    expect(layout).not.toContain('INLINE_TOC_MIN');
    expect(layout).toContain('const showInlineToc = inlineTocItems.length >= 2;');

    // 内嵌目录在触屏上要有足够的点击高度
    expect(layout).toMatch(/@media \(pointer: coarse\)[\s\S]*?\.inline-toc li a[\s\S]*?min-height: 44px/);
  });

  it('keeps focus rings visible and live regions narrowly scoped', () => {
    const gallery = read('src/components/ProjectGallery.astro');
    const toc = read('src/components/TableOfContents.astro');
    const comments = read('src/components/GiscusComments.astro');
    const theme = read('src/components/ThemeToggle.astro');
    const chrome = read('src/data/chrome.json');
    const schema = read('src/lib/site-schema.ts');
    const cms = read('public/admin/config.yml');

    // overflow-x:auto 会把纵向 visible 计算成 auto，必须显式留出 outline 空间
    expect(gallery).toContain('padding: 6px 0;');
    // 触屏没有可靠 hover，复制按钮不能只在 li:hover 下显形
    expect(toc).toMatch(/@media \(hover: hover\)[\s\S]*?\.toc--aside li:hover \.toc-anchor-copy/);
    expect(toc).toMatch(/@media \(pointer: coarse\)[\s\S]*?\.toc-anchor-copy/);
    // 评论区只在加载提示上播报，错误由 role=alert 独占，避免整棵子树重复播报
    expect(comments).not.toContain('aria-live="polite"');
    expect(comments).toContain('data-giscus-status role="status"');
    // 命令面板/快捷键切换主题时焦点已归还，必须由独立播报节点确认结果
    expect(theme).toContain('data-theme-announcer role="status" aria-live="polite" aria-atomic="true"');
    expect(theme).toContain("statusTemplate.replace('{theme}'");
    expect(theme).toContain('if (persist) {');
    expect(chrome).toContain('"statusTemplate": "已切换到{theme}模式"');
    expect(schema).toContain("statusTemplate: template('{theme}')");
    expect(cms).toContain('{ name: statusTemplate');
  });

  it('keeps every responsive breakpoint on the shared 480/640/768/1024 scale', () => {
    const allowed = new Set([480, 640, 768, 1024]);
    const breakpoints = readStyleSources('src').flatMap((file) =>
      [...read(file).matchAll(/@media \(max-width: (\d+)px\)/g)].map((match) => ({
        file,
        value: Number(match[1]),
      })),
    );

    expect(breakpoints.length).toBeGreaterThan(0);
    for (const { file, value } of breakpoints) {
      expect(allowed.has(value), `${file} 使用了未统一的断点 ${value}px`).toBe(true);
    }
  });
});
