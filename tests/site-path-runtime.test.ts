import { describe, expect, it } from 'vitest';

import { sitePath } from '../src/lib/site-path';

describe('站内路径校验', () => {
  const schema = sitePath();

  it('接受正常站内路径', () => {
    for (const value of ['/', '/articles/x/', '/tags/你好-世界/', '/og/root.png']) {
      expect(schema.safeParse(value).success, value).toBe(true);
    }
  });

  it('拒绝协议相对 URL 与反斜杠外站写法', () => {
    for (const value of ['//evil.com/x', '/\\evil.com/x']) {
      expect(schema.safeParse(value).success, value).toBe(false);
    }
  });

  it('拒绝会被 URL 解析器剥离成外站的控制字符路径', () => {
    // new URL('/\t//evil.com', site).href === 'https://evil.com/x'——tab 被静默剥离后成协议相对 URL
    for (const value of ['/\t//evil.com/x', '/\n//evil.com/x', '/\r//evil.com', '/\t\\evil.com']) {
      expect(schema.safeParse(value).success, JSON.stringify(value)).toBe(false);
    }
  });
});
