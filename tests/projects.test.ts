import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { extname } from 'node:path';

import { describe, expect, it } from 'vitest';
import { parse as parseYaml } from 'yaml';

import {
  getProjectPublishingIssues,
  isPublishableProject,
  projectSchema,
} from '../src/lib/project-schema';
import { isDraftFlag } from '../src/lib/publishing-rules';
import { siteConfig } from '../src/config/site';
import {
  getProjectCategoryStats,
  getProjectCategoryUrl,
  getProjectStatusStats,
  getProjectTechStats,
  parseProjectCategory,
  projectCategories,
} from '../src/lib/projects';
import {
  getArticleProjectErrorMessage,
  getCategoryErrorMessage,
  getRemovedCategoriesInUse,
  normalizeCategories,
} from '../src/lib/project-category-guard';
import { readProjectFrontmatter } from './_helpers/frontmatter';

const baseProject = {
  title: '示例网站',
  description: '解决一个明确问题。',
  publishedAt: '2026-07-14',
  status: 'completed' as const,
  category: '个人品牌' as const,
  tech: ['TypeScript'],
  draft: false,
};

const screenshot = {
  src: '/images/projects/example/home.png',
  alt: '示例网站首页',
  title: '网站首页',
  caption: '展示网站的主要入口。',
  viewport: 'desktop' as const,
  width: 1440,
  height: 900,
};

function createScreenshots(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    ...screenshot,
    src: `/images/projects/example/screen-${index + 1}.png`,
  }));
}

function readOptional(path: string): string {
  return existsSync(path) ? readFileSync(path, 'utf8') : '';
}

// 五段式测试框架：
// 1. 用户要完成什么：公开项目满足发布红线、分类目录覆盖全部配置分类。
// 2. 页面要怎么走：分类从 URL 解析与回写、卡片筛选隐藏、描述可读不截断。
// 3. 空和失败怎么处理：CMS 空值/布尔别名/截图边界/非法链接/空仓库列表均被归一或拒绝。
// 4. 界面为什么这样排版：筛选按钮 44px、图片 16:10 不裁切、仓库全景语义、无旧分类网格。
// 5. 最后代码怎么落地：CMS 选项/正则/模板占位符与 schema 契约逐项对齐。

