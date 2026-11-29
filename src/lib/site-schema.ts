import { z } from 'astro/zod';

import { sitePath } from './site-path.ts';

/** 后台清空可选链接时会写成空字符串，这里统一按「未填」处理 */
const optionalUrl = z.preprocess(
  (value) => (value === null || value === undefined ? '' : value),
  z.string().refine((value) => value === '' || /^https?:\/\/\S+$/.test(value), {
    message: '必须是 http(s) 链接',
  }),
);

/**
 * 文案不能是纯空白：min(1) 只看长度，"   " 能通过，
 * 后台复制粘贴带空格就会渲染出空按钮、空 aria-label、空 h1。
 *
 * 保持 z.string() 原类型：叠 refine 会退化成 ZodEffects，
 * schema 里 text.regex(...) 的链式调用与 z.infer 推断都会失效。
 */
const text = z.string().min(1);

/**
 * 在对象构造时附加「不能是纯空白」的校验。
 * 用 .check() 而非 .refine()：refine 会退化成 ZodEffects，
 * schema 里 text.regex(...) 的链式调用与 z.infer 推断都会失效。
 * zod v4 的 check 回调返回 void，失败时往 payload.issues 里追加问题。
 */
const nonBlank = <T extends z.ZodType<string>>(schema: T) =>
  schema.check((payload) => {
    if (payload.value.trim() === '') {
      payload.issues.push({
        code: 'custom',
        input: payload.value,
        message: '文案不能只有空白字符',
      });
    }
  });

/** 占位符只认 {标识} 形态，避免把普通花括号误判成占位符 */
const PLACEHOLDER_RE = /\{([a-zA-Z][a-zA-Z0-9]*)\}/g;

/** 取出模板里出现的占位符名（去重） */
const findPlaceholders = (value: string): string[] =>
  [...new Set([...value.matchAll(PLACEHOLDER_RE)].map((match) => match[1] ?? ''))];

/**
 * 模板文案必须保留占位符，避免后台编辑时误删导致替换失效；
 * 同时拒绝未知占位符——拼错一个字母（如 {yearr}）会原样渲染到页面上。
 *
 * 调用方传的是带花括号的形态（template('{name}')），
 * 而正则捕获到的是不带花括号的裸名（name），比较前统一去掉花括号。
 */
const template = (...placeholders: string[]) => {
  const names = placeholders.map((placeholder) => placeholder.replace(/^\{|\}$/g, ''));
  return nonBlank(text)
    .refine((value) => names.every((name) => value.includes(`{${name}}`)), {
      message: `需包含 ${placeholders.join('、')} 占位符`,
    })
    // 未知占位符：zod v4 的 refine message 必须是静态串
    .refine((value) => findPlaceholders(value).every((name) => names.includes(name)), {
      message: `包含未知占位符，只允许：${placeholders.join('、')}`,
    });
};

/**
 * 后台 list 控件会把没填的空行一起保存成 ""：
 * 先剔除空白项再校验，避免一次误操作让整站构建失败。
 *
 * 但 CMS 的 widget: list 若声明了子字段（field/fields），
 * 保存下来的是对象数组而不是字符串数组——此时不能静默丢弃，
 * 否则「处理步骤」这类列表会被清空且构建照样通过。
 */
const copyList = () =>
  z.preprocess(
    (value) =>
      Array.isArray(value)
        ? value
            .filter((item): item is string => typeof item === 'string')
            .map((item) => item.trim())
            .filter((item) => item !== '')
        : value,
    z.array(nonBlank(text)).min(1, '至少保留一条'),
  );

const MONTH_FALLBACK = [
  '一月', '二月', '三月', '四月', '五月', '六月',
  '七月', '八月', '九月', '十月', '十一月', '十二月',
];

/** 归档月份固定 12 项：空行按索引回落到默认月份名，保证月份与文案不错位 */
const monthLabels = z.preprocess((value) => {
  const list = Array.isArray(value) ? value : [];
  return MONTH_FALLBACK.map((fallback, index) => {
    const item = list[index];
    const label = typeof item === 'string' ? item.trim() : '';
    return label || fallback;
  });
}, z.array(nonBlank(text)).length(12));

export const siteSchema = z.object({
  name: z.string().min(1),
  brand: z.string().min(1),
  brandMark: z.string().min(1),
  title: z.string().min(1),
  titleSeparator: z.string().min(1),
  rssTitleTemplate: template('{name}'),
  description: z.string().min(1),
  author: z.object({
    name: z.string().min(1),
    role: z.string().min(1),
    bio: z.string().min(1),
  }),
  social: z.object({
    github: optionalUrl,
    gitee: optionalUrl,
    email: z.preprocess((value) => (value === null || value === undefined ? '' : value), z.string()),
    wechat: z.preprocess((value) => (value === null || value === undefined ? '' : value), z.string()),
    wechatQr: z.preprocess(
      (value) => (value === null || value === undefined ? '' : value),
      z.string().refine(
        // 与 tests/images.test.ts 的文件命名规则保持一致：小写英文/数字，单词间用单个连字符
        (value) =>
          value === '' ||
          /^\/images\/(?:[a-z0-9]+(?:-[a-z0-9]+)*\/)*[a-z0-9]+(?:-[a-z0-9]+)*\.(?:png|jpe?g|webp|avif|svg)$/.test(
            value,
          ),
        { message: '微信二维码需为 /images 下、小写英文连字符命名的图片路径' },
      ),
    ),
  }),
  nav: z.array(z.object({
    href: sitePath(),
    label: z.string().min(1),
  })).min(1),
  header: z.object({
    brandAriaTemplate: template('{name}'),
    navAriaLabel: nonBlank(text),
    searchLabel: nonBlank(text),
    menuOpen: nonBlank(text),
    menuClose: nonBlank(text),
  }),
  themeToggle: z.object({
    title: nonBlank(text),
    lightLabel: nonBlank(text),
    darkLabel: nonBlank(text),
    switchToDark: nonBlank(text),
    switchToLight: nonBlank(text),
    statusTemplate: template('{theme}'),
  }),
  ui: z.object({
    skipLink: nonBlank(text),
    backToTop: nonBlank(text),
    tagListAriaLabel: nonBlank(text),
    sectionLinkFallback: nonBlank(text),
    projectCountAriaTemplate: template('{count}'),
    contentCard: z.object({
      readAriaTemplate: template('{title}'),
      readFallback: nonBlank(text),
      progressTemplate: template('{percent}'),
    }),
    projectCard: z.object({
      viewAriaTemplate: template('{title}'),
      repositoryCountLabel: nonBlank(text),
      privateSource: nonBlank(text),
      noPublicRepo: nonBlank(text),
      viewDetail: nonBlank(text),
      source: nonBlank(text),
    }),
    codeCopy: z.object({
      copy: nonBlank(text),
      copied: nonBlank(text),
      copyFailed: nonBlank(text),
      ariaLabel: nonBlank(text),
      copiedAnnounce: nonBlank(text),
      failedAnnounce: nonBlank(text),
      expandTemplate: template('{count}'),
      collapse: nonBlank(text),
    }),
    share: z.object({
      copyLink: nonBlank(text),
      copied: nonBlank(text),
      copyFailed: nonBlank(text),
      ariaLabel: nonBlank(text),
      copiedAnnounce: nonBlank(text),
      failedAnnounce: nonBlank(text),
      anchorAriaLabel: nonBlank(text),
      anchorCopiedAnnounce: nonBlank(text),
      shareLabel: nonBlank(text),
    }),
    lightbox: z.object({
      ariaLabel: nonBlank(text),
      close: nonBlank(text),
      prev: nonBlank(text),
      next: nonBlank(text),
      countTemplate: template('{current}', '{total}'),
    }),
    imageFallback: z.object({
      label: nonBlank(text),
    }),
    commandPalette: z.object({
      ariaLabel: nonBlank(text),
      title: nonBlank(text),
      placeholder: nonBlank(text),
      close: nonBlank(text),
      pages: z.array(z.object({
        label: nonBlank(text),
        // 站内路径：命令面板按「站内直达」消费这些 href，
        // 混入外站或 javascript: 方案会让「站内导航」变成任意跳转。
        // 协议相对 URL（//evil.com）同样是外站，必须一并挡掉。
        href: sitePath(),
      })).min(1),
      pagesTitle: nonBlank(text),
      postsTitle: nonBlank(text),
      projectsTitle: nonBlank(text),
      actionsTitle: nonBlank(text),
      noResults: nonBlank(text),
    }),
    readingResume: z.object({
      messageTemplate: template('{percent}'),
      resume: nonBlank(text),
      dismiss: nonBlank(text),
    }),
    searchHighlight: z.object({
      barTemplate: template('{count}', '{query}'),
      clear: nonBlank(text),
      jump: nonBlank(text),
    }),
    readingProgress: z.object({
      remainingTemplate: template('{minutes}'),
    }),
    random: z.object({
      label: nonBlank(text),
      ariaLabel: nonBlank(text),
      unavailable: nonBlank(text),
    }),
    shortcuts: z.object({
      helpLabel: nonBlank(text),
      title: nonBlank(text),
      intro: nonBlank(text),
      closeLabel: nonBlank(text),
      openSearch: nonBlank(text),
      prevNext: nonBlank(text),
      scrollTop: nonBlank(text),
      scrollBottom: nonBlank(text),
      toggleTheme: nonBlank(text),
      help: nonBlank(text),
      note: nonBlank(text),
      commandPalette: nonBlank(text),
      gotoHome: nonBlank(text),
      gotoAbout: nonBlank(text),
      gotoProjects: nonBlank(text),
      gotoSearch: nonBlank(text),
    }),
    comments: z.object({
      eyebrow: nonBlank(text),
      defaultTitle: nonBlank(text),
      intro: nonBlank(text),
      loading: nonBlank(text),
      error: nonBlank(text),
      retry: nonBlank(text),
    }),
  }),
  admin: z.object({
    cmsTitleTemplate: template('{name}'),
    review: z.object({
      title: nonBlank(text),
      description: nonBlank(text),
      eyebrow: nonBlank(text),
      introTemplate: template('{repo}', '{category}'),
      allDiscussions: nonBlank(text),
      allDiscussionsHintTemplate: template('{repo}'),
      guestbookDiscussions: nonBlank(text),
      guestbookHint: nonBlank(text),
      guideTitle: nonBlank(text),
      guideItems: copyList(),
      groupGuestbook: nonBlank(text),
      groupArticles: nonBlank(text),
      groupProjects: nonBlank(text),
      guestbookRowTitle: nonBlank(text),
      viewPage: nonBlank(text),
      openDiscussion: nonBlank(text),
    }),
  }),
  home: z.object({
    heroTitle: nonBlank(text),
    projectsCta: nonBlank(text),
    articlesCta: nonBlank(text),
    featuredLabel: nonBlank(text),
    heroProjectsAriaLabel: nonBlank(text),
    // {count} 会被替换成当前项目数量
    featuredAllTemplate: template('{count}'),
    statsAriaLabel: nonBlank(text),
    stats: z.object({
      delivery: z.object({ value: nonBlank(text), label: nonBlank(text) }),
      projectCountLabel: nonBlank(text),
      interaction: z.object({ value: nonBlank(text), label: nonBlank(text) }),
    }),
    promise: z.object({ title: nonBlank(text), description: nonBlank(text), cta: nonBlank(text) }),
    projectsSection: z.object({
      eyebrow: nonBlank(text),
      title: nonBlank(text),
      description: nonBlank(text),
      cta: nonBlank(text),
    }),
    articlesSection: z.object({ eyebrow: nonBlank(text), title: nonBlank(text), cta: nonBlank(text) }),
  }),
  about: z.object({
    metaTitleTemplate: template('{name}'),
    // 关于页的独立 meta description：缺省会回落到站点描述，与首页完全相同，
    // 两张收录页描述一致会让搜索引擎难以区分。
    description: nonBlank(text),
    eyebrow: nonBlank(text),
    title: nonBlank(text),
    factsAriaLabel: nonBlank(text),
    facts: z.array(z.object({ value: nonBlank(text), label: nonBlank(text) })).min(1),
    heatmap: z.object({
      eyebrow: nonBlank(text),
      title: nonBlank(text),
      // 窗口自适应后描述要跟着实际天数走
      descriptionTemplate: template('{days}'),
      totalTemplate: template('{count}'),
      unit: nonBlank(text),
      less: nonBlank(text),
      more: nonBlank(text),
      empty: nonBlank(text),
      statsAriaLabel: nonBlank(text),
      articlesTemplate: template('{count}'),
      wordsTemplate: template('{count}'),
      tagsTemplate: template('{count}'),
      streakTemplate: template('{count}'),
      yearsTitle: nonBlank(text),
      yearCountTemplate: template('{year}', '{count}'),
    }),
    work: z.array(z.object({ title: nonBlank(text), description: nonBlank(text) })).min(1),
    site: z.object({
      eyebrow: nonBlank(text),
      title: nonBlank(text),
      description: nonBlank(text),
      facts: z.array(z.object({ label: nonBlank(text), value: nonBlank(text) })).min(1),
    }),
    contact: z.object({
      eyebrow: nonBlank(text),
      title: nonBlank(text),
      description: nonBlank(text),
      guestbookLabel: nonBlank(text),
      guestbookAction: nonBlank(text),
      qrHint: nonBlank(text),
      emailLabel: nonBlank(text),
      wechatLabel: nonBlank(text),
      githubLabel: nonBlank(text),
      giteeLabel: nonBlank(text),
      wechatQrAlt: nonBlank(text),
    }),
    note: z.object({ eyebrow: nonBlank(text), title: nonBlank(text), description: nonBlank(text), cta: nonBlank(text) }),
  }),
  footer: z.object({
    linksAriaLabel: nonBlank(text),
    emailLabel: nonBlank(text),
    githubLabel: nonBlank(text),
    giteeLabel: nonBlank(text),
    copyrightTemplate: template('{year}', '{name}'),
    links: z.array(z.object({
      href: sitePath(),
      label: nonBlank(text),
    })).min(1),
    techNote: nonBlank(text),
  }),
  projectPage: z.object({
    demoAction: nonBlank(text),
    repoFallback: nonBlank(text),
    publicRepo: nonBlank(text),
    privateRepo: nonBlank(text),
    // 章节导航里「项目复盘」这一项的显示名，与其余 label 一样由后台维护
    notesLabel: nonBlank(text),
    statusLabels: z.object({ active: nonBlank(text), completed: nonBlank(text), archived: nonBlank(text) }),
    meta: z.object({ publishedAt: nonBlank(text), status: nonBlank(text), source: nonBlank(text), tech: nonBlank(text) }),
    panorama: z.object({
      eyebrow: nonBlank(text),
      title: nonBlank(text),
      descriptionMultiple: nonBlank(text),
      descriptionSingle: nonBlank(text),
    }),
    related: z.object({ eyebrow: nonBlank(text), title: nonBlank(text) }),
    series: z.object({
      eyebrow: nonBlank(text),
      title: nonBlank(text),
      countTemplate: template('{count}'),
    }),
    coverAltTemplate: template('{title}'),
    eyebrowTemplate: template('{status}'),
    screenshots: z.object({
      eyebrow: nonBlank(text),
      title: nonBlank(text),
      intro: nonBlank(text),
      open: nonBlank(text),
      thumbnailsAriaLabel: nonBlank(text),
      thumbnailAriaTemplate: template('{title}'),
      dialogAriaTemplate: template('{title}'),
      closeAriaLabel: nonBlank(text),
      prevAriaLabel: nonBlank(text),
      nextAriaLabel: nonBlank(text),
    }),
    capabilities: z.object({
      eyebrow: nonBlank(text),
      title: nonBlank(text),
      intro: nonBlank(text),
      modules: nonBlank(text),
      roles: nonBlank(text),
      metrics: nonBlank(text),
      workflow: nonBlank(text),
      integrations: nonBlank(text),
    }),
    repository: z.object({
      listAriaLabel: nonBlank(text),
      techAriaTemplate: template('{name}'),
      sourceLinkTemplate: template('{role}'),
      roles: z.object({ frontend: nonBlank(text), admin: nonBlank(text), backend: nonBlank(text), content: nonBlank(text) }),
    }),
  }),
  notFound: z.object({
    title: nonBlank(text),
    description: nonBlank(text),
    eyebrow: nonBlank(text),
    heading: nonBlank(text),
    message: nonBlank(text),
    backHome: nonBlank(text),
    searchLabel: nonBlank(text),
    searchPlaceholder: nonBlank(text),
    articlesTitle: nonBlank(text),
    projectsTitle: nonBlank(text),
    tagsTitle: nonBlank(text),
  }),
  search: z.object({
    title: nonBlank(text),
    descriptionTemplate: template('{name}'),
    eyebrow: nonBlank(text),
    heading: nonBlank(text),
    description: nonBlank(text),
    label: nonBlank(text),
    placeholder: nonBlank(text),
    clear: nonBlank(text),
    hint: nonBlank(text),
    searching: nonBlank(text),
    resultTemplate: template('{count}'),
    emptyTemplate: template('{query}'),
    // 类型筛选把有结果的查询过滤成 0 条时的区分文案
    filteredEmptyTemplate: template('{query}', '{count}'),
    error: nonBlank(text),
    // 开发环境专用提示（线上用 error，避免给访客看构建指引）
    devError: nonBlank(text),
    // 离线时的专属提示
    offlineError: nonBlank(text),
    noscript: nonBlank(text),
    typeProject: nonBlank(text),
    typeArticle: nonBlank(text),
    typePage: nonBlank(text),
    filterAll: nonBlank(text),
    filterLabel: nonBlank(text),
    historyTitle: nonBlank(text),
    clearHistory: nonBlank(text),
    // 结果列表的无障碍名称（role=listbox 的 aria-label）
    resultLabel: nonBlank(text),
  }),
  projectsPage: z.object({
    title: nonBlank(text),
    description: nonBlank(text),
    eyebrow: nonBlank(text),
    heading: nonBlank(text),
    intro: nonBlank(text),
    countUnit: nonBlank(text),
    // 分类清单由后台维护：允许被清空、写成空行或重复项，构建期统一清洗（见 projects.ts），
    // 不在 schema 里硬校验——后台误操作不该让整站构建失败
    categories: z.array(z.string()),
    allCategory: nonBlank(text),
    filterAriaLabel: nonBlank(text),
    listAriaLabel: nonBlank(text),
    filterGroupAriaLabel: nonBlank(text),
    emptyText: nonBlank(text),
    // 项目列表的多维筛选（状态/技术栈/关键词）与关联复盘入口文案
    filters: z.object({
      statusLabel: nonBlank(text),
      techLabel: nonBlank(text),
      searchLabel: nonBlank(text),
      searchPlaceholder: nonBlank(text),
      allStatus: nonBlank(text),
      allTech: nonBlank(text),
      filterAll: nonBlank(text),
      reset: nonBlank(text),
      statusTemplate: template('{count}', '{total}'),
      articleCountTemplate: template('{count}'),
      seriesCta: nonBlank(text),
      emptyText: nonBlank(text),
    }),
    stacks: z.object({
      title: nonBlank(text),
      description: nonBlank(text),
      eyebrow: nonBlank(text),
      heading: nonBlank(text),
      intro: nonBlank(text),
      projectUnit: nonBlank(text),
      articleUnit: nonBlank(text),
      detail: z.object({
        titleTemplate: template('{label}'),
        descriptionTemplate: template('{label}'),
        eyebrow: nonBlank(text),
        projectsTitle: nonBlank(text),
        articlesTitle: nonBlank(text),
        projectUnit: nonBlank(text),
        articleUnit: nonBlank(text),
        emptyProjects: nonBlank(text),
        emptyArticles: nonBlank(text),
        cta: nonBlank(text),
      }),
    }),
  }),
  articlesPage: z.object({
    title: nonBlank(text),
    description: nonBlank(text),
    eyebrow: nonBlank(text),
    heading: nonBlank(text),
    intro: nonBlank(text),
    searchCta: nonBlank(text),
    readingTimeTemplate: template('{minutes}'),
    seriesEyebrow: nonBlank(text),
    seriesTitleTemplate: template('{title}'),
    seriesCountTemplate: template('{count}'),
    seriesPositionTemplate: template('{index}', '{readingTime}'),
    standaloneTitle: nonBlank(text),
    uncategorizedChapterTitle: nonBlank(text),
    pathTitle: nonBlank(text),
    pathMetaTemplate: template('{count}', '{minutes}'),
    filterAriaLabel: nonBlank(text),
    filterChapterLabel: nonBlank(text),
    filterLevelLabel: nonBlank(text),
    filterDurationLabel: nonBlank(text),
    filterTagLabel: nonBlank(text),
    filterAll: nonBlank(text),
    filterShort: nonBlank(text),
    filterLong: nonBlank(text),
    filterStatusTemplate: template('{count}', '{total}'),
    filterEmptyText: nonBlank(text),
    levelLabels: z.object({ intro: nonBlank(text), deep: nonBlank(text), practice: nonBlank(text) }),
    // 阅读章节顺序即列表展示顺序；slug 是文章 chapter 的匹配键，改动会让已有文章落到未分组
    chapters: z.array(z.object({
      slug: text.regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, '章节短名只能用小写英文、数字与连字符'),
      title: nonBlank(text),
      description: nonBlank(text),
    })).min(1),
  }),
  archive: z.object({
    title: nonBlank(text),
    description: nonBlank(text),
    eyebrow: nonBlank(text),
    heading: nonBlank(text),
    summaryTemplate: template('{count}', '{years}'),
    cta: nonBlank(text),
    itemUnit: nonBlank(text),
    empty: nonBlank(text),
    months: monthLabels,
  }),
  tagsPage: z.object({
    title: nonBlank(text),
    descriptionTemplate: template('{count}'),
    eyebrow: nonBlank(text),
    heading: nonBlank(text),
    summaryTemplate: template('{count}', '{articles}'),
    cta: nonBlank(text),
    itemUnit: nonBlank(text),
    primaryTitle: nonBlank(text),
    otherTitle: nonBlank(text),
    primaryMinCount: z.number().int().positive(),
  }),
  tagPage: z.object({
    titleTemplate: template('{tag}'),
    descriptionTemplate: template('{tag}'),
    eyebrow: nonBlank(text),
    headingTemplate: template('{tag}'),
    countTemplate: template('{count}'),
    cta: nonBlank(text),
  }),
  categoriesPage: z.object({
    title: nonBlank(text),
    descriptionTemplate: template('{count}'),
    eyebrow: nonBlank(text),
    heading: nonBlank(text),
    summaryTemplate: template('{count}', '{projects}'),
    cta: nonBlank(text),
    itemUnit: nonBlank(text),
  }),
  categoryPage: z.object({
    titleTemplate: template('{label}'),
    descriptionTemplate: template('{label}'),
    eyebrow: nonBlank(text),
    countTemplate: template('{count}'),
    cta: nonBlank(text),
  }),
  articlePage: z.object({
    eyebrowTemplate: template('{minutes}'),
    updatedPrefix: nonBlank(text),
    tocLabel: nonBlank(text),
    prevLabel: nonBlank(text),
    nextLabel: nonBlank(text),
    pagerAriaLabel: nonBlank(text),
    relatedEyebrow: nonBlank(text),
    relatedTitle: nonBlank(text),
    seriesTemplate: template('{title}', '{index}', '{total}'),
    coverAltTemplate: template('{title}'),
    wordCountTemplate: template('{count}'),
    inlineTocTitle: nonBlank(text),
    chapterNavEyebrow: nonBlank(text),
    chapterNavCountTemplate: template('{count}'),
  }),
  bookmarks: z.object({
    title: nonBlank(text),
    description: nonBlank(text),
    eyebrow: nonBlank(text),
    heading: nonBlank(text),
    intro: nonBlank(text),
    empty: nonBlank(text),
    addLabel: nonBlank(text),
    addedLabel: nonBlank(text),
    addedAnnounce: nonBlank(text),
    removedAnnounce: nonBlank(text),
  }),
  guestbook: z.object({
    title: nonBlank(text),
    description: nonBlank(text),
    eyebrow: nonBlank(text),
    titleLines: copyList(),
    intro: nonBlank(text),
    rules: copyList(),
    commentsTitle: nonBlank(text),
  }),
  og: z.object({
    rootLabel: nonBlank(text),
    articleLabel: nonBlank(text),
    projectLabel: nonBlank(text),
  }),
  crumbs: z.object({
    ariaLabel: nonBlank(text),
    home: nonBlank(text),
    projects: nonBlank(text),
    projectCategories: nonBlank(text),
    articles: nonBlank(text),
    archive: nonBlank(text),
    tags: nonBlank(text),
    guestbook: nonBlank(text),
    search: nonBlank(text),
  }),
});

export type SiteConfig = z.infer<typeof siteSchema>;