describe('project publishing rules', () => {
  describe('1. 用户要完成什么：项目与分类目录可发布', () => {
    it('keeps a project without a cover and repository out of publication', () => {
      const project = projectSchema.parse({
        ...baseProject,
        screenshots: createScreenshots(4),
      });

      expect(isPublishableProject(project)).toBe(false);
      expect(getProjectPublishingIssues(project).map((issue) => issue.path)).toEqual([
        'cover',
        'repoUrl',
      ]);
    });

    it('allows an incomplete project only while it remains a draft', () => {
      const draft = projectSchema.parse({ ...baseProject, draft: true });

      expect(getProjectPublishingIssues(draft)).toEqual([]);
      expect(isPublishableProject(draft)).toBe(false);
    });

    it('does not crash on a non-string category from raw frontmatter', () => {
      // OG 脚本读取的是未过 schema 的原始 frontmatter：数值/布尔分类不该中断整站构建
      for (const category of [123, true, { name: 'Web' }]) {
        expect(() => getProjectPublishingIssues(
          { category: category as never, cover: '/og/root.png', repoUrl: 'https://github.com/a/b' },
          { categories: ['Web'] },
        )).not.toThrow();
      }
    });

    it('accepts a public project with a local cover and GitHub repository', () => {
      const project = projectSchema.parse({
        ...baseProject,
        cover: '/images/projects/example.png',
        repoUrl: 'https://github.com/vo520/example',
        screenshots: createScreenshots(4),
      });
      expect(isPublishableProject(project)).toBe(true);
    });

    it('publishes a project without screenshots when a generated cover is present', () => {
      const publicProject = {
        ...baseProject,
        cover: '/images/projects/example.png',
        repoUrl: 'https://github.com/vo520/example',
      };

      expect(isPublishableProject(projectSchema.parse(publicProject))).toBe(true);
      expect(isPublishableProject(projectSchema.parse({ ...publicProject, draft: true }))).toBe(false);
    });

    it('requires a source URL for public projects and forbids one for private projects', () => {
      const project = {
        ...baseProject,
        cover: '/images/projects/example.png',
      };

      const missingSource = projectSchema.parse({ ...project, sourceVisibility: 'public' });
      expect(getProjectPublishingIssues(missingSource).map((issue) => issue.path)).toEqual(['repoUrl']);

      const leakedSource = projectSchema.parse({
        ...project,
        sourceVisibility: 'private',
        repoUrl: 'https://gitee.com/vo520/example',
      });
      expect(getProjectPublishingIssues(leakedSource).map((issue) => issue.path)).toEqual(['repoUrl']);

      const privateProject = projectSchema.parse({ ...project, sourceVisibility: 'private' });
      expect(getProjectPublishingIssues(privateProject)).toEqual([]);
      expect(isPublishableProject(privateProject)).toBe(true);
    });

    it('keeps every published project on a real Gitee or GitHub source', () => {
      const slugs = readdirSync('src/content/projects', { withFileTypes: true })
        .filter((entry) => entry.isFile() && ['.md', '.mdx'].includes(extname(entry.name)))
        .map((entry) => entry.name.replace(/\.mdx?$/, ''));

      expect(slugs.length).toBeGreaterThan(0);
      for (const slug of slugs) {
        const project = projectSchema.parse(readProjectFrontmatter(slug));
        // 草稿和违反发布红线的项目不会进入构建产物，只校验实际会发布的项目
        if (!isPublishableProject(project, { categories: projectCategories })) continue;

        if (project.sourceVisibility === 'public') {
          expect(project.repoUrl, slug).toMatch(/^https:\/\/(?:github|gitee)\.com\//);
        } else {
          expect(project.repoUrl, slug).toBeUndefined();
        }
        expect(existsSync(`public${project.cover}`), slug).toBe(true);
      }
    });

    it('reads the category list from projects.json so the backend owns it', () => {
      expect(projectCategories).toEqual(normalizeCategories(siteConfig.projectsPage.categories));
      expect(projectCategories.length).toBeGreaterThan(0);
      expect(projectCategories).toContain('个人品牌');
      // 清单是筛选条顺序的唯一来源，重复项会让前端渲染两个同名按钮
      expect(new Set(projectCategories).size).toBe(projectCategories.length);
    });

    it('cleans blank and duplicate categories coming from the backend list', () => {
      // 后台 list 控件允许空行、首尾空格与重复项，不能原样带进筛选条
      expect(normalizeCategories([' 个人品牌 ', '', '电商平台', '个人品牌'])).toEqual([
        '个人品牌',
        '电商平台',
      ]);
      // 去重口径须与分类页的 toTagSlug 一致：否则筛选条出现 Web/web 两个按钮，
      // 分类页却合并成一个，两处数量对不上。保留首次出现的写法作为显示名。
      expect(normalizeCategories([' Web ', 'web', 'ＡＢＣ', 'abc', ''])).toEqual(['Web', 'ＡＢＣ']);
    });

    it('blocks an unknown category on save and lists the configured ones', () => {
      const message = getCategoryErrorMessage(['个人品牌', '电商平台'], '个人牌品');

      // 后台保存时拦截：提示原文要带上填错的值与可选分类，方便原地改正
      expect(message).toContain('个人牌品');
      expect(message).toContain('个人品牌、电商平台');
      expect(getCategoryErrorMessage(['个人品牌'], ' 个人品牌 ')).toBeNull();
      // 与前台同口径：大小写/全半角差异不该被误判为未知分类
      expect(getCategoryErrorMessage(['Web'], ' web ')).toBeNull();
      expect(getCategoryErrorMessage(['ＡＢＣ'], 'abc')).toBeNull();
      expect(getCategoryErrorMessage(['个人品牌'], '')).toBeNull();
      // 清单被清空视为未配置，与构建期闸门一致，不拦保存
      expect(getCategoryErrorMessage([], '任意分类')).toBeNull();
    });

    it('blocks an article from pointing at a project that does not exist', () => {
      const slugs = ['robot-forum-miniapp', 'field-notes'];

      // 填了不存在的项目：当场拦下，避免文章静默落回「独立文章」组
      expect(getArticleProjectErrorMessage(slugs, 'nonexistent-project')).toContain('nonexistent-project');
      // 与前台一致的口径：大小写与多余空格不该导致误判
      expect(getArticleProjectErrorMessage(slugs, ' Robot Forum / Miniapp ')).toBeNull();
      expect(getArticleProjectErrorMessage(slugs, 'robot-forum-miniapp')).toBeNull();
      // 留空表示独立笔记，合法
      expect(getArticleProjectErrorMessage(slugs, '')).toBeNull();
      expect(getArticleProjectErrorMessage(slugs, '   ')).toBeNull();
      // 项目清单拉不到时不拦，交给构建期闸门兜底
      expect(getArticleProjectErrorMessage(null, 'nonexistent-project')).toBeNull();
    });

    it('blocks removing or renaming a category that projects still use', () => {      const projects = [
        { id: 'alpha', category: '个人品牌' },
        { id: 'beta', category: ' 电商平台 ' },
        { id: 'gamma', category: '社区服务' },
      ];

      // 删除在用分类：拦下并指出还在用的项目
      expect(
        getRemovedCategoriesInUse(
          ['个人品牌', '电商平台', '社区服务'],
          ['电商平台', '社区服务'],
          projects,
        ),
      ).toEqual([{ category: '个人品牌', projects: ['alpha'] }]);

      // 改名 = 旧名被删 + 新名新增，仍按旧名有项目在用来拦
      expect(getRemovedCategoriesInUse(['个人品牌'], ['个人品牌站'], projects)).toEqual([
        { category: '个人品牌', projects: ['alpha'] },
      ]);

      // 项目里的分类带首尾空格也要算命中，与构建期口径一致
      expect(getRemovedCategoriesInUse(['电商平台'], ['社区服务'], projects)).toEqual([
        { category: '电商平台', projects: ['beta'] },
      ]);

      // 仅改大小写/全半角不算改名：分类页 slug 不变，不该误拦保存
      expect(
        getRemovedCategoriesInUse(['Web'], ['web'], [{ id: 'delta', category: 'Web' }]),
      ).toEqual([]);

      // 删掉没人用的分类、只新增分类都放行
      expect(
        getRemovedCategoriesInUse(['个人品牌', '旧分类'], ['个人品牌', '新分类'], projects),
      ).toEqual([]);

      // 清空整份清单是既有约定（视为未配置），交给构建期兜底
      expect(getRemovedCategoriesInUse(['个人品牌'], [], projects)).toEqual([]);
    });

    it('treats a cleared category list as unconfigured instead of hiding every project', () => {
      const project = projectSchema.parse({
        ...baseProject,
        cover: '/images/projects/example.png',
        repoUrl: 'https://github.com/vo520/example',
      });

      // 后台误清空清单时，宁可保留项目与「全部」筛选，也不要让整站项目消失
      expect(isPublishableProject(project, { categories: [] })).toBe(true);
    });

    it('skips a project whose category is no longer in the list instead of failing the build', () => {
      const project = projectSchema.parse({
        ...baseProject,
        cover: '/images/projects/example.png',
        repoUrl: 'https://github.com/vo520/example',
        category: '已下线的分类',
      });

      expect(
        getProjectPublishingIssues(project, { categories: projectCategories }).map((issue) => issue.path),
      ).toEqual(['category']);
      expect(isPublishableProject(project, { categories: projectCategories })).toBe(false);
      // 不传清单（OG 生成等纯内容路径）时保持旧行为，不因分类校验多跳过项目
      expect(isPublishableProject(project)).toBe(true);
    });

    it('ignores whitespace around a category on both the save and build paths', () => {
      // 后台保存校验会先 trim 再比对清单；构建期（含 OG 脚本读取的原始 frontmatter）
      // 必须同样处理，否则「保存能通过、构建却按未知分类跳过项目」
      const project = projectSchema.parse({
        ...baseProject,
        category: ' 个人品牌 ',
        cover: '/images/projects/example.png',
        repoUrl: 'https://github.com/vo520/example',
      });

      expect(project.category).toBe('个人品牌');
      expect(isPublishableProject(project, { categories: projectCategories })).toBe(true);
      expect(
        isPublishableProject(
          {
            ...baseProject,
            category: ' 个人品牌 ',
            cover: '/images/projects/example.png',
            repoUrl: 'https://github.com/vo520/example',
          },
          { categories: projectCategories },
        ),
      ).toBe(true);
    });

    it('introduces the directory as real Gitee and GitHub projects', () => {
      const projectsPage = readFileSync('src/pages/projects/index.astro', 'utf8');

      expect(projectsPage).toContain('siteConfig.projectsPage');
      expect(siteConfig.projectsPage.heading).toContain('Gitee');
      expect(siteConfig.projectsPage.heading).toContain('GitHub');
      expect(siteConfig.projectsPage.intro).toContain('每张卡片对应一个真实仓库');
    });

    it('returns every configured category with a public project count', () => {
      const stats = getProjectCategoryStats([
        { data: { category: '个人品牌' } },
        { data: { category: '个人品牌' } },
      ]);

      // 顺序跟随后台维护的清单，未出现的分类也要返回 0，筛选条才能保持稳定顺序
      expect(stats.map(({ category }) => category)).toEqual([...projectCategories]);
      expect(stats.filter(({ count }) => count > 0)).toEqual([{ category: '个人品牌', count: 2 }]);
    });

    it('counts categories by slug so whitespace and case variants share one bucket', () => {
      // 清单里写「个人品牌」、项目里写「 个人品牌 」时属于同一分类：
      // 不归并的话筛选条显示 1 个分类、点进去却看到 2 个项目，两处数字对不上。
      const stats = getProjectCategoryStats([
        { data: { category: '个人品牌' } },
        { data: { category: ' 个人品牌 ' } },
      ]);

      expect(stats.filter(({ count }) => count > 0)).toEqual([{ category: '个人品牌', count: 2 }]);
    });

    it('groups tech by slug so case and spacing variants share one filter', () => {
      const stats = getProjectTechStats([
        { data: { tech: ['Vue 3', 'FastAPI', 'vue3'] } },
        { data: { tech: ['Vue', 'fastapi'] } },
        { data: { tech: [] } },
      ]);

      // 同为 2 次时按显示名排序：FastAPI 在 Vue 3 前；Vue 3 与 vue3 合并计数
      // 与 toTagSlug 既有口径一致：大小写合并，但 Vue 3（vue-3）与 vue3 仍是不同 slug，
      // 技术栈图谱页也按同一规则拆分，避免两页口径漂移
      expect(stats).toEqual([
        { slug: 'fastapi', label: 'FastAPI', count: 2 },
        { slug: 'vue', label: 'Vue', count: 1 },
        { slug: 'vue-3', label: 'Vue 3', count: 1 },
        { slug: 'vue3', label: 'vue3', count: 1 },
      ]);
    });

    it('counts a tech once per project even when it repeats with different spacing', () => {
      // 同一项目里 'Vue 3' 与 'Vue  3'（双空格）归一后都是 vue-3：
      // 筛选条若计成 2 个，与技术栈图谱页的按项目去重口径就对不上了
      const stats = getProjectTechStats([
        { data: { tech: ['Vue 3', 'Vue  3', 'FastAPI'] } },
        { data: { tech: ['Vue 3'] } },
      ]);

      expect(stats).toEqual([
        { slug: 'vue-3', label: 'Vue 3', count: 2 },
        { slug: 'fastapi', label: 'FastAPI', count: 1 },
      ]);
    });

    it('keeps all three status buckets even when a status has no project', () => {
      expect(getProjectStatusStats([
        { data: { status: 'active' } },
        { data: { status: 'active' } },
      ])).toEqual([
        { status: 'active', count: 2 },
        { status: 'completed', count: 0 },
        { status: 'archived', count: 0 },
      ]);
    });

  });

  describe('2. 页面要怎么走：筛选、URL 与卡片路径', () => {
    it('restores only a configured category from the query string', () => {
      expect(parseProjectCategory('社区服务')).toBe('社区服务');
      expect(parseProjectCategory('不存在的分类')).toBe('全部');
      expect(parseProjectCategory(null)).toBe('全部');
    });

    it('sets a configured category while preserving other URL parts', () => {
      expect(getProjectCategoryUrl(
        'https://example.com/projects/?sort=recent#gallery',
        '社区服务',
      )).toBe(
        'https://example.com/projects/?sort=recent&category=%E7%A4%BE%E5%8C%BA%E6%9C%8D%E5%8A%A1#gallery',
      );
    });

    it('removes only the category parameter for the all filter', () => {
      expect(getProjectCategoryUrl(
        'https://example.com/projects/?category=%E7%94%B5%E5%95%86%E5%B9%B3%E5%8F%B0&sort=recent',
        '全部',
      )).toBe('https://example.com/projects/?sort=recent');
    });

    it('keeps filtered project cards visually hidden despite their flex layout', () => {
      const card = readFileSync('src/components/ProjectCard.astro', 'utf8');

      expect(card).toMatch(/\.project-card\[hidden\] \{[^}]*display: none;/);
    });

    it('loads the first row of project covers eagerly to avoid delaying LCP', () => {
      const card = readFileSync('src/components/ProjectCard.astro', 'utf8');
      const gallery = readFileSync('src/components/ProjectGallery.astro', 'utf8');

      // 首屏封面用 lazy 会推迟 LCP：浏览器要等布局算完才发请求
      expect(card).toContain("loading={priority ? 'eager' : 'lazy'}");
      expect(card).toContain("fetchpriority={priority ? 'high' : 'auto'}");
      expect(card).toContain('priority?: boolean | undefined;');
      // 桌面是两列网格，首行两张都在视口内，两张都要 eager
      expect(gallery).toContain('priority={index < 2}');
    });

    it('keeps product descriptions readable instead of truncating them to one line', () => {
      const card = readFileSync('src/components/ProjectCard.astro', 'utf8');
      const descriptionRule = card.match(/\.project-card__description\s*\{([^}]*)\}/)?.[1] ?? '';

      expect.soft(card).toContain('class="project-card__description"');
      expect.soft(descriptionRule).not.toContain('white-space: nowrap');
      expect.soft(descriptionRule).not.toContain('text-overflow: ellipsis');
    });

  });

  describe('3. 空和失败怎么处理：CMS 空值与非法输入兜底', () => {
    it('treats the empty values the CMS writes as not provided', () => {
      // 后台把未填写的可选项写成空数组、空字符串或 null，不应让整站构建失败
      const project = projectSchema.parse({
        ...baseProject,
        cover: '/images/projects/example.png',
        repoUrl: 'https://github.com/vo520/example',
        tech: '',
        sourceVisibility: '',
        repositories: [],
        demoUrl: '',
        repoLabel: '',
      });

      expect(project.tech).toEqual([]);
      expect(project.sourceVisibility).toBe('public');
      expect(project.repositories).toBeUndefined();
      expect(project.demoUrl).toBeUndefined();
      expect(project.repoLabel).toBeUndefined();
      expect(isPublishableProject(project)).toBe(true);
    });

    it('drops blank list entries the CMS may save', () => {
      // 后台 list 控件加了一行却没填内容时会留下 ""，剔除后不应让整站构建失败
      const project = projectSchema.parse({
        ...baseProject,
        cover: '/images/projects/example.png',
        repoUrl: 'https://github.com/vo520/example',
        tech: ['TypeScript', '', '  '],
        integrations: ['', ' '],
        modules: [{ name: '预约', description: '在线预约登记。', features: ['', '预约下单'] }],
        repositories: [{
          name: 'example-web',
          role: 'frontend',
          description: '网站前台。',
          tech: ['', 'Vue 3'],
          url: 'https://github.com/vo520/example-web',
        }],
      });

      expect(project.tech).toEqual(['TypeScript']);
      expect(project.integrations).toBeUndefined();
      expect(project.modules?.[0]?.features).toEqual(['预约下单']);
      expect(project.repositories?.[0]?.tech).toEqual(['Vue 3']);
    });

    it('keeps building when a nested list only contains blank rows', () => {
      // 模块功能、仓库技术栈整列留空时，剔除空白项后允许为空数组，而不是让整站构建失败
      const project = projectSchema.parse({
        ...baseProject,
        cover: '/images/projects/example.png',
        repoUrl: 'https://github.com/vo520/example',
        modules: [{ name: '预约', description: '在线预约登记。', features: ['', '  '] }],
        repositories: [{
          name: 'example-web',
          role: 'frontend',
          description: '网站前台。',
          tech: ['', ' '],
          url: 'https://github.com/vo520/example-web',
        }],
      });

      expect(project.modules?.[0]?.features).toEqual([]);
      expect(project.repositories?.[0]?.tech).toEqual([]);
      expect(isPublishableProject(project)).toBe(true);
    });

    it('reads draft and featured flags written as YAML booleans', () => {
      // 手写 YAML 常见 draft: True / draft: 'true'，需要归一成布尔值
      const project = projectSchema.parse({
        ...baseProject,
        cover: '/images/projects/example.png',
        repoUrl: 'https://github.com/vo520/example',
        draft: 'True',
        featured: 'false',
      });

      expect(project.draft).toBe(true);
      expect(project.featured).toBe(false);
      expect(isPublishableProject(project)).toBe(false);
      expect(isDraftFlag(project.draft)).toBe(true);
    });

    it('accepts one to six screenshots', () => {
      const publicProject = {
        ...baseProject,
        cover: '/images/projects/example.png',
        repoUrl: 'https://github.com/vo520/example',
      };

      expect(projectSchema.safeParse({
        ...publicProject,
        screenshots: createScreenshots(1),
      }).success).toBe(true);
      expect(projectSchema.safeParse({
        ...publicProject,
        screenshots: createScreenshots(6),
      }).success).toBe(true);
    });

    it('rejects more than six screenshots', () => {
      const publicProject = {
        ...baseProject,
        cover: '/images/projects/example.png',
        repoUrl: 'https://github.com/vo520/example',
      };

      expect(projectSchema.safeParse({
        ...publicProject,
        screenshots: createScreenshots(7),
      }).success).toBe(false);
    });

    it('后台上传配置不会阻塞已有项目保存', () => {
      const config = parseYaml(readFileSync('public/admin/config.yml', 'utf8')) as {
        collections?: Array<{ folder?: string; fields?: Array<Record<string, unknown>> }>;
      };
      const projects = config.collections?.find((collection) => collection.folder === 'src/content/projects');
      const screenshots = projects?.fields?.find((field) => field.name === 'screenshots');

      expect(screenshots, '未找到项目截图字段').toBeDefined();
      // 已有项目大多没有截图；后台若要求最少 4 张，打开这些项目就会报校验错误，任何修改都存不下来
      expect(screenshots!.min ?? 0).toBe(0);
      expect(screenshots!.max).toBe(6);
    });

    it('rejects malformed screenshot metadata', () => {
      const screenshots = Array.from({ length: 4 }, () => screenshot);
      const publicProject = {
        ...baseProject,
        cover: '/images/projects/example.png',
        repoUrl: 'https://github.com/vo520/example',
        screenshots: createScreenshots(4),
      };

      expect(projectSchema.safeParse({
        ...publicProject,
        screenshots: [{ ...screenshot, viewport: 'tablet' }, ...screenshots.slice(1)],
      }).success).toBe(false);
      expect(projectSchema.safeParse({
        ...publicProject,
        screenshots: [{ ...screenshot, width: 0 }, ...screenshots.slice(1)],
      }).success).toBe(false);
    });

    it('accepts repository nodes only when every URL is GitHub or Gitee HTTPS', () => {
      const validRepository = {
        name: 'example-web',
        role: 'frontend',
        description: '网站前台。',
        tech: ['Vue 3'],
        url: 'https://github.com/vo520/example-web',
      };

      expect(projectSchema.safeParse({
        ...baseProject,
        cover: '/images/projects/example.png',
        repoUrl: 'https://github.com/vo520/example',
        screenshots: createScreenshots(4),
        repositories: [validRepository],
      }).success).toBe(true);
      expect(projectSchema.safeParse({
        ...baseProject,
        cover: '/images/projects/example.png',
        repoUrl: 'https://github.com/vo520/example',
        screenshots: createScreenshots(4),
        repositories: [{ ...validRepository, url: 'https://gitee.com/vo520/example-web' }],
      }).success).toBe(true);
      expect(projectSchema.safeParse({
        ...baseProject,
        cover: '/images/projects/example.png',
        repoUrl: 'https://github.com/vo520/example',
        screenshots: createScreenshots(4),
        repositories: [{ ...validRepository, url: 'http://github.com/vo520/example-web' }],
      }).success).toBe(false);
      expect(projectSchema.safeParse({
        ...baseProject,
        cover: '/images/projects/example.png',
        repoUrl: 'https://github.com/vo520/example',
        screenshots: createScreenshots(4),
        repositories: [{ ...validRepository, url: 'https://example.com/example-web' }],
      }).success).toBe(false);
    });

    it('drops non-HTTPS demo and repository links instead of failing the build', () => {
      const publicProject = {
        ...baseProject,
        cover: '/images/projects/example.png',
        repoUrl: 'https://github.com/vo520/example',
      };

      // 后台 pattern 只做前缀匹配：`https://` 这类值能保存但无法通过 z.url()，必须归一为「未提供」
      expect(projectSchema.parse(publicProject).demoUrl).toBeUndefined();
      expect(projectSchema.parse({ ...publicProject, demoUrl: 'https://' }).demoUrl).toBeUndefined();
      expect(projectSchema.parse({ ...publicProject, demoUrl: 'ftp://example.com/demo' }).demoUrl).toBeUndefined();
      expect(projectSchema.parse({ ...publicProject, demoUrl: 'https://example.com/demo' }).demoUrl)
        .toBe('https://example.com/demo');

      // 非法源码地址归一为未提供后，公开项目由发布闸门拒绝发布并输出原因
      const leakedSource = projectSchema.parse({ ...publicProject, repoUrl: 'ftp://github.com/vo520/example' });
      expect(leakedSource.repoUrl).toBeUndefined();
      expect(isPublishableProject(leakedSource)).toBe(false);
    });

    it('treats a missing or explicitly empty repositories list as the primary repository', () => {
      const card = readFileSync('src/components/ProjectCard.astro', 'utf8');

      expect.soft(card).toContain('const repositoryCount = repositories?.length || 1;');
      expect.soft(card).not.toContain('repositories?.length ?? 1');
      expect.soft(card.match(/repositoryCount/g)).toHaveLength(4);
    });

  });

  describe('4. 界面为什么这样排版：卡片、画廊与全景', () => {
    it('gives project filters a 44px minimum height in their base rule', () => {
      const gallery = readFileSync('src/components/ProjectGallery.astro', 'utf8');

      // 新版筛选条拆成 category/status/tech 三行，共用 .project-filter-row 的 44px 命中区
      expect(gallery).toMatch(/\.project-filter-row button \{[^}]*min-height: 44px;/);
      // 每行可横向溢出，键盘用户需要容器本身可聚焦才能用方向键滚动
      expect(gallery.match(/class="project-filter-row"[^>]*tabindex="0"/g)).toHaveLength(3);
      // 横滚需要「还有更多」提示：边缘渐隐随滚动位置同步，到端点归零
      expect(gallery.match(/data-filter-row>/g)).toHaveLength(3);
      expect(gallery).toContain('--fade-right');
      expect(gallery).toContain("row.addEventListener('scroll', handler, { passive: true })");
      expect(gallery).toContain("window.removeEventListener('resize', syncAll)");
    });

    it('keeps project card titles in the same heading level as their page section', () => {
      const card = readFileSync('src/components/ProjectCard.astro', 'utf8');
      const gallery = readFileSync('src/components/ProjectGallery.astro', 'utf8');
      const directory = readFileSync('src/pages/projects/index.astro', 'utf8');
      const category = readFileSync('src/pages/projects/categories/[category].astro', 'utf8');

      // 目录/分类页是 H1 下直接列项目，卡片必须是 h2；其它嵌入位置保持 h3
      expect(card).toContain('headingLevel?: 2 | 3 | undefined;');
      expect(card).toContain('headingLevel === 2');
      expect(gallery).toContain('headingLevel={headingLevel}');
      expect(directory).toContain('headingLevel={2}');
      expect(category).toContain('headingLevel={2}');
    });

    it('uses the shared tag slug for tech filters so C++ and Node.js stay clickable', () => {
      const card = readFileSync('src/components/ProjectCard.astro', 'utf8');
      const gallery = readFileSync('src/components/ProjectGallery.astro', 'utf8');

      // 筛选按钮用 toTagSlug，卡片属性必须同口径；自写正则会把 C++ 压成 c，按钮永远匹配不到
      expect(card).toContain("import { toTagSlug } from '../lib/slug';");
      expect(card).toContain('data-project-tech={tech.map(toTagSlug).join(\' \')}');
      expect(gallery).toContain("import { toTagSlug } from '../lib/slug';");
    });

    it('renders every project image at the real 1440 by 900 ratio without cropping', () => {
      const card = readFileSync('src/components/ProjectCard.astro', 'utf8');
      const layout = readFileSync('src/layouts/ProjectLayout.astro', 'utf8');

      for (const source of [card, layout]) {
        expect(source).toContain('width="1440" height="900"');
        expect(source).toContain('aspect-ratio: 16 / 10;');
        expect(source).toContain('object-fit: contain;');
      }
      expect(card).not.toContain('aspect-ratio: auto;');
    });

    it('renders every related repository as a semantic product panorama', () => {
      const layout = readFileSync('src/layouts/ProjectLayout.astro', 'utf8');
      const constellation = readOptional('src/components/RepositoryConstellation.astro');

      expect.soft(layout).toContain('{siteConfig.projectPage.panorama.title}');
      expect.soft(layout).toContain('<RepositoryConstellation repositories={data.repositories ?? []} />');
      expect.soft(constellation).toContain('<ul');
      expect.soft(constellation).toContain('repositories.map((repository)');
      expect.soft(constellation).toContain('{repository.name}');
      expect.soft(constellation).toContain('{roleLabels[repository.role]}');
      expect.soft(constellation).toContain('{repository.description}');
      expect.soft(constellation).toContain('repository.tech.map');
      expect.soft(constellation).toContain('href={repository.url}');
      expect.soft(constellation).toContain('target="_blank"');
      expect.soft(constellation).toContain('rel="noopener noreferrer"');
    });

    it('describes single and multi-repository products without contradicting their structure', () => {
      const layout = readFileSync('src/layouts/ProjectLayout.astro', 'utf8');

      expect.soft(layout).toContain(
        'const hasMultipleRepositories = (data.repositories?.length ?? 0) > 1;',
      );
      expect.soft(layout).toContain('hasMultipleRepositories');
      expect.soft(layout).toContain('siteConfig.projectPage.panorama.descriptionMultiple');
      expect.soft(layout).toContain('siteConfig.projectPage.panorama.descriptionSingle');
    });

    it('does not restore the old tool-category explainer grid', () => {
      const home = readFileSync('src/pages/index.astro', 'utf8');
      const projectsPage = readFileSync('src/pages/projects/index.astro', 'utf8');

      expect.soft(home).not.toContain('<ProjectCategoryGrid');
      expect.soft(projectsPage).not.toContain('categoryDescriptions');
      expect.soft(projectsPage).not.toContain('project-catalog__categories');
      expect.soft(projectsPage).not.toContain('grid-template-columns: repeat(5');
    });

  });

  describe('5. 最后代码怎么落地：CMS 与 schema 契约一致', () => {
    it('lets the backend maintain the category list instead of a hardcoded select', () => {
      const config = parseYaml(readFileSync('public/admin/config.yml', 'utf8')) as {
        collections: Array<{
          name: string;
          fields?: Array<{
            name: string;
            widget?: string;
            options?: Array<string | { value: string }>;
          }>;
          files?: Array<{
            file: string;
            fields: Array<{
              name: string;
              widget?: string;
              fields?: Array<{ name: string; widget?: string }>;
            }>;
          }>;
        }>;
      };
      const fields = config.collections.find((collection) => collection.name === 'projects')?.fields ?? [];
      const optionsOf = (name: string) => fields.find((field) => field.name === name)?.options;

      // 分类清单已经迁到 projects.json：CMS 里若还写死 options，就会和后台维护的清单漂移
      const category = fields.find((field) => field.name === 'category');
      expect(category?.widget).toBe('string');
      expect(category?.options).toBeUndefined();
      expect(optionsOf('status')?.map((option) => (typeof option === 'string' ? option : option.value)))
        .toEqual(['active', 'completed', 'archived']);

      const settingsFile = config.collections
        .find((collection) => collection.name === 'settings')
        ?.files?.find((file) => file.file === 'src/data/projects.json');
      const projectsPage = settingsFile?.fields.find((field) => field.name === 'projectsPage');
      const categories = projectsPage?.fields?.find((field) => field.name === 'categories');

      expect(categories?.widget).toBe('list');
      expect(siteConfig.projectsPage.categories.length).toBeGreaterThan(0);
    });

    it('keeps every CMS field pattern compilable and free of double-escaped backslashes', () => {
      const source = readFileSync('public/admin/config.yml', 'utf8');
      const patterns = [...source.matchAll(/pattern:\s*\[\s*'([^']+)'/g)]
        .map((match) => match[1])
        .filter((pattern): pattern is string => Boolean(pattern));

      expect(patterns.length).toBeGreaterThan(0);
      for (const pattern of patterns) {
        // YAML 单引号里的 `\\S` 会变成正则里的「反斜杠 + S」，合法链接会被后台误判
        expect(pattern, pattern).not.toContain('\\\\');
        expect(() => new RegExp(pattern), pattern).not.toThrow();
      }

      for (const pattern of patterns.filter((pattern) => pattern.includes('https'))) {
        expect(new RegExp(pattern).test('https://github.com/vo520'), pattern).toBe(true);
      }

      // 模板字段：hint 声明的占位符必须真的出现在 pattern 里，否则后台拦不住漏占位符
      const templateLines = source.split('\n').filter((line) => line.includes('必须包含'));
      expect(templateLines.length).toBeGreaterThan(0);
      for (const line of templateLines) {
        const field = line.trim();
        expect(field, field).toContain('pattern:');
        const patternPart = field.slice(field.indexOf('pattern:'));
        const placeholders = [...field.matchAll(/\{(\w+)\}/g)]
          .map((match) => match[1])
          .filter((placeholder): placeholder is string => Boolean(placeholder));
        for (const placeholder of placeholders) {
          expect(patternPart, field).toContain(`\\{${placeholder}\\}`);
        }
      }
    });

    it('keeps every pattern as one regex plus one message', () => {
      // Sveltia 只把 pattern[0] 当正则、pattern[1] 当错误文案，多写一条正则会被静默忽略：
      // 曾把两个占位符各写一条写进数组，后台删掉第二个占位符仍能保存，构建期才被 schema 拒绝
      const config = parseYaml(readFileSync('public/admin/config.yml', 'utf8')) as unknown;

      const visit = (node: unknown, path: string): void => {
        if (Array.isArray(node)) {
          node.forEach((item, index) => visit(item, `${path}[${index}]`));
          return;
        }
        if (!node || typeof node !== 'object') return;
        for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
          if (key === 'pattern') {
            expect(Array.isArray(value), `${path}.pattern 需写成 [正则, 错误文案]`).toBe(true);
            expect((value as unknown[]).length, `${path}.pattern 只能有一条正则与一条错误文案`).toBe(2);
            continue;
          }
          visit(value, `${path}.${key}`);
        }
      };

      visit(config, 'config');
    });

    it('keeps every schema template field guarded by an equivalent CMS pattern', () => {
      // 以 schema 为准反查后台：新增 template() 字段却漏配 pattern，这里会直接失败。
      // 站点信息拆成多模块后字段顺序会变，因此按「字段名 + 占位符集合」比对，不依赖出现顺序。
      const signature = (placeholders: (string | undefined)[]) =>
        placeholders.filter((value): value is string => Boolean(value)).sort().join(',');
      const collect = (entries: [string, string[]][]) => {
        const map = new Map<string, string[]>();
        for (const [name, placeholders] of entries) {
          map.set(name, [...(map.get(name) ?? []), signature(placeholders)]);
        }
        for (const values of map.values()) values.sort();
        return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
      };

      const expected = collect(
        [...readFileSync('src/lib/site-schema.ts', 'utf8').matchAll(/(\w+): template\(([^)]*)\)/g)]
          .map((match) => [
            match[1] ?? '',
            [...(match[2] ?? '').matchAll(/'\{(\w+)\}'/g)].map((item) => item[1]),
          ] as [string, string[]]),
      );
      expect(expected.length).toBeGreaterThan(0);

      const actual = collect(
        readFileSync('public/admin/config.yml', 'utf8').split('\n').flatMap((line) => {
          const fieldName = /name: (\w+Template)\b/.exec(line)?.[1];
          if (!fieldName) return [];
          return [[
            fieldName,
            [...line.matchAll(/\\\{(\w+)\\\}/g)].map((item) => item[1]),
          ] as [string, string[]]];
        }),
      );

      expect(actual, '后台 pattern 必须与 schema 的 template 占位符一一对应').toEqual(expected);
    });

    it('documents single-repository, multi-repository, and hidden showcase conventions', () => {
      const readme = readFileSync('README.md', 'utf8');

      expect(readme).toContain('单仓项目使用 `repoUrl`');
      expect(readme).toContain('多仓项目使用 `repositories`');
      expect(readme).toContain('`showcase/` 保留的是已隐藏工具项目的脱敏源码快照');
      expect(readme).toContain('不会出现在网站项目列表');
    });

  });

});
